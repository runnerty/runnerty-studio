import { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileMinus2, FilePen, FilePlus2, GitCompare, TriangleAlert } from 'lucide-react';
import type { ChangePreview, ProjectOperationResult } from '../../../shared/model/index.ts';
import type { ProcessReference } from '../../../shared/model/refs.ts';
import { modelField, useT } from '../../i18n/index.ts';
import { Badge, Button, Dialog, TooltipProvider, cn } from '../../ui/index.ts';
import { applyProjectResult, previewProjectResult, type ApplyOptions } from '../chain-editor/useChainEditor.ts';

/**
 * The dialog that shows what a multi-file operation (rename everywhere, create / duplicate / delete a chain,
 * rename a config id…) is going to change, before it is applied. Every place that changes, by file, with the
 * text before and after; the references the operation could not rewrite; files created and removed.
 *
 *   const outcome = await confirmProjectChange(renameProcessEverywhere(project, chain, key, newId), {
 *     title: `Rename ${key}`,
 *     confirmLabel: 'Rename'
 *   });
 *   if (outcome) select(outcome.key);
 *
 * A refusal of the operation shows its message (and its references) with a single Close button and resolves
 * null. Confirming applies the change through the document store as ONE undoable entry (nothing is saved:
 * the user saves as usual) and resolves the applied result; cancelling resolves null.
 */
export interface ConfirmOptions extends ApplyOptions {
  title: string;
  /** One line under the title. Default: the operation's summary. */
  description?: string;
  /** Text of the primary button. Default: "Apply". */
  confirmLabel?: string;
  /** The primary button in red (delete a chain). */
  danger?: boolean;
  /**
   * How to present `remaining`: default "Not changed: check these by hand" (free text that names what is
   * renamed). A delete passes e.g. `{ title: 'Tests that will fail', description: 'They test this chain…' }`.
   */
  remainingLabel?: { title: string; description?: string };
}

export function confirmProjectChange(
  result: ProjectOperationResult,
  options: ConfirmOptions
): Promise<Extract<ProjectOperationResult, { ok: true }> | null> {
  return new Promise(resolve => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    const close = (value: Extract<ProjectOperationResult, { ok: true }> | null) => {
      root.unmount();
      host.remove();
      resolve(value);
    };
    root.render(
      <TooltipProvider delayDuration={350}>
        <ChangesDialog result={result} options={options} onDone={close} />
      </TooltipProvider>
    );
  });
}

function ChangesDialog({
  result,
  options,
  onDone
}: {
  result: ProjectOperationResult;
  options: ConfirmOptions;
  onDone: (value: Extract<ProjectOperationResult, { ok: true }> | null) => void;
}) {
  const t = useT('changes');
  const common = useT('common');
  const [open, setOpen] = useState(true);
  const finish = (value: Extract<ProjectOperationResult, { ok: true }> | null) => {
    setOpen(false);
    // Let the closing animation run before the host is removed.
    window.setTimeout(() => onDone(value), 120);
  };

  if (!result.ok) {
    return (
      <Dialog
        open={open}
        onOpenChange={next => !next && finish(null)}
        title={options.title}
        description={t('notPossible')}
        icon={<TriangleAlert />}
        tone="warning"
        size="lg"
        footer={<Button onClick={() => finish(null)}>{common('action.close')}</Button>}
      >
        <p className="text-xs leading-relaxed text-fg-2">{modelField(result, 'message')}</p>
        {result.references && result.references.length > 0 && <References references={result.references} />}
      </Dialog>
    );
  }

  const files = previewProjectResult(result);
  const created = result.create ?? [];
  const removed = result.remove ?? [];
  const byFile = new Map<string, ChangePreview[]>();
  const wholeFiles = new Set([...created.map(c => c.fileId), ...removed]);
  for (const change of result.preview) {
    // A created or removed file is shown once, by its header, not as a line change too.
    if (wholeFiles.has(change.fileId)) continue;
    const list = byFile.get(change.fileId) ?? [];
    list.push(change);
    byFile.set(change.fileId, list);
  }
  const fileCount = new Set([...byFile.keys(), ...created.map(c => c.fileId), ...removed]).size;

  const apply = () => {
    const applied = applyProjectResult(result, options);
    finish(applied.ok ? applied : null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && finish(null)}
      title={options.title}
      description={options.description ?? modelField(result, 'summary')}
      icon={<GitCompare />}
      size="lg"
      footer={
        <>
          <Button onClick={() => finish(null)}>{common('action.cancel')}</Button>
          <Button variant={options.danger ? 'danger' : 'primary'} onClick={apply} disabled={!files.ok}>
            {options.confirmLabel ?? common('action.apply')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs text-fg-3">
          {t('summary', {
            changes: t('changes', { count: result.preview.length }),
            files: common('count.files', { count: fileCount })
          })}
        </p>
        {!files.ok && <p className="text-xs text-error">{files.message}</p>}
        {created.map(file => (
          <FileHeader key={`c:${file.fileId}`} fileId={file.fileId} state="new" />
        ))}
        {removed.map(fileId => (
          <FileHeader key={`r:${fileId}`} fileId={fileId} state="removed" />
        ))}
        {[...byFile.entries()].map(([fileId, changes]) => (
          <section key={fileId} className="overflow-hidden rounded-control border border-line">
            <FileHeader fileId={fileId} state="modified" count={changes.length} bare />
            <ul className="divide-y divide-line">
              {changes.map((change, index) => (
                <li key={index} className="grid grid-cols-[48px_minmax(0,1fr)] gap-2 px-3 py-1.5 text-2xs">
                  <span className="tabular text-fg-3">{change.line > 0 ? `:${change.line}` : ''}</span>
                  <div className="min-w-0">
                    <div className="text-fg-3">{modelField(change, 'what')}</div>
                    <div className="truncate font-mono text-error">
                      <span aria-hidden="true" className="mr-1 select-none">
                        −
                      </span>
                      <span className="sr-only">{t('before')} </span>
                      <span className="line-through decoration-error/50">{change.before}</span>
                    </div>
                    <div className="truncate font-mono text-end">
                      <span aria-hidden="true" className="mr-1 select-none">
                        +
                      </span>
                      <span className="sr-only">{t('after')} </span>
                      {change.after}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {result.remaining && result.remaining.length > 0 && (
          <div className="rounded-control border border-warning/30 bg-warning/5 p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
              <TriangleAlert className="size-3.5" /> {options.remainingLabel?.title ?? t('remaining.title')}
            </p>
            <p className="mt-1 text-2xs text-fg-3">
              {options.remainingLabel ? options.remainingLabel.description : t('remaining.description')}
            </p>
            <References references={result.remaining} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

function FileHeader({
  fileId,
  state,
  count,
  bare
}: {
  fileId: string;
  state: 'new' | 'removed' | 'modified';
  count?: number;
  bare?: boolean;
}) {
  const common = useT('common');
  const Icon = state === 'new' ? FilePlus2 : state === 'removed' ? FileMinus2 : FilePen;
  return (
    <div
      className={cn(
        'flex items-center gap-2 px-3 py-2 text-xs',
        bare ? 'border-b border-line bg-tile' : 'rounded-control border border-line bg-tile'
      )}
    >
      <Icon className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
      <span className={cn('min-w-0 flex-1 truncate font-mono', state === 'removed' && 'line-through text-fg-3')}>
        {fileId}
      </span>
      {count !== undefined && <span className="tabular text-2xs text-fg-3">{count}</span>}
      <Badge tone={state === 'new' ? 'success' : state === 'removed' ? 'error' : 'outline'}>
        {common(state === 'new' ? 'file.new' : state === 'removed' ? 'file.removed' : 'file.modified')}
      </Badge>
    </div>
  );
}

function References({ references }: { references: ProcessReference[] }) {
  return (
    <ul className="mt-2 flex flex-col gap-1">
      {references.map((reference, index) => (
        <li key={index} className="flex min-w-0 items-baseline gap-2 text-2xs">
          <span className="shrink-0 font-mono text-fg-2">
            {reference.fileId}
            {reference.line > 0 ? `:${reference.line}` : ''}
          </span>
          <span className="min-w-0 truncate font-mono text-fg-3">{modelField(reference, 'text')}</span>
        </li>
      ))}
    </ul>
  );
}
