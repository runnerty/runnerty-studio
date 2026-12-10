/** Confirmation before deleting a process: what references it, and what will stay behind. */
import { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import { deleteProcess, findProcessReferences, type ProcessReference } from '../../../shared/model/index.ts';
import { Button, Dialog, toast } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';

const KIND_LABEL: Record<ProcessReference['kind'], string> = {
  depends_process: 'depends on it',
  'for_each.from': 'takes its rows from it',
  expression: 'reads it in an expression',
  depends_chains: 'chain waits for it',
  'test-simulate': 'test simulates it',
  'test-expect-process': 'test expects it',
  'test-expect-rows': 'test expects its rows',
  'test-row-process': 'test row process',
  'test-chain': 'test runs it',
  'test-notification': 'test notification'
};

export function referenceLine(reference: ProcessReference): string {
  const where = reference.from ? `${reference.from} ` : '';
  return `${where}${KIND_LABEL[reference.kind]}: ${reference.text}`;
}

/** A warning toast with what an operation could not rewrite (file:line and what it is). */
export function remainingToast(what: string, remaining: ProcessReference[], description?: string) {
  toast({
    tone: 'warning',
    title: `${remaining.length} reference${remaining.length > 1 ? 's' : ''} ${what}`,
    description: (
      <>
        {description && <span className="block">{description}</span>}
        <ul className="mt-1 flex flex-col gap-0.5">
          {remaining.slice(0, 6).map((reference, i) => (
            <li key={i} className="truncate font-mono text-[11px]">
              {reference.fileId}:{reference.line} · {referenceLine(reference)}
            </li>
          ))}
          {remaining.length > 6 && <li>… and {remaining.length - 6} more</li>}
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
  const node = nodeKey ? editor.graph.nodes.find(n => n.key === nodeKey) : undefined;
  const references = useMemo(
    () => (nodeKey ? findProcessReferences(editor.project, { chain: editor.chain, process: nodeKey }) : []),
    [editor.project, editor.chain, nodeKey]
  );
  const id = node && node.kind !== 'start' ? node.id || node.key : nodeKey;
  const rows = node?.kind === 'container' ? node.children.length : 0;

  const confirm = () => {
    if (!nodeKey) return;
    const result = editor.apply(deleteProcess(editor.doc, nodeKey, editor.project), { label: `Delete ${id}` });
    onClose();
    if (!result.ok) return;
    useEditorSelection.getState().clear(editor.chain.id ?? '');
    if (result.remaining?.length) remainingToast(`to ${id} remain`, result.remaining);
  };

  return (
    <Dialog
      open={Boolean(nodeKey)}
      onOpenChange={open => !open && onClose()}
      title={`Delete ${id}?`}
      description={
        rows
          ? `The for_each goes with its ${rows} row process${rows > 1 ? 'es' : ''}. Dependencies on it in this chain are removed.`
          : 'Dependencies on it in this chain are removed. Undo brings everything back.'
      }
      icon={<Trash2 />}
      tone="warning"
      size="md"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" icon={<Trash2 />} onClick={confirm} autoFocus>
            Delete
          </Button>
        </>
      }
    >
      {references.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-fg-2">
            It is referenced {references.length} time{references.length > 1 ? 's' : ''}. Expressions and other files are
            not rewritten: they stay and are listed after deleting.
          </p>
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
        <p className="text-xs text-fg-3">Nothing else references it.</p>
      )}
    </Dialog>
  );
}
