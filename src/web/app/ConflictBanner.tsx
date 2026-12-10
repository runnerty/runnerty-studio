import { FileWarning } from 'lucide-react';
import { Button } from '../ui/index.ts';
import { useConflict, useDocuments } from '../store/documents.ts';

/**
 * The band shown over a file's editor when its disk content moved while it had unsaved changes.
 * Load disk version: drop the draft. Keep mine: keep the draft and take the new disk version as its base.
 */
export function ConflictBanner({ fileId }: { fileId: string }) {
  const conflict = useConflict(fileId);
  const loadDisk = useDocuments(s => s.loadDiskVersion);
  const keepMine = useDocuments(s => s.keepMine);
  if (!conflict) return null;
  const removed = conflict.disk === null;
  return (
    <div
      role="alert"
      className="flex items-center gap-3 rounded-card border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3.5 py-2.5"
    >
      <FileWarning className="size-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-medium text-fg">
          {removed ? `${fileId} was removed from disk` : `${fileId} changed on disk while you were editing it`}
        </p>
        <p className="text-fg-2">
          {removed
            ? 'Your unsaved changes are still here. Discard them, or keep them in the Studio.'
            : conflict.source === 'save'
              ? 'Nothing was saved. Choose which version to keep, then save again.'
              : 'Choose which version to keep. Keeping yours overwrites the disk version when you save.'}
        </p>
      </div>
      <Button size="sm" onClick={() => loadDisk(fileId)}>
        {removed ? 'Discard my changes' : 'Load disk version'}
      </Button>
      <Button size="sm" onClick={() => keepMine(fileId)}>
        Keep mine
      </Button>
    </div>
  );
}
