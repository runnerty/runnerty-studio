/**
 * Structural changes made on the canvas (for_each, sequence, order of the file): each is an operation of the model
 * applied with `apply`, so a refusal shows the model's explanation and nothing is written. After a change the
 * block it is about stays selected and comes into view once the new layout is there.
 */
import {
  moveIntoForEach,
  moveOutOfForEach,
  moveOutOfSequence,
  moveSequenceStep,
  moveToSequence,
  reorderProcess,
  unwrapForEach,
  type ChainGraph,
  type OperationResult
} from '../../../shared/model/index.ts';
import { getT, modelField } from '../../i18n/index.ts';
import { toast } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { remainingToast } from './DeleteProcessDialog.tsx';
import { canvasCommands } from './state.ts';

export interface RunOptions {
  label?: string;
  /** Show the operation's summary (what it changed besides the move: dependencies dropped or repointed…). */
  announce?: boolean;
}

/** Applies an operation of the model; on success selects its key and brings it into view after the layout. */
export function runOperation(editor: ChainEditor, result: OperationResult, options: RunOptions = {}): OperationResult {
  const applied = editor.apply(result, options.label ? { label: options.label } : {});
  if (!applied.ok) return applied;
  const chainId = editor.chain.id ?? '';
  if (applied.key) {
    const key = applied.key;
    useEditorSelection.getState().select(chainId, { kind: 'node', key });
    revealLater(chainId, key);
  }
  const t = getT('canvas');
  if (applied.remaining?.length)
    remainingToast(
      t('remaining.check', { count: applied.remaining.length }),
      applied.remaining,
      modelField(applied, 'summary')
    );
  else if (options.announce)
    toast({ tone: 'neutral', title: t('canvas.done'), description: modelField(applied, 'summary'), duration: 6000 });
  return applied;
}

const pending = new Map<string, string>();

/** Brings a node into view once the layout that has it is drawn (or after a while, when the layout did not change). */
export function revealLater(chainId: string, key: string): void {
  pending.set(chainId, key);
  window.setTimeout(() => {
    if (pending.get(chainId) !== key) return;
    pending.delete(chainId);
    canvasCommands(chainId).reveal(key);
  }, 700);
}

/** Called by the canvas when a new layout has been animated in: the pending reveal, if any. */
export function takePendingReveal(chainId: string): string | undefined {
  const key = pending.get(chainId);
  pending.delete(chainId);
  return key;
}

// ───────────────────────────── Moves of one block ─────────────────────────────

/** Steps of the sequence, in order. */
export function stepsOf(graph: ChainGraph): string[] {
  return graph.nodes
    .filter(n => n.kind === 'process' && n.placement.kind === 'sequence')
    .sort((a, b) => (a.kind === 'process' && b.kind === 'process' ? (a.step ?? 0) - (b.step ?? 0) : 0))
    .map(n => n.key);
}

/** Index of a block in its list (`processes`, the rows of its container, the sequence). */
export function indexInList(graph: ChainGraph, key: string): { index: number; length: number } | null {
  const node = graph.nodes.find(n => n.key === key);
  if (!node || node.kind === 'start') return null;
  const mainLength = graph.nodes.filter(
    n => n.kind === 'container' || (n.kind === 'process' && n.placement.kind === 'processes')
  ).length;
  if (node.kind === 'container') return { index: node.path[node.path.length - 1] as number, length: mainLength };
  const placement = node.placement;
  if (placement.kind === 'row') {
    const container = graph.nodes.find(n => n.key === placement.container);
    return { index: placement.index, length: container?.kind === 'container' ? container.children.length : 0 };
  }
  if (placement.kind === 'sequence') return { index: placement.index, length: stepsOf(graph).length };
  return { index: placement.index, length: mainLength };
}

/**
 * Moving a block one place earlier or later in its list: a step changes when it runs (`moveSequenceStep`); a
 * process of `processes` or of the rows only changes the order of the file (`reorderProcess`).
 */
export function shiftResult(editor: ChainEditor, key: string, delta: -1 | 1): OperationResult | null {
  const at = indexInList(editor.graph, key);
  if (!at) return null;
  const to = at.index + delta;
  if (to < 0 || to >= at.length) return null;
  const node = editor.graph.nodes.find(n => n.key === key);
  if (node?.kind === 'process' && node.placement.kind === 'sequence') return moveSequenceStep(editor.doc, key, to);
  return reorderProcess(editor.doc, key, to);
}

export const structure = {
  moveInto: (editor: ChainEditor, key: string, container: string) => moveIntoForEach(editor.doc, key, container),
  moveOut: (editor: ChainEditor, key: string) => moveOutOfForEach(editor.doc, key, editor.project),
  unwrap: (editor: ChainEditor, key: string) => unwrapForEach(editor.doc, key, editor.project),
  toSequence: (editor: ChainEditor, key: string, index: number) => moveToSequence(editor.doc, key, index),
  outOfSequence: (editor: ChainEditor, key: string) => moveOutOfSequence(editor.doc, key),
  moveStep: (editor: ChainEditor, key: string, index: number) => moveSequenceStep(editor.doc, key, index)
};
