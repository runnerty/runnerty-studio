/**
 * Chains as a whole: create, duplicate and delete. Each changes the plan (its `chains` entry) and creates or
 * removes the chain's own file, as ONE `ProjectOperationResult`.
 *
 * Where a new chain goes follows what the project already does: a file of its own (`chain_path`, written in the
 * style of the plan's other entries) when the plan uses chain files, inline in the plan when it holds its chains
 * inline. The text of a new file is formatted as the server's Prettier leaves it (2 spaces, final newline).
 */
import { applyEdits, isObject, parseDocument, type JsonEdit, type JsonPath } from '../jsonedit.ts';
import type { ProjectOperationResult } from './changes.ts';
import { STABLE } from './kit.ts';
import {
  addEdits,
  changeSet,
  finishProject,
  previewAt,
  referenceAt,
  refuseProject,
  type ProjectRefusal
} from './project-kit.ts';
import { findChain, folderOf, normalize, type ProjectChain, type ProjectModel } from './project.ts';
import { chainDependents, chainIdProblemText, chainIdRefusal } from './rename.ts';
import type { ProcessReference } from './refs.ts';
import { addTexts, englishText, list, say, textOf, type ModelText } from './messages.ts';

export type ChainTemplate = 'empty' | 'sequence';

export interface CreateChainInput {
  id: string;
  name?: string;
  /** Path of the new file, relative to the project (default: next to the other chain files, `<kebab-id>.json`). */
  filePath?: string;
  template: ChainTemplate;
}

/** Where the plan is and how it holds its chains. */
interface PlanPlace {
  fileId: string;
  /** Path of the plan's `chains` list in its file. */
  chainsPath: JsonPath;
  chains: unknown[];
  mode: 'file' | 'inline';
}

function planPlace(project: ProjectModel): PlanPlace | ProjectRefusal {
  const { plan } = project;
  if (plan.source === 'none' || !plan.fileId) return refuseProject('not-found', say('chainOps.noPlan'));
  const document = project.documents.get(plan.fileId);
  let value: unknown = document?.parsed.value;
  for (const segment of plan.path) value = isObject(value) ? value[segment as string] : undefined;
  if (!isObject(value) || !Array.isArray(value.chains))
    return refuseProject('invalid-document', say('chainOps.planNeedsChains'));
  const chains = value.chains;
  const usesFiles = chains.some(item => isObject(item) && typeof item.chain_path === 'string');
  const mode = usesFiles || (chains.length === 0 && plan.source === 'file') ? 'file' : 'inline';
  return { fileId: plan.fileId, chainsPath: [...plan.path, 'chains'], chains, mode };
}

/** `ORDERS_PIPELINE` → `orders-pipeline`. */
export function kebabOf(id: string): string {
  return (
    id
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'chain'
  );
}

/** The folder most chain files are in (`chains` when there are none). */
function chainFolder(project: ProjectModel): string {
  const counts = new Map<string, number>();
  for (const chain of project.chains) {
    if (chain.chainPath === undefined) continue;
    const folder = folderOf(chain.fileId);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return best ? best[0] : 'chains';
}

/** Why a path cannot be the file of a new chain, or null. */
function filePathProblem(project: ProjectModel, filePath: string): ModelText | null {
  const clean = normalize(filePath);
  if (filePath.startsWith('/') || /^[A-Za-z]:/.test(filePath) || clean.startsWith('..') || clean === '')
    return say('file.outsideProject', { path: filePath, example: 'chains/<name>.json' });
  if (!clean.endsWith('.json')) return say('chainOps.notJson', { path: filePath });
  if (clean.endsWith('.test.json')) return say('chainOps.readAsTest', { path: filePath });
  if (project.documents.has(clean)) return say('file.exists', { path: clean });
  return null;
}

/** The `chain_path` of a new file, written as the plan's other entries are (relative to the project or to the plan's folder, `./`, absolute). */
function chainPathFor(project: ProjectModel, fileId: string): string {
  const planDir = project.plan.source === 'file' && project.plan.fileId ? folderOf(project.plan.fileId) : '';
  let dotSlash = 0;
  let fromPlan = 0;
  let fromRoot = 0;
  let absolute = 0;
  for (const chain of project.chains) {
    const written = chain.chainPath;
    if (written === undefined) continue;
    if (written.startsWith('./')) dotSlash++;
    if (written.startsWith('/')) absolute++;
    else if (normalize(written) === chain.fileId) fromRoot++;
    else if (planDir && normalize(`${planDir}/${written}`) === chain.fileId) fromPlan++;
  }
  if (absolute > fromRoot + fromPlan) {
    const root = projectRoot(project);
    if (root !== undefined) return `${root}/${fileId}`;
  }
  const relative = fromPlan > fromRoot ? relativePath(planDir, fileId) : fileId;
  return dotSlash > 0 && !relative.startsWith('.') ? `./${relative}` : relative;
}

/** The absolute folder of the project, from a document that has its absolute path. */
function projectRoot(project: ProjectModel): string | undefined {
  for (const document of project.documents.values()) {
    if (document.path && document.path.endsWith(`/${document.id}`))
      return document.path.slice(0, -document.id.length - 1);
  }
  return undefined;
}

function relativePath(from: string, to: string): string {
  const a = from ? from.split('/') : [];
  const b = to.split('/');
  let common = 0;
  while (common < a.length && common < b.length - 1 && a[common] === b[common]) common++;
  return [...a.slice(common).map(() => '..'), ...b.slice(common)].join('/');
}

/** The process a template starts with: a shell command when a shell executor is declared, else the first executor. */
function firstExecutor(project: ProjectModel): { id: string; shell: boolean } | null {
  const shell = project.config.executors.find(executor => executor.type === '@runnerty-executor-shell');
  if (shell) return { id: shell.id, shell: true };
  const first = project.config.executors[0];
  return first ? { id: first.id, shell: false } : null;
}

function templateChain(input: CreateChainInput, executor: { id: string; shell: boolean }): Record<string, unknown> {
  // (constant texts only: data never goes into a command)
  const step = (id: string, text: string): Record<string, unknown> => ({
    id,
    exec: executor.shell ? { id: executor.id, command: `echo '${text}'` } : { id: executor.id }
  });
  const chain: Record<string, unknown> = { id: input.id };
  if (input.name !== undefined && input.name !== '') chain.name = input.name;
  if (input.template === 'sequence') chain.sequence = [step('STEP_1', 'step 1'), step('STEP_2', 'step 2')];
  else chain.processes = [step('STEP_1', `${input.id} runs`)];
  return chain;
}

/**
 * Creates a chain from a template: `empty` (one process: a shell command when a shell executor is declared, else
 * the first executor declared, whose params are then to be filled) or `sequence` (two steps). A new file
 * (`create`) plus the plan entry that names it, or the chain inline in the plan when the plan holds its chains
 * inline.
 *
 * Refuses `invalid-id`, `duplicate-id`, `invalid-value` (a path outside the project, not `.json`, a
 * `*.test.json`, a file that exists; no executor declared), `not-found` / `invalid-document` (no plan to edit),
 * `read-only` (the plan cannot be written).
 */
export function createChain(project: ProjectModel, input: CreateChainInput): ProjectOperationResult {
  const problem = chainIdProblemText(project, input.id);
  if (problem) return chainIdRefusal(problem);
  const executor = firstExecutor(project);
  if (!executor) return refuseProject('invalid-value', say('chainOps.noExecutor'));
  const chain = templateChain(input, executor);
  const result = placeChain(project, chain, input.filePath, say('chainOps.created', { id: input.id }));
  if (result.ok && !executor.shell) addSentences(result, [say('chainOps.fillParams', { executor: executor.id })]);
  return result;
}

/** Puts a new chain in the project (its own file or inline, as the plan does). `text`: the file text when known. */
function placeChain(
  project: ProjectModel,
  chain: Record<string, unknown>,
  filePath: string | undefined,
  summary: ModelText,
  text?: string
): ProjectOperationResult {
  const place = planPlace(project);
  if ('ok' in place) return place;
  const id = String(chain.id);
  const set = changeSet(project);
  const at = place.chains.length;
  if (place.mode === 'inline' && filePath === undefined) {
    addEdits(
      set,
      place.fileId,
      [{ op: 'insert', path: place.chainsPath, index: at, value: chain }],
      [previewAt(project, place.fileId, place.chainsPath, say('chainOps.chainInPlan'), '', id)]
    );
    return finishProject(set, say('chainOps.inPlan', { summary }), { chain: id });
  }
  let fileId = filePath === undefined ? undefined : normalize(filePath);
  if (filePath !== undefined) {
    const problem = filePathProblem(project, filePath);
    if (problem) return refuseProject('invalid-value', problem);
  } else {
    const folder = chainFolder(project);
    const base = `${folder ? `${folder}/` : ''}${kebabOf(id)}`;
    fileId = `${base}.json`;
    for (let n = 2; project.documents.has(fileId); n++) fileId = `${base}-${n}.json`;
  }
  const chainPath = chainPathFor(project, fileId!);
  addEdits(
    set,
    place.fileId,
    [{ op: 'insert', path: place.chainsPath, index: at, value: { chain_path: chainPath } }],
    [previewAt(project, place.fileId, place.chainsPath, 'chain_path', '', chainPath)]
  );
  set.create.push({ fileId: fileId!, kind: 'chain', text: text ?? formatJson(chain) });
  return finishProject(set, say('chainOps.inFile', { summary, file: fileId! }), { chain: id });
}

export interface DuplicateChainInput {
  id: string;
  /** Path of the copy's file (default: next to the other chain files). */
  filePath?: string;
}

/**
 * The same chain under a new id. Its `triggers`, `depends_chains` and `deadlines` are left out, so the copy does
 * not start by itself (`depends_chains` is kept for a legacy iterable chain, which needs it; the summary says
 * so). Its name gets " (copy)". A chain in its own file is copied with the text of that file (format kept).
 *
 * Refuses as `createChain`, and `not-found` / `invalid-document` for the source.
 */
export function duplicateChain(
  project: ProjectModel,
  chainId: string,
  input: DuplicateChainInput
): ProjectOperationResult {
  const source = findChain(project, chainId);
  if (!source) return refuseProject('not-found', say('rename.noChain', { id: chainId }));
  if (!source.value) return refuseProject('invalid-document', say('rename.unreadableChain', { id: chainId }));
  const problem = chainIdProblemText(project, input.id);
  if (problem) return chainIdRefusal(problem);

  const iterable = source.value.iterable !== undefined;
  const dropped = ['triggers', 'deadlines', ...(iterable ? [] : ['depends_chains'])].filter(
    key => source.value![key] !== undefined
  );
  const copy: Record<string, unknown> = structuredClone(source.value);
  copy.id = input.id;
  if (typeof copy.name === 'string') copy.name = `${copy.name} (copy)`;
  for (const key of dropped) delete copy[key];

  // A chain in a file of its own: its text, edited (keys, order and format as they were).
  let text: string | undefined;
  const sourceDocument = project.documents.get(source.fileId);
  if (source.path.length === 0 && sourceDocument?.parsed.ok) {
    const edits: JsonEdit[] = [{ op: 'set', path: ['id'], value: input.id }];
    if (typeof source.value.name === 'string') edits.push({ op: 'set', path: ['name'], value: copy.name });
    for (const key of dropped) edits.push({ op: 'remove', path: [key] });
    text = applyEdits(sourceDocument.text, edits, STABLE);
    if (!parseDocument(text).ok) text = undefined;
  }
  const notes: ModelText[] = [];
  if (dropped.length) notes.push(say('chainOps.leftOut', { keys: list(dropped, 'comma') }));
  if (iterable && source.value.depends_chains !== undefined) notes.push(say('chainOps.iterableKeeps'));
  const result = placeChain(
    project,
    copy,
    input.filePath,
    say('chainOps.duplicated', { from: chainId, to: input.id }),
    text
  );
  if (result.ok && notes.length > 0) addSentences(result, notes);
  return result;
}

/** Adds sentences to the summary of a result (a space between each). */
function addSentences(result: Extract<ProjectOperationResult, { ok: true }>, sentences: ModelText[]): void {
  const summary = say('common.text', { text: list([textOf(result, 'summary'), ...sentences], 'space') });
  result.summary = englishText(summary);
  addTexts(result, { summary });
}

/**
 * Deletes a chain: its plan entry, and its file when the chain is in a file of its own that no other entry
 * names (`remove`). Refused with `in-use` (and the references) while another chain's `depends_chains` names it.
 * The tests that run it are listed in `remaining` (they fail without the chain: delete them yourself).
 */
export function deleteChain(project: ProjectModel, chainId: string): ProjectOperationResult {
  const chain = findChain(project, chainId);
  if (!chain) return refuseProject('not-found', say('rename.noChain', { id: chainId }));
  const place = planPlace(project);
  if ('ok' in place) return place;
  const dependents = chainDependents(project, chainId);
  if (dependents.length > 0) {
    return refuseProject(
      'in-use',
      say('chainOps.inUse', {
        count: dependents.length,
        chains: list(
          dependents.map(item => item.chain ?? item.fileId),
          'comma'
        ),
        id: chainId
      }),
      { references: dependents }
    );
  }
  const set = changeSet(project);
  const entryPath = [...place.chainsPath, chain.planIndex];
  addEdits(
    set,
    place.fileId,
    [{ op: 'removeItem', path: place.chainsPath, index: chain.planIndex }],
    [
      previewAt(
        project,
        place.fileId,
        entryPath,
        chain.chainPath !== undefined ? 'chain_path' : say('chainOps.chainInPlan'),
        chain.chainPath ?? chainId,
        ''
      )
    ]
  );
  const ownFile =
    chain.chainPath !== undefined &&
    !project.chains.some((other: ProjectChain) => other !== chain && other.fileId === chain.fileId);
  if (ownFile) set.remove.push(chain.fileId);
  const remaining: ProcessReference[] = [];
  for (const test of project.tests) {
    if (!test.chains.includes(chainId)) continue;
    const root = project.documents.get(test.fileId)?.parsed.value;
    if (!isObject(root)) continue;
    const named = (value: unknown): boolean =>
      typeof value === 'string' && (value === chainId || value.startsWith(`${chainId}/`));
    if (named(root.chain))
      remaining.push(
        referenceAt(project, test.fileId, ['chain'], 'test-chain', String(root.chain), { chain: chainId })
      );
    (Array.isArray(root.tests) ? root.tests : []).forEach((item, position) => {
      if (isObject(item) && named(item.chain))
        remaining.push(
          referenceAt(project, test.fileId, ['tests', position, 'chain'], 'test-chain', String(item.chain), {
            chain: chainId
          })
        );
    });
  }
  return finishProject(
    set,
    ownFile
      ? say('chainOps.deletedWithFile', { id: chainId, file: chain.fileId })
      : say('chainOps.deleted', { id: chainId }),
    { remaining }
  );
}

// ───────────────────────────── Formatting ─────────────────────────────

const WIDTH = 120;

/**
 * A value as JSON text the way the project's Prettier leaves it (120 columns, 2 spaces, final newline): objects
 * expanded, lists of plain values on one line when they fit. Prettier leaves this text as it is.
 */
export function formatJson(value: unknown, indent = '  '): string {
  return `${write(value, '', indent, 0, false)}\n`;
}

function inlineable(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(inlineable);
  if (isObject(value)) return Object.keys(value).length === 0;
  return true;
}

function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  return JSON.stringify(value);
}

/** `column`: where the value starts on its line; `comma`: a comma follows it. */
function write(value: unknown, current: string, indent: string, column: number, comma: boolean): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every(inlineable)) {
      const text = inline(value);
      if (column + text.length + (comma ? 1 : 0) <= WIDTH) return text;
    }
    const inner = current + indent;
    return `[\n${value
      .map((item, index) => inner + write(item, inner, indent, inner.length, index < value.length - 1))
      .join(',\n')}\n${current}]`;
  }
  if (isObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const inner = current + indent;
    return `{\n${entries
      .map(([key, item], index) => {
        const prefix = `${inner}${JSON.stringify(key)}: `;
        return prefix + write(item, inner, indent, prefix.length, index < entries.length - 1);
      })
      .join(',\n')}\n${current}}`;
  }
  return JSON.stringify(value);
}
