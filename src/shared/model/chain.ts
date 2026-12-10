/**
 * Where every process of a chain is, and the rules of the engine about them.
 *
 * Scopes: the main chain (its `sequence` steps, its `processes`, its for_each processes) is one scope; the
 * rows of each for_each container (`for_each.processes`) are another, named after the container. The engine
 * runs those rows as the chain `<CHAIN>__<CONTAINER>`: a dependency cannot cross the border, and `@OUT` in a
 * row reads its own scope first, then the main chain.
 *
 * Paths here are relative to the chain object.
 */
import { FOR_EACH_KEY_ORDER, isObject, PROCESS_KEY_ORDER, CHAIN_KEY_ORDER, type JsonPath } from '../jsonedit.ts';
import { dependencyTerms, parseCondition, type DependencyTerm } from './conditions.ts';

export type ProcessPlacement =
  | { kind: 'processes'; index: number }
  /** `step` is 1-based. */
  | { kind: 'sequence'; index: number; step: number }
  /** A row process of a for_each container: `for_each.processes[index]` of `container`. */
  | { kind: 'row'; container: string; index: number };

export interface ProcessEntry {
  /** Unique key in the chain: the id for the main chain, `CONTAINER/ID` for a row process. */
  key: string;
  /** The id as written ('' when missing). */
  id: string;
  /** The process object (an empty object when the item is not one). */
  value: Record<string, unknown>;
  /** Path relative to the chain. */
  path: JsonPath;
  placement: ProcessPlacement;
  /** Key of the container for a row process; null in the main chain. */
  scope: string | null;
  /** `container`: for_each with `processes`; `perRow`: for_each with its own `exec`; null: not a for_each. */
  forEach: 'container' | 'perRow' | null;
}

export interface ChainIndex {
  chain: Record<string, unknown>;
  /** The main chain: sequence steps first, then `processes` (for_each processes included), as the engine. */
  main: ProcessEntry[];
  /** Rows of each container, by container key. */
  rows: Map<string, ProcessEntry[]>;
  byKey: Map<string, ProcessEntry>;
}

export const rowKey = (container: string, id: string): string => `${container}/${id}`;

export function indexChain(chain: unknown): ChainIndex {
  const object = isObject(chain) ? chain : {};
  const main: ProcessEntry[] = [];
  const rows = new Map<string, ProcessEntry[]>();
  const byKey = new Map<string, ProcessEntry>();
  const unique = (key: string): string => {
    let candidate = key;
    for (let n = 2; byKey.has(candidate); n++) candidate = `${key}#${n}`;
    return candidate;
  };
  const entry = (item: unknown, path: JsonPath, placement: ProcessPlacement, scope: string | null): ProcessEntry => {
    const value = isObject(item) ? item : {};
    const id = typeof value.id === 'string' ? value.id : '';
    const base = id || `#${path.join('.')}`;
    const key = unique(scope === null ? base : rowKey(scope, base));
    const forEach = value.for_each === undefined ? null : hasRowProcesses(value) ? 'container' : 'perRow';
    const result: ProcessEntry = { key, id, value, path, placement, scope, forEach };
    byKey.set(key, result);
    return result;
  };
  if (Array.isArray(object.sequence)) {
    object.sequence.forEach((item, index) =>
      main.push(entry(item, ['sequence', index], { kind: 'sequence', index, step: index + 1 }, null))
    );
  }
  if (Array.isArray(object.processes)) {
    object.processes.forEach((item, index) =>
      main.push(entry(item, ['processes', index], { kind: 'processes', index }, null))
    );
  }
  for (const container of main.filter(process => process.forEach === 'container')) {
    const list = (container.value.for_each as { processes: unknown[] }).processes;
    rows.set(
      container.key,
      list.map((item, index) =>
        entry(
          item,
          [...container.path, 'for_each', 'processes', index],
          { kind: 'row', container: container.key, index },
          container.key
        )
      )
    );
  }
  return { chain: object, main, rows, byKey };
}

/** A container: `for_each.processes` with processes (or empty, without an `exec` of its own). */
function hasRowProcesses(process: Record<string, unknown>): boolean {
  const forEach = process.for_each;
  if (!isObject(forEach) || !Array.isArray(forEach.processes)) return false;
  return forEach.processes.length > 0 || process.exec === undefined;
}

/** The processes of a scope (null: the main chain). */
export function scopeEntries(index: ChainIndex, scope: string | null): ProcessEntry[] {
  return scope === null ? index.main : (index.rows.get(scope) ?? []);
}

/** The process a dependency id names in a scope (dependencies never cross a container's border). */
export function resolveInScope(index: ChainIndex, scope: string | null, id: string): ProcessEntry | undefined {
  return scopeEntries(index, scope).find(entry => entry.id === id);
}

/**
 * The process an `@OUT(ID, …)` / `@FILE(ID, …)` names from a place of the chain: a row reads its own scope
 * first, then the main chain. A for_each with its own `exec` runs as the only process of its row chain.
 */
export function resolveReference(
  index: ChainIndex,
  owner: ProcessEntry | undefined,
  id: string
): ProcessEntry | undefined {
  if (owner?.scope) {
    const own = resolveInScope(index, owner.scope, id);
    if (own) return own;
  }
  return resolveInScope(index, null, id);
}

/** Every id used anywhere in the chain (main and rows). */
export function allIds(index: ChainIndex): Set<string> {
  return new Set([...index.byKey.values()].map(entry => entry.id).filter(Boolean));
}

/** The terms of the `depends_process` of a process (with paths relative to the chain). */
export function termsOf(entry: ProcessEntry): DependencyTerm[] {
  if (entry.value.depends_process === undefined) return [];
  return dependencyTerms(
    parseCondition(entry.value.depends_process, 'depends_process', [...entry.path, 'depends_process'])
  );
}

/** The canonical key order of the object at a path relative to a chain (chain, process, for_each). */
export function keyOrderAt(path: JsonPath): readonly string[] | undefined {
  if (path.length === 0) return CHAIN_KEY_ORDER;
  const last = path[path.length - 1];
  const parent = path[path.length - 2];
  if (typeof last === 'number' && (parent === 'processes' || parent === 'sequence')) return PROCESS_KEY_ORDER;
  if (last === 'for_each') return FOR_EACH_KEY_ORDER;
  return undefined;
}

/** The canonical order of the object at a path of a file, given the path of the chain in it. */
export function keyOrderInFile(chainPath: JsonPath): (path: JsonPath) => readonly string[] | undefined {
  return path => {
    if (path.length < chainPath.length || !chainPath.every((segment, index) => segment === path[index]))
      return undefined;
    return keyOrderAt(path.slice(chainPath.length));
  };
}

// ───────────────────────────── Rules ─────────────────────────────

export type ViolationCode =
  | 'missing-id'
  | 'duplicate-id'
  | 'shadowed-id'
  | 'sequence-step-dependency'
  | 'for-each-in-sequence'
  | 'for-each-dependency'
  | 'nested-for-each'
  | 'for-each-from'
  | 'for-each-body'
  | 'unknown-process'
  | 'self-dependency'
  | 'dependency-cycle'
  | 'when-status';

/** Something in a chain that the engine refuses, ignores or never runs. */
export interface Violation {
  code: ViolationCode;
  level: 'error' | 'warning';
  /** Key of the process it is about. */
  process?: string;
  /** Path relative to the chain. */
  path: JsonPath;
  message: string;
  /** Identity, to compare the violations of a chain before and after an edit. */
  signature: string;
}

/**
 * The rules of the engine for the processes of a chain (as written: `sequence` and `for_each` included). The
 * operations refuse an edit that brings a new violation.
 */
export function chainViolations(index: ChainIndex): Violation[] {
  const found: Violation[] = [];
  const add = (
    code: ViolationCode,
    level: Violation['level'],
    entry: ProcessEntry | undefined,
    path: JsonPath,
    message: string,
    detail = ''
  ): void => {
    found.push({
      code,
      level,
      process: entry?.key,
      path,
      message,
      signature: `${code}|${entry?.id ?? ''}|${entry?.scope ?? ''}|${detail}`
    });
  };

  const scopes: (string | null)[] = [null, ...index.rows.keys()];
  const mainIds = new Set(index.main.map(entry => entry.id).filter(Boolean));
  for (const scope of scopes) {
    const seen = new Set<string>();
    for (const entry of scopeEntries(index, scope)) {
      if (!entry.id) {
        add('missing-id', 'error', entry, entry.path, 'The process has no "id".', entry.path.join('.'));
        continue;
      }
      if (seen.has(entry.id))
        add('duplicate-id', 'error', entry, [...entry.path, 'id'], `The id "${entry.id}" is used twice.`, entry.id);
      seen.add(entry.id);
      if (scope !== null && mainIds.has(entry.id)) {
        add(
          'shadowed-id',
          'warning',
          entry,
          [...entry.path, 'id'],
          `The row process "${entry.id}" has the id of a process of the chain: @OUT(${entry.id}, …) in its rows reads the row process.`,
          entry.id
        );
      }
    }
  }

  for (const entry of index.byKey.values()) {
    if (entry.placement.kind === 'sequence' && entry.value.depends_process !== undefined) {
      add(
        'sequence-step-dependency',
        'error',
        entry,
        [...entry.path, 'depends_process'],
        `The step ${entry.id || entry.placement.step} of the sequence declares "depends_process": every step runs after the previous one.`
      );
    }
    if (entry.forEach) {
      if (entry.placement.kind === 'sequence') {
        add(
          'for-each-in-sequence',
          'error',
          entry,
          [...entry.path, 'for_each'],
          'A for_each process goes in "processes", not in "sequence".'
        );
      }
      if (entry.scope !== null) {
        add(
          'nested-for-each',
          'warning',
          entry,
          [...entry.path, 'for_each'],
          'A for_each inside the rows of another for_each is ignored by the engine.'
        );
      }
      if (entry.value.depends_process !== undefined && entry.scope === null) {
        add(
          'for-each-dependency',
          'error',
          entry,
          [...entry.path, 'depends_process'],
          'A for_each waits for its "from" process: it cannot also declare "depends_process".'
        );
      }
      if (entry.scope === null && entry.placement.kind === 'processes') {
        const forEach = entry.value.for_each;
        const from = isObject(forEach) ? forEach.from : undefined;
        const source = typeof from === 'string' ? resolveInScope(index, null, from) : undefined;
        let problem = '';
        if (!isObject(forEach))
          problem = '"for_each" must be an object: { "from": "<process whose output is the list>" }.';
        else if (typeof from !== 'string' || from === '')
          problem = '"for_each" needs "from": the process whose output is the list of rows.';
        else if (from === entry.id) problem = '"for_each.from" cannot be the process itself.';
        else if (!source) problem = `"for_each.from" names the process "${from}", which is not in the chain.`;
        else if (source.forEach)
          problem = `"for_each.from" names "${from}", which is another for_each: its rows are not a result.`;
        if (problem) add('for-each-from', 'error', entry, [...entry.path, 'for_each', 'from'], problem, String(from));
        const hasBody = isObject(forEach) && Array.isArray(forEach.processes) && forEach.processes.length > 0;
        if (hasBody && entry.value.exec !== undefined) {
          add(
            'for-each-body',
            'error',
            entry,
            entry.path,
            'It has both "exec" and "for_each.processes": use one of them.',
            'both'
          );
        } else if (!hasBody && entry.value.exec === undefined) {
          add(
            'for-each-body',
            'error',
            entry,
            entry.path,
            'It needs what to do with each row: "exec" or "for_each.processes".',
            'none'
          );
        }
      }
    }
    if (entry.value.when !== undefined && whenNamesStatus(entry.value.when)) {
      add(
        'when-status',
        'error',
        entry,
        [...entry.path, 'when'],
        '"when" cannot depend on the status of a process: use "depends_process".'
      );
    }
    for (const term of termsOf(entry)) {
      if (term.ignored) continue;
      if (term.process === entry.id) {
        add('self-dependency', 'error', entry, term.path, 'It depends on itself: it would never start.', term.process);
      } else if (!resolveInScope(index, entry.scope, term.process)) {
        const outside =
          entry.scope !== null ? resolveInScope(index, null, term.process) : findInRows(index, term.process);
        add(
          'unknown-process',
          'error',
          entry,
          term.path,
          outside
            ? `It depends on "${term.process}", which is on the other side of a for_each border: the engine answers unknown-process.`
            : `It depends on the process "${term.process}", which is not in the chain: that condition is never met.`,
          term.process
        );
      }
    }
  }

  for (const scope of scopes) {
    const cycle = findCycle(dependencyGraph(index, scope));
    if (cycle) {
      const entry = resolveInScope(index, scope, cycle[0]);
      add(
        'dependency-cycle',
        'error',
        entry,
        entry ? [...entry.path, 'depends_process'] : [],
        `Circular dependency: ${cycle.join(' → ')}.`,
        [...cycle].sort().join(',')
      );
    }
  }
  return found;
}

function findInRows(index: ChainIndex, id: string): ProcessEntry | undefined {
  for (const list of index.rows.values()) {
    const found = list.find(entry => entry.id === id);
    if (found) return found;
  }
  return undefined;
}

function whenNamesStatus(when: unknown): boolean {
  if (Array.isArray(when)) return when.some(whenNamesStatus);
  if (!isObject(when)) return false;
  return Object.entries(when).some(([key, value]) => {
    if (key.startsWith('$') && ['$end', '$fail', '$finalized', '$ignored', '$running', '$stopped'].includes(key))
      return true;
    return (key === '$and' || key === '$or') && whenNamesStatus(value);
  });
}

/**
 * What each process of a scope waits for, by id, as the engine runs it: steps wait for the previous step, a
 * for_each waits for its `from`, and a dependency on a for_each is a dependency on its `from` (which waits
 * for all the rows).
 */
export function dependencyGraph(index: ChainIndex, scope: string | null): Map<string, string[]> {
  const entries = scopeEntries(index, scope);
  const renames = new Map<string, string>();
  if (scope === null) {
    for (const entry of entries) {
      const from = isObject(entry.value.for_each) ? entry.value.for_each.from : undefined;
      if (entry.forEach && typeof from === 'string') renames.set(entry.id, from);
    }
  }
  const rename = (id: string): string => renames.get(id) ?? id;
  const graph = new Map<string, string[]>();
  const steps = entries.filter(entry => entry.placement.kind === 'sequence');
  for (const entry of entries) {
    if (!entry.id || (scope === null && entry.forEach)) continue;
    const waits = new Set<string>();
    for (const term of termsOf(entry)) if (!term.ignored) waits.add(rename(term.process));
    if (entry.placement.kind === 'sequence' && entry.placement.index > 0)
      waits.add(steps[entry.placement.index - 1].id);
    waits.delete(entry.id);
    const existing = graph.get(entry.id) ?? [];
    graph.set(entry.id, [...existing, ...waits]);
  }
  return graph;
}

/** A cycle of a graph (id → what it waits for), or null. */
export function findCycle(graph: Map<string, string[]>): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (node: string): string[] | null => {
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (!graph.has(next)) continue;
      if (state.get(next) === 'visiting') return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) {
        const found = visit(next);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(node, 'done');
    return null;
  };
  for (const node of graph.keys()) {
    if (!state.has(node)) {
      const found = visit(node);
      if (found) return found;
    }
  }
  return null;
}
