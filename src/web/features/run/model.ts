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
import { formatDate, formatDuration as formatSpanOf, getT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';

const t = getT('run');
const common = getT('common');
const format = getT('format');

/** A run is over once the server set its end time (a stopped run may still be finishing until then). */
export function isActive(run: Pick<RunSnapshot, 'endedAt'>): boolean {
  return !run.endedAt;
}

/** The label of a chain's (or a run's) status: `Running`, `Failed to start`. */
export function chainStatusLabel(status: ChainRunStatus): string {
  switch (status) {
    case 'starting':
      return t('status.starting');
    case 'failed-to-start':
      return t('status.failedToStart');
    default:
      return processStatusLabel(status);
  }
}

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

const PROCESS_STATUS = {
  waiting: 'state.waiting',
  queued: 'state.queued',
  running: 'state.running',
  retrying: 'state.retrying',
  end: 'state.ended',
  error: 'state.error',
  ignored: 'state.ignored',
  skipped: 'state.skipped',
  stopped: 'state.stopped',
  unknown: 'state.unknown'
} as const satisfies Record<ProcessRunStatus, MessageKey<'common'>>;

/** The label of a process's status: `Waiting`, `Ended`. */
export function processStatusLabel(status: ProcessRunStatus): string {
  return common(PROCESS_STATUS[status]);
}

/** The label of a row's status (a row runs like a chain, and may be waiting). */
export function rowStatusLabel(status: RowRunState['status']): string {
  return status === 'waiting' ? common('state.waiting') : chainStatusLabel(status);
}

const STATES_COUNT = {
  waiting: 'states.waiting',
  queued: 'states.queued',
  running: 'states.running',
  retrying: 'states.retrying',
  end: 'states.end',
  error: 'states.error',
  ignored: 'states.ignored',
  skipped: 'states.skipped',
  stopped: 'states.stopped',
  unknown: 'states.unknown'
} as const satisfies Record<ProcessRunStatus, MessageKey<'run'>>;

/** `3 ended`: how many processes are in a state. */
export function statesCount(status: ProcessRunStatus, count: number): string {
  return t(STATES_COUNT[status], { count });
}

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

/** `1.2 s` / `1,2 s`, `48 s`, `3 min 05 s`, `1 h 02 min`. */
export function formatDuration(ms: number): string {
  return formatSpanOf(ms);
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
  return formatDate(date, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
}

function isToday(date: Date): boolean {
  return new Date().toDateString() === date.toDateString();
}

/** `Thu 10 Dec, 14:03:27` / `jue, 10 dic, 14:03:27`, local; the time alone for today. */
export function dateClock(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  if (isToday(date)) return clock(iso);
  return `${formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock(iso)}`;
}

/** `Run of 14:03:27`, `Run of Thu 10 Dec, 14:03:27`: a run named by its start. */
export function runOf(iso: string | undefined): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) && isToday(date)
    ? t('runOf.time', { time: clock(iso) })
    : t('runOf.date', { date: dateClock(iso) });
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

/** `5 / 8 rows`: rows over, of the total the engine gave (else of the rows it reported). */
export function rowsDone(item: ForEachRunState): string {
  const done = item.rows.filter(
    row => row.status === 'end' || row.status === 'error' || row.status === 'stopped'
  ).length;
  return t('rows.done', { done, count: item.total ?? item.rows.length });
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
            text: t('mode.onlyDependents', { process: options.forceProcess }),
            title: t('mode.onlyDependents.title', { process: options.forceProcess })
          }
        : {
            key: 'only',
            text: t('mode.only', { process: options.forceProcess }),
            title: t('mode.only.title', { process: options.forceProcess })
          }
    );
  }
  if (options.until) {
    parts.push({
      key: 'until',
      text: t('mode.until', { process: options.until }),
      title: t('mode.until.title', { process: options.until })
    });
  }
  if (options.forceChainDependents) {
    parts.push({
      key: 'chains',
      text: t('mode.chains'),
      title: t('mode.chains.title')
    });
  }
  if (options.inputValues?.length) {
    const count = options.inputValues.length;
    parts.push({
      key: 'inputs',
      text: t('mode.inputs', { count }),
      title: t('mode.inputs.title', { count })
    });
  }
  return parts;
}

/** What the Mode column says of a run without options, and its tooltip. */
export const wholeChain = (): { text: string; title: string } => ({
  text: t('mode.whole'),
  title: t('mode.whole.title')
});

/** Local day of an instant, `YYYY-MM-DD`, to group runs by day. */
export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `Today`, `Yesterday`, `Tuesday 8 December 2026` / `martes, 8 de diciembre de 2026`. */
export function dayLabel(key: string): string {
  if (key === 'unknown') return t('date.unknown');
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  if (key === today) return format('day.today');
  if (key === yesterday) return format('day.yesterday');
  const [y, m, d] = key.split('-').map(Number);
  const text = formatDate(new Date(y, m - 1, d), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  // Sentence case: a group heading starts with a capital (`martes` → `Martes`).
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
