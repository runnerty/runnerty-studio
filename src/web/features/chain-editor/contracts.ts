import type { ForEachRunState, ProcessRunStatus, RunSnapshot } from '../../../shared/api.ts';

/**
 * Contracts between the three parts of the chain editor, so each can be built on its own:
 *
 *   features/canvas     exports  ChainCanvas(props: ChainCanvasProps)
 *   features/inspector  exports  Inspector(props: InspectorProps)
 *   features/run        exports  useRunOverlay(chainId), RunDialog, RunPanel, RunsPage, RunDetailPage, openRunDialog
 *
 * All of them read the chain with `useChainEditor(chainId)` and the selection with `useEditorSelection`.
 */

export interface ChainCanvasProps {
  chainId: string;
  /** No editing: no linking, deleting or adding (the run detail page shows a chain like this). */
  readOnly?: boolean;
  /** States of a run to paint on the nodes. Null/undefined: the plain graph. */
  overlay?: RunOverlay | null;
  /**
   * What the overlay is, in the note at the top left of the graph. Default: "Run of <time> · editing is paused
   * while a run is shown". `null`: no note (the page says it itself).
   */
  overlayNote?: string | null;
}

export interface InspectorProps {
  chainId: string;
}

/** What a run says about one node of the graph. Keys are the graph's node keys. */
export interface NodeRunState {
  /**
   * For a main-chain process: its state. For a row process (`CONTAINER/ID`), which runs once per row:
   * the worst state among the rows (error > unknown > running > retrying > queued > waiting > stopped >
   * skipped > ignored > end), with the count of every state in `counts`.
   */
  status: ProcessRunStatus;
  reason?: string;
  startedAt?: string;
  endedAt?: string;
  retries?: number;
  retriesCount?: number;
  /** Row processes only: how many rows are in each state. */
  counts?: Partial<Record<ProcessRunStatus, number>>;
}

export interface RunOverlay {
  run: RunSnapshot;
  /** By node key: main processes and row processes. A for_each with its own exec has its container state here too. */
  nodes: Record<string, NodeRunState>;
  /** By container key (the for_each process id): rows and totals. */
  containers: Record<string, ForEachRunState>;
}
