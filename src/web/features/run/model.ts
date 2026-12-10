/**
 * Small pure helpers of the run view: labels, tones and durations of the states the engine reports.
 * Nothing here guesses a state: these functions only name and order the ones a snapshot carries.
 */
import type {
  ChainRunStatus,
  ForEachRunState,
  ProcessRunState,
  ProcessRunStatus,
  RowRunState,
  RunRequest,
  RunSnapshot
} from '../../../shared/api.ts';
import type { DotStatus, Tone } from '../../ui/index.ts';

/** A run is over once the server set its end time (a stopped run may still be finishing until then). */
export function isActive(run: Pick<RunSnapshot, 'endedAt'>): boolean {
  return !run.endedAt;
}

export const chainStatusLabel: Record<ChainRunStatus, string> = {
  starting: 'Starting',
  running: 'Running',
  end: 'Ended',
  error: 'Error',
  stopped: 'Stopped',
  unknown: 'Unknown',
  'failed-to-start': 'Failed to start'
};

export const chainStatusTone: Record<ChainRunStatus, Tone> = {
  starting: 'info',
  running: 'accent',
  end: 'success',
  error: 'error',
  stopped: 'neutral',
  unknown: 'outline',
  'failed-to-start': 'error'
};

export function chainStatusDot(status: ChainRunStatus | RowRunState['status']): DotStatus {
  switch (status) {
    case 'starting':
      return 'waiting';
    case 'failed-to-start':
      return 'error';
    default:
      return status;
  }
}

export const processStatusLabel: Record<ProcessRunStatus, string> = {
  waiting: 'Waiting',
  queued: 'Queued',
  running: 'Running',
  retrying: 'Retrying',
  end: 'Ended',
  error: 'Error',
  ignored: 'Ignored',
  skipped: 'Skipped',
  stopped: 'Stopped',
  unknown: 'Unknown'
};

export const rowStatusLabel: Record<RowRunState['status'], string> = {
  ...chainStatusLabel,
  waiting: 'Waiting'
};

/** The order of the contract (worst first), for row processes shown as one node. */
export const WORST_FIRST: ProcessRunStatus[] = [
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

export function worst(statuses: ProcessRunStatus[]): ProcessRunStatus | undefined {
  let best: number | undefined;
  for (const status of statuses) {
    const rank = WORST_FIRST.indexOf(status);
    if (best === undefined || rank < best) best = rank;
  }
  return best === undefined ? undefined : WORST_FIRST[best];
}

/** `1.2 s`, `48 s`, `3 min 05 s`, `1 h 02 min`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** Duration between two instants; open-ended ones run to `now`. Undefined when it never started. */
export function durationOf(
  startedAt: string | undefined,
  endedAt: string | undefined,
  now: number
): string | undefined {
  if (!startedAt) return undefined;
  const start = Date.parse(startedAt);
  const end = endedAt ? Date.parse(endedAt) : now;
  if (Number.isNaN(start) || Number.isNaN(end)) return undefined;
  return formatDuration(Math.max(0, end - start));
}

/** `14:03:27`, local. */
export function clock(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
}

/** `Thu 10 Dec, 14:03:27`, local. */
export function dateClock(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const today = new Date().toDateString() === date.toDateString();
  const day = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return today ? clock(iso) : `${day}, ${clock(iso)}`;
}

/** Retries used of the retries allowed: `1 / 2` = it needed one retry of the two it may take. */
export function attempts(state: Pick<ProcessRunState, 'retries' | 'retriesCount'>): string | undefined {
  if (state.retries === undefined && state.retriesCount === undefined) return undefined;
  if (!state.retries && !state.retriesCount) return undefined;
  return `${state.retriesCount ?? 0} / ${state.retries ?? 0}`;
}

/** Every process state of a run (main processes and every row process), for the compact bar of the Runs list. */
export function countStates(run: RunSnapshot): Partial<Record<ProcessRunStatus, number>> {
  const counts: Partial<Record<ProcessRunStatus, number>> = {};
  const add = (status: ProcessRunStatus) => (counts[status] = (counts[status] ?? 0) + 1);
  for (const process of run.processes) add(process.status);
  for (const item of run.forEach) {
    if (item.rows.length === 0) add(item.status);
    for (const row of item.rows) for (const process of row.processes) add(process.status);
  }
  return counts;
}

/** `5 / 8 rows`, or `5 rows` when the engine gave no total. */
export function rowsDone(item: ForEachRunState): string {
  const done = item.rows.filter(
    row => row.status === 'end' || row.status === 'error' || row.status === 'stopped'
  ).length;
  const total = item.total ?? item.rows.length;
  if (item.total === undefined) return `${done} / ${item.rows.length} rows`;
  return `${done} / ${total} rows`;
}

// ───────────────────────────── Mode of a run ─────────────────────────────

/** What a run was asked to run, beyond the chain: the options of `RunRequest` that shape it. */
export type RunOptions = Pick<
  RunRequest,
  'until' | 'inputValues' | 'forceProcess' | 'forceProcessDependents' | 'forceChainDependents'
>;

/**
 * The options of a run: what its snapshot echoes (the server records every option of the request), else the
 * request this tab sent to start it.
 */
export function optionsOf(run: RunSnapshot, request?: RunRequest): RunOptions {
  const own = run;
  const options: RunOptions = {};
  const until = own.until ?? request?.until;
  if (until) options.until = until;
  const forceProcess = own.forceProcess ?? request?.forceProcess;
  if (forceProcess) {
    options.forceProcess = forceProcess;
    if (own.forceProcessDependents ?? request?.forceProcessDependents) options.forceProcessDependents = true;
  }
  if (own.forceChainDependents ?? request?.forceChainDependents) options.forceChainDependents = true;
  const inputValues = own.inputValues ?? request?.inputValues;
  if (Array.isArray(inputValues) && inputValues.length) options.inputValues = inputValues;
  return options;
}

export interface ModePart {
  key: 'until' | 'only' | 'chains' | 'inputs';
  /** Short words: `only LOAD`, `until X`, `+ dependent chains`, `3 inputs`. */
  text: string;
  /** The same, said in full. */
  title: string;
}

/** The parts of a run's mode, in the order the dialog asks them. Empty: the whole chain. */
export function modeParts(options: RunOptions): ModePart[] {
  const parts: ModePart[] = [];
  if (options.forceProcess) {
    parts.push(
      options.forceProcessDependents
        ? {
            key: 'only',
            text: `${options.forceProcess} + dependents`,
            title: `Only ${options.forceProcess} and the processes that depend on it (--force_process, --force_process_dependents)`
          }
        : {
            key: 'only',
            text: `only ${options.forceProcess}`,
            title: `Only the process ${options.forceProcess} (--force_process)`
          }
    );
  }
  if (options.until) {
    parts.push({ key: 'until', text: `until ${options.until}`, title: `${options.until} and what it needs (--until)` });
  }
  if (options.forceChainDependents) {
    parts.push({
      key: 'chains',
      text: '+ dependent chains',
      title: 'Also the chains that depend on it (--force_chain_dependents)'
    });
  }
  if (options.inputValues?.length) {
    const n = options.inputValues.length;
    parts.push({
      key: 'inputs',
      text: `${n} input${n === 1 ? '' : 's'}`,
      title: `${n} input value${n === 1 ? '' : 's'} (--input_values): an iterable chain runs once per element`
    });
  }
  return parts;
}

/** What the Mode column says of a run without options. */
export const WHOLE_CHAIN_TITLE =
  'The whole chain: no --until, --force_process, --force_chain_dependents or --input_values.';

/** Local day of an instant, `YYYY-MM-DD`, to group runs by day. */
export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `Today`, `Yesterday`, `Tuesday 8 December 2026`. */
export function dayLabel(key: string): string {
  if (key === 'unknown') return 'Unknown date';
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
