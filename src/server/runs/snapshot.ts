import type {
  ChainRunStatus,
  ForEachRunState,
  ProcessRunState,
  ProcessRunStatus,
  RowRunState,
  RunScalar
} from '../../shared/api.ts';
import { setReason, withReason, type Said } from '../text.ts';
import type { ChainShape, ForEachShape, ProcessShape } from './chain-shape.ts';
import { RunReason } from './reasons.ts';

/**
 * From what the engine answers (`GET /chain/:id/:id_main`, with the fields of fields.ts) to the states of the
 * contract. The trust rule: a state is only one the engine reported. What cannot be read is `unknown`, with why.
 *
 * Engine statuses: process `stop | running | end | error | ignored` (+ `queued`, `ignore_reason`, `retries_count`;
 * a retry in progress stays `running`), chain `stop | running | end | error` (a chain retry passes by `stop`).
 */

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** Biggest msg_output / err_output kept in a snapshot (they travel to the browser with every change). */
export const MAX_OUTPUT_CHARS = 64 * 1024;

function capped(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  if (value.length <= MAX_OUTPUT_CHARS) return value;
  return `${value.slice(0, MAX_OUTPUT_CHARS)}\n… (${value.length - MAX_OUTPUT_CHARS} more characters not shown)`;
}

export const FINAL_PROCESS_STATES: ReadonlySet<ProcessRunStatus> = new Set([
  'end',
  'error',
  'ignored',
  'skipped',
  'stopped'
]);
const FINAL_ROW_STATES: ReadonlySet<RowRunState['status']> = new Set(['end', 'error', 'stopped']);
const FINAL_FOR_EACH_STATES: ReadonlySet<ForEachRunState['status']> = new Set([
  'end',
  'error',
  'stopped',
  'skipped',
  'ignored'
]);

interface ProcessContext {
  /** `--until` of the run: a process it left out is `end` without start time. */
  until?: string;
  /** `--force_process` of the run: the processes it leaves out are `end` without start time too. */
  forceProcess?: string;
  /** The execution the process belongs to was stopped. */
  stopped: boolean;
  /** The execution the process belongs to is over (end/error). */
  over: boolean;
  /** `execution_files` of the execution. */
  files: unknown;
}

function scalarOutputs(value: unknown): Record<string, RunScalar> | undefined {
  if (!isObject(value)) return undefined;
  const outputs: Record<string, RunScalar> = {};
  for (const [name, output] of Object.entries(value)) {
    if (output === null || ['string', 'number', 'boolean'].includes(typeof output)) outputs[name] = output as RunScalar;
  }
  return Object.keys(outputs).length ? outputs : undefined;
}

function processFiles(shape: ProcessShape, files: unknown): { name: string; path: string }[] | undefined {
  const own = isObject(files) ? files[shape.id] : undefined;
  if (!isObject(own)) return undefined;
  const result: { name: string; path: string }[] = [];
  for (const name of shape.files) {
    const file = own[name];
    if (isObject(file) && typeof file.path === 'string') result.push({ name, path: file.path });
  }
  return result.length ? result : undefined;
}

export function mapProcess(shape: ProcessShape, raw: Raw | undefined, context: ProcessContext): ProcessRunState {
  const state: ProcessRunState = { id: shape.id, status: 'unknown' };
  if (!raw) {
    return setReason(state, RunReason.processNotReported());
  }
  const startedAt = text(raw.started_at);
  const endedAt = text(raw.ended_at);
  const retriesCount = count(raw.retries_count);
  const status = raw.status;
  switch (status) {
    case 'running':
      state.status = retriesCount && retriesCount > 0 ? 'retrying' : 'running';
      break;
    case 'end':
      if (startedAt) state.status = 'end';
      else if (context.until) {
        // The engine marks what --until leaves out as ended, without ever starting it.
        state.status = 'skipped';
        state.reason = 'until';
      } else if (context.forceProcess) {
        // And what --force_process leaves out (all but that process and, with its dependents, them).
        state.status = 'skipped';
        state.reason = 'force_process';
      } else {
        setReason(state, RunReason.endedWithoutStart());
      }
      break;
    case 'error':
      state.status = 'error';
      if (raw.expectation_failed !== undefined && raw.expectation_failed !== false) state.reason = 'expect';
      else if (raw.childs_chains_status === 'error') setReason(state, RunReason.rowsFailed());
      break;
    case 'ignored':
      state.status = 'ignored';
      if (text(raw.ignore_reason)) state.reason = text(raw.ignore_reason);
      break;
    case 'stop':
      if (context.stopped) state.status = 'stopped';
      else if (raw.queued === true) state.status = 'queued';
      else {
        state.status = 'waiting';
        if (context.over) setReason(state, RunReason.didNotRun());
      }
      break;
    default:
      setReason(state, RunReason.engineStatus(JSON.stringify(status)));
  }
  if (startedAt) state.startedAt = startedAt;
  if (endedAt) state.endedAt = endedAt;
  const retries = count(raw.retries);
  if (retries !== undefined) state.retries = retries;
  if (retriesCount !== undefined) state.retriesCount = retriesCount;
  const msgOutput = capped(raw.msg_output);
  if (msgOutput !== undefined) state.msgOutput = msgOutput;
  const errOutput = capped(raw.err_output);
  if (errOutput !== undefined) state.errOutput = errOutput;
  const outputs = scalarOutputs(raw.execute_outputs);
  if (outputs) state.outputs = outputs;
  const files = processFiles(shape, context.files);
  if (files) state.files = files;
  return state;
}

/** Status of a chain as the engine reports it (the main chain, a row, a dependent chain). */
export function chainStatus(raw: Raw, stopRequested: boolean): ChainRunStatus {
  switch (raw.status) {
    case 'running':
      return 'running';
    case 'end':
      return 'end';
    case 'error':
      return 'error';
    case 'stop':
      // A chain retry passes by `stop`; before it starts a chain is `stop` too.
      if (raw.retrying === true || raw.retryStarting === true) return 'running';
      if (stopRequested) return 'stopped';
      return text(raw.started_at) ? 'running' : 'starting';
    default:
      return 'unknown';
  }
}

function mapRow(forEach: ForEachShape, raw: Raw, stopRequested: boolean): RowRunState {
  const startedBy = isObject(raw.startedBy) ? raw.startedBy : {};
  const index = count(startedBy.rowIndex) ?? null;
  const chain = chainStatus(raw, stopRequested);
  const over = chain === 'end' || chain === 'error';
  // A row the engine has not started yet is `stop` without a start time.
  const status = chain === 'starting' ? 'waiting' : chain;
  const byId = new Map(list(raw.processes).map(process => [process.id, process]));
  const row: RowRunState = {
    index,
    status,
    processes: forEach.processes.map(process =>
      mapProcess(process, byId.get(process.id), { stopped: status === 'stopped', over, files: raw.execution_files })
    )
  };
  if (forEach.itemKey && (typeof raw.execId === 'string' || typeof raw.execId === 'number')) {
    row.key = String(raw.execId);
  }
  if (text(raw.started_at)) row.startedAt = text(raw.started_at);
  if (text(raw.ended_at)) row.endedAt = text(raw.ended_at);
  return row;
}

function mapForEach(
  shape: ChainShape,
  forEach: ForEachShape,
  from: Raw | undefined,
  context: { until?: string; forceProcess?: string; over: boolean; stopped: boolean; stopRequested: boolean }
): ForEachRunState {
  const chainOver = context.over || context.stopped;
  const stopRequested = context.stopRequested;
  const state: ForEachRunState = { id: forEach.id, from: forEach.from, status: 'unknown', failed: 0, rows: [] };
  if (!from) {
    return setReason(state, RunReason.fromNotReported(forEach.from));
  }
  const children = Array.isArray(from.childs_chains) ? from.childs_chains : [];
  // Rows of every for_each over `from` (and chains it starts) are mixed: only the ones of this for_each count.
  const own = children.filter(isObject).filter(child => child.id === forEach.rowsChainId);
  const unmatched = children.filter(child => !isObject(child) || typeof child.id !== 'string').length;
  state.rows = own
    .map(child => mapRow(forEach, child, stopRequested))
    .sort((a, b) => (a.index ?? Number.MAX_SAFE_INTEGER) - (b.index ?? Number.MAX_SAFE_INTEGER));
  state.failed = state.rows.filter(row => row.status === 'error').length;

  const alone = shape.forEach.filter(other => other.from === forEach.from).length === 1;
  const producer = from.childs_chains_status;
  const total = count(from.childs_chains_total);
  const pending = count(from.childs_chains_pending);
  if (alone) {
    if (total !== undefined) state.total = total;
    if (pending !== undefined) state.pending = pending;
  }

  switch (producer) {
    case 'running':
      state.status = 'running';
      break;
    case 'end':
      state.status = 'end';
      if (!alone) state.total = state.rows.length;
      break;
    case 'error':
      if (alone || state.failed > 0) state.status = 'error';
      else if ((count(from.childs_chains_aborted) ?? 0) > 0) {
        setReason(state, RunReason.rowsAborted(forEach.from));
      } else state.status = 'end';
      if (!alone) state.total = state.rows.length;
      break;
    case 'stop':
      state.status = 'stopped';
      break;
    case undefined:
      // No rows started (yet): what follows comes from the state the engine reported for `from`.
      noRows(state, forEach, from, { ...context, files: undefined }, chainOver);
      break;
    default:
      setReason(state, RunReason.rowsStatus(JSON.stringify(producer)));
  }
  if (unmatched) {
    setReason(state, RunReason.rowsUnmatched(unmatched, forEach.from));
  }
  return state;
}

function noRows(
  state: ForEachRunState,
  forEach: ForEachShape,
  from: Raw,
  context: ProcessContext,
  chainOver: boolean
): void {
  const fromState = mapProcess({ id: forEach.from, outputs: [], files: [] }, from, context);
  switch (fromState.status) {
    case 'end':
      // Once the whole chain is over and `from` ended, there were none.
      if (chainOver) {
        state.status = 'end';
        state.total = 0;
      } else state.status = 'waiting';
      break;
    case 'skipped':
      state.status = 'skipped';
      setReason(
        state,
        fromState.reason
          ? RunReason.fromLeftOut(forEach.from, fromState.reason)
          : `${forEach.from} was left out by the run: no rows ran.`
      );
      break;
    case 'ignored':
      state.status = 'ignored';
      setReason(
        state,
        fromState.reason
          ? RunReason.fromIgnoredBecause(forEach.from, fromState.reason)
          : RunReason.fromIgnored(forEach.from)
      );
      break;
    case 'error':
      state.status = 'skipped';
      setReason(state, RunReason.fromFailed(forEach.from));
      break;
    case 'waiting':
      // While the run goes on, `from` may still run.
      if (chainOver) {
        state.status = 'skipped';
        setReason(state, RunReason.fromDidNotRun(forEach.from));
      } else state.status = 'waiting';
      break;
    case 'stopped':
      state.status = 'stopped';
      setReason(state, RunReason.fromStopped(forEach.from));
      break;
    case 'unknown':
      // (the reason of `from`, with its code)
      state.reason = fromState.reason;
      if (fromState.reasonCode) state.reasonCode = fromState.reasonCode;
      if (fromState.reasonParams) state.reasonParams = fromState.reasonParams;
      break;
    default:
      // queued, running or retrying: the rows may still come.
      state.status = 'waiting';
  }
}

export interface Observation {
  status: ChainRunStatus;
  executionId?: string;
  uniqueId?: string;
  startedAt?: string;
  endedAt?: string;
  processes: ProcessRunState[];
  forEach: ForEachRunState[];
  /** The chain is over (or stopped) and nothing of it runs or waits any more. */
  finished: boolean;
}

/** Everything is waiting: before the engine has answered. */
export function initialObservation(shape: ChainShape): Pick<Observation, 'processes' | 'forEach'> {
  return {
    processes: shape.processes.map(process => ({ id: process.id, status: 'waiting' })),
    forEach: shape.forEach.map(forEach => ({
      id: forEach.id,
      from: forEach.from,
      status: 'waiting',
      failed: 0,
      rows: []
    }))
  };
}

export interface ObserveOptions {
  until?: string;
  forceProcess?: string;
  stopRequested: boolean;
}

export function observe(shape: ChainShape, raw: Raw, options: ObserveOptions): Observation {
  const status = chainStatus(raw, options.stopRequested);
  const over = status === 'end' || status === 'error';
  const stopped = status === 'stopped';
  const byId = new Map(list(raw.processes).map(process => [process.id, process]));
  const processes = shape.processes.map(process =>
    mapProcess(process, byId.get(process.id), {
      until: options.until,
      forceProcess: options.forceProcess,
      stopped,
      over,
      files: raw.execution_files
    })
  );
  const forEach = shape.forEach.map(item =>
    mapForEach(shape, item, byId.get(item.from), {
      until: options.until,
      forceProcess: options.forceProcess,
      over,
      stopped,
      stopRequested: options.stopRequested
    })
  );

  const rowsBusy = [...byId.values()].some(
    process => process.childs_chains_status === 'running' || (count(process.childs_chains_pending) ?? 0) > 0
  );
  const retrying = raw.retrying === true || raw.retryStarting === true;
  let finished = false;
  if (over) finished = !retrying && !rowsBusy && Boolean(text(raw.ended_at));
  else if (stopped) {
    const busy = (state: ProcessRunState) => state.status === 'running' || state.status === 'retrying';
    finished =
      !processes.some(busy) &&
      !forEach.some(item => item.rows.some(row => row.status === 'running' || row.processes.some(busy)));
  }

  const observation: Observation = { status, processes, forEach, finished };
  if (text(raw.executionId)) observation.executionId = text(raw.executionId);
  if (text(raw.uId)) observation.uniqueId = text(raw.uId);
  if (text(raw.started_at)) observation.startedAt = text(raw.started_at);
  if (text(raw.ended_at)) observation.endedAt = text(raw.ended_at);
  return observation;
}

/**
 * The Studio lost the engine before the last read: what had not been seen in a final state is `unknown`.
 * Final states the engine did report are kept.
 */
export function degrade(
  state: Pick<Observation, 'processes' | 'forEach'>,
  reason: Said | string
): Pick<Observation, 'processes' | 'forEach'> {
  const process = (item: ProcessRunState): ProcessRunState =>
    FINAL_PROCESS_STATES.has(item.status) ? item : withReason({ ...item, status: 'unknown' }, reason);
  return {
    processes: state.processes.map(process),
    forEach: state.forEach.map(item => {
      const rows = item.rows.map(row =>
        FINAL_ROW_STATES.has(row.status)
          ? { ...row, processes: row.processes.map(process) }
          : withReason({ ...row, status: 'unknown' as const, processes: row.processes.map(process) }, reason)
      );
      return FINAL_FOR_EACH_STATES.has(item.status)
        ? { ...item, rows }
        : withReason({ ...item, status: 'unknown' as const, rows }, reason);
    })
  };
}
