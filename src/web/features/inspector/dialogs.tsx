import { useMemo, useState } from 'react';
import { PenLine, Trash2 } from 'lucide-react';
import {
  deleteProcess,
  findProcessReferences,
  renameProcessEverywhere,
  type ProcessReference,
  type ReferenceKind
} from '../../../shared/model/index.ts';
import { Button, Dialog, Input, toast } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { confirmProjectChange } from '../changes/index.ts';

const KIND: Record<ReferenceKind, string> = {
  depends_process: 'dependency',
  'for_each.from': 'for_each from',
  expression: 'expression',
  depends_chains: 'chain dependency',
  'test-simulate': 'test: simulate',
  'test-expect-process': 'test: expected process',
  'test-expect-rows': 'test: expected rows',
  'test-row-process': 'test: row process',
  'test-chain': 'test: chain',
  'test-notification': 'test: notification'
};

/** References as a list: file:line, what kind, what is written. */
export function ReferenceList({ references }: { references: ProcessReference[] }) {
  if (references.length === 0) return <p className="text-xs text-fg-3">No references.</p>;
  return (
    <ul className="flex flex-col overflow-hidden rounded-control border border-line">
      {references.map(reference => (
        <li
          key={`${reference.fileId}:${reference.line}:${reference.column}:${reference.text}`}
          className="flex flex-col gap-0.5 border-b border-line px-2.5 py-1.5 last:border-b-0"
        >
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">
              {reference.fileId}:{reference.line}
            </code>
            <span className="shrink-0 text-2xs text-fg-3">{KIND[reference.kind]}</span>
          </div>
          <code className="truncate font-mono text-2xs text-fg-2">
            {reference.from ? `${reference.from} · ` : ''}
            {reference.text}
          </code>
        </li>
      ))}
    </ul>
  );
}

/**
 * Rename a process everywhere: its chain, other chains and the tests. The new id first (checked here), then the
 * preview of every place that changes (`confirmProjectChange`), then one undoable change; the selection follows
 * the new key. A file that has to change and is read only: the preview says so and nothing changes.
 */
export function RenameDialog({
  editor,
  nodeKey,
  currentId,
  open,
  onOpenChange
}: {
  editor: ChainEditor;
  nodeKey: string;
  currentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [text, setText] = useState(currentId);
  const [error, setError] = useState<string | null>(null);
  const references = useMemo(
    () => (open ? findProcessReferences(editor.project, { chain: editor.chain, process: nodeKey }) : []),
    [open, editor.project, editor.chain, nodeKey]
  );
  const files = new Set(references.map(reference => reference.fileId)).size;
  const close = () => {
    onOpenChange(false);
    setError(null);
    setText(currentId);
  };
  const next = text.trim();
  const check = async () => {
    const chainId = editor.chain.id;
    if (!chainId) return;
    const result = renameProcessEverywhere(editor.project, chainId, nodeKey, next);
    if (!result.ok && ['invalid-id', 'duplicate-id', 'not-found'].includes(result.reason)) {
      setError(result.message);
      return;
    }
    close();
    const applied = await confirmProjectChange(result, {
      title: `Rename ${currentId} to ${next}`,
      confirmLabel: 'Rename'
    });
    if (applied?.key) useEditorSelection.getState().select(chainId, { kind: 'node', key: applied.key });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={value => (value ? onOpenChange(true) : close())}
      title={`Rename ${currentId}`}
      description="Everything that names it is renamed with it: this chain, other chains and the tests."
      icon={<PenLine />}
      size="md"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={() => void check()} disabled={next === '' || next === currentId}>
            Continue
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <form
          className="flex flex-col gap-1.5"
          onSubmit={event => {
            event.preventDefault();
            if (next !== '' && next !== currentId) void check();
          }}
        >
          <label htmlFor="rename-process" className="text-xs font-medium text-fg-2">
            New id
          </label>
          <Input
            id="rename-process"
            mono
            autoFocus
            value={text}
            aria-invalid={Boolean(error)}
            onChange={event => {
              setText(event.target.value);
              setError(null);
            }}
          />
          {error && <p className="text-2xs text-error">{error}</p>}
        </form>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-fg-3">
            {references.length === 0
              ? `Nothing else names ${currentId}.`
              : `${references.length} ${references.length === 1 ? 'place names' : 'places name'} it, in ${files} ${files === 1 ? 'file' : 'files'}. Continue shows each change before it is made.`}
          </p>
          {references.length > 0 && <ReferenceList references={references} />}
        </div>
      </div>
    </Dialog>
  );
}

/** Delete a process: the references first; after it, what could not be removed. */
export function DeleteDialog({
  editor,
  nodeKey,
  currentId,
  open,
  onOpenChange
}: {
  editor: ChainEditor;
  nodeKey: string;
  currentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const preview = useMemo(
    () => (open ? deleteProcess(editor.doc, nodeKey, editor.project) : null),
    [open, editor.doc, nodeKey, editor.project]
  );
  const references = useMemo(
    () => (open ? findProcessReferences(editor.project, { chain: editor.chain, process: nodeKey }) : []),
    [open, editor.project, editor.chain, nodeKey]
  );
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${currentId || nodeKey}?`}
      description="Dependencies on it in this chain are removed with it. Expressions and other files are not rewritten."
      icon={<Trash2 />}
      tone="error"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="danger"
            disabled={!preview?.ok || !editor.writable}
            onClick={() => {
              if (!preview?.ok) return;
              const applied = editor.apply(preview, { label: preview.summary });
              onOpenChange(false);
              if (!applied.ok) return;
              if (editor.chain.id) useEditorSelection.getState().clear(editor.chain.id);
              const remaining = applied.remaining ?? [];
              if (remaining.length > 0) {
                toast({
                  tone: 'warning',
                  title: `${preview.summary} ${remaining.length} ${remaining.length === 1 ? 'reference remains' : 'references remain'}`,
                  description: (
                    <ul className="mt-1 flex flex-col gap-0.5 font-mono text-2xs">
                      {remaining.slice(0, 8).map(reference => (
                        <li key={`${reference.fileId}:${reference.line}:${reference.text}`}>
                          {reference.fileId}:{reference.line} {reference.text}
                        </li>
                      ))}
                      {remaining.length > 8 && <li>and {remaining.length - 8} more</li>}
                    </ul>
                  ),
                  duration: 12_000
                });
              } else toast({ tone: 'success', title: preview.summary });
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {preview && !preview.ok && <p className="text-xs text-error">{preview.message}</p>}
        <p className="text-xs text-fg-3">References to {currentId || nodeKey}:</p>
        <ReferenceList references={references} />
      </div>
    </Dialog>
  );
}
