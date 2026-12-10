/**
 * Shared state of the canvas: what its nodes and edges need from the canvas (a React context), and the commands
 * the rest of the chain page sends to the canvas (fit, focus a node).
 */
import { createContext, useContext } from 'react';
import { create } from 'zustand';
import type { ForEachRunState, InspectedProcess } from '../../../shared/api.ts';
import type {
  ContainerNode,
  DependencyStatus,
  GraphEdge,
  ProcessNode,
  StartNode
} from '../../../shared/model/index.ts';
import type { NodeRunState } from '../chain-editor/contracts.ts';
import type { AddProcess } from './AddProcessMenu.tsx';

/** Diagnostics and graph problems of one node. */
export interface NodeIssues {
  level: 'error' | 'warning';
  messages: { level: 'error' | 'warning' | 'info'; text: string }[];
}

/** Where a new process goes: after a node (it depends on it), into a container, or as a sequence step. */
export type AddAnchor =
  { kind: 'chain' } | { kind: 'after'; key: string } | { kind: 'container'; key: string } | { kind: 'step' };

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
}

export const CanvasContext = createContext<CanvasContextValue | null>(null);

export function useCanvas(): CanvasContextValue {
  const value = useContext(CanvasContext);
  if (!value) throw new Error('useCanvas outside the chain canvas');
  return value;
}

export interface ProcessNodeData extends Record<string, unknown> {
  node: ProcessNode;
  issues?: NodeIssues;
  inspected?: InspectedProcess;
  run?: NodeRunState;
  /** A for_each with its own exec: its rows. */
  rows?: ForEachRunState;
  /** The run overlay is on (the canvas paints states instead of badges where it has them). */
  overlay: boolean;
}

export interface ContainerNodeData extends Record<string, unknown> {
  node: ContainerNode;
  issues?: NodeIssues;
  run?: NodeRunState;
  rows?: ForEachRunState;
  overlay: boolean;
}

export interface StartNodeData extends Record<string, unknown> {
  node: StartNode;
  issues?: NodeIssues;
  /** Next occurrence (ISO) by trigger id. */
  next: Record<string, string>;
  tz?: string;
}

export interface LaneNodeData extends Record<string, unknown> {
  steps: number;
}

export interface ChainEdgeData extends Record<string, unknown> {
  edge: GraphEdge;
  /** The source finished in the run overlay. */
  emphasis?: 'end' | 'error' | null;
}

// ───────────────────────────── Commands ─────────────────────────────

export interface CanvasCommands {
  fit(): void;
  /** Bring a node into view (keeps the zoom). */
  reveal(key: string): void;
  /** Ask to delete a process (the confirmation dialog). */
  remove(key: string): void;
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
      remove: () => undefined
    }
  );
}
