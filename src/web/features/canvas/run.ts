/** How the canvas names and shows run states. */
import type { ProcessRunStatus } from '../../../shared/api.ts';
import type { NodeRunState } from '../chain-editor/contracts.ts';

export const RUN_LABEL: Record<ProcessRunStatus, string> = {
  waiting: 'waiting',
  queued: 'queued',
  running: 'running',
  retrying: 'retrying',
  end: 'ended',
  error: 'error',
  ignored: 'ignored',
  skipped: 'skipped',
  stopped: 'stopped',
  unknown: 'unknown'
};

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
    return `retrying ${state.retriesCount}/${state.retries ?? '?'}`;
  return RUN_LABEL[state.status];
}

/** The tooltip of a node's run state. */
export function runTitle(state: NodeRunState): string {
  const parts = [runText(state)];
  if (state.reason) parts.push(state.reason);
  if (state.status === 'unknown' && !state.reason) parts.push('The Studio could not learn this state.');
  if (state.startedAt) parts.push(`started ${new Date(state.startedAt).toLocaleTimeString()}`);
  if (state.endedAt) parts.push(`ended ${new Date(state.endedAt).toLocaleTimeString()}`);
  return parts.join(' · ');
}
