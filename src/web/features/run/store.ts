/**
 * The runs of this session, as the server reports them.
 *
 * Fed by `GET /api/runs` whenever the event stream says `hello` (at start and after every reconnect), by `run`
 * events (a snapshot replaces the one held only when its `revision` is higher: stale ones are dropped) and by
 * `run-log` events (appended by `seq`, de-duplicated, at most LOG_LIMIT lines). The full log of a run is fetched
 * once, when it is first shown (`openRun`).
 *
 * The store keeps what the server said, as it said it: no state is derived or guessed here.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import type { ChainRunStatus, LogLine, RunRequest, RunSnapshot } from '../../../shared/api.ts';
import { api, ApiError, errorMessage } from '../../client/client.ts';
import { onStudioEvent } from '../../client/events.ts';
import { navigate, paths } from '../../app/router.ts';
import { toast } from '../../ui/index.ts';
import { chainStatusLabel, countStates, isActive, processStatusLabel } from './model.ts';

/** Most log lines kept per run in the browser (the server keeps as many). */
export const LOG_LIMIT = 5000;

export type LogFetch = 'loading' | 'done' | 'missing' | 'error';

/** Ask the chain page to open its bottom panel on the Run tab, showing a run. `tick` grows on every request. */
export interface RunPanelRequest {
  chainId: string;
  runId: string;
  tick: number;
}

export interface RunsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: string;
  /** By run id, without their log. */
  runs: Record<string, RunSnapshot>;
  /** By run id, ordered by `seq`. */
  logs: Record<string, LogLine[]>;
  /** Whether the full log of a run was fetched (`missing`: the server does not know the run). */
  logFetch: Record<string, LogFetch>;
  /** The run the user picked in a chain's Run panel (else the latest run of the chain is shown). */
  shown: Record<string, string>;
  /** Chains whose run is hidden from the graph ("Hide on graph"). */
  hidden: Record<string, boolean>;
  /** Read by the chain page: open the bottom panel on the Run tab. */
  runPanelRequest: RunPanelRequest | null;
  /** Runs the user asked to stop: the next press forces. */
  stopRequested: Record<string, boolean>;

  load(): Promise<void>;
  upsert(run: RunSnapshot): void;
  appendLog(id: string, lines: LogLine[]): void;
  /** Fetch the full snapshot (with its log) once. */
  openRun(id: string, options?: { force?: boolean }): Promise<void>;
  show(chainId: string, runId: string | null): void;
  setHidden(chainId: string, hidden: boolean): void;
  requestRunPanel(chainId: string, runId: string): void;
  start(request: RunRequest): Promise<RunSnapshot>;
  stop(id: string, force?: boolean): Promise<RunSnapshot>;
}

function mergeLog(current: LogLine[] | undefined, incoming: LogLine[]): LogLine[] {
  if (!incoming.length) return current ?? [];
  const base = current ?? [];
  const last = base.length ? base[base.length - 1].seq : -Infinity;
  let merged: LogLine[];
  if (incoming.every((line, i) => line.seq > last && (i === 0 || line.seq > incoming[i - 1].seq))) {
    merged = base.concat(incoming);
  } else {
    const bySeq = new Map<number, LogLine>();
    for (const line of base) bySeq.set(line.seq, line);
    for (const line of incoming) if (!bySeq.has(line.seq)) bySeq.set(line.seq, line);
    merged = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  }
  return merged.length > LOG_LIMIT ? merged.slice(merged.length - LOG_LIMIT) : merged;
}

function withoutLog(run: RunSnapshot): RunSnapshot {
  if (run.log === undefined) return run;
  const { log: _log, ...rest } = run;
  return rest;
}

/** Whether the user is looking at this run right now (the Runs list, its chain page or its detail page). */
function onScreen(run: RunSnapshot): boolean {
  const path = window.location.pathname;
  return path === paths.runs() || path === paths.chain(run.chain) || path === paths.run(run.id);
}

/** `3 ended · 1 error · 2 ignored`: the process states the engine reported. */
function summary(run: RunSnapshot): string {
  const counts = countStates(run);
  const parts = Object.entries(counts).map(
    ([status, n]) => `${n} ${processStatusLabel[status as keyof typeof processStatusLabel].toLowerCase()}`
  );
  return parts.length ? parts.join(' · ') : 'The run is over.';
}

function notifyEnd(run: RunSnapshot): void {
  if (onScreen(run)) return;
  const tone =
    run.status === 'end'
      ? 'success'
      : run.status === 'error' || run.status === 'failed-to-start'
        ? 'error'
        : run.status === 'unknown'
          ? 'warning'
          : 'neutral';
  toast({
    tone,
    title: `${run.chain}: ${chainStatusLabel[run.status].toLowerCase()}`,
    description: run.reason ?? summary(run),
    duration: tone === 'error' ? 12_000 : 6000,
    action: { label: 'View', onClick: () => navigate(paths.run(run.id)) }
  });
}

export const useRunStore = create<RunsState>((set, get) => {
  let loadSeq = 0;

  const accept = (run: RunSnapshot): boolean => {
    const held = get().runs[run.id];
    if (held && run.revision <= held.revision) return false;
    if (held && isActive(held) && !isActive(run)) notifyEnd(run);
    return true;
  };

  return {
    status: 'idle',
    runs: {},
    logs: {},
    logFetch: {},
    shown: {},
    hidden: {},
    runPanelRequest: null,
    stopRequested: {},

    async load() {
      const seq = ++loadSeq;
      if (get().status !== 'ready') set({ status: 'loading' });
      try {
        const { runs } = await api.runs();
        if (seq !== loadSeq) return;
        const next: Record<string, RunSnapshot> = {};
        for (const run of runs) {
          const held = get().runs[run.id];
          if (held && run.revision <= held.revision) next[run.id] = held;
          else {
            if (held) accept(run);
            next[run.id] = withoutLog(run);
          }
        }
        // Runs the server no longer has (it restarted) are not of this session any more.
        set({ status: 'ready', error: undefined, runs: next });
      } catch (error) {
        if (seq !== loadSeq) return;
        set({ status: get().status === 'ready' ? 'ready' : 'error', error: errorMessage(error) });
      }
    },

    upsert(run) {
      if (!accept(run)) {
        if (run.log) get().appendLog(run.id, run.log);
        return;
      }
      set(state => ({
        runs: { ...state.runs, [run.id]: withoutLog(run) },
        ...(run.log ? { logs: { ...state.logs, [run.id]: mergeLog(state.logs[run.id], run.log) } } : {})
      }));
    },

    appendLog(id, lines) {
      if (!lines.length) return;
      set(state => ({ logs: { ...state.logs, [id]: mergeLog(state.logs[id], lines) } }));
    },

    async openRun(id, options) {
      const fetched = get().logFetch[id];
      if (!options?.force && (fetched === 'loading' || fetched === 'done')) return;
      set(state => ({ logFetch: { ...state.logFetch, [id]: 'loading' } }));
      try {
        const run = await api.run(id);
        get().upsert(run);
        set(state => ({ logFetch: { ...state.logFetch, [id]: 'done' } }));
      } catch (error) {
        const missing = error instanceof ApiError && error.status === 404;
        set(state => ({ logFetch: { ...state.logFetch, [id]: missing ? 'missing' : 'error' } }));
      }
    },

    show(chainId, runId) {
      set(state => {
        const shown = { ...state.shown };
        if (runId) shown[chainId] = runId;
        else delete shown[chainId];
        return { shown };
      });
    },

    setHidden(chainId, hidden) {
      set(state => ({ hidden: { ...state.hidden, [chainId]: hidden } }));
    },

    requestRunPanel(chainId, runId) {
      set(state => ({ runPanelRequest: { chainId, runId, tick: (state.runPanelRequest?.tick ?? 0) + 1 } }));
    },

    async start(request) {
      const run = await api.runStart(request);
      get().upsert(run);
      return run;
    },

    async stop(id, force) {
      const run = await api.runStop(id, force);
      set(state => ({ stopRequested: { ...state.stopRequested, [id]: true } }));
      get().upsert(run);
      return run;
    }
  };
});

// The store listens to the event stream from the moment the module is loaded (the app imports it at start).
onStudioEvent(event => {
  const store = useRunStore.getState();
  if (event.type === 'hello') void store.load();
  else if (event.type === 'run') store.upsert(event.run);
  else if (event.type === 'run-log') store.appendLog(event.id, event.lines);
});

// ───────────────────────────── Selectors ─────────────────────────────

const newestFirst = (a: RunSnapshot, b: RunSnapshot) =>
  b.startedAt < a.startedAt ? -1 : b.startedAt > a.startedAt ? 1 : b.id < a.id ? -1 : 1;

/** Every run of the session, newest first. */
export function useRunList(): RunSnapshot[] {
  const runs = useRunStore(s => s.runs);
  return useMemo(() => Object.values(runs).sort(newestFirst), [runs]);
}

/** The runs of one chain, newest first. */
export function useChainRuns(chainId: string): RunSnapshot[] {
  const runs = useRunStore(s => s.runs);
  return useMemo(
    () =>
      Object.values(runs)
        .filter(run => run.chain === chainId)
        .sort(newestFirst),
    [runs, chainId]
  );
}

function latestOf(runs: Record<string, RunSnapshot>, chainId: string): RunSnapshot | undefined {
  let latest: RunSnapshot | undefined;
  for (const run of Object.values(runs)) {
    if (run.chain === chainId && (!latest || newestFirst(run, latest) < 0)) latest = run;
  }
  return latest;
}

/** The latest run of a chain in this session. */
export function useLatestRun(chainId: string): RunSnapshot | undefined {
  return useRunStore(s => latestOf(s.runs, chainId));
}

/** The run a chain's Run panel shows: the one the user picked, else the latest. */
export function useShownRun(chainId: string): RunSnapshot | undefined {
  return useRunStore(s => {
    const picked = s.shown[chainId];
    return (picked && s.runs[picked]) || latestOf(s.runs, chainId);
  });
}

/**
 * The status of the latest run of a chain (`running`, `end`, `unknown`…), or null when it has not run in this
 * session. For a "running" dot in the sidebar or the outline.
 */
export function useChainRunStatus(chainId: string): ChainRunStatus | null {
  return useRunStore(s => latestOf(s.runs, chainId)?.status ?? null);
}

/** Whether a run of the chain is still going (not over yet, stopped ones included until they finish). */
export function useChainIsRunning(chainId: string): boolean {
  return useRunStore(s => Object.values(s.runs).some(run => run.chain === chainId && isActive(run)));
}

/** The request of the run view to open a chain's Run panel (see `RunPanelRequest`). */
export function useRunPanelRequest(): RunPanelRequest | null {
  return useRunStore(s => s.runPanelRequest);
}
