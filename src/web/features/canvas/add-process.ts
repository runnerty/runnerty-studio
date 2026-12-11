/**
 * The operation that adds a process for an executor (after a node, into a container, as a sequence step or at the
 * end of the chain), without React: the add-process menu applies it at once, and the install of an official
 * executor applies it when the module is installed.
 */
import {
  addProcess,
  allIds,
  appendSequenceStep,
  indexChain,
  insertSequenceStep,
  type ChainDocument,
  type ChainGraph,
  type OperationResult
} from '../../../shared/model/index.ts';
import { getT } from '../../i18n/index.ts';
import { uniqueId } from './executors.ts';
import type { AddAnchor } from './state.ts';

/** Where a process added "after" a node goes in the file: after it in `processes` (or in the rows). */
export function placementAfter(
  graph: ChainGraph,
  key: string
): { container?: string; index?: number; dependsOn?: string } {
  const node = graph.nodes.find(n => n.key === key);
  if (!node || node.kind === 'start') return {};
  if (node.kind === 'container') return { index: (node.path[node.path.length - 1] as number) + 1, dependsOn: node.id };
  if (node.placement.kind === 'row') {
    return { container: node.placement.container, index: node.placement.index + 1, dependsOn: node.id };
  }
  if (node.placement.kind === 'processes') return { index: node.placement.index + 1, dependsOn: node.id };
  return { dependsOn: node.id };
}

/**
 * Adds a process with a free id (NEW_PROCESS, NEW_PROCESS_2…) and this `exec` at the anchor. Returns the result
 * of the model (its `key` is the new node) and the label of its undo entry.
 */
export function addProcessAt(
  doc: ChainDocument,
  chain: unknown,
  graph: ChainGraph,
  anchor: AddAnchor,
  exec: Record<string, unknown>
): { result: OperationResult; label: string; id: string } {
  const t = getT('canvas');
  const id = uniqueId(allIds(indexChain(chain ?? {})));
  if (anchor.kind === 'step')
    return { result: appendSequenceStep(doc, { id, exec }), label: t('undo.addStep', { id }), id };
  if (anchor.kind === 'step-at')
    return { result: insertSequenceStep(doc, { id, exec }, anchor.index), label: t('undo.insertStep', { id }), id };
  if (anchor.kind === 'container')
    return {
      result: addProcess(doc, { process: { id, exec }, container: anchor.key }),
      label: t('undo.add', { id }),
      id
    };
  if (anchor.kind === 'after') {
    const where = placementAfter(graph, anchor.key);
    const process: Record<string, unknown> = { id };
    if (where.dependsOn) process.depends_process = [where.dependsOn];
    process.exec = exec;
    const input = {
      process,
      ...(where.container ? { container: where.container } : {}),
      ...(where.index !== undefined ? { index: where.index } : {})
    };
    return { result: addProcess(doc, input), label: t('undo.add', { id }), id };
  }
  return { result: addProcess(doc, { process: { id, exec } }), label: t('undo.add', { id }), id };
}
