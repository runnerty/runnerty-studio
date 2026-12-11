/**
 * How the registry's rows are read and painted. States and reasons are the engine's own (references/scheduler.md):
 * a firing is `pending`, `claimed`, `running`, `end`, `error`, `skipped (reason)` or `interrupted (reason)`; a step
 * (one attempt of a process) is `waiting`, `running`, `end`, `failed`, `error`, `not_started`, `interrupted` or
 * `kept`. Nothing is guessed: a process without a step gets no state on the graph.
 */
import type {
  DeadlineCheck,
  Firing,
  FiringStep,
  ForEachRunState,
  ProcessRunState,
  ProcessRunStatus,
  RowRunState,
  RunSnapshot
} from '../../../shared/api.ts';
import type { DotStatus, Tone } from '../../ui/index.ts';
import { getT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';
import { number } from '../../lib/format.ts';

export const MISSED_REASONS = ['missed', 'expired', 'superseded'];

export function isMissed(f: Firing): boolean {
  return f.state === 'skipped' && MISSED_REASONS.includes(f.reason ?? '');
}

export function isInterrupted(f: Firing): boolean {
  return f.state === 'interrupted';
}

const FIRING_STATES = {
  pending: 'firingState.pending',
  claimed: 'firingState.claimed',
  running: 'firingState.running',
  end: 'firingState.end',
  error: 'firingState.error',
  skipped: 'firingState.skipped',
  interrupted: 'firingState.interrupted'
} as const satisfies Record<string, MessageKey<'scheduler'>>;

const FIRING_ORIGINS = {
  live: 'firingOrigin.live',
  recovered: 'firingOrigin.recovered',
  backfill: 'firingOrigin.backfill',
  event: 'firingOrigin.event'
} as const satisfies Record<string, MessageKey<'scheduler'>>;

const STEP_STATES = {
  waiting: 'stepState.waiting',
  running: 'stepState.running',
  end: 'stepState.end',
  failed: 'stepState.failed',
  error: 'stepState.error',
  not_started: 'stepState.notStarted',
  interrupted: 'stepState.interrupted',
  kept: 'stepState.kept',
  stopped: 'stepState.stopped',
  stop: 'stepState.stopped'
} as const satisfies Record<string, MessageKey<'scheduler'>>;

/** A step's state (`end`, `failed`, `not_started`…) in the active language; an unknown one as it is. */
export function stepStateLabel(state: string): string {
  const key = helpKey(STEP_STATES, state);
  return key ? getT('scheduler')(key) : state;
}

/** A state of the registry in the active language (in English, the engine's own word); an unknown one as it is. */
export function stateLabel(state: string): string {
  const key = helpKey(FIRING_STATES, state);
  return key ? getT('scheduler')(key) : state;
}

/** An origin of the registry (`live`, `recovered`, `backfill`, `event`) in the active language. */
export function originLabel(origin: string): string {
  const key = helpKey(FIRING_ORIGINS, origin);
  return key ? getT('scheduler')(key) : origin;
}

/** `skipped (missed)`, `end`, `interrupted (engine_stopped)`: the reason stays the engine's code. */
export function stateText(state: string, reason?: string | null): string {
  return reason ? `${stateLabel(state)} (${reason})` : stateLabel(state);
}

/** The origin as the CLI prints it: an execution asked for by an event names its trigger. */
export function originText(f: Firing): string {
  if (f.kind === 'event' && !f.origin.startsWith('event')) return `${originLabel('event')} (${f.schedule_key})`;
  const event = /^event \((.*)\)$/.exec(f.origin);
  return event ? `${originLabel('event')} (${event[1]})` : originLabel(f.origin);
}

export function originKind(f: Firing): string {
  return f.kind === 'event' || f.origin.startsWith('event') ? 'event' : f.origin;
}

export function firingTone(state: string, reason?: string | null): Tone {
  if (state === 'end') return 'success';
  if (state === 'error') return 'error';
  if (state === 'running') return 'accent';
  if (state === 'interrupted') return 'warning';
  if (state === 'skipped') return MISSED_REASONS.includes(reason ?? '') ? 'warning' : 'neutral';
  return 'outline';
}

export function firingDot(state: string, reason?: string | null): DotStatus {
  if (state === 'end') return 'end';
  if (state === 'error') return 'error';
  if (state === 'running') return 'running';
  if (state === 'claimed') return 'queued';
  if (state === 'pending') return 'waiting';
  if (state === 'interrupted') return 'unknown';
  if (state === 'skipped') return MISSED_REASONS.includes(reason ?? '') ? 'warning' : 'skipped';
  return 'neutral';
}

const t = getT('scheduler');

/** What each firing state means, from the engine's reference, for tooltips (keys of the `scheduler` namespace). */
const STATE_HELP = {
  pending: 'help.state.pending',
  claimed: 'help.state.claimed',
  running: 'help.state.running',
  end: 'help.state.end',
  error: 'help.state.error',
  skipped: 'help.state.skipped',
  interrupted: 'help.state.interrupted'
} as const satisfies Record<string, MessageKey<'scheduler'>>;

const REASON_HELP = {
  calendar: 'help.reason.calendar',
  superseded: 'help.reason.superseded',
  missed: 'help.reason.missed',
  expired: 'help.reason.expired',
  not_in_plan: 'help.reason.notInPlan',
  concurrence: 'help.reason.concurrence',
  engine_stopped: 'help.reason.engineStopped',
  shutdown_timeout: 'help.reason.shutdownTimeout',
  local_adoption_blocked: 'help.reason.localAdoptionBlocked',
  recovery_blocked: 'help.reason.recoveryBlocked',
  manual: 'help.reason.manual',
  rerun: 'help.reason.rerun',
  local_adoption: 'help.reason.localAdoption',
  resolved: 'help.reason.resolved',
  iterable: 'help.reason.iterable'
} as const satisfies Record<string, MessageKey<'scheduler'>>;

function helpKey<M extends Record<string, MessageKey<'scheduler'>>>(map: M, key: string): M[keyof M] | undefined {
  return Object.hasOwn(map, key) ? map[key as keyof M] : undefined;
}

export function helpOf(state: string, reason?: string | null): string {
  const stateKey = helpKey(STATE_HELP, state);
  const reasonKey = reason ? helpKey(REASON_HELP, reason) : undefined;
  return [stateKey && t(stateKey), reasonKey && t(reasonKey)].filter(Boolean).join(' ');
}

/** A deadline's name from its key: the chain deadline's id, or `trigger ID` for a schedule trigger's `deadline`. */
export function deadlineName(key: string): string {
  const [, name] = key.split('#deadline#');
  if (name !== undefined) return name;
  const trigger = /#([^#]+)#(\d+)#deadline$/.exec(key);
  if (!trigger) return key;
  return `trigger ${trigger[1]}${trigger[2] === '0' ? '' : ` #${trigger[2]}`}`;
}

export interface Check {
  id: number;
  key: string;
  chain: string;
  dueAt: string;
  checkedAt?: string;
  missed: boolean;
  state: string;
  detail?: string;
  firing?: number;
}

/** A deadline check row (its fields are not typed by the contract: read defensively). */
export function readCheck(row: DeadlineCheck, index: number): Check {
  const str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? undefined : String(v));
  const firing = Number(row.firing_id);
  return {
    id: Number(row.id ?? index),
    key: str(row.deadline_key) ?? '',
    chain: str(row.chain_id) ?? '',
    dueAt: str(row.due_at) ?? '',
    checkedAt: str(row.checked_at),
    missed: row.missed === 1 || row.missed === true || row.missed === '1',
    state: str(row.state) ?? '',
    detail: str(row.detail),
    firing: row.firing_id === null || row.firing_id === undefined || Number.isNaN(firing) ? undefined : firing
  };
}

export function checkKind(c: Check): 'met' | 'missed' | 'not expected' | 'other' {
  if (c.missed) return 'missed';
  if (c.state === 'met') return 'met';
  if (c.state === 'not expected') return 'not expected';
  return 'other';
}

export interface FileRow {
  process: string;
  name: string;
  path: string;
  size?: number;
  exists?: boolean;
  state?: string;
  at?: string;
}

export function readFile(row: Record<string, unknown>): FileRow {
  return {
    process: String(row.process_id ?? ''),
    name: String(row.name ?? ''),
    path: String(row.path ?? ''),
    size: typeof row.size === 'number' ? row.size : undefined,
    exists: typeof row.exists === 'boolean' ? row.exists : undefined,
    state: typeof row.state === 'string' ? row.state : undefined,
    at: typeof row.at === 'string' ? row.at : undefined
  };
}

/** `1.2 s` / `1,2 s`: seconds with one decimal, in the active language. */
function tenths(ms: number): string {
  return `${number(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

/** `1.2 s`, `48.0 s`, `3 min 05 s` (`1,2 s` in Spanish). */
export function seconds(from: string | null | undefined, to: string | null | undefined): string {
  if (!from || !to) return '';
  const ms = Date.parse(to) - Date.parse(from);
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 60_000) return tenths(ms);
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${number(Math.floor(m / 60))} h ${String(m % 60).padStart(2, '0')} min`;
}

export function bytes(n: number | undefined): string {
  if (n === undefined) return '';
  const one = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  if (n < 1024) return `${number(n)} B`;
  if (n < 1024 * 1024) return `${number(n / 1024, one)} KB`;
  return `${number(n / 1024 / 1024, one)} MB`;
}

// ───────────────────────────── Steps on the graph ─────────────────────────────

/** A step state as a process state of the run view. */
export function stepStatus(state: string): { status: ProcessRunStatus; reason?: string } {
  switch (state) {
    case 'end':
      return { status: 'end' };
    case 'kept':
      return { status: 'end', reason: t('step.kept') };
    case 'error':
      return { status: 'error' };
    case 'failed':
      return { status: 'retrying', reason: t('step.failed') };
    case 'running':
      return { status: 'running' };
    case 'waiting':
      return { status: 'queued', reason: t('step.waiting') };
    case 'stop':
    case 'stopped':
      return { status: 'stopped', reason: t('step.stopped') };
    case 'not_started':
      return { status: 'skipped', reason: t('step.notStarted') };
    case 'interrupted':
      return { status: 'unknown', reason: t('step.interrupted') };
    default:
      return { status: 'unknown', reason: t('step.other', { state }) };
  }
}

function fromStep(step: FiringStep): ProcessRunState {
  const { status, reason } = stepStatus(step.state);
  const out: ProcessRunState = { id: step.process_id, status };
  const why = [reason, step.error ?? undefined].filter(Boolean).join(': ');
  if (why) out.reason = why;
  if (step.started_at) out.startedAt = step.started_at;
  if (step.finished_at) out.endedAt = step.finished_at;
  if (step.attempt > 1) out.retriesCount = step.attempt - 1;
  return out;
}

/** The last step of each process (the registry's order: by id), in the order they first appear. */
function lastSteps(list: FiringStep[]): FiringStep[] {
  const by = new Map<string, FiringStep>();
  for (const step of [...list].sort((a, b) => a.id - b.id)) by.set(step.process_id, step);
  return [...by.values()];
}

const RANK: ProcessRunStatus[] = [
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

function worstOf(list: ProcessRunStatus[]): ProcessRunStatus | undefined {
  let best: number | undefined;
  for (const s of list) {
    const r = RANK.indexOf(s);
    if (best === undefined || r < best) best = r;
  }
  return best === undefined ? undefined : RANK[best];
}

/**
 * The firing as a run snapshot, for the run view's overlay (`buildOverlay`): the main chain's processes from the
 * last step of each, the rows of each for_each (`CHAIN__FOREACH` executions under the main one) from theirs. A row
 * is one execution: a recovered row (a new execution) shows as another row.
 */
export function snapshotOfFiring(firing: Firing, steps: FiringStep[]): RunSnapshot {
  const main = steps.filter(s => s.chain_id === firing.chain_id && !s.parent_execution_id);
  const processes = lastSteps(main).map(fromStep);
  const prefix = `${firing.chain_id}__`;
  const groups = new Map<string, Map<string, FiringStep[]>>();
  for (const step of steps) {
    if (!step.chain_id.startsWith(prefix) || !step.parent_execution_id) continue;
    const id = step.chain_id.slice(prefix.length);
    const rows = groups.get(id) ?? new Map<string, FiringStep[]>();
    rows.set(step.execution_id, [...(rows.get(step.execution_id) ?? []), step]);
    groups.set(id, rows);
  }
  const forEach: ForEachRunState[] = [...groups.entries()].map(([id, rows]) => {
    const list: RowRunState[] = [...rows.values()].map((rowSteps, index) => {
      const procs = lastSteps(rowSteps).map(fromStep);
      const status = worstOf(procs.map(p => p.status)) ?? 'unknown';
      const starts = rowSteps
        .map(s => s.started_at)
        .filter((v): v is string => Boolean(v))
        .sort();
      const ends = rowSteps
        .map(s => s.finished_at)
        .filter((v): v is string => Boolean(v))
        .sort();
      return {
        index,
        status: status === 'end' ? 'end' : status === 'error' ? 'error' : status === 'running' ? 'running' : 'unknown',
        ...(starts[0] ? { startedAt: starts[0] } : {}),
        ...(ends.length ? { endedAt: ends[ends.length - 1] } : {}),
        processes: procs
      };
    });
    const statuses = list.map(r => r.status);
    const status: ForEachRunState['status'] = statuses.includes('error')
      ? 'error'
      : statuses.includes('unknown')
        ? 'unknown'
        : statuses.includes('running')
          ? 'running'
          : 'end';
    return { id, from: '', status, total: list.length, failed: statuses.filter(s => s === 'error').length, rows: list };
  });
  return {
    id: `firing-${firing.id}`,
    chain: firing.chain_id,
    status:
      firing.state === 'end' || firing.state === 'error' || firing.state === 'running'
        ? firing.state
        : firing.state === 'interrupted'
          ? 'unknown'
          : 'starting',
    observation: 'api',
    startedAt: firing.started_at ?? firing.scheduled_at,
    ...(firing.finished_at ? { endedAt: firing.finished_at } : {}),
    processes,
    forEach,
    revision: steps.length
  };
}

/** Steps as table rows: the for_each and row they belong to, and the queue wait. */
export interface StepRow {
  step: FiringStep;
  /** `PER_ORDER` for a row process, else undefined. */
  forEach?: string;
  /** 1-based number of the row (its execution, in order of appearance). */
  row?: number;
  waited?: string;
}

export function stepRows(firing: Firing, steps: FiringStep[], now = Date.now()): StepRow[] {
  const prefix = `${firing.chain_id}__`;
  const rowNumbers = new Map<string, number>();
  const counters = new Map<string, number>();
  return [...steps]
    .sort((a, b) => a.id - b.id)
    .map(step => {
      const out: StepRow = { step };
      if (step.parent_execution_id && step.chain_id.startsWith(prefix)) {
        out.forEach = step.chain_id.slice(prefix.length);
        if (!rowNumbers.has(step.execution_id)) {
          const n = (counters.get(out.forEach) ?? 0) + 1;
          counters.set(out.forEach, n);
          rowNumbers.set(step.execution_id, n);
        }
        out.row = rowNumbers.get(step.execution_id);
      }
      if (step.queued_at) {
        const until = step.started_at ?? step.finished_at ?? new Date(now).toISOString();
        out.waited = `${step.queue ?? ''} ${seconds(step.queued_at, until) || tenths(0)}`.trim();
      }
      return out;
    });
}
