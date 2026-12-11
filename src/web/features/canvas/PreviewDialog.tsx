/** What a run of the chain would do, as `runnerty -f CHAIN --preview` prints it (of the files on disk). */
import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { api } from '../../client/client.ts';
import { useT } from '../../i18n/index.ts';
import { Badge, Dialog, Skeleton } from '../../ui/index.ts';
import { useDirtyCount, useDocuments } from '../../store/documents.ts';

export function PreviewDialog({ chainId, open, onClose }: { chainId: string; open: boolean; onClose: () => void }) {
  const t = useT('canvas');
  const diskRevision = useDocuments(s => s.diskRevision);
  const dirty = useDirtyCount() > 0;
  const preview = useQuery({
    queryKey: ['run-preview', chainId, diskRevision],
    queryFn: () => api.runPreview({ chain: chainId }),
    enabled: open,
    retry: false,
    staleTime: 30_000
  });
  const data = preview.data;
  return (
    <Dialog
      open={open}
      onOpenChange={value => !value && onClose()}
      title={t('preview.title', { chain: chainId })}
      description={t(dirty ? 'preview.descriptionSaved' : 'preview.description', { chain: chainId })}
      icon={<Eye />}
      size="lg"
    >
      {preview.isLoading ? (
        <Skeleton className="h-40" />
      ) : preview.error || data?.error ? (
        <p className="rounded-control border border-line bg-tile px-3 py-2 text-xs text-error">
          {data?.error ?? (preview.error instanceof Error ? preview.error.message : t('preview.failed'))}
        </p>
      ) : data ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1">
            {data.runs.map(label => (
              <Badge key={label} mono tone="success">
                {label}
              </Badge>
            ))}
            {data.skipped.map(label => (
              <Badge key={label} mono tone="outline">
                {t('preview.skipped', { label })}
              </Badge>
            ))}
          </div>
          <pre className="max-h-[48vh] overflow-auto rounded-control border border-line bg-canvas px-3 py-2 font-mono text-[11px] leading-4 text-fg-2">
            {data.text}
          </pre>
        </div>
      ) : null}
    </Dialog>
  );
}
