/**
 * Conditions of a plan: `depends_process`, `when`, `expect`, `output_filter`.
 *
 * `parseCondition` reads a condition into a tree that keeps everything as written (so `conditionToJson` gives
 * the same JSON back, key order included), and says what the engine reads: of an object only its first key,
 * of a comparison only its first operator (the rest is kept in `extra` / `extraOperators`, flagged ignored).
 * Shapes the engine does not read as a condition are `opaque`: they are shown and never rewritten.
 *
 * `normalizeDependency` is only used when the Studio writes a dependency it is editing; an existing value is
 * otherwise left as written (`"A"`, `["A"]` and `{"$end":"A"}` mean the same to the engine).
 */
import { isObject, type JsonPath } from '../jsonedit.ts';

export type DependencyStatus = 'end' | 'fail' | 'finalized' | 'ignored' | 'running' | 'stopped';
export const DEPENDENCY_STATUSES: readonly DependencyStatus[] = [
  'end',
  'fail',
  'finalized',
  'ignored',
  'running',
  'stopped'
];
export const STATUS_OPERATORS: readonly string[] = DEPENDENCY_STATUSES.map(status => `$${status}`);
export const COMPARISON_OPERATORS: readonly string[] = [
  '$eq',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$in',
  '$nin',
  '$match'
];

/** Which property a condition is: status operators are only read in `depends_process`. */
export type ConditionContext = 'depends_process' | 'values';

/** A key/value of a condition object that the engine does not read (it is after the first key). */
export type ConditionEntry = [key: string, value: unknown];

export type ConditionNode =
  /** `"A"` in `depends_process` (alone or in its top list): A ended well. */
  | { kind: 'ref'; process: string; path: JsonPath }
  /** `{ "$fail": "A" }`. */
  | { kind: 'status'; status: DependencyStatus; process: string; path: JsonPath; extra: ConditionEntry[] }
  /** `["A", "B"]` as the whole `depends_process`: all of them ended well. Items are `ref`s. */
  | { kind: 'list'; items: ConditionNode[]; path: JsonPath }
  /** `{ "$and": [...] }` / `{ "$or": [...] }`. */
  | { kind: 'and' | 'or'; items: ConditionNode[]; path: JsonPath; extra: ConditionEntry[] }
  /**
   * `{ "<expression>": { "$gt": 1 } }`. `implicit`: written `{ "<expression>": <value> }`, compared as `$eq`.
   * `extraOperators`: operators after the first, not read.
   */
  | {
      kind: 'compare';
      expression: string;
      operator: string;
      operand: unknown;
      implicit: boolean;
      path: JsonPath;
      extra: ConditionEntry[];
      extraOperators: ConditionEntry[];
    }
  /** `{ "$true": "@GV(FORCE)" }` / `{ "$false": ... }`. */
  | { kind: 'truth'; truth: boolean; expression: unknown; path: JsonPath; extra: ConditionEntry[] }
  /** Something the engine does not read as a condition (legacy shapes, wrong types): kept as written. */
  | { kind: 'opaque'; value: unknown; reason: string; path: JsonPath };

/**
 * Reads a condition. `path` is where it is (its paths are built from it). Never throws: anything unexpected
 * is an `opaque` node.
 */
export function parseCondition(value: unknown, context: ConditionContext, path: JsonPath = []): ConditionNode {
  if (typeof value === 'string') {
    if (context === 'depends_process') return { kind: 'ref', process: value, path };
    return { kind: 'opaque', value, reason: 'A condition over values must be an object.', path };
  }
  if (Array.isArray(value)) {
    if (context === 'depends_process' && value.every(item => typeof item === 'string')) {
      return {
        kind: 'list',
        items: value.map((item, index) => ({ kind: 'ref', process: item as string, path: [...path, index] })),
        path
      };
    }
    return {
      kind: 'opaque',
      value,
      reason:
        context === 'depends_process'
          ? 'A list in "depends_process" must hold process ids: the engine refuses anything else.'
          : 'A condition over values must be an object.',
      path
    };
  }
  return parseObject(value, context, path, true);
}

function parseObject(value: unknown, context: ConditionContext, path: JsonPath, top: boolean): ConditionNode {
  if (!isObject(value)) {
    const reason =
      typeof value === 'string' && context === 'depends_process'
        ? 'A bare id inside $and/$or is not read by the engine: write { "$end": "ID" }.'
        : 'Not a condition object.';
    return { kind: 'opaque', value, reason, path };
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return { kind: 'opaque', value, reason: 'An empty condition.', path };
  const [[key, inner], ...extra] = entries;
  if (context === 'depends_process' && top && (key === 'id' || Object.hasOwn(value, 'ignore_fail'))) {
    return {
      kind: 'opaque',
      value,
      reason: 'A dependency in the 3.x form { "id", "ignore_fail" }: edit it as JSON.',
      path
    };
  }
  if (STATUS_OPERATORS.includes(key)) {
    if (typeof inner === 'string') {
      return { kind: 'status', status: key.slice(1) as DependencyStatus, process: inner, path, extra };
    }
    return {
      kind: 'opaque',
      value,
      reason: `"${key}" takes one process id; a list here is a 3.x form the engine does not read.`,
      path
    };
  }
  if (key === '$and' || key === '$or') {
    if (!Array.isArray(inner)) return { kind: 'opaque', value, reason: `"${key}" takes a list of conditions.`, path };
    return {
      kind: key === '$and' ? 'and' : 'or',
      items: inner.map((item, index) => parseObject(item, context, [...path, key, index], false)),
      path,
      extra
    };
  }
  if (key === '$true' || key === '$false')
    return { kind: 'truth', truth: key === '$true', expression: inner, path, extra };
  if (isObject(inner)) {
    const [first, ...extraOperators] = Object.entries(inner);
    if (!first) return { kind: 'opaque', value, reason: `The comparison of "${key}" has no operator.`, path };
    return {
      kind: 'compare',
      expression: key,
      operator: first[0],
      operand: first[1],
      implicit: false,
      path,
      extra,
      extraOperators
    };
  }
  if (Array.isArray(inner) || context === 'depends_process' || key.startsWith('$')) {
    return { kind: 'opaque', value, reason: `"${key}" is not an operator the engine reads here.`, path };
  }
  return {
    kind: 'compare',
    expression: key,
    operator: '$eq',
    operand: inner,
    implicit: true,
    path,
    extra,
    extraOperators: []
  };
}

/** The JSON of a condition tree: `conditionToJson(parseCondition(v, c))` deep-equals `v`, key order included. */
export function conditionToJson(node: ConditionNode): unknown {
  switch (node.kind) {
    case 'ref':
      return node.process;
    case 'list':
      return node.items.map(conditionToJson);
    case 'status':
      return Object.fromEntries([[`$${node.status}`, node.process], ...node.extra]);
    case 'and':
    case 'or':
      return Object.fromEntries([[`$${node.kind}`, node.items.map(conditionToJson)], ...node.extra]);
    case 'compare':
      return Object.fromEntries([
        [
          node.expression,
          node.implicit ? node.operand : Object.fromEntries([[node.operator, node.operand], ...node.extraOperators])
        ],
        ...node.extra
      ]);
    case 'truth':
      return Object.fromEntries([[node.truth ? '$true' : '$false', node.expression], ...node.extra]);
    case 'opaque':
      return node.value;
  }
}

// ───────────────────────────── What a condition names ─────────────────────────────

/** A process named by a dependency, and how. */
export interface DependencyTerm {
  process: string;
  status: DependencyStatus;
  /**
   * Path of the term: the string, the `{ "$x": "ID" }` object, or — for a key after the first of an object —
   * that property.
   */
  path: JsonPath;
  /** Path of the `$x` property (to change the status in place). Undefined for a bare id. */
  operatorPath?: JsonPath;
  /** Not read by the engine: a key after the first of its object (`condition-ignored`). */
  ignored: boolean;
  /** Inside a shape the engine does not read as written (legacy forms): shown, never rewritten. */
  opaque: boolean;
}

/** Every process a `depends_process` names, with the status it waits for. */
export function dependencyTerms(node: ConditionNode): DependencyTerm[] {
  const terms: DependencyTerm[] = [];
  const visit = (current: ConditionNode, ignored: boolean): void => {
    switch (current.kind) {
      case 'ref':
        terms.push({ process: current.process, status: 'end', path: current.path, ignored, opaque: false });
        break;
      case 'status':
        terms.push({
          process: current.process,
          status: current.status,
          path: current.path,
          operatorPath: [...current.path, `$${current.status}`],
          ignored,
          opaque: false
        });
        break;
      case 'list':
      case 'and':
      case 'or':
        current.items.forEach(item => visit(item, ignored));
        break;
      case 'compare':
      case 'truth':
        break;
      case 'opaque':
        for (const name of opaqueProcessIds(current.value)) {
          terms.push({
            process: name.process,
            status: name.status,
            path: [...current.path, ...name.path],
            ignored,
            opaque: true
          });
        }
        return;
    }
    if ('extra' in current) {
      for (const [key, value] of current.extra) {
        if (STATUS_OPERATORS.includes(key) && typeof value === 'string') {
          const keyPath = [...current.path, key];
          terms.push({
            process: value,
            status: key.slice(1) as DependencyStatus,
            path: keyPath,
            operatorPath: keyPath,
            ignored: true,
            opaque: false
          });
        } else if ((key === '$and' || key === '$or') && Array.isArray(value)) {
          // (parsed as if it were the first key: the paths of its items are the same)
          visit(parseObject({ [key]: value }, 'depends_process', current.path, false), true);
        } else if (STATUS_OPERATORS.includes(key)) {
          for (const name of opaqueProcessIds(value)) {
            terms.push({
              process: name.process,
              status: key.slice(1) as DependencyStatus,
              path: [...current.path, key, ...name.path],
              ignored: true,
              opaque: true
            });
          }
        }
      }
    }
  };
  visit(node, false);
  return terms;
}

/** Process ids inside a shape the engine does not read (`{"$end": ["A","B"]}`, `{"id": "A", "ignore_fail": true}`). */
function opaqueProcessIds(value: unknown): { process: string; status: DependencyStatus; path: JsonPath }[] {
  const found: { process: string; status: DependencyStatus; path: JsonPath }[] = [];
  if (typeof value === 'string') found.push({ process: value, status: 'end', path: [] });
  else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      for (const inner of opaqueProcessIds(item)) found.push({ ...inner, path: [index, ...inner.path] });
    });
  } else if (isObject(value)) {
    if (typeof value.id === 'string') found.push({ process: value.id, status: 'end', path: ['id'] });
    for (const [key, inner] of Object.entries(value)) {
      if (STATUS_OPERATORS.includes(key) || key === '$and' || key === '$or') {
        const status = (STATUS_OPERATORS.includes(key) ? key.slice(1) : 'end') as DependencyStatus;
        for (const name of opaqueProcessIds(inner)) {
          found.push({
            ...name,
            status: STATUS_OPERATORS.includes(key) ? status : name.status,
            path: [key, ...name.path]
          });
        }
      }
    }
  }
  return found;
}

/** Whether a condition has parts the engine does not read (keys after the first, operators after the first). */
export function hasIgnoredParts(node: ConditionNode): boolean {
  switch (node.kind) {
    case 'status':
    case 'truth':
      return node.extra.length > 0;
    case 'compare':
      return node.extra.length > 0 || node.extraOperators.length > 0;
    case 'and':
    case 'or':
      return node.extra.length > 0 || node.items.some(hasIgnoredParts);
    case 'list':
    case 'ref':
    case 'opaque':
      return false;
  }
}

/** Whether a condition (or any part of it) is opaque. */
export function hasOpaqueParts(node: ConditionNode): boolean {
  if (node.kind === 'opaque') return true;
  if (node.kind === 'and' || node.kind === 'or' || node.kind === 'list') return node.items.some(hasOpaqueParts);
  return false;
}

// ───────────────────────────── Simple dependencies and the normaliser ─────────────────────────────

export interface SimpleTerm {
  process: string;
  status: DependencyStatus;
}

/**
 * The terms of a dependency the canvas edits as plain edges: `"A"`, `["A","B"]`, `{"$fail":"A"}`, or a `$and` of
 * `{"$x":"ID"}` objects (each with one key). Null for anything else (`$or`, nesting, values, ignored keys,
 * legacy shapes). Undefined / absent → [].
 */
export function simpleTerms(value: unknown): SimpleTerm[] | null {
  if (value === undefined) return [];
  if (typeof value === 'string') return [{ process: value, status: 'end' }];
  if (Array.isArray(value)) {
    return value.every(item => typeof item === 'string')
      ? value.map(item => ({ process: item as string, status: 'end' as const }))
      : null;
  }
  const single = singleStatus(value);
  if (single) return [single];
  if (isObject(value) && Object.keys(value).length === 1 && Array.isArray(value.$and)) {
    const terms = value.$and.map(singleStatus);
    return terms.every(term => term !== null) ? (terms as SimpleTerm[]) : null;
  }
  return null;
}

function singleStatus(value: unknown): SimpleTerm | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1 || !STATUS_OPERATORS.includes(keys[0]) || typeof value[keys[0]] !== 'string') return null;
  return { process: value[keys[0]] as string, status: keys[0].slice(1) as DependencyStatus };
}

/**
 * How the Studio writes a dependency it edits: all `$end` → `["A","B"]`; one other status → `{"$fail":"A"}`;
 * a mix → `{"$and":[{"$end":"A"},{"$fail":"B"}]}`; nothing → undefined (the key is removed).
 */
export function normalizeDependency(terms: readonly SimpleTerm[]): unknown {
  if (terms.length === 0) return undefined;
  if (terms.every(term => term.status === 'end')) return terms.map(term => term.process);
  if (terms.length === 1) return { [`$${terms[0].status}`]: terms[0].process };
  return { $and: terms.map(term => ({ [`$${term.status}`]: term.process })) };
}

// ───────────────────────────── Text ─────────────────────────────

const STATUS_WORDS: Record<DependencyStatus, string> = {
  end: '',
  fail: ' failed',
  finalized: ' finished',
  ignored: ' ignored',
  running: ' running',
  stopped: ' stopped'
};
const COMPARISON_WORDS: Record<string, string> = {
  $eq: '=',
  $ne: '≠',
  $gt: '>',
  $gte: '≥',
  $lt: '<',
  $lte: '≤',
  $match: 'matches',
  $in: 'in',
  $nin: 'not in'
};

export interface DescribeOptions {
  /** Abbreviate expressions for a badge: `@OUT(P, count)` → `count`, `@GV(PROCESS_EXEC_DB_COUNTROWS)` → `DB_COUNTROWS`. */
  short?: boolean;
}

/**
 * A condition as one line, in the words of the engine (`runnerty inspect`): `LOAD and (CHECK failed or
 * @GV(FORCE) is true)`, `@OUT(GET_PENDING, count) = 0`. What the engine does not read is named as ignored.
 */
export function describeCondition(node: ConditionNode, options: DescribeOptions = {}, nested = false): string {
  const expression = (text: unknown): string =>
    typeof text === 'string' ? (options.short ? shortExpression(text) : text) : JSON.stringify(text);
  const ignored = (entries: ConditionEntry[]): string =>
    entries.length ? ` (ignored: ${entries.map(([key]) => key).join(', ')})` : '';
  switch (node.kind) {
    case 'ref':
      return node.process;
    case 'status':
      return `${node.process}${STATUS_WORDS[node.status]}${ignored(node.extra)}`;
    case 'list': {
      const joined = node.items.map(item => describeCondition(item, options, true)).join(' and ');
      return nested && node.items.length > 1 ? `(${joined})` : joined;
    }
    case 'and':
    case 'or': {
      const joined = node.items.map(item => describeCondition(item, options, true)).join(` ${node.kind} `);
      return `${nested && node.items.length > 1 ? `(${joined})` : joined}${ignored(node.extra)}`;
    }
    case 'compare':
      return (
        `${expression(node.expression)} ${COMPARISON_WORDS[node.operator] ?? node.operator} ${JSON.stringify(node.operand)}` +
        `${ignored(node.extraOperators)}${ignored(node.extra)}`
      );
    case 'truth':
      return `${expression(node.expression)} is ${node.truth ? 'true' : 'false'}${ignored(node.extra)}`;
    case 'opaque':
      return JSON.stringify(node.value);
  }
}

/** `@OUT(P, count)` → `count`; `@GV(PROCESS_EXEC_X)` → `X`; `@GV(NAME)` → `NAME`; `@ITEM(f)` → `f`. */
export function shortExpression(text: string): string {
  return text
    .replace(/@OUTQ?\(\s*[^(),@\s]+\s*,\s*([^(),@\s]+)\s*\)/g, '$1')
    .replace(/@GVQ?\(\s*(?:PROCESS_EXEC_)?([^()@\s]+)\s*\)/g, '$1')
    .replace(/@ITEMQ?\(\s*([^()@\s]+)\s*\)/g, '$1');
}
