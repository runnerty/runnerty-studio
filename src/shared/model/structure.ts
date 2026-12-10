/**
 * Structural edits of a chain: for_each containers and the `sequence`. Each is an edit of ONE file and returns an
 * `OperationResult`, like the operations of operations.ts; every rule of the engine is enforced with a refusal
 * that says why.
 *
 * The engine's rules these keep (plan.md, plan-syntax.ts):
 *  - a for_each goes in `processes` (not `sequence`), has no `depends_process` (it waits for `from`), is not
 *    nested, and its `from` is a plain process of the main chain;
 *  - the rows of a container run as a chain of their own: a dependency cannot cross the border (unknown-process);
 *    `@OUT` in a row reads its own rows first, then the main chain, and nothing outside reads the outputs of a
 *    row (they are private to each row) nor of a for_each process;
 *  - what depends on a for_each waits for its `from` and all its rows;
 *  - each step of a `sequence` runs after the previous one ended well and cannot declare `depends_process`.
 *
 * `@ITEM(…)` texts of a process that leaves the rows would read nothing: they are listed in `remaining`.
 */
import { isObject, locationOf, valueAt, type JsonEdit, type JsonPath } from '../jsonedit.ts';
import { indexChain, resolveInScope, termsOf, type ChainIndex, type ProcessEntry } from './chain.ts';
import { normalizeDependency, simpleTerms, type DependencyStatus, type SimpleTerm } from './conditions.ts';
import type { ForEachChange } from './operations.ts';
import {
  allReferences,
  chainAfter,
  checkNewId,
  finish,
  isRefusal,
  load,
  processAt,
  refuse,
  setEdits,
  type ChainDocument,
  type Loaded,
  type OperationResult,
  type Refusal
} from './kit.ts';
import type { ProjectModel } from './project.ts';
import { expressionReferences, type ProcessReference } from './refs.ts';

// ───────────────────────────── Helpers ─────────────────────────────

const ITEM_EXPRESSION = /@ITEMQ?\(\s*[^()@\s]+\s*\)/;

/** Places of a process that read `@ITEM(…)` (values and keys), as references of its file. */
function itemReads(loaded: Loaded, entry: ProcessEntry): ProcessReference[] {
  const found: ProcessReference[] = [];
  const walk = (value: unknown, path: JsonPath): void => {
    if (typeof value === 'string') {
      if (ITEM_EXPRESSION.test(value)) found.push(reference(loaded, path, value, entry.key));
    } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...path, index]));
    else if (isObject(value)) {
      for (const [key, inner] of Object.entries(value)) {
        if (ITEM_EXPRESSION.test(key))
          found.push({ ...reference(loaded, [...path, key], key, entry.key), inKey: true });
        walk(inner, [...path, key]);
      }
    }
  };
  walk(entry.value, entry.path);
  return found;
}

function reference(loaded: Loaded, path: JsonPath, text: string, from: string): ProcessReference {
  const full = loaded.at(path);
  const location = locationOf(loaded.doc.text, full);
  return {
    kind: 'expression',
    fileId: loaded.doc.fileId,
    path: full,
    inKey: false,
    line: location?.line ?? 0,
    column: location?.column ?? 0,
    text,
    ...(typeof loaded.chain.id === 'string' ? { chain: loaded.chain.id } : {}),
    from
  };
}

/**
 * Whether an expression reads a producer it can see: a row reads its rows, then the main chain; nothing reads a
 * for_each process (its outputs are per row) except a for_each with its own exec in its own texts.
 */
function visibleReads(index: ChainIndex): Map<string, string> {
  const reads = new Map<string, string>();
  for (const found of expressionReferences(index)) {
    const producer = found.producer;
    if (!producer) continue;
    if (producer !== found.owner && producer.scope === null && producer.forEach) continue;
    const owner = found.owner ? found.owner.id : '(the chain)';
    reads.set(`${owner}|${found.text}|${producer.id}`, `${owner} reads ${found.text}`);
  }
  return reads;
}

/** Refuses when some `@OUT/@FILE` that could be read before could not after the edits. */
function checkReads(loaded: Loaded, edits: JsonEdit[], why: string): Refusal | null {
  const after = chainAfter(loaded, edits);
  if (!after) return null;
  const before = visibleReads(loaded.index);
  const now = visibleReads(indexChain(after));
  const lost = [...before.entries()].filter(([key]) => !now.has(key)).map(([, text]) => text);
  if (lost.length === 0) return null;
  return refuse('rule', `${lost.join('; ')}: ${why}`);
}

/** Main processes whose `for_each.from` is this process. */
function forEachUsers(index: ChainIndex, entry: ProcessEntry): ProcessEntry[] {
  if (entry.scope !== null || !entry.id) return [];
  return index.main.filter(
    other => other.forEach && isObject(other.value.for_each) && other.value.for_each.from === entry.id
  );
}

/**
 * The processes of the main chain that `id` waits to have ENDED WELL, transitively (its `$end` dependencies and
 * the previous steps of a sequence): a row of a for_each whose `from` is `id` starts after all of them.
 */
function endAncestors(index: ChainIndex, id: string): Set<string> {
  const found = new Set<string>();
  const visit = (current: string): void => {
    const entry = resolveInScope(index, null, current);
    if (!entry) return;
    const waits: string[] = termsOf(entry)
      .filter(term => !term.ignored && term.status === 'end' && simpleTerms(entry.value.depends_process) !== null)
      .map(term => term.process);
    if (entry.placement.kind === 'sequence' && entry.placement.index > 0) {
      const previous = index.main.find(
        other =>
          other.placement.kind === 'sequence' &&
          other.placement.index === (entry.placement as { index: number }).index - 1
      );
      if (previous) waits.push(previous.id);
    }
    for (const next of waits) {
      if (found.has(next)) continue;
      found.add(next);
      visit(next);
    }
  };
  visit(id);
  return found;
}

/**
 * The dependencies a process keeps when it becomes a row of a container fed by `from`: on processes that move
 * with it (kept), on `from` or on what `from` waits to end well (dropped: the rows start after them anyway).
 * Anything else would cross the border: refused.
 */
function rowDependency(
  index: ChainIndex,
  entry: ProcessEntry,
  moving: Set<string>,
  from: string
): { value: unknown; dropped: string[] } | Refusal {
  const current = entry.value.depends_process;
  if (current === undefined) return { value: undefined, dropped: [] };
  const ancestors = endAncestors(index, from);
  const terms = termsOf(entry).filter(term => !term.ignored);
  const outside = terms.filter(term => !moving.has(term.process));
  const blocked = outside.filter(
    term => !(term.process === from || (term.status === 'end' && ancestors.has(term.process)))
  );
  if (blocked.length > 0) {
    const names = [...new Set(blocked.map(term => term.process))].join(', ');
    return refuse(
      'rule',
      `${entry.id} waits for ${names}, which stays outside: the rows of a for_each cannot depend on a process ` +
        `outside them (the engine answers unknown-process). Move ${names} in too, or remove that dependency first.`
    );
  }
  if (outside.length === 0) return { value: current, dropped: [] };
  const simple = simpleTerms(current);
  if (!simple) {
    return refuse(
      'opaque-dependency',
      `The depends_process of ${entry.id} is a condition that names ${outside.map(term => term.process).join(', ')}: edit it first.`
    );
  }
  const kept = simple.filter(term => moving.has(term.process));
  return { value: normalizeDependency(kept), dropped: [...new Set(outside.map(term => term.process))] };
}

/**
 * Edits of the processes of a scope that wait for some of `ids`, so they wait for `target` instead (a container:
 * its `from` and all its rows) or for several (`targets`). Only `end` and `finalized` have the same meaning there;
 * other statuses and complex conditions are refused.
 */
function repointEdits(
  loaded: Loaded,
  scope: string | null,
  ids: Set<string>,
  targets: string[],
  skip: Set<string>,
  why: string
): { edits: JsonEdit[]; changed: string[] } | Refusal {
  const edits: JsonEdit[] = [];
  const changed: string[] = [];
  const entries = scope === null ? loaded.index.main : (loaded.index.rows.get(scope) ?? []);
  for (const other of entries) {
    if (skip.has(other.key)) continue;
    const terms = termsOf(other).filter(term => ids.has(term.process) && !term.ignored);
    if (terms.length === 0) continue;
    const simple = simpleTerms(other.value.depends_process);
    if (!simple) {
      return refuse(
        'opaque-dependency',
        `The depends_process of ${other.id} is a condition that names ${terms[0].process}: edit it first (${why}).`
      );
    }
    const odd = simple.filter(term => ids.has(term.process) && term.status !== 'end' && term.status !== 'finalized');
    if (odd.length > 0) {
      return refuse(
        'rule',
        `${other.id} waits for ${odd[0].process} to be ${odd[0].status}: that has no equivalent once ${why}. Change that edge first.`
      );
    }
    const next: SimpleTerm[] = [];
    const push = (term: SimpleTerm): void => {
      if (!next.some(item => item.process === term.process)) next.push(term);
    };
    for (const term of simple) {
      if (!ids.has(term.process)) push(term);
      else for (const target of targets) push({ process: target, status: term.status as DependencyStatus });
    }
    edits.push(...setEdits(loaded, [...other.path, 'depends_process'], normalizeDependency(next)));
    changed.push(other.id);
  }
  return { edits, changed };
}

function forEachHeader(from: string, options: Omit<ForEachChange, 'from'>): Record<string, unknown> | Refusal {
  const header: Record<string, unknown> = { from };
  if (options.item_key) header.item_key = options.item_key;
  if (options.alias) header.alias = options.alias;
  if (options.max_parallel !== undefined && options.max_parallel !== null) {
    if (!(Number.isInteger(options.max_parallel) && options.max_parallel >= 1))
      return refuse('invalid-value', '"max_parallel" must be a whole number, 1 or more.');
    header.max_parallel = options.max_parallel;
  }
  if (options.on_error !== undefined && options.on_error !== null) {
    if (!['abort', 'continue', 'ignore'].includes(options.on_error))
      return refuse('invalid-value', '"on_error" must be abort, continue or ignore.');
    header.on_error = options.on_error;
  }
  return header;
}

/** The plain process of the main chain that can give rows (`from`), or a refusal. */
function sourceOf(loaded: Loaded, from: unknown, except: Set<string>): ProcessEntry | Refusal {
  if (typeof from !== 'string' || from === '')
    return refuse('invalid-value', 'A for_each needs "from": the process whose output is the list of rows.');
  const source = resolveInScope(loaded.index, null, from);
  if (!source) return refuse('not-found', `There is no process "${from}" in the main chain to give the rows.`);
  if (source.forEach)
    return refuse('rule', `"${from}" is a for_each: its rows are not a result another for_each can read.`);
  if (except.has(source.id))
    return refuse('rule', `"${from}" cannot give its own rows: choose a process that runs before.`);
  return source;
}

const NOTICE_WHY = 'the outputs of rows are private to each row, and a for_each process has no outputs of its own';

// ───────────────────────────── for_each ─────────────────────────────

export interface ForEachOptions extends Omit<ForEachChange, 'from'> {
  /** The process whose output is the list of rows. */
  from: string;
}

/**
 * Turns a plain process into a per-row process: `for_each` on it, with its own `exec` run once per row of
 * `from`. Its `depends_process` is removed (a for_each waits for its `from`): what it waited for besides `from`
 * is said in the summary.
 *
 * Refuses (`rule`): a row process (nested for_each), a step of a sequence, a process another for_each reads its
 * rows from (`is-for-each-source`), a `from` that is a for_each or itself, outputs of it read by other
 * processes (they would be per row). `invalid-value`: no `exec`, already a for_each, a bad header value.
 */
export function makeForEach(doc: ChainDocument, key: string, options: ForEachOptions): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (entry.scope !== null)
    return refuse(
      'rule',
      'A row process cannot be a for_each: the engine ignores a for_each inside the rows of another.'
    );
  if (entry.placement.kind === 'sequence')
    return refuse(
      'rule',
      `${entry.id} is a step of the sequence: a for_each goes in "processes". Move it out of the sequence first.`
    );
  if (entry.forEach) return refuse('invalid-value', `${entry.id} is already a for_each.`);
  if (entry.value.exec === undefined)
    return refuse('invalid-value', `${entry.id} has no "exec": that is what runs for each row.`);
  const users = forEachUsers(loaded.index, entry);
  if (users.length > 0)
    return refuse(
      'is-for-each-source',
      `${entry.id} gives the rows of ${users.map(user => user.id).join(', ')}: a for_each cannot give rows.`
    );
  const source = sourceOf(loaded, options.from, new Set([entry.id]));
  if (isRefusal(source)) return source;
  const { from: _from, ...rest } = options;
  const header = forEachHeader(source.id, rest);
  if (isRefusal(header)) return header;
  const dropped = [
    ...new Set(
      termsOf(entry)
        .filter(term => !term.ignored && term.process !== source.id)
        .map(term => term.process)
    )
  ];
  const edits: JsonEdit[] = [
    ...setEdits(loaded, [...entry.path, 'depends_process'], undefined),
    ...setEdits(loaded, [...entry.path, 'for_each'], header)
  ];
  const lost = checkReads(loaded, edits, NOTICE_WHY);
  if (lost) return lost;
  return finish(
    loaded,
    edits,
    `${entry.id} now runs once per row of ${source.id}.` +
      (dropped.length ? ` It no longer waits for ${dropped.join(', ')}: a for_each waits for its "from" only.` : ''),
    { key: entry.key }
  );
}

export interface WrapOptions extends ForEachOptions {
  /** Id of the new container. */
  id: string;
}

/**
 * A new for_each container holding some processes of the main chain (in their order), fed by `from`. Their
 * dependencies among themselves are kept; on `from` (or on what `from` waits to end well) they are dropped, as
 * the rows start after it anyway. What waits for one of them waits for the container instead (`end` and
 * `finalized` only: the container ends when all its rows did).
 *
 * Refuses (`rule`): a dependency on a process that stays outside (rows cannot depend across the border), a step
 * or a for_each among them, `from` among them, outputs of them read from outside (rows' outputs are private),
 * a dependent that waits for `fail`/`running`… on one of them. `is-for-each-source`: one of them gives the rows
 * of a for_each. `duplicate-id` / `invalid-id` for the container's id.
 */
export function wrapInForEach(doc: ChainDocument, keys: string[], options: WrapOptions): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  if (keys.length === 0) return refuse('invalid-value', 'Choose the processes to put in the for_each.');
  const entries: ProcessEntry[] = [];
  for (const key of keys) {
    const entry = processAt(loaded, key);
    if (isRefusal(entry)) return entry;
    if (entry.scope !== null)
      return refuse('rule', `${entry.id} is already a row of ${entry.scope}: a for_each cannot be nested.`);
    if (entry.placement.kind === 'sequence')
      return refuse(
        'rule',
        `${entry.id} is a step of the sequence: only processes of "processes" can become rows. Move it out first.`
      );
    if (entry.forEach) return refuse('rule', `${entry.id} is a for_each: a for_each cannot be nested.`);
    const users = forEachUsers(loaded.index, entry);
    if (users.length > 0)
      return refuse(
        'is-for-each-source',
        `${entry.id} gives the rows of ${users.map(user => user.id).join(', ')}: it must stay in the main chain.`
      );
    if (!entries.includes(entry)) entries.push(entry);
  }
  const idProblem = checkNewId(loaded.index, options.id);
  if (idProblem) return idProblem;
  const moving = new Set(entries.map(entry => entry.id));
  const source = sourceOf(loaded, options.from, moving);
  if (isRefusal(source)) return source;
  const { from: _from, id: containerId, ...rest } = options;
  const header = forEachHeader(source.id, rest);
  if (isRefusal(header)) return header;

  const rows: Record<string, unknown>[] = [];
  const dropped = new Set<string>();
  const ordered = [...entries].sort(
    (a, b) => (a.placement as { index: number }).index - (b.placement as { index: number }).index
  );
  for (const entry of ordered) {
    const dependency = rowDependency(loaded.index, entry, moving, source.id);
    if (isRefusal(dependency)) return dependency;
    dependency.dropped.forEach(name => dropped.add(name));
    const value: Record<string, unknown> = { ...entry.value };
    if (dependency.value === undefined) delete value.depends_process;
    else value.depends_process = dependency.value;
    rows.push(value);
  }
  const repoint = repointEdits(
    loaded,
    null,
    moving,
    [containerId],
    new Set(entries.map(entry => entry.key)),
    `it is a row of ${containerId}`
  );
  if (isRefusal(repoint)) return repoint;
  const container = { id: containerId, for_each: { ...header, processes: rows } };
  const first = (ordered[0].placement as { index: number }).index;
  const edits: JsonEdit[] = [...repoint.edits];
  for (const entry of [...ordered].reverse())
    edits.push({
      op: 'removeItem',
      path: loaded.at(['processes']),
      index: (entry.placement as { index: number }).index
    });
  edits.push({ op: 'insert', path: loaded.at(['processes']), index: first, value: container });
  const lost = checkReads(loaded, edits, NOTICE_WHY);
  if (lost) return lost;
  return finish(
    loaded,
    edits,
    `Wrapped ${ordered.map(entry => entry.id).join(', ')} in the for_each ${containerId} (each row of ${source.id}).` +
      (dropped.size ? ` They no longer wait for ${[...dropped].join(', ')}: the rows start after ${source.id}.` : '') +
      (repoint.changed.length
        ? ` ${repoint.changed.join(', ')} now wait${repoint.changed.length > 1 ? '' : 's'} for ${containerId} (all its rows).`
        : ''),
    { key: containerId }
  );
}

/**
 * Puts the rows of a container back in the main chain, where the container was: the first rows (that waited
 * for nothing) now wait for `from`; the others keep their dependencies. What waited for the container waits for
 * its last rows (the ones no other row waits for), with the same status. Its header (`item_key`, `alias`,
 * `max_parallel`, `on_error`) and its other keys go away (the summary names them).
 *
 * `@ITEM(…)` of the rows would read nothing in the main chain: listed in `remaining`; with the project, so are
 * the tests that name the container's rows (`expect.rows`, `CHAIN/CONTAINER`).
 *
 * Refuses: `duplicate-id` (a row has the id of a main process), `rule` / `opaque-dependency` (a dependent that
 * waits for it with another status or in a condition).
 */
export function unwrapForEach(doc: ChainDocument, key: string, project?: ProjectModel): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (entry.forEach !== 'container') return refuse('invalid-value', `${entry.id} is not a for_each with processes.`);
  const rows = loaded.index.rows.get(entry.key) ?? [];
  const from = (entry.value.for_each as Record<string, unknown>).from;
  if (typeof from !== 'string') return refuse('invalid-value', `${entry.id} has no "from".`);
  const mainIds = new Set(loaded.index.main.filter(other => other.key !== entry.key).map(other => other.id));
  const clash = rows.find(row => mainIds.has(row.id));
  if (clash)
    return refuse(
      'duplicate-id',
      `The row process ${clash.id} has the id of a process of the chain: rename one of them first.`
    );

  const waited = new Set(
    rows.flatMap(row =>
      termsOf(row)
        .filter(term => !term.ignored)
        .map(term => term.process)
    )
  );
  const leaves = rows.filter(row => !waited.has(row.id)).map(row => row.id);
  const repoint = repointEdits(
    loaded,
    null,
    new Set([entry.id]),
    leaves,
    new Set([entry.key]),
    `the rows of ${entry.id} are processes of the chain`
  );
  if (isRefusal(repoint)) return repoint;
  const values = rows.map(row => {
    const value: Record<string, unknown> = { ...row.value };
    if (termsOf(row).filter(term => !term.ignored).length === 0) value.depends_process = [from];
    return value;
  });
  const index = (entry.placement as { index: number }).index;
  const edits: JsonEdit[] = [...repoint.edits, { op: 'removeItem', path: loaded.at(['processes']), index }];
  values.forEach((value, position) =>
    edits.push({ op: 'insert', path: loaded.at(['processes']), index: index + position, value })
  );
  const remaining = rows.flatMap(row => itemReads(loaded, row));
  if (project) {
    remaining.push(...allReferences(doc, entry, project).filter(item => item.kind.startsWith('test-')));
    for (const row of rows)
      remaining.push(...allReferences(doc, row, project).filter(item => item.kind === 'test-row-process'));
  }
  const header = Object.keys(entry.value.for_each as object).filter(name => name !== 'from' && name !== 'processes');
  const others = Object.keys(entry.value).filter(name => name !== 'id' && name !== 'for_each');
  const gone = [...header.map(name => `for_each.${name}`), ...others];
  return finish(
    loaded,
    edits,
    `Unwrapped ${entry.id}: ${rows.map(row => row.id).join(', ')} are processes of the chain again, after ${from}.` +
      (repoint.changed.length
        ? ` ${repoint.changed.join(', ')} now wait${repoint.changed.length > 1 ? '' : 's'} for ${leaves.join(', ')}.`
        : '') +
      (gone.length ? ` Removed with it: ${gone.join(', ')}.` : ''),
    { remaining, key: rows[0]?.id }
  );
}

/**
 * Moves a process of the main chain into the rows of a container (at their end), with the border rules of
 * `wrapInForEach`. Refuses also `duplicate-id` (a row has its id) and a process that is the container's `from`.
 */
export function moveIntoForEach(doc: ChainDocument, key: string, containerKey: string): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  const container = processAt(loaded, containerKey);
  if (isRefusal(container)) return container;
  if (container.forEach !== 'container')
    return refuse('invalid-value', `${container.id} is not a for_each with processes.`);
  if (entry.scope !== null) return refuse('rule', `${entry.id} is a row of ${entry.scope}: move it out first.`);
  if (entry.placement.kind === 'sequence')
    return refuse(
      'rule',
      `${entry.id} is a step of the sequence: only processes of "processes" can become rows. Move it out first.`
    );
  if (entry.forEach) return refuse('rule', `${entry.id} is a for_each: a for_each cannot be nested.`);
  const users = forEachUsers(loaded.index, entry);
  if (users.length > 0)
    return refuse(
      'is-for-each-source',
      `${entry.id} gives the rows of ${users.map(user => user.id).join(', ')}: it must stay in the main chain.`
    );
  const rowList = loaded.index.rows.get(container.key) ?? [];
  if (rowList.some(row => row.id === entry.id))
    return refuse('duplicate-id', `The rows of ${container.id} already have a process ${entry.id}.`);
  const from = String((container.value.for_each as Record<string, unknown>).from);
  const dependency = rowDependency(loaded.index, entry, new Set([entry.id]), from);
  if (isRefusal(dependency)) return dependency;
  const repoint = repointEdits(
    loaded,
    null,
    new Set([entry.id]),
    [container.id],
    new Set([entry.key, container.key]),
    `it is a row of ${container.id}`
  );
  if (isRefusal(repoint)) return repoint;
  const value: Record<string, unknown> = { ...entry.value };
  if (dependency.value === undefined) delete value.depends_process;
  else value.depends_process = dependency.value;
  const edits: JsonEdit[] = [
    ...repoint.edits,
    { op: 'insert', path: loaded.at([...container.path, 'for_each', 'processes']), index: rowList.length, value },
    { op: 'removeItem', path: loaded.at(['processes']), index: (entry.placement as { index: number }).index }
  ];
  const lost = checkReads(loaded, edits, NOTICE_WHY);
  if (lost) return lost;
  return finish(
    loaded,
    edits,
    `${entry.id} now runs once per row of ${container.id}.` +
      (dependency.dropped.length
        ? ` It no longer waits for ${dependency.dropped.join(', ')}: the rows start after ${from}.`
        : '') +
      (repoint.changed.length
        ? ` ${repoint.changed.join(', ')} now wait${repoint.changed.length > 1 ? '' : 's'} for ${container.id} (all its rows).`
        : ''),
    { key: `${container.key}/${entry.id}` }
  );
}

/**
 * Moves a row process out of its container, right after it in `processes`: it runs once, after `from` (its
 * new `depends_process`). Its `@ITEM(…)` would read nothing: listed in `remaining` (with the project, also the
 * tests that expect it in the rows).
 *
 * Refuses (`rule`): it waits for other rows, or other rows wait for it (a dependency cannot cross the border);
 * it is the last row (unwrap the container instead). `duplicate-id`: the main chain has its id.
 */
export function moveOutOfForEach(doc: ChainDocument, rowKey: string, project?: ProjectModel): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, rowKey);
  if (isRefusal(entry)) return entry;
  if (entry.scope === null) return refuse('invalid-value', `${entry.id} is not a row of a for_each.`);
  const container = loaded.index.byKey.get(entry.scope)!;
  const rows = loaded.index.rows.get(container.key) ?? [];
  if (rows.length === 1)
    return refuse(
      'rule',
      `${entry.id} is the only row of ${container.id}: the container would be empty. Unwrap it instead.`
    );
  if (loaded.index.main.some(other => other.id === entry.id))
    return refuse('duplicate-id', `The chain already has a process ${entry.id}: rename one of them first.`);
  const waits = termsOf(entry)
    .filter(term => !term.ignored)
    .map(term => term.process);
  if (waits.length > 0)
    return refuse(
      'rule',
      `${entry.id} waits for ${[...new Set(waits)].join(', ')}, which stay in the rows: a dependency cannot cross the border of a for_each.`
    );
  const waiting = rows.filter(
    row => row.key !== entry.key && termsOf(row).some(term => term.process === entry.id && !term.ignored)
  );
  if (waiting.length > 0)
    return refuse(
      'rule',
      `${waiting.map(row => row.id).join(', ')} wait${waiting.length > 1 ? '' : 's'} for ${entry.id} in the rows: a dependency cannot cross the border of a for_each.`
    );
  const from = String((container.value.for_each as Record<string, unknown>).from);
  const value: Record<string, unknown> = {};
  // (depends_process in its canonical place: after id and name)
  for (const [name, inner] of Object.entries(entry.value)) {
    if (name === 'depends_process') continue;
    value[name] = inner;
    if (name === 'name' || (name === 'id' && entry.value.name === undefined)) value.depends_process = [from];
  }
  if (value.depends_process === undefined) value.depends_process = [from];
  const edits: JsonEdit[] = [
    {
      op: 'insert',
      path: loaded.at(['processes']),
      index: (container.placement as { index: number }).index + 1,
      value
    },
    {
      op: 'removeItem',
      path: loaded.at([...container.path, 'for_each', 'processes']),
      index: (entry.placement as { index: number }).index
    }
  ];
  const remaining = itemReads(loaded, entry);
  if (project) remaining.push(...allReferences(doc, entry, project).filter(item => item.kind === 'test-row-process'));
  return finish(loaded, edits, `${entry.id} now runs once, after ${from}, outside the rows of ${container.id}.`, {
    remaining,
    key: entry.id
  });
}

// ───────────────────────────── sequence ─────────────────────────────

function stepOf(
  loaded: Loaded,
  key: string
): (ProcessEntry & { placement: { kind: 'sequence'; index: number; step: number } }) | Refusal {
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (entry.placement.kind !== 'sequence') return refuse('invalid-value', `${entry.id} is not a step of the sequence.`);
  return entry as ProcessEntry & { placement: { kind: 'sequence'; index: number; step: number } };
}

/** Moves a step to another position of the sequence (0-based): the steps run in their new order. */
export function moveSequenceStep(doc: ChainDocument, key: string, toIndex: number): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = stepOf(loaded, key);
  if (isRefusal(entry)) return entry;
  const length = (loaded.chain.sequence as unknown[]).length;
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= length)
    return refuse('invalid-value', `The sequence has ${length} steps: a position from 0 to ${length - 1}.`);
  const edits: JsonEdit[] = [{ op: 'move', path: loaded.at(['sequence']), from: entry.placement.index, to: toIndex }];
  return finish(
    loaded,
    toIndex === entry.placement.index ? [] : edits,
    `${entry.id} is now step ${toIndex + 1} of the sequence.`,
    {
      key: entry.key
    }
  );
}

/** Inserts a new step at a position of the sequence (0-based; past the end appends; the sequence is created when missing). */
export function insertSequenceStep(
  doc: ChainDocument,
  process: Record<string, unknown>,
  index: number
): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  if (!isObject(process)) return refuse('invalid-value', 'A step must be a process object.');
  const idProblem = checkNewId(loaded.index, process.id);
  if (idProblem) return idProblem;
  if (process.depends_process !== undefined)
    return refuse(
      'rule',
      'A step of a sequence runs after the previous one: it cannot declare "depends_process". Add it to "processes" instead.'
    );
  if (process.for_each !== undefined)
    return refuse('rule', 'A for_each process goes in "processes", not in "sequence".');
  const sequence = loaded.chain.sequence;
  if (sequence !== undefined && !Array.isArray(sequence))
    return refuse('invalid-value', '"sequence" of the chain is not a list.');
  const at = Array.isArray(sequence) ? Math.max(0, Math.min(index, sequence.length)) : 0;
  const edits: JsonEdit[] = Array.isArray(sequence)
    ? [{ op: 'insert', path: loaded.at(['sequence']), index: at, value: process }]
    : setEdits(loaded, ['sequence'], [process]);
  return finish(loaded, edits, `Added ${String(process.id)} as step ${at + 1} of the sequence.`, {
    key: String(process.id)
  });
}

/**
 * Makes a process of `processes` a step of the sequence, at a position (0-based; created when missing). It then
 * runs after the previous step, and the next step after it. Refuses (`rule`) a process with `depends_process`
 * (a step waits for the previous step only: remove its dependencies first), a for_each or a row.
 */
export function moveToSequence(doc: ChainDocument, key: string, index: number): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (entry.placement.kind !== 'processes')
    return refuse(
      'invalid-value',
      `${entry.id} is not a process of "processes"${entry.scope ? ` (it is a row of ${entry.scope})` : ''}.`
    );
  if (entry.forEach) return refuse('rule', 'A for_each process goes in "processes", not in "sequence".');
  if (entry.value.depends_process !== undefined)
    return refuse(
      'rule',
      `${entry.id} has "depends_process": a step waits for the previous step only. Remove its dependencies first.`
    );
  const sequence = loaded.chain.sequence;
  if (sequence !== undefined && !Array.isArray(sequence))
    return refuse('invalid-value', '"sequence" of the chain is not a list.');
  const at = Array.isArray(sequence) ? Math.max(0, Math.min(index, sequence.length)) : 0;
  const processes = loaded.chain.processes as unknown[];
  const edits: JsonEdit[] = [
    ...(Array.isArray(sequence)
      ? [{ op: 'insert' as const, path: loaded.at(['sequence']), index: at, value: entry.value }]
      : setEdits(loaded, ['sequence'], [entry.value])),
    processes.length === 1
      ? { op: 'remove', path: loaded.at(['processes']) }
      : { op: 'removeItem', path: loaded.at(['processes']), index: entry.placement.index }
  ];
  return finish(loaded, edits, `${entry.id} is now step ${at + 1} of the sequence.`, { key: entry.key });
}

/**
 * Makes a step a process of `processes` that waits for the previous step (nothing, for the first): the chain
 * runs as before only when it is the LAST step. For an earlier step the next step would no longer wait for it
 * (a step cannot declare `depends_process`): refused (`rule`), move the later steps out first, from the last.
 */
export function moveOutOfSequence(doc: ChainDocument, key: string): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = stepOf(loaded, key);
  if (isRefusal(entry)) return entry;
  const steps = loaded.index.main.filter(other => other.placement.kind === 'sequence');
  const position = entry.placement.index;
  if (position < steps.length - 1) {
    const next = steps[position + 1];
    return refuse(
      'rule',
      `${next.id} (step ${position + 2}) runs after ${entry.id}, and a step cannot wait for a process of "processes": ` +
        'the order would be lost. Move the later steps out first, from the last one.'
    );
  }
  const previous = position > 0 ? steps[position - 1] : undefined;
  const value: Record<string, unknown> = {};
  for (const [name, inner] of Object.entries(entry.value)) {
    value[name] = inner;
    if (previous && (name === 'name' || (name === 'id' && entry.value.name === undefined)))
      value.depends_process = [previous.id];
  }
  const processes = loaded.chain.processes;
  if (processes !== undefined && !Array.isArray(processes))
    return refuse('invalid-value', '"processes" of the chain is not a list.');
  const edits: JsonEdit[] = [
    ...(Array.isArray(processes)
      ? [{ op: 'insert' as const, path: loaded.at(['processes']), index: processes.length, value }]
      : setEdits(loaded, ['processes'], [value])),
    steps.length === 1
      ? { op: 'remove', path: loaded.at(['sequence']) }
      : { op: 'removeItem', path: loaded.at(['sequence']), index: position }
  ];
  return finish(
    loaded,
    edits,
    `${entry.id} is now a process of "processes"${previous ? ` that waits for ${previous.id}` : ''}.`,
    { key: entry.id }
  );
}

/**
 * Moves a process to another position of its list (`processes`, or the rows of its container): only the order of
 * the file changes, not what runs when. Steps are moved with `moveSequenceStep`.
 */
export function reorderProcess(doc: ChainDocument, key: string, toIndex: number): OperationResult {
  const loaded = load(doc);
  if (isRefusal(loaded)) return loaded;
  const entry = processAt(loaded, key);
  if (isRefusal(entry)) return entry;
  if (entry.placement.kind === 'sequence')
    return refuse('invalid-value', 'The order of the steps is what runs when: use moveSequenceStep.');
  const listPath =
    entry.placement.kind === 'row'
      ? [...loaded.index.byKey.get(entry.placement.container)!.path, 'for_each', 'processes']
      : ['processes'];
  const length = (valueAt(loaded.chain, listPath) as unknown[]).length;
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= length)
    return refuse('invalid-value', `The list has ${length} processes: a position from 0 to ${length - 1}.`);
  const edits: JsonEdit[] =
    toIndex === entry.placement.index
      ? []
      : [{ op: 'move', path: loaded.at(listPath), from: entry.placement.index, to: toIndex }];
  return finish(loaded, edits, `Moved ${entry.id} to position ${toIndex + 1}.`, { key: entry.key });
}
