import { useCallback, useMemo } from 'react';
import { applyEdits } from '../../../shared/jsonedit.ts';
import {
  buildProjectModel,
  deriveChainGraph,
  findChain,
  type ChainDocument,
  type ChainGraph,
  type OperationResult,
  type ProjectChain,
  type ProjectModel
} from '../../../shared/model/index.ts';
import type { FileDoc } from '../../../shared/api.ts';
import { currentText, useDocuments } from '../../store/documents.ts';
import { toast } from '../../ui/index.ts';

/**
 * The one bridge between the document store (texts) and the plan ↔ graph model.
 * The canvas, the inspector and the run view all read the chain through it and change it through `apply`,
 * so there is a single way from a user action to an undoable change of the file's text.
 */

/** The model of the whole project, from the current texts (drafts included). Rebuilt when any text changes. */
export function useProjectModel(): ProjectModel {
  const revision = useDocuments(state => state.revision);
  const diskRevision = useDocuments(state => state.diskRevision);
  return useMemo(() => {
    const state = useDocuments.getState();
    return buildProjectModel(
      state.order
        .filter(id => state.docs[id])
        .map(id => ({ id, kind: state.docs[id].kind, text: currentText(state, id) ?? '' }))
    );
    // The two counters stand for "any text changed".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, diskRevision]);
}

export interface ApplyOptions {
  /** Label of the undo entry; the operation's own summary when not given. */
  label?: string;
  /** Changes with the same key within 500 ms merge into one undo entry (typing in a field). */
  coalesceKey?: string;
  /** Do not show a toast when the operation is refused (the caller shows the refusal itself). */
  silent?: boolean;
}

export interface ChainEditor {
  project: ProjectModel;
  chain: ProjectChain;
  graph: ChainGraph;
  /** The file the chain lives in, as on disk. */
  file: FileDoc;
  /** What operations take: the current text of that file and the chain's path in it. */
  doc: ChainDocument;
  /** False for a read-only file: operations are refused. */
  writable: boolean;
  /**
   * Applies the result of an operation of the model (`connect(doc, …)`, `setField(doc, …)`…) to the file's
   * text through the store. A refusal shows a toast with the model's explanation and changes nothing.
   * Returns the same result, so the caller can read `key`, `remaining` or `references`.
   */
  apply(result: OperationResult, options?: ApplyOptions): OperationResult;
}

/** The chain as the editor needs it, or null when there is no such chain (or its file is not loaded). */
export function useChainEditor(chainId: string): ChainEditor | null {
  const project = useProjectModel();
  const chain = useMemo(() => findChain(project, chainId) ?? null, [project, chainId]);
  const file = useDocuments(state => (chain ? state.docs[chain.fileId] : undefined));
  const text = useDocuments(state => (chain ? currentText(state, chain.fileId) : undefined));

  const graph = useMemo(
    () =>
      chain ? deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config }) : null,
    [chain, project]
  );

  const apply = useCallback(
    (result: OperationResult, options: ApplyOptions = {}): OperationResult => {
      if (!chain || !file) return result;
      if (!result.ok) {
        if (!options.silent) toast({ tone: 'warning', title: 'Not possible', description: result.message });
        return result;
      }
      const state = useDocuments.getState();
      const before = currentText(state, chain.fileId) ?? '';
      const after = applyEdits(before, result.edits, { prettierStable: file.prettierStable, eol: file.eol });
      state.applyChange(chain.fileId, after, {
        label: options.label ?? result.summary,
        coalesceKey: options.coalesceKey
      });
      return result;
    },
    [chain, file]
  );

  if (!chain || !file || !graph || text === undefined) return null;
  return {
    project,
    chain,
    graph,
    file,
    doc: { fileId: chain.fileId, text, path: chain.path },
    writable: file.writable && chain.writable !== false,
    apply
  };
}
