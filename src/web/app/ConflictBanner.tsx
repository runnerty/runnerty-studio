import { FileWarning } from 'lucide-react';
import { Button, cn } from '../ui/index.ts';
import { useConflict, useDocuments } from '../store/documents.ts';
import type { FileConflict } from '../store/documents.ts';
import { getT, useLanguage } from '../i18n/index.ts';

/** What a conflict says and its two ways out (`disk` → loadDiskVersion, `mine` → keepMine). */
export interface ConflictCopy {
  title: string;
  description: string;
  disk: string;
  mine: string;
}

/** In the active language. */
export function conflictCopy(fileId: string, conflict: FileConflict): ConflictCopy {
  const t = getT('app');
  const file = fileId;
  const fromSave = (text: string) => (conflict.source === 'save' ? `${t('conflict.nothingSaved')} ${text}` : text);
  switch (conflict.kind) {
    case 'deleted':
      return {
        title: t('conflict.deleted.title', { file }),
        description: fromSave(t('conflict.deleted.description')),
        disk: t('conflict.deleted.disk'),
        mine: t('conflict.keepMine')
      };
    case 'created':
      return {
        title: t('conflict.created.title', { file }),
        description: fromSave(t('conflict.created.description')),
        disk: t('conflict.loadDisk'),
        mine: t('conflict.keepMine')
      };
    case 'removed':
      return {
        title: t('conflict.removed.title', { file }),
        description: fromSave(t('conflict.removed.description')),
        disk: t('conflict.removed.disk'),
        mine: t('conflict.removed.mine')
      };
    default:
      return {
        title: t('conflict.changed.title', { file }),
        description:
          conflict.source === 'save' ? t('conflict.changed.descriptionAfterSave') : t('conflict.changed.description'),
        disk: t('conflict.loadDisk'),
        mine: t('conflict.keepMine')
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
  useLanguage();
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
