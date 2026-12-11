/**
 * Shared state of the canvas: what its nodes and edges need from the canvas (a React context), and the commands
 * the rest of the chain page sends to the canvas (fit, focus a node).
 */
import { createContext, useContext } from 'react';
import { create } from 'zustand';
import type { JsonPath } from '../../../shared/jsonedit.ts';
import type { Diagnostic, ForEachRunState, InspectedProcess } from '../../../shared/api.ts';
import type {
  ContainerNode,
  DataFlowEdge,
  DependencyStatus,
  GraphEdge,
  ProcessNode,
  QuickFix,
  StartNode
} from '../../../shared/model/index.ts';
import type { NodeRunState } from '../chain-editor/contracts.ts';
import type { AddProcess } from './AddProcessMenu.tsx';

/** One problem of a node: a diagnostic of `validate` (with its quick fixes), a problem of the graph or of its data. */
export interface NodeIssue {
  level: 'error' | 'warning' | 'info';
  text: string;
  /** The diagnostic of `runnerty validate` it comes from (none for problems of the graph). */
  diagnostic?: Diagnostic;
  /** What the model can do about it (`availableFixes`). */
  fixes?: QuickFix[];
}

/** Diagnostics and graph problems of one node. */
export interface NodeIssues {
  level: 'error' | 'warning';
  messages: NodeIssue[];
}

/** What a context menu is about. */
export type MenuTarget =
  | { kind: 'node'; key: string }
  | { kind: 'edge'; id: string }
  | { kind: 'pane' }
  /** The blocks of a multiple selection. */
  | { kind: 'selection' }
  /** The executors, to add a process after a block (the A key). */
  | { kind: 'add'; key: string }
  /** The blocks that can wait for a block, to link it to one (the L key). */
  | { kind: 'link'; key: string };

/** Where a dragged block would go if released now, and whether the model accepts it. */
export interface DropState {
  /** The dragged block. */
  key: string;
  target:
    | { kind: 'container'; key: string }
    | { kind: 'lane'; index: number }
    | { kind: 'out-of-rows'; container: string }
    | { kind: 'out-of-sequence' };
  ok: boolean;
  /** What happens on release, or why it cannot. */
  message: string;
}

/**
 * Where a new process goes: after a node (it depends on it), into a container, as the last step of the sequence,
 * or as a step at a position (0-based) of it.
 */
export type AddAnchor =
  | { kind: 'chain' }
  | { kind: 'after'; key: string }
  | { kind: 'container'; key: string }
  | { kind: 'step' }
  | { kind: 'step-at'; index: number };

export interface CanvasContextValue {
  chainId: string;
  /** Linking, deleting and adding are possible. */
  editable: boolean;
  /** Why linking `source` → `target` is not allowed, or null when it is (a cheap check; the model decides). */
  linkProblem(source: string, target: string): string | null;
  /** Adds processes (the executor picker of the `+` buttons). */
  adder: AddProcess;
  selectEdge(id: string): void;
  setEdgeStatus(edge: GraphEdge, status: DependencyStatus): void;
  removeEdge(edge: GraphEdge): void;
  /** Opens the context menu of a block, an edge, the pane or the selection (at a point of the screen). */
  openMenu(target: MenuTarget, at?: { x: number; y: number }): void;
  /** Applies a quick fix of a diagnostic (one file: at once; several: the preview first). */
  applyFix(diagnostic: Diagnostic, fix: QuickFix): void;
  /** A read of the data-flow layer was clicked: select its reader and focus the field (path inside it). */
  focusRead(reader: string, field: JsonPath): void;
}

export const CanvasContext = createContext<CanvasContextValue | null>(null);

export function useCanvas(): CanvasContextValue {
  const value = useContext(CanvasContext);
  if (!value) throw new Error('useCanvas outside the chain canvas');
  return value;
}

export interface ProcessNodeData extends Record<string, unknown> {
  /** The block that has the canvas's tab stop (roving tabindex): its own buttons are reachable with Tab. */
  active?: boolean;
  node: ProcessNode;
  issues?: NodeIssues;
  inspected?: InspectedProcess;
  run?: NodeRunState;
  /** A for_each with its own exec: its rows. */
  rows?: ForEachRunState;
  /** The run overlay is on (the canvas paints states instead of badges where it has them). */
  overlay: boolean;
  /** The data-flow layer: the `@ITEM(field)` fields it reads (chips under the block), and whether it runs per row. */
  items?: { fields: string[]; perRow: boolean };
  /** It is being dragged. */
  dragging?: boolean;
}

export interface ContainerNodeData extends Record<string, unknown> {
  /** The block that has the canvas's tab stop (roving tabindex): its own buttons are reachable with Tab. */
  active?: boolean;
  node: ContainerNode;
  issues?: NodeIssues;
  run?: NodeRunState;
  rows?: ForEachRunState;
  overlay: boolean;
  /** A block is dragged over it: what would happen on release. */
  drop?: { ok: boolean; message: string };
}

export interface StartNodeData extends Record<string, unknown> {
  /** The block that has the canvas's tab stop (roving tabindex): its own buttons are reachable with Tab. */
  active?: boolean;
  node: StartNode;
  issues?: NodeIssues;
  /** Next occurrence (ISO) by trigger id. */
  next: Record<string, string>;
  tz?: string;
}

export interface LaneNodeData extends Record<string, unknown> {
  steps: number;
  /** A block is dragged over it: where it would go (x of the gap, relative to the lane) and whether it can. */
  drop?: { ok: boolean; message: string; x: number };
}

export interface ChainEdgeData extends Record<string, unknown> {
  edge: GraphEdge;
  /** The source finished in the run overlay. */
  emphasis?: 'end' | 'error' | null;
  /** The target is running in the run overlay (as the engine reported it): the link carries the flow into it. */
  flowing?: boolean;
  /** Part of the cascade of the selected block (see cascade.ts): how it is drawn, and when its light leaves. */
  cascade?: EdgeCascade;
}

/** A link of the cascade of the selected block, for its edge. */
export interface EdgeCascade {
  direction: 'down' | 'up';
  tone: 'accent' | 'fail' | 'rows';
  /** ms after the selection when its light leaves its source. */
  delay: number;
  /** A new value for every new selection: the light plays again. */
  run: number;
}

/** A line of the data-flow layer: what a reader reads from one producer (one or more `@OUT/@FILE` reads). */
export interface DataEdgeData extends Record<string, unknown> {
  producer: string;
  reader: string;
  /** Each read, with the path of its field inside the reader (`['exec', 'command']`). */
  reads: { read: DataFlowEdge; field: JsonPath }[];
  /** Some read happens without waiting for the producer. */
  notWaiting: boolean;
  /** Explanations of the reads that do not wait. */
  problems: string[];
  /** y (flow coordinates) the line passes through at its lowest: under the blocks between its ends. */
  floor?: number;
}

// ───────────────────────────── Commands ─────────────────────────────

export interface CanvasCommands {
  fit(): void;
  /** Bring a node into view (keeps the zoom). */
  reveal(key: string): void;
  /** Ask to delete a process (the confirmation dialog). */
  remove(key: string): void;
  /** Move the keyboard focus to the canvas: to a block (the selected one by default) or a link. */
  focus(target?: { node?: string; edge?: string }): void;
}

interface CommandsState {
  byChain: Record<string, CanvasCommands>;
  register(chainId: string, commands: CanvasCommands): () => void;
}

export const useCanvasCommands = create<CommandsState>((set, get) => ({
  byChain: {},
  register: (chainId, commands) => {
    set(state => ({ byChain: { ...state.byChain, [chainId]: commands } }));
    return () => {
      if (get().byChain[chainId] === commands) {
        set(state => {
          const next = { ...state.byChain };
          delete next[chainId];
          return { byChain: next };
        });
      }
    };
  }
}));

/** Commands of the canvas of a chain (no-ops while it is not mounted). */
export function canvasCommands(chainId: string): CanvasCommands {
  return (
    useCanvasCommands.getState().byChain[chainId] ?? {
      fit: () => undefined,
      reveal: () => undefined,
      remove: () => undefined,
      focus: () => undefined
    }
  );
}

// ───────────────────────────── Preferences (per browser) ─────────────────────────────

const DATA_FLOW_KEY = 'studio.canvas.dataFlow';

function readDataFlow(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(DATA_FLOW_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

interface PrefsState {
  /** The data-flow layer, per chain. */
  dataFlow: Record<string, boolean>;
  setDataFlow(chainId: string, on: boolean): void;
}

export const useCanvasPrefs = create<PrefsState>(set => ({
  dataFlow: readDataFlow(),
  setDataFlow: (chainId, on) =>
    set(state => {
      const dataFlow = { ...state.dataFlow };
      if (on) dataFlow[chainId] = true;
      else delete dataFlow[chainId];
      try {
        window.localStorage.setItem(DATA_FLOW_KEY, JSON.stringify(dataFlow));
      } catch {
        // Private mode or blocked storage: the choice lasts for this page only.
      }
      return { dataFlow };
    })
}));

/** Whether the data-flow layer is on for a chain (kept in localStorage per chain). */
export function useDataFlow(chainId: string): [boolean, (on: boolean) => void] {
  const on = useCanvasPrefs(state => Boolean(state.dataFlow[chainId]));
  return [on, value => useCanvasPrefs.getState().setDataFlow(chainId, value)];
}
