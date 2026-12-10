/**
 * What the watched engine's API reports, named for the screen. The statuses are the engine's own words
 * (`stop`, `running`, `end`, `error`, `ignored`); they are mapped the way the run view maps them
 * (src/server/runs/snapshot.ts → `mapProcess`), with what a watched chain gives: its status and its dates.
 * Nothing is guessed: a status the mapping does not know is `unknown` with the engine's word as the reason, and a
 * process the API does not list gets no state at all.
 */
import type { ChainRunStatus, ProcessRunState, RunSnapshot, WatchedChain } from '../../../shared/api.ts';
import type { ChainGraph } from '../../../shared/model/index.ts';
import type { NodeRunState, RunOverlay } from '../chain-editor/contracts.ts';
import type { DotStatus, Tone } from '../../ui/index.ts';

export interface ChainStatusView {
  label: string;
  tone: Tone;
  dot: DotStatus;
  /** Why, when the label alone does not say it. */
  reason?: string;
}

/** A watched chain's status as the engine reports it. `stop` is a chain that is not running now. */
export function chainStatusView(chain: Pick<WatchedChain, 'status'>): ChainStatusView {
  switch (chain.status) {
    case 'running':
      return { label: 'Running', tone: 'accent', dot: 'running' };
    case 'end':
      return { label: 'Ended', tone: 'success', dot: 'end' };
    case 'error':
      return { label: 'Error', tone: 'error', dot: 'error' };
    case 'stop':
      return {
        label: 'Not running',
        tone: 'neutral',
        dot: 'neutral',
        reason: 'The engine reports stop: the chain is not running now (it has not started, or it was stopped).'
      };
    default:
      return {
        label: 'Unknown',
        tone: 'outline',
        dot: 'unknown',
        reason: chain.status
          ? `The engine reported the status ${JSON.stringify(chain.status)}.`
          : 'The engine reported no status.'
      };
  }
}

/** One process of a watched chain, mapped as the run view maps the engine's statuses. */
export function mapWatchedProcess(
  process: WatchedChain['processes'][number],
  chain: Pick<WatchedChain, 'status'>
): ProcessRunState {
  const state: ProcessRunState = { id: process.id, status: 'unknown' };
  switch (process.status) {
    case 'running':
      state.status = 'running';
      break;
    case 'end':
      if (process.started_at) state.status = 'end';
      else state.reason = 'The engine reported it ended, but without a start time.';
      break;
    case 'error':
      state.status = 'error';
      break;
    case 'ignored':
      state.status = 'ignored';
      break;
    case 'stop':
      if (process.started_at) {
        // It started and is `stop` again: it was stopped.
        state.status = 'stopped';
      } else {
        state.status = 'waiting';
        if (chain.status === 'end' || chain.status === 'error') state.reason = 'It did not run.';
        else if (chain.status !== 'running') state.reason = 'The chain is not running.';
      }
      break;
    default:
      state.reason = process.status
        ? `The engine reported the status ${JSON.stringify(process.status)}.`
        : 'The engine reported no status.';
  }
  if (process.started_at) state.startedAt = process.started_at;
  if (process.ended_at) state.endedAt = process.ended_at;
  return state;
}

function runStatusOf(chain: WatchedChain): ChainRunStatus {
  return chain.status === 'running' || chain.status === 'end' || chain.status === 'error' ? chain.status : 'unknown';
}

/**
 * The overlay of a watched chain for `ChainCanvas`: its processes by id. The canvas wants a run snapshot; this one
 * carries only what the API gave (its note about "the run of HH:MM" is hidden by the watch page, which says it
 * itself).
 */
export function watchOverlay(chain: WatchedChain, graph: ChainGraph | null): RunOverlay {
  const processes = chain.processes.map(process => mapWatchedProcess(process, chain));
  const keys = graph ? new Set(graph.nodes.map(node => node.key)) : null;
  const nodes: Record<string, NodeRunState> = {};
  for (const state of processes) {
    if (keys && !keys.has(state.id)) continue;
    const node: NodeRunState = { status: state.status };
    if (state.reason) node.reason = state.reason;
    if (state.startedAt) node.startedAt = state.startedAt;
    if (state.endedAt) node.endedAt = state.endedAt;
    nodes[state.id] = node;
  }
  const run: RunSnapshot = {
    id: `watch:${chain.id}`,
    chain: chain.id,
    status: runStatusOf(chain),
    observation: 'api',
    startedAt: chain.started_at ?? '',
    ...(chain.ended_at ? { endedAt: chain.ended_at } : {}),
    processes,
    forEach: [],
    revision: 0
  };
  return { run, nodes, containers: {} };
}

/** `http(s)://127.0.0.1|localhost|[::1]:port[/basePath]`: why an address is refused, or null when it is fine. */
export function urlProblem(text: string): string | null {
  const value = text.trim();
  if (!value) return 'Write the address of its API.';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'Not an address: write it as http://127.0.0.1:3456 (with the base path, if the API has one).';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'Only http:// or https:// addresses.';
  if (url.username || url.password) return 'Write the user and the password in their own fields, not in the address.';
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    return 'Only an address of this machine: 127.0.0.1, localhost or [::1].';
  }
  if (url.search || url.hash) return 'Only the address and base path of the API: no query or fragment.';
  return null;
}

export function socketProblem(text: string): string | null {
  const value = text.trim();
  if (!value) return 'Write the path of its unix socket.';
  if (!value.startsWith('/')) return 'An absolute path: the unix_socket of general.api, as the instance resolved it.';
  return null;
}

/** `2 s`, `1 min 04 s`: how long ago, from two instants. */
export function ago(iso: string | undefined, now: number): string | undefined {
  if (!iso) return undefined;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return undefined;
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
