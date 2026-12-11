/**
 * Renaming across the project, as ONE change of several files: a process (its chain, other chains, tests) and a
 * chain (its id, `depends_chains` of other chains, tests). Each returns a `ProjectOperationResult` with a preview
 * of every place that changes; what it does not understand (an id written in free text: a command, a message,
 * an expected value of a test) is not rewritten and is listed in `remaining`.
 */
import { isObject, valueAt, type JsonEdit, type JsonPath } from '../jsonedit.ts';
import { indexChain, type ProcessEntry } from './chain.ts';
import type { ChangePreview, ProjectOperationResult } from './changes.ts';
import { checkNewId, ID_PATTERN } from './kit.ts';
import {
  addEdits,
  changeSet,
  finishProject,
  previewAt,
  referenceAt,
  refuseProject,
  stringChangeEdits,
  textMentions,
  unchangedProject,
  type StringChange
} from './project-kit.ts';
import { englishText, say, textOf, type ModelText } from './messages.ts';
import { findChain, type ProjectModel } from './project.ts';
import { expressionReferences, findProcessReferences, replaceIds, type ProcessReference } from './refs.ts';

const KIND_WORDS: Record<string, string | ModelText> = {
  depends_process: 'depends_process',
  'for_each.from': 'for_each.from',
  depends_chains: 'depends_chains',
  'test-simulate': say('rename.simulateKey'),
  'test-expect-process': say('rename.expectProcessesKey'),
  'test-expect-rows': say('rename.expectRowsKey'),
  'test-row-process': say('rename.rowProcessesKey'),
  'test-chain': say('rename.testChain'),
  'test-notification': say('rename.notificationProcess')
};

/** Collects string changes per file, with their preview. */
interface Pending {
  strings: Map<string, StringChange[]>;
  extra: Map<string, JsonEdit[]>;
  preview: ChangePreview[];
}

const pending = (): Pending => ({ strings: new Map(), extra: new Map(), preview: [] });

function change(target: Pending, fileId: string, item: StringChange, preview: ChangePreview): void {
  target.strings.set(fileId, [...(target.strings.get(fileId) ?? []), item]);
  target.preview.push(preview);
}

const pathKey = (fileId: string, path: JsonPath): string => JSON.stringify([fileId, path]);

// ───────────────────────────── Processes ─────────────────────────────

/**
 * Renames a process and every reference to it in the project: its chain (dependencies of every shape,
 * `for_each.from`, `@OUT/@OUTQ/@FILE/@FILEQ/@FILESIZE/@FILESIZEQ(ID, …)` in values and condition keys), other
 * chains (`depends_chains` with `process_id`) and the tests of its chain (keys of `simulate`, `expect.processes`,
 * `expect.rows`, the `processes` of rows, `chain: "CHAIN/ID"`, the `process` of `expect.notifications`).
 *
 * Scope is respected: a row process and a process of the main chain with the same id are different processes.
 * When they share the id, a `simulate` key names both: it is copied under the new id instead of renamed, and a
 * notification `process` (which cannot be told apart) is left in `remaining`.
 *
 * Refuses `not-found`, `invalid-id`, `duplicate-id`, `invalid-document` (the chain cannot be read) and
 * `read-only` (a file that has to change cannot be written: nothing is changed).
 */
export function renameProcessEverywhere(
  project: ProjectModel,
  chainId: string,
  key: string,
  newId: string
): ProjectOperationResult {
  const chain = findChain(project, chainId);
  if (!chain) return refuseProject('not-found', say('rename.noChain', { id: chainId }));
  if (!chain.value) return refuseProject('invalid-document', say('rename.unreadableChain', { id: chainId }));
  const index = indexChain(chain.value);
  const entry = index.byKey.get(key);
  if (!entry || !entry.id) return refuseProject('not-found', say('rename.noProcess', { key, chain: chainId }));
  if (newId === entry.id) return unchangedProject(say('op.nothingToRename'), { key });
  const problem = checkNewId(index, newId, entry.id);
  if (problem)
    return refuseProject(problem.reason === 'duplicate-id' ? 'duplicate-id' : 'invalid-id', textOf(problem, 'message'));

  const twins = [...index.byKey.values()].filter(other => other.key !== entry.key && other.id === entry.id);
  const shadowed = twins.length > 0;
  const references = findProcessReferences(project, { chain, process: key });
  const set = changeSet(project);
  const work = pending();
  const remaining: ProcessReference[] = [];
  const at = (path: JsonPath): JsonPath => [...chain.path, ...path];
  const changed = new Map<string, string>();
  const value = (
    fileId: string,
    path: JsonPath,
    text: string,
    what: string | ModelText,
    before: string,
    after = newId
  ): void => {
    change(work, fileId, { path, inKey: false, value: text }, previewAt(project, fileId, path, what, before, after));
    changed.set(pathKey(fileId, path), text);
  };

  value(chain.fileId, at([...entry.path, 'id']), newId, 'id', entry.id);

  for (const reference of references) {
    switch (reference.kind) {
      case 'expression':
        break; // (below, with the place of the id inside the text)
      case 'depends_process':
      case 'for_each.from':
      case 'depends_chains':
        value(reference.fileId, reference.path, newId, KIND_WORDS[reference.kind], entry.id);
        break;
      case 'test-chain':
        value(
          reference.fileId,
          reference.path,
          `${chainId}/${newId}`,
          KIND_WORDS[reference.kind],
          `${chainId}/${entry.id}`,
          `${chainId}/${newId}`
        );
        break;
      case 'test-notification':
        if (shadowed) remaining.push(reference);
        else value(reference.fileId, reference.path, newId, KIND_WORDS[reference.kind], entry.id);
        break;
      case 'test-simulate':
        if (shadowed) {
          // One simulate key for both processes: the other one keeps it, this one gets a copy.
          const document = project.documents.get(reference.fileId)!;
          const copy = valueAt(document.parsed.value, reference.path);
          const parent = reference.path.slice(0, -1);
          work.extra.set(reference.fileId, [
            ...(work.extra.get(reference.fileId) ?? []),
            { op: 'set', path: [...parent, newId], value: copy }
          ]);
          work.preview.push(
            previewAt(project, reference.fileId, reference.path, say('rename.simulateKeyCopied'), entry.id, newId)
          );
        } else {
          change(
            work,
            reference.fileId,
            { path: reference.path, inKey: true, value: newId },
            previewAt(project, reference.fileId, reference.path, KIND_WORDS[reference.kind], entry.id, newId)
          );
        }
        break;
      default:
        change(
          work,
          reference.fileId,
          { path: reference.path, inKey: true, value: newId },
          previewAt(
            project,
            reference.fileId,
            reference.path,
            KIND_WORDS[reference.kind] ?? reference.kind,
            entry.id,
            newId
          )
        );
    }
  }

  // Expressions: the id inside the text (or key), the rest as it was.
  const groups = new Map<string, ReturnType<typeof expressionReferences>>();
  for (const found of expressionReferences(index)) {
    if (found.producer?.key !== entry.key) continue;
    const id = JSON.stringify([found.inKey, found.path]);
    groups.set(id, [...(groups.get(id) ?? []), found]);
  }
  for (const group of groups.values()) {
    const { path, inKey } = group[0];
    const original = inKey ? String(path[path.length - 1]) : String(valueAt(chain.value, path));
    const text = replaceIds(original, group, newId);
    change(
      work,
      chain.fileId,
      { path: at(path), inKey, value: text },
      previewAt(
        project,
        chain.fileId,
        at(path),
        group.map(found => found.text.replace(/\(.*$/, '(…)')).join(', '),
        group.map(found => found.text).join(', '),
        group.map(found => found.text.replace(/^(@\w+\(\s*)[^(),@\s]+/, `$1${newId}`)).join(', ')
      )
    );
    if (!inKey) changed.set(pathKey(chain.fileId, at(path)), text);
  }

  for (const [fileId, strings] of work.strings) {
    addEdits(set, fileId, stringChangeEdits(project.documents.get(fileId)!.text, strings));
  }
  for (const [fileId, edits] of work.extra) addEdits(set, fileId, edits);
  addEdits(set, chain.fileId, [], []);
  for (const preview of work.preview) addEdits(set, preview.fileId, [], [preview]);

  // Free text that names it: listed, not rewritten. (Not the places of a process with the same id.)
  const twinPaths = new Set<string>();
  for (const twin of twins) {
    twinPaths.add(pathKey(chain.fileId, at([...twin.path, 'id'])));
    for (const reference of findProcessReferences(project, { chain, process: twin.key }))
      twinPaths.add(pathKey(reference.fileId, reference.path));
  }
  const testFiles = project.tests.filter(test => test.chains.includes(chainId)).map(test => test.fileId);
  const mentions = textMentions(
    project,
    entry.id,
    [chain.fileId, ...testFiles],
    (fileId, path) => {
      const id = pathKey(fileId, path);
      if (twinPaths.has(id)) return true;
      const now = changed.get(id);
      return now !== undefined && !new RegExp(`(?<![A-Za-z0-9_])${escape(entry.id)}(?![A-Za-z0-9_])`).test(now);
    },
    chainId
  );
  remaining.push(...mentions.filter(mention => !isProcessIdOf(index, chain.path, mention.path)));

  const scope = entry.scope;
  return finishProject(
    set,
    set.files.size > 1
      ? say('rename.processRenamedFiles', { from: entry.id, to: newId, chain: chainId, count: set.files.size - 1 })
      : say('rename.processRenamed', { from: entry.id, to: newId, chain: chainId }),
    { remaining, chain: chainId, key: scope ? `${scope}/${newId}` : newId }
  );
}

/** Whether a path is the `id` of a process (another process with that id is not a mention). */
function isProcessIdOf(index: ReturnType<typeof indexChain>, chainPath: JsonPath, path: JsonPath): boolean {
  return [...index.byKey.values()].some(
    (entry: ProcessEntry) => JSON.stringify([...chainPath, ...entry.path, 'id']) === JSON.stringify(path)
  );
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ───────────────────────────── Chains ─────────────────────────────

/** Whether a text can be a chain id (it is written in `CHAIN/PROCESS` of tests and `CHAIN__PROCESS` of rows). */
export function chainIdProblem(project: ProjectModel, id: unknown, except?: string): string | null {
  const problem = chainIdProblemText(project, id, except);
  return problem ? englishText(problem) : null;
}

/** `chainIdProblem`, as a text of the model. */
export function chainIdProblemText(project: ProjectModel, id: unknown, except?: string): ModelText | null {
  if (typeof id !== 'string' || id === '') return say('rename.chainNeedsId');
  if (!ID_PATTERN.test(id) || id.includes('/')) return say('rename.badChainId', { id });
  if (id === except) return null;
  if (project.chains.some(chain => chain.id === id)) return say('rename.duplicateChain', { id });
  for (const chain of project.chains) {
    if (!chain.value || !chain.id) continue;
    for (const entry of indexChain(chain.value).main) {
      if (entry.forEach && `${chain.id}__${entry.id}` === id)
        return say('rename.rowsName', { id, chain: chain.id, process: entry.id });
    }
  }
  return null;
}

/** The refusal of a chain id problem: `duplicate-id` (a chain, or the rows of a for_each, has it) or `invalid-id`. */
export function chainIdRefusal(problem: ModelText): ReturnType<typeof refuseProject> {
  const duplicate = problem.key === 'rename.duplicateChain' || problem.key === 'rename.rowsName';
  return refuseProject(duplicate ? 'duplicate-id' : 'invalid-id', problem);
}

/**
 * Renames a chain: its `id`, `depends_chains` of every chain (lists of ids and `{ "chain_id" }` objects), and its
 * tests (`chain: "ID"` / `"ID/PROCESS"`, the `chain` of `expect.notifications`, `ID__PROCESS` included). The chain
 * file keeps its name. An id written in free text (a command, a message, an expected value) is listed in
 * `remaining`, never rewritten.
 *
 * Refuses `not-found`, `invalid-id`, `duplicate-id` (also the name of the rows of a for_each), `invalid-document`,
 * `read-only`.
 */
export function renameChainEverywhere(project: ProjectModel, chainId: string, newId: string): ProjectOperationResult {
  const chain = findChain(project, chainId);
  if (!chain) return refuseProject('not-found', say('rename.noChain', { id: chainId }));
  if (!chain.value) return refuseProject('invalid-document', say('rename.unreadableChain', { id: chainId }));
  if (newId === chainId) return unchangedProject(say('op.nothingToRename'), { chain: chainId });
  const problem = chainIdProblemText(project, newId, chainId);
  if (problem) return chainIdRefusal(problem);

  const set = changeSet(project);
  const work = pending();
  const changed = new Set<string>();
  const value = (fileId: string, path: JsonPath, text: string, what: string | ModelText, before: string): void => {
    change(work, fileId, { path, inKey: false, value: text }, previewAt(project, fileId, path, what, before, text));
    changed.add(pathKey(fileId, path));
  };
  value(chain.fileId, [...chain.path, 'id'], newId, 'id', chainId);

  // depends_chains of every chain
  for (const other of project.chains) {
    if (!other.value) continue;
    const depends = other.value.depends_chains;
    const base = [...other.path, 'depends_chains'];
    const visit = (item: unknown, path: JsonPath): void => {
      if (item === chainId) value(other.fileId, path, newId, 'depends_chains', chainId);
      else if (isObject(item) && item.chain_id === chainId)
        value(other.fileId, [...path, 'chain_id'], newId, 'depends_chains', chainId);
    };
    if (Array.isArray(depends)) depends.forEach((item, position) => visit(item, [...base, position]));
    else if (depends !== undefined) visit(depends, base);
  }

  // Tests
  const renamed = (text: string, separator: string): string | null =>
    text === chainId ? newId : text.startsWith(`${chainId}${separator}`) ? newId + text.slice(chainId.length) : null;
  for (const test of project.tests) {
    const document = project.documents.get(test.fileId);
    const root = document?.parsed.value;
    if (!isObject(root)) continue;
    const cases: [Record<string, unknown>, JsonPath][] = [[root, []]];
    (Array.isArray(root.tests) ? root.tests : []).forEach((item, position) => {
      if (isObject(item)) cases.push([item, ['tests', position]]);
    });
    for (const [item, path] of cases) {
      if (typeof item.chain === 'string') {
        const text = renamed(item.chain, '/');
        if (text !== null) value(test.fileId, [...path, 'chain'], text, say('rename.testChain'), item.chain);
      }
      const expect = isObject(item.expect) ? item.expect : undefined;
      (Array.isArray(expect?.notifications) ? expect.notifications : []).forEach((notification, position) => {
        if (!isObject(notification) || typeof notification.chain !== 'string') return;
        const text = renamed(notification.chain, '__');
        if (text !== null)
          value(
            test.fileId,
            [...path, 'expect', 'notifications', position, 'chain'],
            text,
            say('rename.notificationChain'),
            notification.chain
          );
      });
    }
  }

  for (const [fileId, strings] of work.strings) {
    addEdits(set, fileId, stringChangeEdits(project.documents.get(fileId)!.text, strings));
  }
  for (const preview of work.preview) addEdits(set, preview.fileId, [], [preview]);

  const files = [...project.documents.values()]
    .filter(document => document.kind !== 'plan')
    .map(document => document.id);
  const remaining = textMentions(
    project,
    chainId,
    files,
    (fileId, path) => changed.has(pathKey(fileId, path)),
    chainId
  );
  return finishProject(set, say('rename.chainRenamed', { from: chainId, to: newId }), { remaining, chain: newId });
}

/** Where a chain is named by other chains (`depends_chains`), with file and line. */
export function chainDependents(project: ProjectModel, chainId: string): ProcessReference[] {
  const found: ProcessReference[] = [];
  for (const other of project.chains) {
    if (!other.value || other.id === chainId) continue;
    const depends = other.value.depends_chains;
    const base = [...other.path, 'depends_chains'];
    const visit = (item: unknown, path: JsonPath): void => {
      if (item === chainId || (isObject(item) && item.chain_id === chainId)) {
        found.push(
          referenceAt(project, other.fileId, path, 'depends_chains', JSON.stringify(item), {
            ...(other.id ? { chain: other.id } : {})
          })
        );
      }
    };
    if (Array.isArray(depends)) depends.forEach((item, position) => visit(item, [...base, position]));
    else if (depends !== undefined) visit(depends, base);
  }
  return found;
}
