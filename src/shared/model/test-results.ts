/**
 * What a run of `runnerty test` gives (`TestCaseResult.result`, a `TestCaseOutcome`), turned into what the Studio
 * needs: an `expect` the same run satisfies, the coverage of the plan by the tests, and the states to paint on the
 * graph of the chain.
 *
 * How the CLI compares (runnerty 4, lib/test/expect.ts): only what `expect` names is examined; objects key by key
 * (only the keys written); lists with their length and by position; scalars with their type. `received` written as
 * an object is compared with the LAST execution (a list: with every execution). A notification expected is matched
 * by any notification sent that has its keys with its values.
 */
import type {
  ProcessRunStatus,
  TestCaseOutcome,
  TestCaseResult,
  TestNotification,
  TestProcessOutcome,
  TestRowOutcome
} from '../api.ts';
import { deepEqual, isObject } from '../jsonedit.ts';
import { indexChain, type ProcessEntry } from './chain.ts';
import type { ChainGraph } from './graph.ts';
import { say, textOf, withText, type Texted } from './messages.ts';
import type { ProjectModel } from './project.ts';
import { testFiles, type TestCaseInfo } from './tests.ts';

// ───────────────────────────── expect from a result ─────────────────────────────

/**
 * How much of the run an `expect` asserts. Each level has the ones before it:
 *  - `status`: the chain's status, each process's status (with `ignored_by`), each row's status and its processes';
 *  - `received`: + `attempts` and what the executor got in its last execution (`received`);
 *  - `outputs`: + `outputs`, `msg_output`, `err_output`;
 *  - `notifications`: + the notifications sent.
 */
export type ExpectDetail = 'status' | 'received' | 'outputs' | 'notifications';

export interface ExpectFlags {
  attempts?: boolean;
  received?: boolean;
  outputs?: boolean;
  /** `msg_output` and `err_output`. */
  messages?: boolean;
  /** Rows of the for_each processes (default true). */
  rows?: boolean;
  notifications?: boolean;
}

export interface ExpectOptions {
  /** A level (default `status`) or the flags one by one. */
  include?: ExpectDetail | ExpectFlags;
  /** Only these process ids (main and row processes); default every process. */
  processes?: string[];
  /** With notifications: which ones, as indices of `outcome.notifications` (default all; repeated ones once). */
  notifications?: number[];
  /**
   * The params of a notification to assert besides `event`, `chain`, `process` and `notifier`: all of them (true,
   * the default), none (false), or these names (`["message"]`).
   */
  notificationParams?: boolean | string[];
  /**
   * Leave out every value that contains one of these texts — give the project's absolute folder: a path of this
   * machine (a `@FILE` in `received`) would make the test pass only here. In a list the whole list is left out
   * (lists compare whole).
   */
  omitContaining?: string[];
}

const LEVELS: Record<ExpectDetail, Required<ExpectFlags>> = {
  status: { attempts: false, received: false, outputs: false, messages: false, rows: true, notifications: false },
  received: { attempts: true, received: true, outputs: false, messages: false, rows: true, notifications: false },
  outputs: { attempts: true, received: true, outputs: true, messages: true, rows: true, notifications: false },
  notifications: { attempts: true, received: true, outputs: true, messages: true, rows: true, notifications: true }
};

const DROP = Symbol('drop');

/**
 * The run of `CHAIN/PROCESS` or of an iterable chain: a list of rows, and no `processes` (the CLI's own test).
 * (`TestCaseOutcome.processes` is typed as always there; such a result has none.)
 */
export function isRowsList(outcome: TestCaseOutcome): boolean {
  return Array.isArray(outcome.rows) && !Object.hasOwn(outcome, 'processes');
}

/** A value without the parts that contain an omitted text (DROP when the value itself must go). */
function clean(value: unknown, omit: string[]): unknown {
  if (omit.length === 0) return value;
  if (typeof value === 'string') return omit.some(text => text !== '' && value.includes(text)) ? DROP : value;
  if (Array.isArray(value)) {
    const items = value.map(item => clean(item, omit));
    return items.includes(DROP) ? DROP : items;
  }
  if (isObject(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const kept = clean(item, omit);
      if (kept !== DROP) result[key] = kept;
    }
    return result;
  }
  return value;
}

interface Context {
  flags: Required<ExpectFlags>;
  only: Set<string> | null;
  omit: string[];
}

function processExpect(process: TestProcessOutcome, context: Context): unknown {
  const { flags, omit } = context;
  const expected: Record<string, unknown> = { status: process.status };
  if (process.ignored_by !== undefined) expected.ignored_by = process.ignored_by;
  if (flags.attempts && typeof process.attempts === 'number') expected.attempts = process.attempts;
  if (flags.received && Array.isArray(process.received) && process.received.length > 0) {
    const last = clean(process.received[process.received.length - 1], omit);
    if (last !== DROP && !(isObject(last) && Object.keys(last).length === 0)) expected.received = last;
  }
  if (flags.outputs && isObject(process.outputs) && Object.keys(process.outputs).length > 0) {
    const outputs = clean(process.outputs, omit);
    if (isObject(outputs) && Object.keys(outputs).length > 0) expected.outputs = outputs;
  }
  if (flags.messages) {
    for (const key of ['msg_output', 'err_output'] as const) {
      const text = process[key];
      if (text === undefined || text === '') continue;
      const kept = clean(text, omit);
      if (kept !== DROP) expected[key] = kept;
    }
  }
  return Object.keys(expected).length === 1 ? process.status : expected;
}

function processesExpect(
  processes: Record<string, TestProcessOutcome> | undefined,
  context: Context
): Record<string, unknown> | undefined {
  if (!isObject(processes)) return undefined;
  const result: Record<string, unknown> = {};
  for (const [id, process] of Object.entries(processes)) {
    if (context.only && !context.only.has(id)) continue;
    if (!isObject(process)) continue;
    result[id] = processExpect(process, context);
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function rowExpect(row: TestRowOutcome, context: Context): unknown {
  const expected: Record<string, unknown> = { status: row.status };
  const processes = processesExpect(row.processes, context);
  if (processes) expected.processes = processes;
  const rows = isObject(row.rows) ? rowsByProcess(row.rows, context) : undefined;
  if (rows) expected.rows = rows;
  return Object.keys(expected).length === 1 ? row.status : expected;
}

function rowsByProcess(
  rows: Record<string, TestRowOutcome[]>,
  context: Context
): Record<string, unknown[]> | undefined {
  const result: Record<string, unknown[]> = {};
  for (const [id, list] of Object.entries(rows)) {
    if (!Array.isArray(list)) continue;
    result[id] = list.map(row => rowExpect(row, context));
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

const IDENTITY = ['event', 'chain', 'process', 'notifier'];

function notificationExpect(
  notification: TestNotification,
  params: boolean | string[],
  omit: string[]
): Record<string, unknown> {
  const expected: Record<string, unknown> = {};
  for (const key of IDENTITY) if (notification[key] !== undefined) expected[key] = notification[key];
  for (const [key, value] of Object.entries(notification)) {
    if (IDENTITY.includes(key) || value === undefined) continue;
    if (params === false || (Array.isArray(params) && !params.includes(key))) continue;
    expected[key] = value;
  }
  const kept = clean(expected, omit);
  return isObject(kept) ? kept : {};
}

/**
 * An `expect` that the run of a case satisfies, to write into the case (`setExpectation(doc, i, [], expect)`):
 * the same run passes it. What it asserts is chosen with `include` (a level or flags), `processes`,
 * `notifications`, `notificationParams`; `omitContaining` leaves out what only holds on this machine.
 *
 * Processes in the order of the result; a process expected as its status text when nothing else is asserted of it.
 * The run of `CHAIN/PROCESS` or of an iterable chain is a list of rows: `rows` is then that list, and there are no
 * `processes`.
 */
export function expectFromOutcome(outcome: TestCaseOutcome, options: ExpectOptions = {}): Record<string, unknown> {
  const include = options.include ?? 'status';
  const flags: Required<ExpectFlags> =
    typeof include === 'string'
      ? LEVELS[include]
      : {
          attempts: include.attempts ?? false,
          received: include.received ?? false,
          outputs: include.outputs ?? false,
          messages: include.messages ?? false,
          rows: include.rows ?? true,
          notifications: include.notifications ?? false
        };
  const context: Context = {
    flags,
    only: options.processes ? new Set(options.processes) : null,
    omit: (options.omitContaining ?? []).filter(text => text !== '')
  };
  const expected: Record<string, unknown> = { status: outcome.status };
  const rowsList = isRowsList(outcome);
  if (!rowsList) {
    const processes = processesExpect(outcome.processes, context);
    if (processes) expected.processes = processes;
  }
  if (flags.rows) {
    if (rowsList) expected.rows = (outcome.rows as TestRowOutcome[]).map(row => rowExpect(row, context));
    else if (isObject(outcome.rows)) {
      const rows = rowsByProcess(outcome.rows as Record<string, TestRowOutcome[]>, context);
      if (rows) expected.rows = rows;
    }
  }
  if (flags.notifications && Array.isArray(outcome.notifications)) {
    const chosen = options.notifications
      ? options.notifications.filter(index => index >= 0 && index < outcome.notifications.length)
      : outcome.notifications.map((_, index) => index);
    const list: Record<string, unknown>[] = [];
    for (const index of chosen) {
      const item = notificationExpect(outcome.notifications[index], options.notificationParams ?? true, context.omit);
      if (Object.keys(item).length > 0 && !list.some(other => deepEqual(other, item))) list.push(item);
    }
    if (list.length > 0) expected.notifications = list;
  }
  return expected;
}

// ───────────────────────────── Coverage ─────────────────────────────

export interface ProcessCoverage {
  /** Node key in the graph (`ID`, `CONTAINER/ID`). */
  key: string;
  id: string;
  /** In how many cases its executor has an answer (`*` counts). */
  simulated: number;
  /** In how many cases `expect` says something of it (`processes`, or the `processes` of its rows). */
  asserted: number;
  /** With results: in how many cases its executor was called… */
  ran?: number;
  /** …it ended, failed, was left out (in any of its rows, for a row process), or never got to run. */
  ended?: number;
  failed?: number;
  ignored?: number;
  notRun?: number;
}

export interface ChainCoverage {
  chain: string;
  fileId: string;
  cases: { fileId: string; index: number; name: string; target: string }[];
  /** Every process that runs an executor (main processes, sequence steps, rows), in the order of the chain. */
  processes: ProcessCoverage[];
  /** With results: keys of the processes that no case ran. */
  neverRun?: string[];
}

export interface TestCoverage {
  chains: ChainCoverage[];
  /** Ids of the chains no case runs. */
  untested: string[];
  /** Results that match no case of the project (a file or case gone since the run). */
  unmatched: number;
}

/** The processes of a chain that run an executor (a for_each with `processes` does not). */
function executing(chain: unknown): ProcessEntry[] {
  const index = indexChain(chain);
  return [...index.byKey.values()].filter(entry => entry.forEach !== 'container' && entry.id !== '');
}

/** What the expectation of a case says of a process key (by its entry). */
function asserts(info: TestCaseInfo, entry: ProcessEntry): boolean {
  const expected = info.effective.expect;
  if (!isObject(expected)) return false;
  const inRows = (rows: unknown): boolean =>
    Array.isArray(rows) &&
    rows.some(row => isObject(row) && isObject(row.processes) && Object.hasOwn(row.processes, entry.id));
  if (info.forEach !== undefined) {
    if (entry.scope === info.forEach) return inRows(expected.rows);
    return entry.key === info.forEach && entry.forEach === 'perRow' && inRows(expected.rows);
  }
  if (entry.scope === null) {
    if (isObject(expected.processes) && Object.hasOwn(expected.processes, entry.id)) return true;
    if (entry.forEach === 'perRow' && isObject(expected.rows)) return inRows(expected.rows[entry.id]);
    return Array.isArray(expected.rows) && inRows(expected.rows);
  }
  return isObject(expected.rows) && inRows(expected.rows[entry.scope]);
}

/** The outcomes of a process key in a result (one per execution of its scope: one, or one per row). */
function outcomesOf(outcome: TestCaseOutcome, info: TestCaseInfo, entry: ProcessEntry): TestProcessOutcome[] {
  const found: TestProcessOutcome[] = [];
  const add = (value: unknown): void => {
    if (isObject(value)) found.push(value as TestProcessOutcome);
  };
  const ofRows = (rows: unknown): void => {
    if (Array.isArray(rows))
      for (const row of rows) if (isObject(row) && isObject(row.processes)) add(row.processes[entry.id]);
  };
  const rowsList = isRowsList(outcome);
  if (info.forEach !== undefined) {
    if (entry.scope === info.forEach || (entry.key === info.forEach && entry.forEach === 'perRow'))
      ofRows(outcome.rows);
    return found;
  }
  if (rowsList) {
    if (entry.scope === null) ofRows(outcome.rows);
    return found;
  }
  const rows = isObject(outcome.rows) ? (outcome.rows as Record<string, unknown>) : {};
  if (entry.scope === null) {
    if (entry.forEach === 'perRow') ofRows(rows[entry.id]);
    else if (isObject(outcome.processes)) add(outcome.processes[entry.id]);
  } else ofRows(rows[entry.scope]);
  return found;
}

/**
 * How the tests cover the plan: per chain, its cases and, per process, in how many cases it is simulated and
 * asserted; with `results` (of `runnerty test`), in how many it ran, ended, failed, was ignored, never got to
 * run, and which processes no case ran. Results are matched to cases by file and name (in order, for repeated
 * names).
 */
export function testCoverage(project: ProjectModel, results?: TestCaseResult[]): TestCoverage {
  const files = testFiles(project);
  const cases = files.flatMap(file => file.cases);
  // Results by case: file id + name, in order.
  const outcomes = new Map<TestCaseInfo, TestCaseOutcome | null>();
  let unmatched = 0;
  if (results) {
    const used = new Set<TestCaseInfo>();
    for (const result of results) {
      const match = cases.find(item => !used.has(item) && item.fileId === result.fileId && item.name === result.name);
      if (!match) {
        unmatched++;
        continue;
      }
      used.add(match);
      outcomes.set(match, isObject(result.result) ? result.result : null);
    }
  }
  const chains: ChainCoverage[] = [];
  const untested: string[] = [];
  for (const chain of project.chains) {
    if (!chain.id) continue;
    const own = cases.filter(item => item.chain === chain.id);
    if (own.length === 0) untested.push(chain.id);
    const processes: ProcessCoverage[] = executing(chain.value).map(entry => {
      const coverage: ProcessCoverage = { key: entry.key, id: entry.id, simulated: 0, asserted: 0 };
      if (results) Object.assign(coverage, { ran: 0, ended: 0, failed: 0, ignored: 0, notRun: 0 });
      for (const item of own) {
        const runs =
          item.forEach === undefined ||
          entry.scope === item.forEach ||
          (entry.key === item.forEach && entry.forEach === 'perRow');
        if (!runs) continue;
        const simulate = isObject(item.effective.simulate) ? item.effective.simulate : {};
        const answer = Object.hasOwn(simulate, entry.id) ? simulate[entry.id] : simulate['*'];
        if (answer !== undefined && answer !== null) coverage.simulated++;
        if (asserts(item, entry)) coverage.asserted++;
        const outcome = outcomes.get(item);
        if (!results || !outcome) continue;
        const states = outcomesOf(outcome, item, entry);
        const statuses = states.map(state => state.status);
        if (states.some(state => (state.attempts ?? 0) > 0 || state.status === 'end' || state.status === 'error'))
          coverage.ran!++;
        if (statuses.includes('end')) coverage.ended!++;
        if (statuses.includes('error')) coverage.failed!++;
        if (statuses.includes('ignored')) coverage.ignored!++;
        if (statuses.length === 0 || statuses.every(status => status === 'not run')) coverage.notRun!++;
      }
      return coverage;
    });
    const result: ChainCoverage = {
      chain: chain.id,
      fileId: chain.fileId,
      cases: own.map(item => ({ fileId: item.fileId, index: item.index, name: item.name, target: item.target! })),
      processes
    };
    if (results) result.neverRun = processes.filter(item => item.ran === 0).map(item => item.key);
    chains.push(result);
  }
  return { chains, untested, unmatched };
}

// ───────────────────────────── On the graph ─────────────────────────────

/** What a test run says about one node (the web wraps it in its `NodeRunState`). */
/** `texts.reason`: set when the reason is words of the Studio (`no rows`, `row N: …`), not of the engine. */
export interface TestNodeState extends Texted {
  /** `end`, `error`, `ignored`, `skipped` (`not run`: the chain never got to it), `unknown`. */
  status: ProcessRunStatus;
  /** `when` for a process left out by its `when`; the error of a failed one; `row N: …` for a row process. */
  reason?: string;
  /** Times its executor was called (a row process: the most of its rows). */
  attempts?: number;
  /** Row processes and for_each nodes: how many rows are in each state. */
  counts?: Partial<Record<ProcessRunStatus, number>>;
}

export interface TestOverlay {
  /** The chain's status (`end`, `error`). */
  status: string;
  /** By node key of the graph. A node the run does not reach has no entry. */
  nodes: Record<string, TestNodeState>;
}

// The worst state first (as the run view orders them).
const WORST_FIRST: ProcessRunStatus[] = [
  'error',
  'unknown',
  'running',
  'retrying',
  'queued',
  'waiting',
  'stopped',
  'skipped',
  'ignored',
  'end'
];

function worstOf(statuses: ProcessRunStatus[]): ProcessRunStatus {
  let best = WORST_FIRST.length - 1;
  for (const status of statuses) best = Math.min(best, WORST_FIRST.indexOf(status));
  return WORST_FIRST[best];
}

/** A status of `runnerty test` as a run status. */
export function testStatusOf(status: unknown): ProcessRunStatus {
  if (status === 'end' || status === 'error' || status === 'ignored') return status;
  if (status === 'not run') return 'skipped';
  return 'unknown';
}

function stateOf(process: TestProcessOutcome): TestNodeState {
  const state: TestNodeState = { status: testStatusOf(process.status) };
  if (process.status === 'ignored' && process.ignored_by) state.reason = String(process.ignored_by);
  else if (process.status === 'error' && process.err_output) state.reason = String(process.err_output);
  if (typeof process.attempts === 'number') state.attempts = process.attempts;
  return state;
}

/** One node for something that ran once per row: the worst state, the counts, the reason of its first worst row. */
function aggregate(states: (TestNodeState | undefined)[]): TestNodeState | undefined {
  const present = states.map((state, row) => ({ state, row })).filter(item => item.state !== undefined);
  if (present.length === 0) return undefined;
  const status = worstOf(present.map(item => item.state!.status));
  const counts: Partial<Record<ProcessRunStatus, number>> = {};
  for (const { state } of present) counts[state!.status] = (counts[state!.status] ?? 0) + 1;
  const node: TestNodeState = { status, counts };
  const first = present.find(item => item.state!.status === status)!;
  if (first.state!.reason)
    withText(node, {
      reason: say('testRun.rowReason', { row: String(first.row + 1), reason: textOf(first.state!, 'reason') })
    });
  const attempts = present.map(item => item.state!.attempts).filter((value): value is number => value !== undefined);
  if (attempts.length > 0) node.attempts = Math.max(...attempts);
  return node;
}

function rowStatus(row: TestRowOutcome): TestNodeState {
  return { status: testStatusOf(row.status) };
}

/**
 * The result of a case painted on the graph of its chain: by node key, each process's state (`not run` →
 * `skipped`; `ignored` with reason `when`); a row process (`CONTAINER/ID`) gets the worst state across the rows
 * with the counts; a for_each container (and a per-row for_each) gets the states of its rows (no rows: `end`,
 * reason `no rows`; rows that never ran: `skipped`). For `CHAIN/PROCESS` only that for_each and its rows are
 * painted; for an iterable chain each process aggregates its iterations.
 */
export function outcomeOverlay(graph: ChainGraph, outcome: TestCaseOutcome): TestOverlay {
  const nodes: Record<string, TestNodeState> = {};
  const rowsList = isRowsList(outcome);
  const forEachTarget = String(outcome.chain ?? '').split('/')[1];
  const listOf = (value: unknown): TestRowOutcome[] | undefined =>
    Array.isArray(value) ? (value.filter(isObject) as TestRowOutcome[]) : undefined;
  const rowsOf = (id: string): TestRowOutcome[] | undefined => {
    if (rowsList) return forEachTarget === id ? listOf(outcome.rows) : undefined;
    return isObject(outcome.rows) ? listOf((outcome.rows as Record<string, unknown>)[id]) : undefined;
  };
  const processState = (rows: TestRowOutcome[], id: string): TestNodeState | undefined =>
    aggregate(rows.map(row => (isObject(row.processes?.[id]) ? stateOf(row.processes![id]) : undefined)));
  const forEachState = (rows: TestRowOutcome[] | undefined): TestNodeState => {
    if (!rows) return { status: 'skipped' };
    if (rows.length === 0)
      return Object.assign(withText({ status: 'end' as ProcessRunStatus }, { reason: say('testRun.noRows') }), {
        counts: {}
      });
    return aggregate(rows.map(rowStatus))!;
  };

  for (const node of graph.nodes) {
    if (node.kind === 'start') continue;
    if (node.kind === 'container') {
      if (rowsList && forEachTarget !== node.id) continue;
      const rows = rowsOf(node.id);
      nodes[node.key] = forEachState(rows);
      for (const child of node.children) {
        const id = child.slice(node.key.length + 1);
        const state = rows ? processState(rows, id) : undefined;
        if (state) nodes[child] = state;
        else if (!rows || rows.length > 0) nodes[child] = { status: 'skipped' };
      }
      continue;
    }
    if (node.parent !== undefined) continue;
    if (node.perRow) {
      if (rowsList && forEachTarget !== node.id) continue;
      const rows = rowsOf(node.id);
      const state = rows && rows.length > 0 ? processState(rows, node.id) : undefined;
      nodes[node.key] = state ?? forEachState(rows);
      continue;
    }
    if (rowsList) {
      // An iterable chain: each process across its iterations.
      if (forEachTarget !== undefined) continue;
      const state = processState(listOf(outcome.rows) ?? [], node.id);
      if (state) nodes[node.key] = state;
      continue;
    }
    const process = isObject(outcome.processes) ? outcome.processes[node.id] : undefined;
    if (isObject(process)) nodes[node.key] = stateOf(process);
  }
  return { status: String(outcome.status), nodes };
}
