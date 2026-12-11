/** How the canvas names and shows run states. */
import type { ProcessRunStatus } from '../../../shared/api.ts';
import { formatDate, getT } from '../../i18n/index.ts';
import type { NodeRunState } from '../chain-editor/contracts.ts';

const t = getT('canvas');

const RUN_LABEL = {
  waiting: 'run.waiting',
  queued: 'run.queued',
  running: 'run.running',
  retrying: 'run.retrying',
  end: 'run.end',
  error: 'run.error',
  ignored: 'run.ignored',
  skipped: 'run.skipped',
  stopped: 'run.stopped',
  unknown: 'run.unknown'
} as const satisfies Record<ProcessRunStatus, string>;

/** The short name of a run state (`ended`, `retrying`), lowercase as the chips show it. */
export function runLabel(status: ProcessRunStatus): string {
  const key = RUN_LABEL[status] as string | undefined;
  return key ? t(key as (typeof RUN_LABEL)[ProcessRunStatus]) : status;
}

/** Order of the per-status counts of row processes (worst first). */
export const RUN_ORDER: ProcessRunStatus[] = [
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

/** The short text of a node's run state: `retrying 2/3`, `ignored · when`. */
export function runText(state: NodeRunState): string {
  if (state.status === 'retrying' && state.retriesCount !== undefined)
    return t('run.retryingCount', { done: String(state.retriesCount), total: String(state.retries ?? '?') });
  return runLabel(state.status);
}

/** `07:40:12`: the time of a run event, with its seconds, in the local zone. */
export function runTime(iso: string): string {
  return formatDate(iso, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
}

/** The tooltip of a node's run state. */
export function runTitle(state: NodeRunState): string {
  const parts = [runText(state)];
  if (state.reason) parts.push(state.reason);
  if (state.status === 'unknown' && !state.reason) parts.push(t('run.unknownReason'));
  if (state.startedAt) parts.push(t('run.startedAt', { time: runTime(state.startedAt) }));
  if (state.endedAt) parts.push(t('run.endedAt', { time: runTime(state.endedAt) }));
  return parts.join(' · ');
}
