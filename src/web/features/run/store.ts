/**
 * The runs of this session, as the server reports them.
 *
 * Fed by `GET /api/runs` whenever the event stream says `hello` (at start and after every reconnect), by `run`
 * events (a snapshot replaces the one held only when its `revision` is higher: stale ones are dropped) and by
 * `run-log` events (appended by `seq`, de-duplicated, at most LOG_LIMIT lines). The full log of a run is fetched
 * once, when it is first shown (`openRun`).
 *
 * The history (`GET /api/runs?history=1`: this session's runs and those of earlier sessions) is loaded when a
 * screen asks for it (`useHistory`) and again on every `hello` after that. A run is "of this session" when the
 * session list (`runs`) has it; any other run the history or `openRun` brings is of an earlier session and is
 * held in `history`, never in `runs`.
 *
 * The store keeps what the server said, as it said it: no state is derived or guessed here.
 */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import type { ChainRunStatus, LogLine, ProcessRunStatus, RunRequest, RunSnapshot } from '../../../shared/api.ts';
import { api, ApiError, errorMessage, request } from '../../client/client.ts';
import { onStudioEvent } from '../../client/events.ts';
import { navigate, paths } from '../../app/router.ts';
import { toast } from '../../ui/index.ts';
import { getT, serverReason } from '../../i18n/index.ts';
import { announce } from '../../ui/announce.tsx';
import { chainStatusLabel, countStates, isActive, statesCount } from './model.ts';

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
  /** The requests this tab sent, by run id: the mode of a run when its snapshot does not carry it. */
  requests: Record<string, RunRequest>;
  /** Runs of the history that are not of this session (without their log), by id. */
  history: Record<string, RunSnapshot>;
  /** Ids of every run the history listed in its last load (this session's included). */
  historyIds: string[];
  historyStatus: 'idle' | 'loading' | 'ready' | 'error';
  historyError?: string;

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
  /** `GET /api/runs?history=1`. */
  loadHistory(): Promise<void>;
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

const t = getT('run');

/** `3 ended · 1 error · 2 ignored`: the process states the engine reported. */
function summary(run: RunSnapshot): string {
  const counts = countStates(run);
  const parts = Object.entries(counts).map(([status, n]) => statesCount(status as ProcessRunStatus, n));
  return parts.length ? parts.join(' · ') : t('notify.over');
}

function notifyEnd(run: RunSnapshot): void {
  if (onScreen(run)) {
    // No toast on the run's own screen; a screen reader still hears how it ended.
    announce(
      t('notify.ended', {
        chain: run.chain,
        status: chainStatusLabel(run.status).toLowerCase(),
        summary: serverReason('run', run) ?? summary(run)
      })
    );
    return;
  }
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
    title: t('notify.title', { chain: run.chain, status: chainStatusLabel(run.status).toLowerCase() }),
    description: serverReason('run', run) ?? summary(run),
    duration: tone === 'error' ? 12_000 : 6000,
    action: { label: t('notify.view'), onClick: () => navigate(paths.run(run.id)) }
  });
}

export const useRunStore = create<RunsState>((set, get) => {
  let loadSeq = 0;
  let historySeq = 0;

  const accept = (run: RunSnapshot): boolean => {
    const held = get().runs[run.id];
    if (held && run.revision <= held.revision) return false;
    if (held && isActive(held) && !isActive(run)) notifyEnd(run);
    else if (!held && isActive(run) && get().status === 'ready') announce(t('notify.started', { chain: run.chain }));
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
    requests: {},
    history: {},
    historyIds: [],
    historyStatus: 'idle',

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
        // Runs the server no longer has (it restarted) are not of this session any more: they belong to the
        // history now (the next history load lists them with what the server recorded).
        const history = { ...get().history };
        for (const id of Object.keys(next)) delete history[id];
        set({ status: 'ready', error: undefined, runs: next, history });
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
        // A run the session list does not have, and that is over, is of an earlier session.
        if (get().runs[id] || !run.endedAt || get().status !== 'ready') get().upsert(run);
        else {
          set(state => ({
            history: { ...state.history, [id]: withoutLog(run) },
            ...(run.log ? { logs: { ...state.logs, [id]: mergeLog(undefined, run.log) } } : {})
          }));
        }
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

    async start(body) {
      const run = await api.runStart(body);
      set(state => ({ requests: { ...state.requests, [run.id]: body } }));
      get().upsert(run);
      return run;
    },

    async stop(id, force) {
      const run = await api.runStop(id, force);
      set(state => ({ stopRequested: { ...state.stopRequested, [id]: true } }));
      get().upsert(run);
      return run;
    },

    async loadHistory() {
      const seq = ++historySeq;
      if (get().historyStatus !== 'ready') set({ historyStatus: 'loading' });
      try {
        const { runs } = await request<{ runs: RunSnapshot[] }>('GET', '/api/runs?history=1');
        if (seq !== historySeq) return;
        const session = get().runs;
        const history: Record<string, RunSnapshot> = {};
        for (const run of runs) if (!session[run.id]) history[run.id] = withoutLog(run);
        set({ historyStatus: 'ready', historyError: undefined, history, historyIds: runs.map(run => run.id) });
      } catch (error) {
        if (seq !== historySeq) return;
        set({ historyStatus: get().historyStatus === 'ready' ? 'ready' : 'error', historyError: errorMessage(error) });
      }
    }
  };
});

// The store listens to the event stream from the moment the module is loaded (the app imports it at start).
onStudioEvent(event => {
  const store = useRunStore.getState();
  if (event.type === 'hello') {
    // The session list first: the history is split by it.
    void store.load().then(() => {
      if (useRunStore.getState().historyStatus !== 'idle') void useRunStore.getState().loadHistory();
    });
  } else if (event.type === 'run') store.upsert(event.run);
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

// ───────────────────────────── History ─────────────────────────────

/** Loads the history once a screen shows it (and keeps it fresh on every `hello` from then on). */
export function useHistory(): void {
  useEffect(() => {
    if (useRunStore.getState().historyStatus === 'idle') void useRunStore.getState().loadHistory();
  }, []);
}

export interface HistoryRun {
  run: RunSnapshot;
  /** False for a run of an earlier session of the Studio. */
  session: boolean;
}

function mergeHistory(runs: Record<string, RunSnapshot>, history: Record<string, RunSnapshot>): HistoryRun[] {
  const all: HistoryRun[] = Object.values(runs).map(run => ({ run, session: true }));
  for (const run of Object.values(history)) if (!runs[run.id]) all.push({ run, session: false });
  return all.sort((a, b) => newestFirst(a.run, b.run));
}

/** This session's runs and the history's, newest first. */
export function useHistoryList(): HistoryRun[] {
  const runs = useRunStore(s => s.runs);
  const history = useRunStore(s => s.history);
  return useMemo(() => mergeHistory(runs, history), [runs, history]);
}

/** The latest `limit` runs of a chain, of this session and earlier ones. */
export function useChainHistory(chainId: string, limit = 10): { items: HistoryRun[]; total: number } {
  const list = useHistoryList();
  return useMemo(() => {
    const items = list.filter(item => item.run.chain === chainId);
    return { items: items.slice(0, limit), total: items.length };
  }, [list, chainId, limit]);
}

/** A run by id, of this session or of the history, and whether it is of this session. */
export function useAnyRun(id: string): HistoryRun | undefined {
  const session = useRunStore(s => s.runs[id]);
  const earlier = useRunStore(s => s.history[id]);
  return useMemo(
    () => (session ? { run: session, session: true } : earlier ? { run: earlier, session: false } : undefined),
    [session, earlier]
  );
}

/** The request this tab sent for a run, when it started it. */
export function useRunRequest(id: string): RunRequest | undefined {
  return useRunStore(s => s.requests[id]);
}
