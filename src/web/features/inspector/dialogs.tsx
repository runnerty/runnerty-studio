import { useMemo, useState } from 'react';
import { PenLine, Trash2 } from 'lucide-react';
import {
  deleteProcess,
  findProcessReferences,
  renameProcessEverywhere,
  type ProcessReference,
  type ReferenceKind
} from '../../../shared/model/index.ts';
import { modelField, useT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';
import { Button, Dialog, Input, toast } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { confirmProjectChange } from '../changes/index.ts';

const KIND = {
  depends_process: 'reference.dependency',
  'for_each.from': 'reference.forEachFrom',
  expression: 'reference.expression',
  depends_chains: 'reference.chainDependency',
  'test-simulate': 'reference.testSimulate',
  'test-expect-process': 'reference.testExpectProcess',
  'test-expect-rows': 'reference.testExpectRows',
  'test-row-process': 'reference.testRowProcess',
  'test-chain': 'reference.testChain',
  'test-notification': 'reference.testNotification'
} as const satisfies Record<ReferenceKind, MessageKey<'inspector'>>;

/** References as a list: file:line, what kind, what is written. */
export function ReferenceList({ references }: { references: ProcessReference[] }) {
  const t = useT('inspector');
  if (references.length === 0) return <p className="text-xs text-fg-3">{t('references.none')}</p>;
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
            <span className="shrink-0 text-2xs text-fg-3">{t(KIND[reference.kind])}</span>
          </div>
          <code className="truncate font-mono text-2xs text-fg-2">
            {reference.from ? `${reference.from} · ` : ''}
            {modelField(reference, 'text')}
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
  const t = useT('inspector');
  const common = useT('common');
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
      setError(modelField(result, 'message'));
      return;
    }
    close();
    const applied = await confirmProjectChange(result, {
      title: t('rename.to', { from: currentId, to: next }),
      confirmLabel: common('action.rename')
    });
    if (applied?.key) useEditorSelection.getState().select(chainId, { kind: 'node', key: applied.key });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={value => (value ? onOpenChange(true) : close())}
      title={t('header.rename', { id: currentId })}
      description={t('rename.description')}
      icon={<PenLine />}
      size="md"
      footer={
        <>
          <Button onClick={close}>{common('action.cancel')}</Button>
          <Button variant="primary" onClick={() => void check()} disabled={next === '' || next === currentId}>
            {common('action.continue')}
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
            {t('rename.newId')}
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
              ? t('rename.nothing', { id: currentId })
              : t('rename.summary', {
                  places: t('rename.places', { count: references.length }),
                  files: common('count.files', { count: files })
                })}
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
  const t = useT('inspector');
  const common = useT('common');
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
      title={t('delete.title', { id: currentId || nodeKey })}
      description={t('delete.description')}
      icon={<Trash2 />}
      tone="error"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{common('action.cancel')}</Button>
          <Button
            variant="danger"
            disabled={!preview?.ok || !editor.writable}
            onClick={() => {
              if (!preview?.ok) return;
              const applied = editor.apply(preview, { label: modelField(preview, 'summary') });
              onOpenChange(false);
              if (!applied.ok) return;
              if (editor.chain.id) useEditorSelection.getState().clear(editor.chain.id);
              const remaining = applied.remaining ?? [];
              if (remaining.length > 0) {
                toast({
                  tone: 'warning',
                  title: t('delete.remaining', { summary: modelField(preview, 'summary'), count: remaining.length }),
                  description: (
                    <ul className="mt-1 flex flex-col gap-0.5 font-mono text-2xs">
                      {remaining.slice(0, 8).map(reference => (
                        <li key={`${reference.fileId}:${reference.line}:${reference.text}`}>
                          {reference.fileId}:{reference.line} {reference.text}
                        </li>
                      ))}
                      {remaining.length > 8 && <li>{t('delete.more', { number: remaining.length - 8 })}</li>}
                    </ul>
                  ),
                  duration: 12_000
                });
              } else toast({ tone: 'success', title: modelField(preview, 'summary') });
            }}
          >
            {common('action.delete')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {preview && !preview.ok && <p className="text-xs text-error">{modelField(preview, 'message')}</p>}
        <p className="text-xs text-fg-3">{t('delete.references', { id: currentId || nodeKey })}</p>
        <ReferenceList references={references} />
      </div>
    </Dialog>
  );
}
