import { FileMinus, FilePen, FilePlus, TriangleAlert, Undo2 } from 'lucide-react';
import { Badge, Button, Dialog, IconButton, cn } from '../ui/index.ts';
import type { Tone } from '../ui/index.ts';
import { useDocuments, usePendingFiles } from '../store/documents.ts';
import type { PendingFile } from '../store/documents.ts';
import { LevelIcon, diagnosticWhere } from './diagnostics.tsx';

const stateLook: Record<PendingFile['state'], { label: string; tone: Tone; icon: typeof FilePen; className: string }> =
  {
    modified: { label: 'modified', tone: 'neutral', icon: FilePen, className: 'text-fg-3' },
    new: { label: 'new', tone: 'success', icon: FilePlus, className: 'text-end' },
    removed: { label: 'removed', tone: 'error', icon: FileMinus, className: 'text-error' }
  };

/** "2 modified, 1 new, 1 removed" of a list of pending files. */
export function pendingSummary(files: PendingFile[]): string {
  const count = (state: PendingFile['state']) => files.filter(f => f.state === state).length;
  return (['modified', 'new', 'removed'] as const)
    .filter(state => count(state) > 0)
    .map(state => `${count(state)} ${state}`)
    .join(', ');
}

/**
 * The files a save writes, creates and removes, each with its state (and its conflict). `revertable` adds a
 * button per file that takes it back to disk (undoable).
 */
export function PendingFileList({
  files,
  revertable,
  className
}: {
  files: PendingFile[];
  revertable?: boolean;
  className?: string;
}) {
  const revert = useDocuments(s => s.revert);
  return (
    <ul
      aria-label="Unsaved files"
      className={cn('flex flex-col divide-y divide-line rounded-control border border-line bg-tile', className)}
    >
      {files.map(file => {
        const look = stateLook[file.state];
        const Icon = look.icon;
        return (
          <li key={file.id} className="flex h-8 items-center gap-2 pl-2.5 pr-1.5">
            <Icon className={cn('size-3.5 shrink-0', look.className)} aria-hidden="true" />
            <span
              className={cn(
                'min-w-0 flex-1 truncate font-mono text-2xs',
                file.state === 'removed' ? 'text-fg-3 line-through' : 'text-fg'
              )}
              title={file.id}
            >
              {file.id}
            </span>
            {file.conflict && <Badge tone="warning">conflict</Badge>}
            <Badge tone={look.tone}>{look.label}</Badge>
            {revertable && (
              <IconButton
                size="sm"
                label={file.state === 'new' ? `Drop ${file.id}` : `Revert ${file.id}`}
                icon={<Undo2 />}
                onClick={() => revert(file.id)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Shown when a save is refused because the drafts bring new errors of `runnerty validate`: the list, the files the
 * save would write, create and remove, and two ways out. Nothing that validate rejects is written without saying so.
 */
export function SaveReviewDialog() {
  const review = useDocuments(s => s.saveReview);
  const dismiss = useDocuments(s => s.dismissSaveReview);
  const saveAnyway = useDocuments(s => s.confirmSaveAnyway);
  const saving = useDocuments(s => s.saving);
  const pending = usePendingFiles();
  const errors = review?.newErrors ?? [];
  const structural = pending.some(f => f.state !== 'modified');
  return (
    <Dialog
      open={Boolean(review)}
      onOpenChange={open => !open && dismiss()}
      icon={<TriangleAlert />}
      tone="warning"
      title={errors.length === 1 ? 'This change brings a new error' : `This change brings ${errors.length} new errors`}
      description="runnerty validate rejects what you are about to save. Runnerty may refuse to start with it."
      footer={
        <>
          <Button onClick={dismiss} autoFocus>
            Keep editing
          </Button>
          <Button variant="danger" loading={saving} onClick={() => void saveAnyway()}>
            Save anyway
          </Button>
        </>
      }
    >
      <ul className="flex flex-col divide-y divide-line rounded-control border border-line bg-tile">
        {errors.map((d, i) => (
          <li key={i} className="flex gap-2.5 px-3 py-2.5">
            <LevelIcon level={d.level} className="mt-px" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 text-2xs text-fg-3">
                <span className="font-mono">{d.code}</span>
                {diagnosticWhere(d) && <span className="font-medium text-fg-2">{diagnosticWhere(d)}</span>}
                {d.path && <span className="font-mono">{d.path}</span>}
                {d.fileId && <span>{d.fileId}</span>}
              </div>
              <p className="mt-0.5 text-xs text-fg">{d.message}</p>
              {d.suggestion && <p className="mt-0.5 text-xs text-fg-3">{d.suggestion}</p>}
            </div>
          </li>
        ))}
      </ul>
      {pending.length > 0 && (
        <div className="mt-4 flex flex-col gap-1.5">
          <p className="text-2xs font-medium text-fg-3">
            {structural ? 'Saving anyway writes, creates and removes' : 'Saving anyway writes'}
            {' · '}
            {pendingSummary(pending)}
          </p>
          <PendingFileList files={pending} />
        </div>
      )}
    </Dialog>
  );
}
