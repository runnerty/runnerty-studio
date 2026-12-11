import { useMemo } from 'react';
import { FileMinus2, FilePlus2, Save } from 'lucide-react';
import { paths } from '../../app/router.ts';
import { useT } from '../../i18n/index.ts';
import { chainsOfText, baseName } from '../../lib/chains.ts';
import { useDocuments, usePendingFiles } from '../../store/documents.ts';
import { list } from '../../lib/format.ts';
import { Button } from '../../ui/index.ts';

interface Entry {
  fileId: string;
  state: 'new' | 'removed';
  chains: string[];
}

/**
 * Chain files that exist only in the draft: created (not on disk yet) or removed (still on disk). Saving writes
 * them with the plan (no revert per file here: the plan entry goes with it; ⌘Z undoes both). Nothing when none.
 */
export function UnsavedChains() {
  const t = useT('overview');
  const common = useT('common');
  const pending = usePendingFiles();
  const docs = useDocuments(s => s.docs);
  const drafts = useDocuments(s => s.drafts);
  const saving = useDocuments(s => s.saving);
  const entries = useMemo<Entry[]>(
    () =>
      pending
        .filter(file => file.kind === 'chain' && (file.state === 'new' || file.state === 'removed'))
        .map(file => {
          const text = file.state === 'new' ? drafts[file.id] : docs[file.id]?.text;
          const ids = text ? chainsOfText(file.id, text).chains.map(c => c.id) : [];
          return {
            fileId: file.id,
            state: file.state as Entry['state'],
            chains: ids.length ? ids : [baseName(file.id)]
          };
        }),
    [pending, docs, drafts]
  );
  if (!entries.length) return null;
  const created = entries.filter(e => e.state === 'new').length;
  const removed = entries.length - created;
  const words = list(
    [
      created ? t('unsaved.new', { count: created }) : '',
      removed ? t('unsaved.removed', { count: removed }) : ''
    ].filter(Boolean)
  );
  return (
    <section
      aria-label={t('unsaved.label')}
      className="flex flex-col gap-2.5 rounded-card border border-accent-line/50 bg-accent-soft/40 px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold text-fg">{t('unsaved.title', { files: words })}</h2>
          <p className="text-xs text-fg-3">{t('unsaved.description')}</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={<Save />}
          loading={saving}
          onClick={() => void useDocuments.getState().save()}
        >
          {common('action.save')}
        </Button>
      </div>
      <ul className="flex flex-wrap gap-2">
        {entries.map(entry => (
          <li
            key={entry.fileId}
            className="flex h-8 items-center gap-2 rounded-control border border-line bg-card px-2.5 text-xs"
          >
            {entry.state === 'new' ? (
              <FilePlus2 className="size-3.5 text-end" aria-hidden="true" />
            ) : (
              <FileMinus2 className="size-3.5 text-error" aria-hidden="true" />
            )}
            {entry.state === 'new' ? (
              <a href={paths.chain(entry.chains[0])} className="font-medium text-fg hover:underline">
                {entry.chains.join(', ')}
              </a>
            ) : (
              <span className="font-medium text-fg-2 line-through decoration-error/60">{entry.chains.join(', ')}</span>
            )}
            <span className="font-mono text-2xs text-fg-3">{entry.fileId}</span>
            <span className="text-2xs text-fg-3">{common(entry.state === 'new' ? 'file.new' : 'file.removed')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
