/**
 * What the operations of one chain file share (internal: not exported from index.ts). The public types
 * (`ChainDocument`, `OperationResult`, `RefusalReason`) are re-exported by operations.ts.
 */
import {
  applyEdits,
  diffEdits,
  existingPrefix,
  hasPath,
  isObject,
  parseDocument,
  valueAt,
  type JsonEdit,
  type JsonNode,
  type JsonPath
} from '../jsonedit.ts';
import { allIds, chainViolations, indexChain, keyOrderInFile, type ChainIndex, type ProcessEntry } from './chain.ts';
import { findProcessReferences, type ProcessReference } from './refs.ts';
import { buildProjectModel, type ProjectChain, type ProjectModel } from './project.ts';
import type { ConfigUsage } from './config-ops.ts';
import type { Violation } from './chain.ts';
import { list, say, textOf, withText, type ModelText, type Texted } from './messages.ts';

/** The chain an operation works on: the text of its file and the path of the chain in it. */
export interface ChainDocument {
  fileId: string;
  text: string;
  /** [] for a chain file, ['chains', i] for an inline chain of the plan. */
  path: JsonPath;
}

export type RefusalReason =
  | 'invalid-document'
  | 'not-found'
  | 'invalid-id'
  | 'duplicate-id'
  | 'invalid-value'
  | 'protected-field'
  | 'structural-edge'
  | 'edge-exists'
  | 'no-edge'
  | 'opaque-dependency'
  | 'ignored-key-first'
  | 'ignored-term'
  | 'is-for-each-source'
  | 'external-references'
  | 'in-use'
  | 'rule';

/** `texts.summary` / `texts.message`: the summary or the refusal as a text of the model. */
export type OperationResult = (
  | {
      ok: true;
      /** Edits of the chain's file, in order. */
      edits: JsonEdit[];
      /** What was done, in one line. */
      summary: string;
      /** References that the operation could not rewrite (expressions, other files): shown as a warning. */
      remaining?: ProcessReference[];
      /** Add / rename / move: the key of the process in the new graph. */
      key?: string;
    }
  | {
      ok: false;
      reason: RefusalReason;
      message: string;
      /** For `external-references`: every reference, with file and line. */
      references?: ProcessReference[];
      /** For `rule`: what the edit would break. */
      violations?: Violation[];
      /** For `in-use` of a config declaration: what uses it. */
      uses?: ConfigUsage[];
    }
) &
  Texted;

export type Refusal = Extract<OperationResult, { ok: false }>;
export type Done = Extract<OperationResult, { ok: true }>;

export const refuse = (reason: RefusalReason, message: ModelText, extra: Partial<Refusal> = {}): Refusal =>
  Object.assign(withText({ ok: false as const, reason }, { message }), extra);

/** A successful result: its edits and its summary (in English, and as a text in `texts.summary`). */
export const done = (
  edits: JsonEdit[],
  summary: ModelText,
  extra: { remaining?: ProcessReference[]; key?: string } = {}
): Done => Object.assign(withText({ ok: true as const, edits }, { summary }), extra);

/** The same result with one more sentence at the end of its summary. */
export function addToSummary<T extends Texted & { summary: string }>(result: T, sentence: ModelText): T {
  return withText(result, {
    summary: say('common.text', { text: list([textOf(result, 'summary'), sentence], 'space') })
  });
}

export const isRefusal = (value: unknown): value is Refusal => isObject(value) && value.ok === false;

/** How edits are checked: as a Prettier-stable file (only the value matters for the checks). */
export const STABLE = { prettierStable: true, eol: '\n' as const };

export interface Loaded {
  doc: ChainDocument;
  chain: Record<string, unknown>;
  index: ChainIndex;
  /** Path in the file of a path relative to the chain. */
  at: (path: JsonPath) => JsonPath;
}

export function load(doc: ChainDocument): Loaded | Refusal {
  const parsed = parseDocument(doc.text);
  if (!parsed.ok) return refuse('invalid-document', say('kit.invalidJson'));
  const chain = valueAt(parsed.value, doc.path);
  if (!isObject(chain)) return refuse('invalid-document', say('kit.noChainThere'));
  return { doc, chain, index: indexChain(chain), at: path => [...doc.path, ...path] };
}

/** The chain after some edits (undefined when they do not apply). */
export function chainAfter(loaded: Loaded, edits: JsonEdit[]): Record<string, unknown> | undefined {
  try {
    const value = valueAt(parseDocument(applyEdits(loaded.doc.text, edits, STABLE)).value, loaded.doc.path);
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Checks the edits against the engine's rules (on the result) and builds the answer. The text is edited as a
 * Prettier-stable file: the check only needs the value.
 */
export function finish(
  loaded: Loaded,
  edits: JsonEdit[],
  summary: ModelText,
  extra: { remaining?: ProcessReference[]; key?: string } = {}
): OperationResult {
  if (edits.length === 0) return done(edits, summary, extra);
  let after: string;
  try {
    after = applyEdits(loaded.doc.text, edits, STABLE);
  } catch (error) {
    return refuse('invalid-value', say('kit.editDoesNotFit', { error: (error as Error).message }));
  }
  const chain = valueAt(parseDocument(after).value, loaded.doc.path);
  const before = new Set(chainViolations(loaded.index).map(violation => violation.signature));
  const added = chainViolations(indexChain(chain)).filter(
    violation => !before.has(violation.signature) && violation.level === 'error'
  );
  if (added.length > 0)
    return refuse(
      'rule',
      say('common.text', {
        text: list(
          added.map(violation => textOf(violation, 'message')),
          'space'
        )
      }),
      { violations: added }
    );
  return done(edits, summary, extra);
}

/** What a process (or chain) id cannot have: it must work in `@OUT(ID, name)`. */
export const ID_PATTERN = /^[^(),@\s"\\]+$/;

export function checkNewId(index: ChainIndex, id: unknown, except?: string): Refusal | null {
  if (typeof id !== 'string' || id === '') return refuse('invalid-id', say('kit.processNeedsId'));
  if (!ID_PATTERN.test(id) || id.includes('/')) return refuse('invalid-id', say('kit.badProcessId', { id }));
  if (id !== except && allIds(index).has(id)) return refuse('duplicate-id', say('kit.duplicateProcess', { id }));
  return null;
}

/** Edits that set a value at a path relative to the chain, creating what is missing in its canonical place. */
export function setEdits(loaded: Loaded, path: JsonPath, value: unknown): JsonEdit[] {
  const orderOf = keyOrderInFile(loaded.doc.path);
  const full = loaded.at(path);
  if (value === undefined) return hasPath(loaded.chain, path) ? [{ op: 'remove', path: full }] : [];
  if (hasPath(loaded.chain, path)) return diffEdits(full, valueAt(loaded.chain, path), value, orderOf);
  // Create from the deepest existing parent: one edit, with the order of that parent.
  const parsed = parseDocument(loaded.doc.text);
  const existing = existingPrefix(parsed.tree, full.slice(0, -1));
  const missing = full.slice(existing.length);
  let wrapped = value;
  for (let position = missing.length - 1; position >= 1; position--) {
    const segment = missing[position];
    wrapped = typeof segment === 'string' ? { [segment]: wrapped } : [wrapped];
  }
  const order = orderOf(existing);
  return [{ op: 'set', path: [...existing, missing[0]], value: wrapped, ...(order ? { order } : {}) }];
}

export function processAt(loaded: Loaded, key: string): ProcessEntry | Refusal {
  const entry = loaded.index.byKey.get(key);
  return entry ?? refuse('not-found', say('kit.noProcess', { key }));
}

/** Sets a string keeping its escapes as written when it can (only the changed characters differ). */
export function stringEdit(text: string, path: JsonPath, originalPath: JsonPath, value: string): JsonEdit {
  const tree = parseDocument(text).tree;
  const node = tree ? findNode(tree, originalPath) : undefined;
  if (node && node.type === 'string') {
    const raw = text.slice(node.offset, node.offset + node.length);
    const oldValue = JSON.parse(raw) as string;
    // Same prefix and suffix as the old value: splice the raw text in the middle.
    let start = 0;
    while (start < oldValue.length && start < value.length && oldValue[start] === value[start]) start++;
    let end = 0;
    while (
      end < oldValue.length - start &&
      end < value.length - start &&
      oldValue[oldValue.length - 1 - end] === value[value.length - 1 - end]
    )
      end++;
    const middle = JSON.stringify(value.slice(start, value.length - end)).slice(1, -1);
    const rawStart = rawOffset(raw, start);
    const rawEnd = rawOffset(raw, oldValue.length - end);
    if (rawStart !== -1 && rawEnd !== -1) {
      const candidate = raw.slice(0, rawStart) + middle + raw.slice(rawEnd);
      try {
        if (JSON.parse(candidate) === value) return { op: 'setText', path, text: candidate };
      } catch {
        // (falls back to a plain set)
      }
    }
  }
  return { op: 'set', path, value };
}

/** The node of a path (the last of a duplicated key, as JSON.parse). */
export function findNode(tree: JsonNode, path: JsonPath): JsonNode | undefined {
  let node: JsonNode | undefined = tree;
  for (const segment of path) {
    if (!node) return undefined;
    if (node.type === 'array' && typeof segment === 'number') node = node.children?.[segment];
    else if (node.type === 'object' && typeof segment === 'string') {
      const property: JsonNode | undefined = [...(node.children ?? [])]
        .reverse()
        .find(child => child.children?.[0]?.value === segment);
      node = property?.children?.[1];
    } else return undefined;
  }
  return node;
}

/** Offset in a raw JSON string token of the character `index` of its value (UTF-16 units, as JSON.parse gives). */
function rawOffset(raw: string, index: number): number {
  let position = 1;
  for (let count = 0; count < index; count++) {
    if (position >= raw.length - 1) return -1;
    position += raw[position] === '\\' ? (raw[position + 1] === 'u' ? 6 : 2) : 1;
  }
  return position;
}

/** Whether a path is `prefix` or inside it. */
export function isInside(path: JsonPath, prefix: JsonPath): boolean {
  return prefix.length <= path.length && prefix.every((segment, position) => segment === path[position]);
}

export function dedupe<T extends { fileId: string; path: JsonPath; text: string }>(references: T[]): T[] {
  const seen = new Set<string>();
  return references.filter(reference => {
    const id = JSON.stringify([reference.fileId, reference.path, reference.text]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** References to a process: with the project, everywhere; without it, in its chain only. */
export function allReferences(doc: ChainDocument, entry: ProcessEntry, project?: ProjectModel): ProcessReference[] {
  const model = withDocument(project, doc);
  const chain =
    model.chains.find(item => item.fileId === doc.fileId && JSON.stringify(item.path) === JSON.stringify(doc.path)) ??
    standaloneChain(model, doc);
  return findProcessReferences(model, { chain, process: entry.key });
}

/** The project with the chain's document as given (its text may be newer than the project's). */
function withDocument(project: ProjectModel | undefined, doc: ChainDocument): ProjectModel {
  if (!project) return buildProjectModel([{ id: doc.fileId, kind: 'chain', text: doc.text }]);
  const current = project.documents.get(doc.fileId);
  if (current && current.text === doc.text) return project;
  const documents = [...project.documents.values()].map(document => ({
    id: document.id,
    kind: document.kind,
    text: document.id === doc.fileId ? doc.text : document.text,
    ...(document.path ? { path: document.path } : {})
  }));
  if (!current) documents.push({ id: doc.fileId, kind: 'chain', text: doc.text });
  return buildProjectModel(documents);
}

function standaloneChain(project: ProjectModel, doc: ChainDocument): ProjectChain {
  const value = valueAt(project.documents.get(doc.fileId)?.parsed.value, doc.path);
  const object = isObject(value) ? value : null;
  return {
    id: object && typeof object.id === 'string' ? object.id : null,
    fileId: doc.fileId,
    path: doc.path,
    planIndex: -1,
    value: object,
    writable: true
  };
}
