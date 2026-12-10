import { TriangleAlert } from 'lucide-react';
import { Button, Dialog } from '../ui/index.ts';
import { useDocuments } from '../store/documents.ts';
import { LevelIcon, diagnosticWhere } from './diagnostics.tsx';

/**
 * Shown when a save is refused because the drafts bring new errors of `runnerty validate`: the list, and two ways
 * out. Nothing that validate rejects is ever written without saying so.
 */
export function SaveReviewDialog() {
  const review = useDocuments(s => s.saveReview);
  const dismiss = useDocuments(s => s.dismissSaveReview);
  const saveAnyway = useDocuments(s => s.confirmSaveAnyway);
  const saving = useDocuments(s => s.saving);
  const errors = review?.newErrors ?? [];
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
    </Dialog>
  );
}
