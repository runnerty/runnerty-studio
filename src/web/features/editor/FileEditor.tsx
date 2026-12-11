import { useEffect, useMemo, useRef } from 'react';
import type { Ref } from 'react';
import { FileMinus2, FilePlus2, FileQuestion, Lock, Undo2 } from 'lucide-react';
import { Button, CodeEditor, EmptyState, Skeleton } from '../../ui/index.ts';
import type { CodeEditorHandle, EditorMarker } from '../../ui/index.ts';
import { useT } from '../../i18n/index.ts';
import { useDocuments, useFileDoc, useFileState, useFileText } from '../../store/documents.ts';
import { useDiagnostics } from '../../store/project.ts';
import { locateDiagnostic } from '../../lib/locate.ts';
import type { Located } from '../../lib/locate.ts';
import { ConflictBanner } from '../../app/ConflictBanner.tsx';

export interface FileEditorProps {
  fileId: string;
  /** Range to select once the text is there (a diagnostic or a process to focus). */
  focus?: (text: string) => Located | null;
  handle?: Ref<CodeEditorHandle>;
  label: string;
  /** Show the conflict band inside the editor (default). Pages that have a banner region render it there. */
  conflictBanner?: boolean;
}

/**
 * The JSON of a project file, edited through the document store: every keystroke is an `applyChange` (typing
 * coalesces into one undo entry), undo/redo are the store's, diagnostics of this file are lint marks.
 * Works for a file on disk and for a new file (created on save); a file the editor removed shows that, with Undo.
 * Shows the conflict band and the read-only reason when there is one.
 */
export function FileEditor({ fileId, focus, handle, label, conflictBanner = true }: FileEditorProps) {
  // The file as the editor has it: the doc on disk, or a made-up one for a new file; undefined when removed.
  const doc = useFileDoc(fileId);
  const state = useFileState(fileId);
  const text = useFileText(fileId);
  const loaded = useDocuments(s => s.status === 'ready');
  const applyChange = useDocuments(s => s.applyChange);
  const undo = useDocuments(s => s.undo);
  const redo = useDocuments(s => s.redo);
  const diagnostics = useDiagnostics();
  const inner = useRef<CodeEditorHandle>(null);
  const t = useT('editor');
  const common = useT('common');
  const kind = doc?.kind;

  const markers = useMemo<EditorMarker[]>(() => {
    if (!kind || text === undefined) return [];
    return diagnostics
      .filter(d => d.fileId === fileId)
      .map(d => {
        const at = locateDiagnostic(text, d, kind) ?? { from: 0, to: Math.max(0, text.indexOf('\n')) };
        return { ...at, severity: d.level, message: `${d.code}: ${d.message}`, hint: d.suggestion };
      });
    // markers follow the diagnostics; the text they were located in is the one of that validation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagnostics, fileId, kind]);

  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !focus || text === undefined) return;
    const at = focus(text);
    if (!at) return;
    focused.current = true;
    requestAnimationFrame(() => inner.current?.select(at.from, at.to));
  }, [focus, text]);

  if (state === 'removed') {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2 p-3">
        {conflictBanner && <ConflictBanner fileId={fileId} />}
        <EmptyState
          compact
          icon={<FileMinus2 />}
          title={t('removed.title')}
          description={t('removed.description')}
          actions={
            <Button size="sm" icon={<Undo2 />} onClick={() => undo()}>
              {common('action.undo')}
            </Button>
          }
        />
      </div>
    );
  }
  if (!doc || text === undefined) {
    if (state === undefined && loaded)
      return (
        <EmptyState
          compact
          icon={<FileQuestion />}
          title={t('unknown.title')}
          description={t('unknown.description', { file: fileId })}
        />
      );
    return <Skeleton className="h-full min-h-60 rounded-none" />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 p-3 pb-1 empty:hidden">
        {conflictBanner && <ConflictBanner fileId={fileId} />}
        {state === 'new' && (
          <div className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
            <FilePlus2 className="size-3.5 text-fg-3" aria-hidden="true" />
            {t('new')}
          </div>
        )}
        {!doc.writable && (
          <div className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
            <Lock className="size-3.5 text-fg-3" aria-hidden="true" />
            {doc.readOnlyReason ? t('readOnly.reason', { reason: doc.readOnlyReason }) : t('readOnly')}
          </div>
        )}
      </div>
      <CodeEditor
        value={text}
        readOnly={!doc.writable}
        label={label}
        markers={markers}
        onChange={next => applyChange(fileId, next, { label: t('undoLabel'), coalesceKey: `json:${fileId}` })}
        onUndo={() => undo()}
        onRedo={() => redo()}
        handle={(value: CodeEditorHandle | null) => {
          inner.current = value;
          if (typeof handle === 'function') handle(value);
          else if (handle) (handle as { current: CodeEditorHandle | null }).current = value;
        }}
        className="flex-1"
      />
    </div>
  );
}
