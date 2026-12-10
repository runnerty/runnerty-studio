import { create } from 'zustand';
import type { JsonPath } from '../../../shared/jsonedit.ts';

/**
 * What is selected in the chain editor. Shared by the canvas (which sets it), the outline, the inspector
 * (which shows it) and the Problems list (which sets it with a path to focus).
 */
export type EditorSelection =
  /** Nothing selected: the inspector shows the chain itself. */
  | { kind: 'chain' }
  /** A node of the graph by its key: `@start`, a process id, a container id, or `CONTAINER/ID` for a row process. */
  | { kind: 'node'; key: string }
  /** An edge of the graph by its id. */
  | { kind: 'edge'; id: string };

interface SelectionState {
  chainId: string | null;
  selection: EditorSelection;
  /** A property to bring into view in the inspector (path inside the selected element), e.g. ['exec', 'command']. */
  focusPath: JsonPath | null;
  /** Grows on every `select`, so the same selection can be focused again. */
  focusTick: number;
  select(chainId: string, selection: EditorSelection, focusPath?: JsonPath | null): void;
  clear(chainId: string): void;
}

export const useEditorSelection = create<SelectionState>(set => ({
  chainId: null,
  selection: { kind: 'chain' },
  focusPath: null,
  focusTick: 0,
  select: (chainId, selection, focusPath = null) =>
    set(state => ({ chainId, selection, focusPath, focusTick: state.focusTick + 1 })),
  clear: chainId =>
    set(state => ({ chainId, selection: { kind: 'chain' }, focusPath: null, focusTick: state.focusTick + 1 }))
}));

/** The selection of a chain (the chain itself when another chain, or nothing, is selected). */
export function useSelectionOf(chainId: string): EditorSelection {
  return useEditorSelection(state => (state.chainId === chainId ? state.selection : CHAIN_SELECTION));
}

const CHAIN_SELECTION: EditorSelection = { kind: 'chain' };
