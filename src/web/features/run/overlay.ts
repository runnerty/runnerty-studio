/**
 * The run painted on the graph (`RunOverlay` of chain-editor/contracts.ts).
 *
 * Keys follow the graph: a main process by its id; a for_each with `for_each.processes` is a container (its
 * state in `containers`) whose row processes are `CONTAINER/ID`, each with the worst state across the rows and
 * the count of every state; a for_each with its own `exec` is one node with the for_each's id, which gets the
 * worst state of its rows (or the for_each's own state while there are no rows) and its container state too.
 *
 * Only what the snapshot says is painted: a process it does not mention gets no entry.
 */
import { useEffect, useMemo } from 'react';
import type { ForEachRunState, ProcessRunState, ProcessRunStatus, RunSnapshot } from '../../../shared/api.ts';
import type { ChainGraph } from '../../../shared/model/index.ts';
import type { NodeRunState, RunOverlay } from '../chain-editor/contracts.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { useRunStore, useShownRun } from './store.ts';
import { worst } from './model.ts';
import { getT, serverReason, useLanguage } from '../../i18n/index.ts';

const t = getT('run');

function fromProcess(state: ProcessRunState): NodeRunState {
  const node: NodeRunState = { status: state.status };
  if (state.reason) node.reason = serverReason('run', state);
  if (state.startedAt) node.startedAt = state.startedAt;
  if (state.endedAt) node.endedAt = state.endedAt;
  if (state.retries !== undefined) node.retries = state.retries;
  if (state.retriesCount !== undefined) node.retriesCount = state.retriesCount;
  return node;
}

function rowLabel(index: number | null, key: string | undefined): string {
  if (key !== undefined) return t('rows.key', { key });
  if (index !== null) return t('rows.index', { index: index + 1 });
  return t('rows.some');
}

/** One node for a process that runs once per row: the worst state, the counts, the reason of the worst row. */
function aggregate(item: ForEachRunState, processId: string): NodeRunState | undefined {
  const states: { state: ProcessRunState; index: number | null; key?: string }[] = [];
  for (const row of item.rows) {
    const state = row.processes.find(process => process.id === processId);
    if (state) states.push({ state, index: row.index, key: row.key });
  }
  if (!states.length) return undefined;
  const status = worst(states.map(s => s.state.status)) as ProcessRunStatus;
  const counts: Partial<Record<ProcessRunStatus, number>> = {};
  for (const { state } of states) counts[state.status] = (counts[state.status] ?? 0) + 1;
  const node: NodeRunState = { status, counts };
  const first = states.find(s => s.state.status === status);
  if (first?.state.reason) node.reason = `${rowLabel(first.index, first.key)}: ${serverReason('run', first.state)}`;
  const starts = states.map(s => s.state.startedAt).filter((v): v is string => Boolean(v));
  if (starts.length) node.startedAt = starts.sort()[0];
  const ends = states.map(s => s.state.endedAt).filter((v): v is string => Boolean(v));
  if (ends.length === states.length) node.endedAt = ends.sort()[ends.length - 1];
  const tries = states.map(s => s.state.retriesCount).filter((v): v is number => v !== undefined);
  if (tries.length) node.retriesCount = Math.max(...tries);
  const retries = states.map(s => s.state.retries).filter((v): v is number => v !== undefined);
  if (retries.length) node.retries = Math.max(...retries);
  return node;
}

/** Whether the for_each is drawn as a container (true) or as one per-row process (false). */
export function isContainer(item: ForEachRunState, graph: ChainGraph | null): boolean {
  const node = graph?.nodes.find(n => n.key === item.id);
  if (node) return node.kind === 'container';
  // Without the graph: a single-exec for_each runs one process with its own id in every row.
  const ids = new Set(item.rows.flatMap(row => row.processes.map(p => p.id)));
  return !(ids.size === 1 && ids.has(item.id));
}

export function buildOverlay(run: RunSnapshot, graph: ChainGraph | null): RunOverlay {
  const nodes: Record<string, NodeRunState> = {};
  const containers: Record<string, ForEachRunState> = {};
  for (const process of run.processes) nodes[process.id] = fromProcess(process);
  for (const item of run.forEach) {
    containers[item.id] = item;
    if (isContainer(item, graph)) {
      const node = graph?.nodes.find(n => n.key === item.id);
      const ids =
        node?.kind === 'container'
          ? node.children.map(key => key.slice(item.id.length + 1))
          : [...new Set(item.rows.flatMap(row => row.processes.map(p => p.id)))];
      for (const id of ids) {
        const state = aggregate(item, id);
        if (state) nodes[`${item.id}/${id}`] = state;
      }
    } else {
      const state = aggregate(item, item.id);
      if (state) nodes[item.id] = state;
      else {
        const own: NodeRunState = { status: item.status };
        if (item.reason) own.reason = serverReason('run', item);
        nodes[item.id] = own;
      }
    }
  }
  return { run, nodes, containers };
}

/**
 * The overlay of the run shown in a chain's Run panel (the latest run by default), or null when the chain has
 * no run in this session or the user chose "Hide on graph".
 */
export function useRunOverlay(chainId: string): RunOverlay | null {
  const run = useShownRun(chainId);
  const hidden = useRunStore(s => s.hidden[chainId] === true);
  const editor = useChainEditor(chainId);
  const graph = editor?.graph ?? null;
  // (the reasons are in the language of the moment: built again when it changes)
  const language = useLanguage();
  return useMemo(
    () => (run && !hidden ? buildOverlay(run, graph) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, hidden, graph, language]
  );
}

/** The overlay of one run, whatever the panel shows (the run detail page). */
export function useOverlayOfRun(run: RunSnapshot | undefined): RunOverlay | null {
  const editor = useChainEditor(run?.chain ?? '');
  const graph = editor?.graph ?? null;
  return useMemo(() => (run ? buildOverlay(run, graph) : null), [run, graph]);
}

/** Fetch the full log of a run once it is shown. */
export function useOpenRun(id: string | undefined): void {
  useEffect(() => {
    if (id) void useRunStore.getState().openRun(id);
  }, [id]);
}
