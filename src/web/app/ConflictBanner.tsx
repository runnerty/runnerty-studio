import { FileWarning } from 'lucide-react';
import { Button, cn } from '../ui/index.ts';
import { useConflict, useDocuments } from '../store/documents.ts';
import type { FileConflict } from '../store/documents.ts';

/** What a conflict says and its two ways out (`disk` → loadDiskVersion, `mine` → keepMine). */
export interface ConflictCopy {
  title: string;
  description: string;
  disk: string;
  mine: string;
}

export function conflictCopy(fileId: string, conflict: FileConflict): ConflictCopy {
  const fromSave = conflict.source === 'save' ? 'Nothing was saved. ' : '';
  switch (conflict.kind) {
    case 'deleted':
      return {
        title: `${fileId} was removed from disk`,
        description: `${fromSave}Your unsaved changes are still here. Discard them, or keep them: saving creates the file again.`,
        disk: 'Discard my changes',
        mine: 'Keep mine'
      };
    case 'created':
      return {
        title: `A file ${fileId} appeared on disk`,
        description: `${fromSave}Your new file has the same path. Load the disk file (your new file is dropped), or keep yours: saving overwrites it.`,
        disk: 'Load disk version',
        mine: 'Keep mine'
      };
    case 'removed':
      return {
        title: `${fileId} changed on disk, and you are removing it`,
        description: `${fromSave}Keep the file as it is on disk now, or remove it anyway when you save.`,
        disk: 'Keep the file',
        mine: 'Remove anyway'
      };
    default:
      return {
        title: `${fileId} changed on disk while you were editing it`,
        description:
          conflict.source === 'save'
            ? 'Nothing was saved. Choose which version to keep, then save again.'
            : 'Choose which version to keep. Keeping yours overwrites the disk version when you save.',
        disk: 'Load disk version',
        mine: 'Keep mine'
      };
  }
}

/**
 * The band shown over a file's editor when its disk content moved while it had unsaved changes (every kind of
 * ConflictKind, each with its two choices). `compact`: the stacked form of the TopBar's list.
 */
export function ConflictBanner({ fileId, compact }: { fileId: string; compact?: boolean }) {
  const conflict = useConflict(fileId);
  const loadDisk = useDocuments(s => s.loadDiskVersion);
  const keepMine = useDocuments(s => s.keepMine);
  if (!conflict) return null;
  const copy = conflictCopy(fileId, conflict);
  return (
    <div
      role="alert"
      className={cn(
        'flex gap-3 rounded-card border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft',
        compact ? 'flex-col px-3 py-2.5' : 'items-center px-3.5 py-2.5'
      )}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <FileWarning className="mt-px size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-xs">
          <p className="break-words font-medium text-fg">{copy.title}</p>
          <p className="text-fg-2">{copy.description}</p>
        </div>
      </div>
      <div className={cn('flex shrink-0 gap-2', compact && 'justify-end')}>
        <Button size="sm" onClick={() => loadDisk(fileId)}>
          {copy.disk}
        </Button>
        <Button size="sm" onClick={() => keepMine(fileId)}>
          {copy.mine}
        </Button>
      </div>
    </div>
  );
}
