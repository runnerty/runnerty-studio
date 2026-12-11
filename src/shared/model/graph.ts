/**
 * A chain as a graph: what the canvas draws. `deriveChainGraph` is a pure projection of the chain as written;
 * every node and edge carries its JSON path in its file, so a click leads to the text, and an operation (see
 * operations.ts) turns an action on the graph into edits of that text.
 *
 * Nodes
 *  - one `start` node (the chain header: triggers, `depends_chains`, or "on demand");
 *  - `process` nodes: processes of the main chain (`processes[i]`, `sequence[i]`), row processes of a container
 *    (`parent` = the container), and for_each processes with their own `exec` (`perRow`);
 *  - `container` nodes: for_each processes with `for_each.processes` (a subflow holding its row processes).
 * Keys: a main process or container has its id as key; a row process `CONTAINER/ID`; the start node `@start`.
 *
 * Edges (`source` → `target`, by node key; `scope` = the container they are inside, null in the main chain)
 *  - `start`: from Start to every root of the main chain (nothing it waits for);
 *  - `dependency`: from `depends_process` (one edge per process named, with its status);
 *  - `sequence`: between consecutive steps of a `sequence` (structural: from the array order);
 *  - `rows`: from a for_each's `from` process to the container / per-row process.
 */
import { isObject, type JsonPath } from '../jsonedit.ts';
import {
  describeConditionText,
  hasIgnoredParts,
  hasOpaqueParts,
  parseCondition,
  simpleTerms,
  type ConditionContext,
  type ConditionNode,
  type DependencyStatus
} from './conditions.ts';
import {
  chainViolations,
  indexChain,
  resolveInScope,
  termsOf,
  type ProcessEntry,
  type ProcessPlacement,
  type ViolationCode
} from './chain.ts';
import type { ConfigSummary } from './project.ts';
import { copyTexts, list, literal, say, withText, type ModelText, type Texted } from './messages.ts';

export const START_KEY = '@start';

// ───────────────────────────── Types ─────────────────────────────

/** A condition (`when`, `expect`, `output_filter`) summarised for a badge. */
export interface ConditionSummary extends Texted {
  /** In the words of the engine: `@OUT(GET_PENDING, count) = 0`. */
  text: string;
  /** For the badge: `count = 0`. */
  short: string;
  tree: ConditionNode;
  /** It has keys or operators the engine does not read. */
  ignoredParts: boolean;
  /** It has shapes the engine does not read as a condition (edit as JSON). */
  opaque: boolean;
  path: JsonPath;
}

/** The for_each header (`for_each` without its `processes`). */
export interface ForEachHeader extends Texted {
  from?: string;
  itemKey?: string;
  maxParallel?: unknown;
  /** As written; the engine's default is `abort`. */
  onError?: unknown;
  alias?: Record<string, unknown>;
  /** Text for the header: `each row of GET_PENDING · ×3 · on_error continue · key id`. */
  text: string;
  path: JsonPath;
}

/** Badge data of a process (or container). Values are as written (inherited values come from `inspect`). */
export interface ProcessBadges {
  retries?: unknown;
  retryDelay?: unknown;
  timeout?: { delay?: unknown; action?: unknown };
  queue?: unknown;
  priority?: unknown;
  when?: ConditionSummary;
  expect?: ConditionSummary;
  outputFilter?: ConditionSummary;
  /** Names of `outputs`. */
  outputs: string[];
  /** Names of `files`. */
  files: string[];
  outputShare: number;
  /** Items of `output` (log files). */
  output: number;
  outputIterable?: unknown;
  outputOrder?: unknown;
  /** Notifiers per event: `{ on_end: 1, on_fail: 0 }` (`0` = silenced with `[]`). */
  notifications: Record<string, number>;
  /** `abort` / `continue` / `retry`, or the legacy object as JSON text. */
  chainActionOnFail?: string;
  ignoreInFinalChainStatus?: unknown;
  failOnChildFail?: unknown;
  notificateOnlyLastFail?: unknown;
}

/** How a process waits when its `depends_process` is more than a list of edges. */
export interface JoinInfo extends Texted {
  /** `all`: every part (top `$and`); `any`: top `$or` of statuses; `condition`: values, nesting, `$true`… */
  mode: 'all' | 'any' | 'condition';
  /** The condition as the engine evaluates it: `FLAKY and (FALLBACK finished or @GV(FORCE) is true)`. */
  text: string;
  tree: ConditionNode;
}

/** The `depends_process` of a process, read. */
export interface DependencyInfo extends Texted {
  /**
   * `simple`: a string, a list, one status, or a `$and` of statuses — each edge is edited on its own.
   * `complex`: `$or`, nesting, comparisons, keys the engine does not read: see `join`.
   * `opaque`: a shape the engine does not read as written (3.x forms): shown, edited as JSON.
   */
  form: 'simple' | 'complex' | 'opaque';
  text: string;
  tree: ConditionNode;
  path: JsonPath;
}

interface NodeBase {
  key: string;
  /** Path in its file. */
  path: JsonPath;
  /** Problems of this node (also listed in `ChainGraph.problems`). */
  problems: GraphProblem[];
}

/** One row of the Start node. */
export type StartRow = (
  | {
      kind: 'trigger';
      index: number;
      triggerId: string | null;
      type: string | null;
      text: string;
      details: string[];
      path: JsonPath;
    }
  | { kind: 'after-chain'; chain: string; process?: string; text: string; path: JsonPath }
  | { kind: 'on-demand'; text: string }
) &
  Texted;

/** Header of the chain (the Start node and the chain inspector). */
export interface ChainHeader {
  id: string | null;
  name?: string;
  namespace?: unknown;
  queue?: unknown;
  priority?: unknown;
  disable?: unknown;
  ignoreOnConcurrence?: unknown;
  execId?: unknown;
  retries?: unknown;
  retryDelay?: unknown;
  /** Counts for the header. */
  customValues: number;
  defaultsProcesses: string[];
  notifications: Record<string, number>;
  deadlines: ({ text: string; path: JsonPath } & Texted)[];
  meta?: unknown;
  /** Legacy iterable chain (`iterable`, `input`, `max_parallel`, `abort_iteration_serie_on_error`). */
  iterable?: { mode: unknown; maxParallel?: unknown; input?: unknown };
  /** Keys with no visual form of their own (edited as JSON): `runnerty.io`, unknown keys… */
  otherKeys: string[];
}

export interface StartNode extends NodeBase {
  kind: 'start';
  rows: StartRow[];
  header: ChainHeader;
}

export interface ProcessNode extends NodeBase {
  kind: 'process';
  /** The id as written ('' when missing). */
  id: string;
  name?: string;
  /** `exec.id` and its type from the config (`@runnerty-executor-shell`) when known. */
  executor?: { id?: string; type?: string | null; summary?: string };
  placement: ProcessPlacement;
  /** 1-based step number of a `sequence` step. */
  step?: number;
  /** Key of the container of a row process. */
  parent?: string;
  /** A for_each with its own `exec`: one execution per row. */
  perRow?: ForEachHeader;
  /** Nothing it waits for (main chain roots also get a `start` edge). */
  root: boolean;
  dependency?: DependencyInfo;
  /** Set when the dependency is `complex`: the badge at its input. */
  join?: JoinInfo;
  badges: ProcessBadges;
  /** Keys with no visual form (edited as JSON): `operation`, `durable_notifications`, unknown keys… */
  otherKeys: string[];
  /** The process object as written. */
  value: Record<string, unknown>;
}

export interface ContainerNode extends NodeBase {
  kind: 'container';
  id: string;
  name?: string;
  forEach: ForEachHeader;
  /** Keys of its row processes, in order. */
  children: string[];
  badges: ProcessBadges;
  otherKeys: string[];
  value: Record<string, unknown>;
}

export type GraphNode = StartNode | ProcessNode | ContainerNode;

export interface GraphEdge {
  /** Unique in the graph. */
  key: string;
  kind: 'start' | 'dependency' | 'sequence' | 'rows';
  source: string;
  target: string;
  /** Container the edge is inside; null in the main chain. */
  scope: string | null;
  /** Dependency edges: the status waited for. */
  status?: DependencyStatus;
  /** Path of the term in the file (the string, the `{ "$x": "ID" }` object, or the ignored key). */
  path?: JsonPath;
  /** The engine does not read this term: a key after the first of its object (`condition-ignored`). Drawn struck through. */
  ignored?: boolean;
  /** Part of a shape the engine does not read as written (3.x forms): drawn, never rewritten. */
  opaque?: boolean;
  /** Part of a complex condition (see the target's `join`). */
  inCondition?: boolean;
  /** The source is the `from` of a for_each: the target also waits for all its rows. */
  afterRows?: boolean;
  /** For `afterRows`: the for_each processes whose rows it waits for. */
  rowsOf?: string[];
  /** Whether connect/disconnect/setEdgeStatus work on it (dependency edges that are not opaque). */
  editable: boolean;
}

export interface GraphProblem extends Texted {
  code: ViolationCode | 'unknown-trigger' | 'unknown-executor';
  level: 'error' | 'warning';
  message: string;
  /** Node key. */
  node?: string;
  /** Path in the file. */
  path: JsonPath;
}

export interface ChainGraph {
  chainId: string | null;
  fileId?: string;
  /** Path of the chain in its file. */
  path: JsonPath;
  nodes: GraphNode[];
  edges: GraphEdge[];
  problems: GraphProblem[];
}

export interface DeriveOptions {
  fileId?: string;
  /** Path of the chain in its file ([] for a chain file, ['chains', i] inline). */
  path?: JsonPath;
  /** To show executor/trigger types and server endpoints. */
  config?: ConfigSummary;
}

// ───────────────────────────── Derivation ─────────────────────────────

const PROCESS_VISUAL_KEYS = new Set([
  'id',
  'name',
  'depends_process',
  'for_each',
  'when',
  'queue',
  'priority',
  'retries',
  'retry_delay',
  'notificate_only_last_fail',
  'timeout',
  'chain_action_on_fail',
  'ignore_in_final_chain_status',
  'fail_on_child_fail',
  'files',
  'exec',
  'expect',
  'outputs',
  'output_share',
  'output_iterable',
  'output_filter',
  'output_order',
  'output',
  'notifications'
]);

const CHAIN_VISUAL_KEYS = new Set([
  'id',
  'name',
  'namespace',
  'queue',
  'priority',
  'ignore_on_concurrence',
  'disable',
  'execId',
  'custom_values',
  'triggers',
  'depends_chains',
  'deadlines',
  'defaults_processes',
  'retries',
  'retry_delay',
  'notifications',
  'meta',
  'sequence',
  'processes',
  'iterable',
  'input',
  'max_parallel',
  'abort_iteration_serie_on_error'
]);

/** The graph of a chain as written. Never throws. */
export function deriveChainGraph(chain: unknown, options: DeriveOptions = {}): ChainGraph {
  const base = options.path ?? [];
  const at = (path: JsonPath): JsonPath => [...base, ...path];
  const index = indexChain(chain);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const problems: GraphProblem[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (edge: Omit<GraphEdge, 'key'>): GraphEdge => {
    let key = `${edge.kind}:${edge.source}->${edge.target}`;
    for (let n = 2; edgeKeys.has(key); n++) key = `${edge.kind}:${edge.source}->${edge.target}#${n}`;
    edgeKeys.add(key);
    const full = { key, ...edge };
    edges.push(full);
    return full;
  };

  // Start
  const start: StartNode = {
    kind: 'start',
    key: START_KEY,
    path: at([]),
    rows: startRows(index.chain, at, options.config),
    header: chainHeader(index.chain, at),
    problems: []
  };
  nodes.push(start);

  // Processes and containers
  const nodeOf = new Map<string, ProcessNode | ContainerNode>();
  const processNode = (entry: ProcessEntry): ProcessNode => {
    const node: ProcessNode = {
      kind: 'process',
      key: entry.key,
      id: entry.id,
      ...(typeof entry.value.name === 'string' ? { name: entry.value.name } : {}),
      ...executorOf(entry.value, options.config),
      placement: entry.placement,
      ...(entry.placement.kind === 'sequence' ? { step: entry.placement.step } : {}),
      ...(entry.scope ? { parent: entry.scope } : {}),
      ...(entry.forEach === 'perRow' ? { perRow: forEachHeader(entry, at) } : {}),
      root: false,
      badges: badgesOf(entry, at),
      otherKeys: Object.keys(entry.value).filter(key => !PROCESS_VISUAL_KEYS.has(key)),
      value: entry.value,
      path: at(entry.path),
      problems: []
    };
    const dependency = dependencyInfo(entry, at);
    if (dependency) {
      node.dependency = dependency;
      if (dependency.form === 'complex') node.join = joinOf(dependency.tree);
    }
    return node;
  };
  for (const entry of index.main) {
    if (entry.forEach === 'container') {
      const container: ContainerNode = {
        kind: 'container',
        key: entry.key,
        id: entry.id,
        ...(typeof entry.value.name === 'string' ? { name: entry.value.name } : {}),
        forEach: forEachHeader(entry, at),
        children: (index.rows.get(entry.key) ?? []).map(row => row.key),
        badges: badgesOf(entry, at),
        otherKeys: Object.keys(entry.value).filter(key => !PROCESS_VISUAL_KEYS.has(key)),
        value: entry.value,
        path: at(entry.path),
        problems: []
      };
      nodes.push(container);
      nodeOf.set(entry.key, container);
      for (const row of index.rows.get(entry.key) ?? []) {
        const node = processNode(row);
        nodes.push(node);
        nodeOf.set(row.key, node);
      }
    } else {
      const node = processNode(entry);
      nodes.push(node);
      nodeOf.set(entry.key, node);
    }
  }

  // Sequence edges
  const steps = index.main.filter(entry => entry.placement.kind === 'sequence');
  for (let step = 1; step < steps.length; step++) {
    addEdge({
      kind: 'sequence',
      source: steps[step - 1].key,
      target: steps[step].key,
      scope: null,
      path: at(steps[step].path),
      editable: false
    });
  }

  // Rows edges, and which processes are the `from` of a for_each
  const fromOf = new Map<string, string[]>();
  for (const entry of index.main) {
    if (!entry.forEach) continue;
    const from = isObject(entry.value.for_each) ? entry.value.for_each.from : undefined;
    const source = typeof from === 'string' ? resolveInScope(index, null, from) : undefined;
    if (source && source.key !== entry.key && !source.forEach) {
      addEdge({
        kind: 'rows',
        source: source.key,
        target: entry.key,
        scope: null,
        path: at([...entry.path, 'for_each', 'from']),
        editable: false
      });
      fromOf.set(source.key, [...(fromOf.get(source.key) ?? []), entry.id]);
    }
  }

  // Dependency edges
  const waits = new Set<string>();
  for (const entry of index.byKey.values()) {
    const node = nodeOf.get(entry.key);
    const complex = node?.kind === 'process' && node.dependency?.form === 'complex';
    for (const term of termsOf(entry)) {
      const source = resolveInScope(index, entry.scope, term.process);
      if (!source || source.key === entry.key) continue; // (reported by the rules below)
      const rowsOf = entry.scope === null ? fromOf.get(source.key) : undefined;
      addEdge({
        kind: 'dependency',
        source: source.key,
        target: entry.key,
        scope: entry.scope,
        status: term.status,
        path: at(term.path),
        ...(term.ignored ? { ignored: true } : {}),
        ...(term.opaque ? { opaque: true } : {}),
        ...(complex ? { inCondition: true } : {}),
        ...(rowsOf ? { afterRows: true, rowsOf } : {}),
        editable: !term.opaque
      });
    }
  }
  for (const edge of edges) if (edge.kind !== 'start') waits.add(edge.target);

  // Roots
  for (const entry of index.byKey.values()) {
    const node = nodeOf.get(entry.key);
    if (!node || node.kind !== 'process') continue;
    // (a process that names processes is not a root, even when they are not found)
    const namesProcesses = termsOf(entry).some(term => !term.ignored);
    node.root = !waits.has(entry.key) && !namesProcesses && !entry.forEach;
    if (node.root && entry.scope === null)
      addEdge({ kind: 'start', source: START_KEY, target: entry.key, scope: null, editable: false });
  }

  // Problems: the rules of the engine, unknown executors and triggers
  for (const violation of chainViolations(index)) {
    const problem: GraphProblem = copyTexts(violation, {
      code: violation.code,
      level: violation.level,
      message: violation.message,
      path: at(violation.path)
    });
    if (violation.process) problem.node = violation.process;
    problems.push(problem);
  }
  if (options.config) {
    const executors = new Set(options.config.executors.map(module => module.id));
    for (const entry of index.byKey.values()) {
      const exec = entry.value.exec;
      if (isObject(exec) && typeof exec.id === 'string' && !exec.id.includes('@') && !executors.has(exec.id)) {
        problems.push(
          withText(
            {
              code: 'unknown-executor' as const,
              level: 'error' as const,
              node: entry.key,
              path: at([...entry.path, 'exec', 'id'])
            },
            { message: say('graph.unknownExecutor', { id: exec.id }) }
          )
        );
      }
    }
    const triggers = new Set(options.config.triggers.map(module => module.id));
    for (const row of start.rows) {
      if (row.kind === 'trigger' && row.triggerId && !triggers.has(row.triggerId)) {
        problems.push(
          withText(
            { code: 'unknown-trigger' as const, level: 'error' as const, node: START_KEY, path: row.path },
            { message: say('graph.unknownTrigger', { id: row.triggerId }) }
          )
        );
      }
    }
  }
  for (const problem of problems) {
    const node = problem.node === START_KEY ? start : problem.node ? nodeOf.get(problem.node) : undefined;
    node?.problems.push(problem);
  }

  return {
    chainId: typeof index.chain.id === 'string' ? index.chain.id : null,
    ...(options.fileId ? { fileId: options.fileId } : {}),
    path: base,
    nodes,
    edges,
    problems
  };
}

// ───────────────────────────── Pieces ─────────────────────────────

function dependencyInfo(entry: ProcessEntry, at: (path: JsonPath) => JsonPath): DependencyInfo | undefined {
  const value = entry.value.depends_process;
  if (value === undefined) return undefined;
  const path = at([...entry.path, 'depends_process']);
  const tree = parseCondition(value, 'depends_process', path);
  const form: DependencyInfo['form'] = simpleTerms(value)
    ? 'simple'
    : hasOpaqueParts(tree) && !hasComplexParts(tree)
      ? 'opaque'
      : 'complex';
  return withText({ form, tree, path }, { text: describeConditionText(tree) });
}

function hasComplexParts(node: ConditionNode): boolean {
  if (node.kind === 'or' || node.kind === 'compare' || node.kind === 'truth') return true;
  if (node.kind === 'and' || node.kind === 'list')
    return node.items.some(hasComplexParts) || ('extra' in node && node.extra.length > 0);
  if (node.kind === 'status') return node.extra.length > 0;
  return false;
}

function joinOf(tree: ConditionNode): JoinInfo {
  const text = describeConditionText(tree);
  const isStatus = (node: ConditionNode): boolean => node.kind === 'status' && node.extra.length === 0;
  const mode: JoinInfo['mode'] =
    tree.kind === 'or' && tree.extra.length === 0 && tree.items.every(isStatus)
      ? 'any'
      : tree.kind === 'and' && tree.extra.length === 0
        ? 'all'
        : 'condition';
  return withText({ mode, tree }, { text });
}

function summary(value: unknown, context: ConditionContext, path: JsonPath): ConditionSummary {
  const tree = parseCondition(value, context, path);
  return withText(
    { tree, ignoredParts: hasIgnoredParts(tree), opaque: hasOpaqueParts(tree), path },
    { text: describeConditionText(tree), short: describeConditionText(tree, { short: true }) }
  );
}

function badgesOf(entry: ProcessEntry, at: (path: JsonPath) => JsonPath): ProcessBadges {
  const value = entry.value;
  const path = (key: string): JsonPath => at([...entry.path, key]);
  const names = (object: unknown): string[] => (isObject(object) ? Object.keys(object) : []);
  const badges: ProcessBadges = {
    outputs: names(value.outputs),
    files: names(value.files),
    outputShare: Array.isArray(value.output_share) ? value.output_share.length : 0,
    output: Array.isArray(value.output) ? value.output.length : 0,
    notifications: notificationCounts(value.notifications)
  };
  if (value.retries !== undefined) badges.retries = value.retries;
  if (value.retry_delay !== undefined) badges.retryDelay = value.retry_delay;
  if (isObject(value.timeout)) badges.timeout = { delay: value.timeout.delay, action: value.timeout.action };
  if (value.queue !== undefined) badges.queue = value.queue;
  if (value.priority !== undefined) badges.priority = value.priority;
  if (value.when !== undefined) badges.when = summary(value.when, 'values', path('when'));
  if (value.expect !== undefined) badges.expect = summary(value.expect, 'values', path('expect'));
  if (value.output_filter !== undefined)
    badges.outputFilter = summary(value.output_filter, 'values', path('output_filter'));
  if (value.output_iterable !== undefined) badges.outputIterable = value.output_iterable;
  if (value.output_order !== undefined) badges.outputOrder = value.output_order;
  if (value.chain_action_on_fail !== undefined) {
    badges.chainActionOnFail =
      typeof value.chain_action_on_fail === 'string'
        ? value.chain_action_on_fail
        : JSON.stringify(value.chain_action_on_fail);
  }
  if (value.ignore_in_final_chain_status !== undefined)
    badges.ignoreInFinalChainStatus = value.ignore_in_final_chain_status;
  if (value.fail_on_child_fail !== undefined) badges.failOnChildFail = value.fail_on_child_fail;
  if (value.notificate_only_last_fail !== undefined) badges.notificateOnlyLastFail = value.notificate_only_last_fail;
  return badges;
}

function notificationCounts(notifications: unknown): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!isObject(notifications)) return counts;
  for (const [event, list] of Object.entries(notifications)) counts[event] = Array.isArray(list) ? list.length : 1;
  return counts;
}

function executorOf(
  process: Record<string, unknown>,
  config: ConfigSummary | undefined
): { executor?: ProcessNode['executor'] } {
  const exec = process.exec;
  if (!isObject(exec)) return {};
  const id = typeof exec.id === 'string' ? exec.id : undefined;
  const type = id && config ? (config.executors.find(module => module.id === id)?.type ?? null) : undefined;
  let text: unknown = exec.command ?? exec.command_file ?? exec.script;
  if (typeof exec.script === 'string' && typeof exec.function === 'string') text = `${exec.script} › ${exec.function}`;
  if (text === undefined)
    text = Object.entries(exec).find(([key, value]) => key !== 'id' && typeof value === 'string')?.[1];
  const summaryText = typeof text === 'string' ? oneLine(text, 80) : undefined;
  return {
    executor: {
      ...(id ? { id } : {}),
      ...(type !== undefined ? { type } : {}),
      ...(summaryText ? { summary: summaryText } : {})
    }
  };
}

function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function forEachHeader(entry: ProcessEntry, at: (path: JsonPath) => JsonPath): ForEachHeader {
  const forEach = isObject(entry.value.for_each) ? entry.value.for_each : {};
  const header: ForEachHeader = { text: '', path: at([...entry.path, 'for_each']) };
  if (typeof forEach.from === 'string') header.from = forEach.from;
  if (typeof forEach.item_key === 'string') header.itemKey = forEach.item_key;
  if (forEach.max_parallel !== undefined) header.maxParallel = forEach.max_parallel;
  if (forEach.on_error !== undefined) header.onError = forEach.on_error;
  if (isObject(forEach.alias)) header.alias = forEach.alias;
  return withText(header, { text: forEachHeaderText(header) });
}

/**
 * The text of a for_each header: `each row of GET_PENDING · ×3 · on_error continue · key id` (the parts after the
 * first are the header's values as written).
 */
export function forEachHeaderText(
  header: Pick<ForEachHeader, 'from' | 'maxParallel' | 'onError' | 'itemKey'>
): ModelText {
  const parts: ModelText[] = [say('forEach.eachRow', { from: header.from ?? '?' })];
  if (header.maxParallel !== undefined) parts.push(literal(`×${String(header.maxParallel)}`));
  if (header.onError !== undefined) parts.push(literal(`on_error ${String(header.onError)}`));
  if (header.itemKey) parts.push(say('forEach.key', { key: header.itemKey }));
  return say('common.text', { text: list(parts, 'dot') });
}

function startRows(
  chain: Record<string, unknown>,
  at: (path: JsonPath) => JsonPath,
  config: ConfigSummary | undefined
): StartRow[] {
  const rows: StartRow[] = [];
  (Array.isArray(chain.triggers) ? chain.triggers : []).forEach((trigger, index) => {
    const object = isObject(trigger) ? trigger : {};
    const triggerId = typeof object.id === 'string' ? object.id : null;
    const type = triggerId && config ? (config.triggers.find(module => module.id === triggerId)?.type ?? null) : null;
    const described = describeTriggerText(object, type, config);
    rows.push(
      withText(
        { kind: 'trigger' as const, index, triggerId, type, details: described.details, path: at(['triggers', index]) },
        { text: described.text }
      )
    );
  });
  const depends = chain.depends_chains;
  const list = Array.isArray(depends) ? depends : depends !== undefined ? [depends] : [];
  list.forEach((item, index) => {
    const path = at(Array.isArray(depends) ? ['depends_chains', index] : ['depends_chains']);
    if (typeof item === 'string')
      rows.push(withText({ kind: 'after-chain' as const, chain: item, path }, { text: afterChainText(item) }));
    else if (isObject(item) && typeof item.chain_id === 'string') {
      const process = typeof item.process_id === 'string' ? item.process_id : undefined;
      rows.push(
        withText(
          { kind: 'after-chain' as const, chain: item.chain_id, ...(process ? { process } : {}), path },
          { text: afterChainText(item.chain_id, process) }
        )
      );
    }
  });
  if (rows.length === 0) rows.push(withText({ kind: 'on-demand' as const }, { text: say('start.onDemand') }));
  return rows;
}

/** `after CHAIN` / `after CHAIN › PROCESS`: a chain that starts after another. */
export function afterChainText(chain: string, process?: string): ModelText {
  return process ? say('start.afterProcess', { chain, process }) : say('start.after', { chain });
}

/** A trigger as one line: `schedule 0 7 * * 1-5 (Europe/Madrid)`, `POST /hooks/orders`, `immediate`. */
export function describeTrigger(
  trigger: Record<string, unknown>,
  type: string | null,
  config?: ConfigSummary
): { text: string; details: string[] } & Texted {
  const described = describeTriggerText(trigger, type, config);
  return withText({ details: described.details }, { text: described.text });
}

/** `describeTrigger`, with its text as a text of the model (`details` are keys and values as written). */
export function describeTriggerText(
  trigger: Record<string, unknown>,
  type: string | null,
  config?: ConfigSummary
): { text: ModelText; details: string[] } {
  const details: string[] = [];
  for (const key of ['deadline', 'missed', 'interrupted', 'missed_max_age', 'start_date', 'end_date']) {
    if (trigger[key] !== undefined)
      details.push(`${key} ${typeof trigger[key] === 'string' ? trigger[key] : JSON.stringify(trigger[key])}`);
  }
  if (isObject(trigger.calendars)) {
    for (const [key, value] of Object.entries(trigger.calendars)) details.push(`${key} ${String(value)}`);
  }
  const interval = trigger.schedule_interval;
  if (interval !== undefined) {
    if (typeof interval === 'string') return { text: say('start.schedule', { rule: interval }), details };
    if (isObject(interval) && typeof interval.rule === 'string') {
      return {
        text:
          typeof interval.tz === 'string'
            ? say('start.scheduleTz', { rule: interval.rule, tz: interval.tz })
            : say('start.schedule', { rule: interval.rule }),
        details
      };
    }
    return { text: say('start.schedule', { rule: JSON.stringify(interval) }), details };
  }
  if (isObject(trigger.server)) {
    const server = trigger.server;
    const method = typeof server.method === 'string' ? server.method.toUpperCase() : 'POST';
    const declared = config?.servers.find(item => item.id === server.id);
    const route = `${declared?.endpoint ?? (typeof server.id === 'string' ? `${server.id}:` : '')}${typeof server.path === 'string' ? server.path : ''}`;
    return { text: literal(`${method} ${route}`), details };
  }
  if (type === '@runnerty-trigger-immediate') return { text: say('start.immediate'), details };
  return { text: typeof trigger.id === 'string' ? literal(trigger.id) : say('start.trigger'), details };
}

function chainHeader(chain: Record<string, unknown>, at: (path: JsonPath) => JsonPath): ChainHeader {
  const header: ChainHeader = {
    id: typeof chain.id === 'string' ? chain.id : null,
    customValues: isObject(chain.custom_values) ? Object.keys(chain.custom_values).length : 0,
    defaultsProcesses: isObject(chain.defaults_processes) ? Object.keys(chain.defaults_processes) : [],
    notifications: notificationCounts(chain.notifications),
    deadlines: (Array.isArray(chain.deadlines) ? chain.deadlines : []).map((deadline, index) =>
      withText({ path: at(['deadlines', index]) }, { text: deadlineText(deadline) })
    ),
    otherKeys: Object.keys(chain).filter(key => !CHAIN_VISUAL_KEYS.has(key))
  };
  if (typeof chain.name === 'string') header.name = chain.name;
  const copy: [keyof ChainHeader, string][] = [
    ['namespace', 'namespace'],
    ['queue', 'queue'],
    ['priority', 'priority'],
    ['disable', 'disable'],
    ['ignoreOnConcurrence', 'ignore_on_concurrence'],
    ['execId', 'execId'],
    ['retries', 'retries'],
    ['retryDelay', 'retry_delay'],
    ['meta', 'meta']
  ];
  for (const [name, key] of copy)
    if (chain[key] !== undefined) (header as unknown as Record<string, unknown>)[name] = chain[key];
  if (chain.iterable !== undefined) {
    header.iterable = {
      mode: chain.iterable,
      ...(chain.max_parallel !== undefined ? { maxParallel: chain.max_parallel } : {}),
      ...(chain.input !== undefined ? { input: chain.input } : {})
    };
  }
  return header;
}

function deadlineText(deadline: unknown): ModelText {
  if (!isObject(deadline)) return literal(String(JSON.stringify(deadline)));
  const parts: ModelText[] = [say('deadline.at', { at: String(deadline.at) })];
  if (deadline.tz !== undefined) parts.push(literal(`(${String(deadline.tz)})`));
  if (deadline.within !== undefined) parts.push(say('deadline.within', { within: String(deadline.within) }));
  return say('common.text', { text: list(parts, 'space') });
}

/** A graph element by key. */
export function graphNode(graph: ChainGraph, key: string): GraphNode | undefined {
  return graph.nodes.find(node => node.key === key);
}
