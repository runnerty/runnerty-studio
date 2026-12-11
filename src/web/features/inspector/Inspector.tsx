import { MousePointerClick } from 'lucide-react';
import { START_KEY } from '../../../shared/model/index.ts';
import { useT } from '../../i18n/index.ts';
import { EmptyState } from '../../ui/index.ts';
import type { InspectorProps } from '../chain-editor/contracts.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import { ChainInspector } from './chain/ChainInspector.tsx';
import { EdgeInspector } from './EdgeInspector.tsx';
import { ProcessInspector } from './ProcessInspector.tsx';

/**
 * The right-hand panel of the chain editor: the selected process, for_each, edge or the chain itself, edited
 * with forms. Every change is an operation of the model applied through the bridge (one undo step per field).
 */
export function Inspector({ chainId }: InspectorProps) {
  const editor = useChainEditor(chainId);
  const selection = useSelectionOf(chainId);
  const focusPath = useEditorSelection(state => (state.chainId === chainId ? state.focusPath : null));
  const focusTick = useEditorSelection(state => state.focusTick);
  const t = useT('inspector');

  if (!editor) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          icon={<MousePointerClick />}
          title={t('empty.title')}
          description={t('empty.description', { chain: chainId })}
        />
      </div>
    );
  }

  const content = (() => {
    if (selection.kind === 'edge') {
      const edge = editor.graph.edges.find(candidate => candidate.key === selection.id);
      if (edge) return <EdgeInspector key={edge.key} editor={editor} edge={edge} />;
    }
    if (selection.kind === 'node' && selection.key !== START_KEY) {
      const node = editor.graph.nodes.find(candidate => candidate.key === selection.key);
      if (node && node.kind !== 'start')
        return (
          <ProcessInspector key={node.key} editor={editor} node={node} focusPath={focusPath} focusTick={focusTick} />
        );
    }
    const start = editor.graph.nodes.find(node => node.kind === 'start');
    if (start?.kind === 'start')
      return <ChainInspector key="@chain" editor={editor} node={start} focusPath={focusPath} focusTick={focusTick} />;
    return null;
  })();

  return <div className="flex h-full min-h-0 flex-col bg-card">{content}</div>;
}
