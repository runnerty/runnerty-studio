/** Confirmation before deleting a process: what references it, and what will stay behind. */
import { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import { deleteProcess, findProcessReferences, type ProcessReference } from '../../../shared/model/index.ts';
import { getT, useT } from '../../i18n/index.ts';
import { Button, Dialog, toast } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';

const t = getT('canvas');

const KIND_LABEL = {
  depends_process: 'reference.dependsProcess',
  'for_each.from': 'reference.forEachFrom',
  expression: 'reference.expression',
  depends_chains: 'reference.dependsChains',
  'test-simulate': 'reference.testSimulate',
  'test-expect-process': 'reference.testExpectProcess',
  'test-expect-rows': 'reference.testExpectRows',
  'test-row-process': 'reference.testRowProcess',
  'test-chain': 'reference.testChain',
  'test-notification': 'reference.testNotification'
} as const satisfies Record<ProcessReference['kind'], string>;

export function referenceLine(reference: ProcessReference): string {
  const kind = t(KIND_LABEL[reference.kind]);
  return reference.from
    ? t('reference.line', { from: reference.from, kind, text: reference.text })
    : t('reference.lineNoFrom', { kind, text: reference.text });
}

/** A warning toast with what an operation could not rewrite (file:line and what it is), under `title`. */
export function remainingToast(title: string, remaining: ProcessReference[], description?: string) {
  toast({
    tone: 'warning',
    title,
    description: (
      <>
        {description && <span className="block">{description}</span>}
        <ul className="mt-1 flex flex-col gap-0.5">
          {remaining.slice(0, 6).map((reference, i) => (
            <li key={i} className="truncate font-mono text-[11px]">
              {reference.fileId}:{reference.line} · {referenceLine(reference)}
            </li>
          ))}
          {remaining.length > 6 && <li>{t('remaining.more', { count: remaining.length - 6 })}</li>}
        </ul>
      </>
    ),
    duration: 9000
  });
}

export function DeleteProcessDialog({
  editor,
  nodeKey,
  onClose
}: {
  editor: ChainEditor;
  nodeKey: string | null;
  onClose: () => void;
}) {
  const t = useT('canvas');
  const common = useT('common');
  const node = nodeKey ? editor.graph.nodes.find(n => n.key === nodeKey) : undefined;
  const references = useMemo(
    () => (nodeKey ? findProcessReferences(editor.project, { chain: editor.chain, process: nodeKey }) : []),
    [editor.project, editor.chain, nodeKey]
  );
  const id = node && node.kind !== 'start' ? node.id || node.key : nodeKey;
  const rows = node?.kind === 'container' ? node.children.length : 0;

  const confirm = () => {
    if (!nodeKey) return;
    const result = editor.apply(deleteProcess(editor.doc, nodeKey, editor.project), {
      label: t('undo.delete', { id: id ?? '' })
    });
    onClose();
    if (!result.ok) return;
    useEditorSelection.getState().clear(editor.chain.id ?? '');
    if (result.remaining?.length)
      remainingToast(t('remaining.deleted', { count: result.remaining.length, id: id ?? '' }), result.remaining);
  };

  return (
    <Dialog
      open={Boolean(nodeKey)}
      onOpenChange={open => !open && onClose()}
      title={t('delete.title', { id: id ?? '' })}
      description={rows ? t('delete.withRows', { count: rows }) : t('delete.plain')}
      icon={<Trash2 />}
      tone="warning"
      size="md"
      footer={
        <>
          <Button onClick={onClose}>{common('action.cancel')}</Button>
          <Button variant="danger" icon={<Trash2 />} onClick={confirm} autoFocus>
            {common('action.delete')}
          </Button>
        </>
      }
    >
      {references.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-fg-2">{t('delete.references', { count: references.length })}</p>
          <ul className="flex max-h-56 flex-col gap-px overflow-y-auto rounded-control border border-line bg-tile p-1">
            {references.map((reference, i) => (
              <li key={i} className="flex items-baseline gap-2 rounded-[6px] px-2 py-1 text-xs">
                <span className="shrink-0 font-mono text-[11px] text-fg-3">
                  {reference.fileId}:{reference.line}
                </span>
                <span className="min-w-0 truncate text-fg-2">{referenceLine(reference)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-fg-3">{t('delete.noReferences')}</p>
      )}
    </Dialog>
  );
}
