import { useMemo, useState } from 'react';
import { FileWarning, PenLine, Trash2 } from 'lucide-react';
import {
  deleteProcess,
  findProcessReferences,
  renameProcess,
  type OperationResult,
  type ProcessReference,
  type ReferenceKind
} from '../../../shared/model/index.ts';
import { Button, Dialog, Input, toast } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';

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

/** Rename a process: refused with the list when it is named outside its file; otherwise a summary, then apply. */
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
  const [result, setResult] = useState<OperationResult | null>(null);
  const references = useMemo(
    () => (open ? findProcessReferences(editor.project, { chain: editor.chain, process: nodeKey }) : []),
    [open, editor.project, editor.chain, nodeKey]
  );
  const close = () => {
    onOpenChange(false);
    setResult(null);
    setText(currentId);
  };
  const check = () => setResult(renameProcess(editor.doc, nodeKey, text.trim(), editor.project));
  const refusal = result && !result.ok ? result : null;
  const ready = result && result.ok ? result : null;

  if (refusal?.reason === 'external-references') {
    const external = (refusal.references ?? []).filter(reference => reference.fileId !== editor.file.id);
    return (
      <Dialog
        open={open}
        onOpenChange={next => (next ? onOpenChange(true) : close())}
        title={`${currentId} is named in other files`}
        description="Renaming across files comes later: nothing was changed."
        icon={<FileWarning />}
        tone="warning"
        size="md"
        footer={<Button onClick={close}>Close</Button>}
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs text-fg-2">
            Renaming {currentId} to {text.trim()} would break these references outside {editor.file.id}:
          </p>
          <ReferenceList references={external} />
          {refusal.references && refusal.references.length > external.length && (
            <>
              <p className="text-xs text-fg-3">And in this file:</p>
              <ReferenceList references={refusal.references.filter(reference => reference.fileId === editor.file.id)} />
            </>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => (next ? onOpenChange(true) : close())}
      title={ready ? `Rename ${currentId} to ${text.trim()}` : `Rename ${currentId}`}
      description={
        ready ? 'Its references in this file are renamed with it.' : 'Its references in this chain are renamed with it.'
      }
      icon={<PenLine />}
      size="md"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          {ready ? (
            <Button
              variant="primary"
              onClick={() => {
                const applied = editor.apply(ready, { label: ready.summary });
                if (applied.ok && applied.key && editor.chain.id)
                  useEditorSelection.getState().select(editor.chain.id, { kind: 'node', key: applied.key });
                close();
              }}
            >
              Rename
            </Button>
          ) : (
            <Button variant="primary" onClick={check} disabled={text.trim() === '' || text.trim() === currentId}>
              Continue
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!ready && (
          <form
            className="flex flex-col gap-1.5"
            onSubmit={event => {
              event.preventDefault();
              check();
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
              aria-invalid={Boolean(refusal)}
              onChange={event => {
                setText(event.target.value);
                setResult(null);
              }}
            />
            {refusal && <p className="text-2xs text-error">{refusal.message}</p>}
          </form>
        )}
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-fg-3">
            {ready ? 'These references change with it:' : `References to ${currentId}:`}
          </p>
          <ReferenceList references={references} />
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
