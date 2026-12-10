/**
 * What the user does on the graph, as JSON edits of ONE file.
 *
 * Every operation takes the chain's document (`{ fileId, text, path }`: the text of its file and the path of
 * the chain in it) and returns `{ ok: true, edits }` — apply them with `applyEdits(text, edits, options)` —
 * or `{ ok: false, reason, message }` with an explained refusal. Nothing is ever thrown for a user action.
 *
 * The rules of the engine are enforced on the result: an edit that brings a new violation (a dependency into
 * a sequence step or across a for_each border, a for_each with depends_process or in a sequence, nested
 * for_each, a cycle, a duplicate id, a `from` that is not a plain process of the chain) is refused.
 */
import {
  applyEdits,
  deepEqual,
  diffEdits,
  existingPrefix,
  hasPath,
  isObject,
  locationOf,
  parseDocument,
  valueAt,
  type JsonEdit,
  type JsonPath
} from '../jsonedit.ts';
import {
  normalizeDependency,
  parseCondition,
  simpleTerms,
  type DependencyStatus,
  type DependencyTerm,
  type SimpleTerm
} from './conditions.ts';
import {
  allIds,
  chainViolations,
  indexChain,
  keyOrderInFile,
  termsOf,
  type ChainIndex,
  type ProcessEntry,
  type Violation
} from './chain.ts';
import { expressionReferences, findProcessReferences, replaceIds, type ProcessReference } from './refs.ts';
import type { ProjectChain, ProjectModel } from './project.ts';
import { buildProjectModel } from './project.ts';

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
  | 'rule';

export type OperationResult =
  | {
      ok: true;
      /** Edits of the chain's file, in order. */
      edits: JsonEdit[];
      /** What was done, in one line. */
      summary: string;
      /** Delete: references that the operation could not remove (expressions, other files). */
      remaining?: ProcessReference[];
      /** Add / rename: the key of the process in the new graph. */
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
    };

type Refusal = Extract<OperationResult, { ok: false }>;
const refuse = (reason: RefusalReason, message: string, extra: Partial<Refusal> = {}): Refusal => ({
  ok: false,
  reason,
  message,
  ...extra
});

interface Loaded {
  doc: ChainDocument;
  chain: Record<string, unknown>;
  index: ChainIndex;
  /** Path in the file of a path relative to the chain. */
  at: (path: JsonPath) => JsonPath;
}

function load(doc: ChainDocument): Loaded | Refusal {
  const parsed = parseDocument(doc.text);
  if (!parsed.ok)
    return refuse('invalid-document', 'The file is not valid JSON (or has duplicate keys): edit it as text first.');
  const chain = valueAt(parsed.value, doc.path);
  if (!isObject(chain)) return refuse('invalid-document', 'There is no chain object at that place of the file.');
  return { doc, chain, index: indexChain(chain), at: path => [...doc.path, ...path] };
}

/**
 * Checks the edits against the engine's rules (on the result) and builds the answer. The text is edited as a
 * Prettier-stable file: the check only needs the value.
 */
function finish(
  loaded: Loaded,
  edits: JsonEdit[],
  summary: string,
  extra: { remaining?: ProcessReference[]; key?: string } = {}
): OperationResult {
  if (edits.length === 0) return { ok: true, edits, summary, ...extra };
  let after: string;
  try {
    after = applyEdits(loaded.doc.text, edits, { prettierStable: true, eol: '\n' });
  } catch (error) {
    return refuse('invalid-value', `The edit does not fit the file: ${(error as Error).message}`);
  }
  const chain = valueAt(parseDocument(after).value, loaded.doc.path);
  const before = new Set(chainViolations(loaded.index).map(violation => violation.signature));
  const added = chainViolations(indexChain(chain)).filter(
    violation => !before.has(violation.signature) && violation.level === 'error'
  );
  if (added.length > 0)
    return refuse('rule', added.map(violation => violation.message).join(' '), { violations: added });
  return { ok: true, edits, summary, ...extra };
}

const ID_PATTERN = /^[^(),@\s"\\]+$/;

function checkNewId(index: ChainIndex, id: unknown, except?: string): Refusal | null {
  if (typeof id !== 'string' || id === '') return refuse('invalid-id', 'A process needs an "id".');
  if (!ID_PATTERN.test(id)) {
    return refuse(
      'invalid-id',
      `"${id}" cannot be a process id: no spaces, quotes, "(", ")", "," or "@" (it must work in @OUT(ID, name)).`
    );
  }
  if (id !== except && allIds(index).has(id)) return refuse('duplicate-id', `The chain already has a process "${id}".`);
  return null;
}

/** Edits that set a value at a path relative to the chain, creating what is missing in its canonical place. */
function setEdits(loaded: Loaded, path: JsonPath, value: unknown): JsonEdit[] {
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

function processAt(loaded: Loaded, key: string): ProcessEntry | Refusal {
  const entry = loaded.index.byKey.get(key);
  return entry ?? refuse('not-found', `There is no process "${key}" in the chain.`);
}

const isRefusal = (value: unknown): value is Refusal => isObject(value) && value.ok === false;

// ───────────────────────────── Processes ─────────────────────────────

export interface AddProcessInput {
  /** The process to add (needs an `id`). */
  process: Record<string, unknown>;
  /** Key of a for_each container: the process becomes one of its rows. */
  container?: string;
  /** Position in the list (default: at the end). */
  index?: number;
}

/** Adds a process to `processes`, or to the rows of a for_each container. */
export function addProcess(doc: ChainDocument, input: AddProcessInput): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  if (!isObject(input.process)) return refuse('invalid-value', 'A process must be an object.');
  const idProblem = checkNewId(loaded.index, input.process.id);
  if (idProblem) return idProblem;
  const id = input.process.id as string;
  if (input.container !== undefined) {
    const container = loaded.index.byKey.get(input.container);
    if (!container || container.forEach !== 'container')
      return refuse('not-found', `"${input.container}" is not a for_each container.`);
    if (input.process.for_each !== undefined) {
      return refuse('rule', 'A for_each cannot go inside the rows of another for_each: the engine ignores it.');
    }
    const listPath = [...container.path, 'for_each', 'processes'];
    const length = (valueAt(loaded.chain, listPath) as unknown[]).length;
    const at = input.index === undefined || input.index > length ? length : Math.max(0, input.index);
    return finish(
      loaded,
      [{ op: 'insert', path: loaded.at(listPath), index: at, value: input.process }],
      `Added ${id} to the rows of ${container.id}.`,
      {
        key: `${container.key}/${id}`
      }
    );
  }
  const list = loaded.chain.processes;
  if (list !== undefined && !Array.isArray(list))
    return refuse('invalid-value', '"processes" of the chain is not a list.');
  const edits: JsonEdit[] = Array.isArray(list)
    ? [
        {
          op: 'insert',
          path: loaded.at(['processes']),
          index: input.index === undefined || input.index > list.length ? list.length : Math.max(0, input.index),
          value: input.process
        }
      ]
    : setEdits(loaded, ['processes'], [input.process]);
  return finish(loaded, edits, `Added ${id}.`, { key: id });
}

/** Appends a step at the end of the chain's `sequence`. */
export function appendSequenceStep(doc: ChainDocument, process: Record<string, unknown>): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  if (!isObject(process)) return refuse('invalid-value', 'A step must be a process object.');
  const idProblem = checkNewId(loaded.index, process.id);
  if (idProblem) return idProblem;
  if (process.depends_process !== undefined) {
    return refuse(
      'rule',
      'A step of a sequence runs after the previous one: it cannot declare "depends_process". Add it to "processes" instead.'
    );
  }
  if (process.for_each !== undefined)
    return refuse('rule', 'A for_each process goes in "processes", not in "sequence".');
  const sequence = loaded.chain.sequence;
  if (sequence !== undefined && !Array.isArray(sequence))
    return refuse('invalid-value', '"sequence" of the chain is not a list.');
  const edits: JsonEdit[] = Array.isArray(sequence)
    ? [{ op: 'insert', path: loaded.at(['sequence']), index: sequence.length, value: process }]
    : setEdits(loaded, ['sequence'], [process]);
  return finish(
    loaded,
    edits,
    `Added ${String(process.id)} as step ${Array.isArray(sequence) ? sequence.length + 1 : 1} of the sequence.`,
    {
      key: process.id as string
    }
  );
}

/**
 * Deletes a process (a container with its rows) and the dependencies on it in its scope. `project` (with the
 * other files) lets it report what else references it: expressions are not rewritten (`remaining`).
 */
export function deleteProcess(doc: ChainDocument, key: string, project?: ProjectModel): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (entry.scope === null && entry.id) {
    const users = loaded.index.main.filter(
      other => other.forEach && isObject(other.value.for_each) && other.value.for_each.from === entry.id
    );
    if (users.length > 0) {
      return refuse(
        'is-for-each-source',
        `${entry.id} gives the rows of ${users.map(user => user.id).join(', ')}: change their "from" or delete them first.`
      );
    }
  }
  const edits: JsonEdit[] = [];
  const remaining: ProcessReference[] = [];
  if (entry.id) {
    for (const other of scopeOf(loaded.index, entry.scope)) {
      if (other.key === entry.key) continue;
      const terms = termsOf(other).filter(term => term.process === entry.id);
      if (terms.length === 0) continue;
      const removal = removeTermsEdits(loaded, other, terms);
      if (isRefusal(removal)) {
        remaining.push(...terms.map(term => referenceOf(doc, loaded, term.path, 'depends_process', other.key)));
      } else edits.push(...removal);
    }
  }
  const references = entry.id ? allReferences(doc, entry, project) : [];
  for (const reference of references) {
    if (reference.kind === 'depends_process' && reference.fileId === doc.fileId) continue; // (removed above)
    if (reference.fileId === doc.fileId && isInside(reference.path, loaded.at(entry.path))) continue; // (goes with it)
    remaining.push(reference);
  }
  const placement = entry.placement;
  const listPath =
    placement.kind === 'row'
      ? [...loaded.index.byKey.get(placement.container)!.path, 'for_each', 'processes']
      : [placement.kind === 'sequence' ? 'sequence' : 'processes'];
  edits.push({ op: 'removeItem', path: loaded.at(listPath), index: placement.index });
  return finish(loaded, edits, `Deleted ${entry.id || key}.`, { remaining: dedupe(remaining) });
}

/**
 * Renames a process and every reference to it, when all of them are in the chain's own file. When one is
 * outside (other chains, tests), nothing is renamed: `external-references` lists them.
 */
export function renameProcess(doc: ChainDocument, key: string, newId: string, project?: ProjectModel): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (newId === entry.id) return { ok: true, edits: [], summary: 'Nothing to rename.', key };
  const idProblem = checkNewId(loaded.index, newId, entry.id);
  if (idProblem) return idProblem;
  const references = allReferences(doc, entry, project);
  const external = references.filter(reference => reference.fileId !== doc.fileId);
  if (external.length > 0) {
    return refuse(
      'external-references',
      `${entry.id} is also named outside ${doc.fileId} (${external.map(reference => `${reference.fileId}:${reference.line}`).join(', ')}): ` +
        'renaming across files is not available yet.',
      { references }
    );
  }
  const edits: JsonEdit[] = [{ op: 'set', path: loaded.at([...entry.path, 'id']), value: newId }];
  // Dependencies, for_each.from, depends_chains of chains in this file: plain values.
  for (const reference of references) {
    if (reference.kind !== 'expression') edits.push({ op: 'set', path: reference.path, value: newId });
  }
  // Expressions: the id inside the string (or key), the rest of the text as it was.
  const all = [...expressionReferences(loaded.index)].filter(found => found.producer?.key === entry.key);
  const byPath = new Map<string, typeof all>();
  for (const found of all) {
    const id = JSON.stringify([found.inKey, found.path]);
    byPath.set(id, [...(byPath.get(id) ?? []), found]);
  }
  // Keys first from the deepest: a renamed key changes the paths inside it.
  const groups = [...byPath.values()].sort((a, b) => b[0].path.length - a[0].path.length);
  for (const group of groups) {
    const { path, inKey } = group[0];
    if (inKey) {
      const oldKey = path[path.length - 1] as string;
      edits.push({ op: 'renameKey', path: loaded.at(path), key: replaceIds(oldKey, group, newId) });
    }
  }
  for (const group of groups) {
    const { path, inKey } = group[0];
    if (inKey) continue;
    const pathNow = renamedPath(path, groups, newId);
    const old = valueAt(loaded.chain, path) as string;
    edits.push(stringEdit(doc.text, loaded.at(pathNow), loaded.at(path), replaceIds(old, group, newId)));
  }
  return finish(loaded, edits, `Renamed ${entry.id} to ${newId}.`, {
    key: entry.scope ? `${entry.scope}/${newId}` : newId
  });
}

/** A path after the keys of `groups` (expressions in keys) have been renamed. */
function renamedPath(path: JsonPath, groups: ReturnType<typeof expressionReferences>[], newId: string): JsonPath {
  const result = [...path];
  for (const group of groups) {
    const { path: keyPath, inKey } = group[0];
    if (!inKey || keyPath.length > path.length) continue;
    if (keyPath.every((segment, position) => segment === path[position])) {
      result[keyPath.length - 1] = replaceIds(keyPath[keyPath.length - 1] as string, group, newId);
    }
  }
  return result;
}

/** Sets a string keeping its escapes as written when it can (only the changed characters differ). */
function stringEdit(text: string, path: JsonPath, originalPath: JsonPath, value: string): JsonEdit {
  const tree = parseDocument(text).tree;
  const node = tree ? findNode(tree, originalPath) : undefined;
  if (node) {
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

function findNode(tree: NonNullable<ReturnType<typeof parseDocument>['tree']>, path: JsonPath) {
  let node: typeof tree | undefined = tree;
  for (const segment of path) {
    if (!node) return undefined;
    if (node.type === 'array' && typeof segment === 'number') node = node.children?.[segment];
    else if (node.type === 'object' && typeof segment === 'string') {
      const property: typeof tree | undefined = node.children?.find(child => child.children?.[0]?.value === segment);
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

function scopeOf(index: ChainIndex, scope: string | null): ProcessEntry[] {
  return scope === null ? index.main : (index.rows.get(scope) ?? []);
}

function isInside(path: JsonPath, prefix: JsonPath): boolean {
  return prefix.length <= path.length && prefix.every((segment, position) => segment === path[position]);
}

function dedupe(references: ProcessReference[]): ProcessReference[] {
  const seen = new Set<string>();
  return references.filter(reference => {
    const id = JSON.stringify([reference.fileId, reference.path, reference.text]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** References to a process: with the project, everywhere; without it, in its chain only. */
function allReferences(doc: ChainDocument, entry: ProcessEntry, project?: ProjectModel): ProcessReference[] {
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

function referenceOf(
  doc: ChainDocument,
  loaded: Loaded,
  path: JsonPath,
  kind: ProcessReference['kind'],
  from: string
): ProcessReference {
  const full = loaded.at(path);
  const location = locationOf(doc.text, full);
  return {
    kind,
    fileId: doc.fileId,
    path: full,
    inKey: false,
    line: location?.line ?? 0,
    column: location?.column ?? 0,
    text: JSON.stringify(valueAt(loaded.chain, path)),
    from
  };
}

// ───────────────────────────── Edges ─────────────────────────────

export interface EdgeInput {
  /** Node key of the process waited for. */
  source: string;
  /** Node key of the process that waits. */
  target: string;
}

/** Makes `target` wait for `source` (status `end` by default). */
export function connect(doc: ChainDocument, edge: EdgeInput, status: DependencyStatus = 'end'): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const source = processAt(loaded, edge.source);
  if (isRefusal(source)) return source;
  const target = processAt(loaded, edge.target);
  if (isRefusal(target)) return target;
  const structural = edgeRules(source, target);
  if (structural) return structural;
  if (termsOf(target).some(term => term.process === source.id && !term.ignored)) {
    return refuse(
      'edge-exists',
      `${target.id} already waits for ${source.id}: change the status of that edge instead.`
    );
  }
  const current = target.value.depends_process;
  const path = [...target.path, 'depends_process'];
  const simple = simpleTerms(current);
  let edits: JsonEdit[];
  if (simple) {
    edits = setEdits(loaded, path, normalizeDependency([...simple, { process: source.id, status }]));
  } else {
    const tree = parseCondition(current, 'depends_process');
    if (tree.kind === 'opaque')
      return refuse(
        'opaque-dependency',
        `The depends_process of ${target.id} is in a form the Studio does not rewrite: edit it as JSON.`
      );
    const term = { [`$${status}`]: source.id };
    if (tree.kind === 'and' && tree.extra.length === 0) {
      edits = [{ op: 'insert', path: loaded.at([...path, '$and']), index: tree.items.length, value: term }];
    } else {
      edits = setEdits(loaded, path, { $and: [current, term] });
    }
  }
  return finish(loaded, edits, `${target.id} now waits for ${source.id}${status === 'end' ? '' : ` (${status})`}.`);
}

/** Removes the dependency of `target` on `source` (the key when it was the last one). */
export function disconnect(doc: ChainDocument, edge: EdgeInput & { path?: JsonPath }): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const found = findTerms(loaded, edge);
  if (isRefusal(found)) return found;
  const { source, target, terms } = found;
  const removal = removeTermsEdits(loaded, target, terms);
  if (isRefusal(removal)) return removal;
  return finish(loaded, removal, `${target.id} no longer waits for ${source.id}.`);
}

/** Changes the status a dependency waits for (`end`, `fail`, `finalized`…). */
export function setEdgeStatus(
  doc: ChainDocument,
  edge: EdgeInput & { path?: JsonPath },
  status: DependencyStatus
): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const found = findTerms(loaded, edge);
  if (isRefusal(found)) return found;
  const { source, target, terms } = found;
  const current = target.value.depends_process;
  const simple = simpleTerms(current);
  let edits: JsonEdit[];
  if (simple) {
    const updated: SimpleTerm[] = simple.map(term => (term.process === source.id ? { ...term, status } : term));
    edits = setEdits(loaded, [...target.path, 'depends_process'], normalizeDependency(updated));
  } else {
    if (terms.some(term => term.ignored)) {
      return refuse(
        'ignored-term',
        'The engine does not read this part of the condition (a key after the first of its object): write it in a $and first.'
      );
    }
    edits = [];
    for (const term of terms) {
      if (term.status === status) continue;
      if (term.operatorPath) edits.push({ op: 'renameKey', path: loaded.at(term.operatorPath), key: `$${status}` });
      else edits.push({ op: 'set', path: loaded.at(term.path), value: { [`$${status}`]: term.process } });
    }
  }
  return finish(
    loaded,
    edits,
    `${target.id} now waits for ${source.id} ${status === 'end' ? 'to end well' : `(${status})`}.`
  );
}

/** Why an edge cannot exist (structure of the chain), or null. */
function edgeRules(source: ProcessEntry, target: ProcessEntry): Refusal | null {
  if (source.key === target.key) return refuse('rule', 'A process cannot wait for itself.');
  if (target.placement.kind === 'sequence') {
    return refuse(
      'rule',
      `${target.id} is step ${target.placement.step} of the sequence: it runs after the previous step and cannot have other dependencies.`
    );
  }
  if (target.forEach && target.scope === null) {
    return refuse(
      'rule',
      `${target.id} is a for_each: it waits for its "from" process and cannot declare "depends_process".`
    );
  }
  if (source.scope !== target.scope) {
    return refuse(
      'rule',
      'A dependency cannot cross the border of a for_each container: its rows run as a chain of their own (the engine answers unknown-process).'
    );
  }
  return null;
}

function findTerms(
  loaded: Loaded,
  edge: EdgeInput & { path?: JsonPath }
): { source: ProcessEntry; target: ProcessEntry; terms: DependencyTerm[] } | Refusal {
  const source = processAt(loaded, edge.source);
  if (isRefusal(source)) {
    if (edge.source === '@start')
      return refuse('structural-edge', 'A start edge only shows that the process waits for nothing.');
    return source;
  }
  const target = processAt(loaded, edge.target);
  if (isRefusal(target)) return target;
  let terms = termsOf(target).filter(term => term.process === source.id);
  if (edge.path) {
    const wanted = JSON.stringify(edge.path);
    terms = terms.filter(term => JSON.stringify(loaded.at(term.path)) === wanted);
  }
  if (terms.length === 0) {
    if (
      target.placement.kind === 'sequence' ||
      (target.forEach && isObject(target.value.for_each) && target.value.for_each.from === source.id)
    ) {
      return refuse(
        'structural-edge',
        'This edge comes from the structure (sequence order or for_each rows): it is not a dependency.'
      );
    }
    return refuse('no-edge', `${target.id} does not wait for ${source.id}.`);
  }
  if (terms.some(term => term.opaque)) {
    return refuse(
      'opaque-dependency',
      `The depends_process of ${target.id} is in a form the Studio does not rewrite: edit it as JSON.`
    );
  }
  return { source, target, terms };
}

/** Edits that remove some terms of a process's depends_process (the key when nothing is left). */
function removeTermsEdits(loaded: Loaded, target: ProcessEntry, terms: DependencyTerm[]): JsonEdit[] | Refusal {
  const current = target.value.depends_process;
  const keyPath = [...target.path, 'depends_process'];
  const simple = simpleTerms(current);
  if (simple) {
    const names = new Set(terms.map(term => term.process));
    return setEdits(loaded, keyPath, normalizeDependency(simple.filter(term => !names.has(term.process))));
  }
  if (terms.some(term => term.opaque))
    return refuse('opaque-dependency', `The depends_process of ${target.id} is in a form the Studio does not rewrite.`);
  // Complex: remove each term where it is (from the last one: paths stay valid), then what it leaves empty.
  let value: unknown = structuredClone(current);
  const relative = (path: JsonPath): JsonPath => path.slice(keyPath.length);
  const sorted = [...terms].sort((a, b) => comparePaths(b.path, a.path));
  for (const term of sorted) {
    const path = relative(term.path);
    const own = path.length === 0 ? value : valueAt(value, path);
    if (
      term.operatorPath &&
      term.operatorPath.length === term.path.length + 1 &&
      isObject(own) &&
      Object.keys(own).length > 1
    ) {
      return refuse(
        'ignored-key-first',
        'Removing it would make the engine read the next key of that object, which it ignores today: edit the condition instead.'
      );
    }
    if (path.length === 0) {
      value = undefined;
      continue;
    }
    const parentPath = path.slice(0, -1);
    const parent = parentPath.length === 0 ? value : valueAt(value, parentPath);
    const last = path[path.length - 1];
    if (Array.isArray(parent) && typeof last === 'number') parent.splice(last, 1);
    else if (isObject(parent) && typeof last === 'string') {
      if (Object.keys(parent)[0] === last && Object.keys(parent).length > 1) {
        return refuse(
          'ignored-key-first',
          'Removing it would make the engine read the next key of that object, which it ignores today: edit the condition instead.'
        );
      }
      delete parent[last];
    }
  }
  value = pruneEmpty(value);
  return setEdits(loaded, keyPath, value);
}

function comparePaths(a: JsonPath, b: JsonPath): number {
  for (let position = 0; position < Math.min(a.length, b.length); position++) {
    if (a[position] === b[position]) continue;
    if (typeof a[position] === 'number' && typeof b[position] === 'number')
      return (a[position] as number) - (b[position] as number);
    return String(a[position]).localeCompare(String(b[position]));
  }
  return a.length - b.length;
}

/** `$and`/`$or` left empty go away (an empty `$or` would never run); a dependency left empty is removed. */
function pruneEmpty(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(pruneEmpty).filter(item => item !== undefined);
    return items;
  }
  if (isObject(value)) {
    const entries = Object.entries(value);
    const [first] = entries;
    if (first && (first[0] === '$and' || first[0] === '$or') && Array.isArray(first[1])) {
      const items = (first[1] as unknown[]).map(pruneEmpty).filter(item => item !== undefined);
      if (items.length === 0) return entries.length > 1 ? Object.fromEntries(entries.slice(1)) : undefined;
      return Object.fromEntries([[first[0], items], ...entries.slice(1)]);
    }
    return value;
  }
  return value;
}

// ───────────────────────────── Fields ─────────────────────────────

/**
 * Sets (or removes, with `undefined`) any field by its path relative to the chain: what the forms and the JSON
 * panel use. Unchanged parts of the value are not touched; new keys go in their canonical place. The process
 * and chain `id` are changed with `renameProcess`.
 */
export function setField(doc: ChainDocument, path: JsonPath, value: unknown): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  // (a path that is the id, or contains it, must leave it as it is)
  const keepsId = (idPath: JsonPath, id: unknown): boolean =>
    !isInside(idPath, path) || deepEqual(valueAt(value, idPath.slice(path.length)), id);
  for (const entry of loaded.index.byKey.values()) {
    if (hasPath(loaded.chain, [...entry.path, 'id']) && !keepsId([...entry.path, 'id'], entry.value.id)) {
      return refuse(
        'protected-field',
        `The id of ${entry.id || 'a process'} is changed with Rename (it updates its references); a process is deleted with Delete.`
      );
    }
  }
  if (!keepsId(['id'], loaded.chain.id))
    return refuse('protected-field', 'The chain id is not changed here: other chains and tests refer to it.');
  const edits = setEdits(loaded, path, value);
  return finish(loaded, edits, value === undefined ? 'Removed.' : 'Changed.');
}

/** Sets or removes (`undefined`) a top-level field of the chain (`name`, `queue`, `triggers`, `custom_values`…). */
export function setChainField(doc: ChainDocument, key: string, value: unknown): OperationResult {
  if (key === 'id')
    return refuse('protected-field', 'The chain id is not changed here: other chains and tests refer to it.');
  if (key === 'processes' || key === 'sequence')
    return refuse('protected-field', `"${key}" is edited on the canvas, process by process.`);
  return setField(doc, [key], value);
}

export interface ForEachChange {
  from?: string | null;
  item_key?: string | null;
  alias?: Record<string, unknown> | null;
  max_parallel?: number | null;
  on_error?: 'abort' | 'continue' | 'ignore' | null;
}

/** Changes the header of a for_each (`null` removes a key; `processes` is not touched). */
export function editForEach(doc: ChainDocument, key: string, change: ForEachChange): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (!entry.forEach || !isObject(entry.value.for_each)) return refuse('not-found', `${entry.id} is not a for_each.`);
  if (
    change.max_parallel !== undefined &&
    change.max_parallel !== null &&
    !(Number.isInteger(change.max_parallel) && change.max_parallel >= 1)
  ) {
    return refuse('invalid-value', '"max_parallel" must be a whole number, 1 or more.');
  }
  if (
    change.on_error !== undefined &&
    change.on_error !== null &&
    !['abort', 'continue', 'ignore'].includes(change.on_error)
  ) {
    return refuse('invalid-value', '"on_error" must be abort, continue or ignore.');
  }
  if (change.from === null) return refuse('invalid-value', 'A for_each needs "from".');
  const updated: Record<string, unknown> = { ...entry.value.for_each };
  for (const [name, value] of Object.entries(change)) {
    if (value === undefined) continue;
    if (value === null) delete updated[name];
    else updated[name] = value;
  }
  const edits = setEdits(loaded, [...entry.path, 'for_each'], updated);
  return finish(loaded, edits, `Changed the for_each of ${entry.id}.`);
}
