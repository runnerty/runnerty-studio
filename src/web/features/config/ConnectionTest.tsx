/**
 * "Test connection" of a declared SQL executor (MySQL, SQL Server): the server runs a shadow chain of one process
 * with the fixed command `SELECT 1`, with the saved config.json and the project's env file, and answers "Connected"
 * with how long it took, or the module's error (env values hidden). It contacts the real server, and says so.
 */
import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, PlugZap, Save } from 'lucide-react';
import { CONNECTION_TEST_TYPES, type ConnectionTestResult } from '../../../shared/api.ts';
import { api, errorMessage } from '../../client/client.ts';
import { useProject } from '../../client/queries.ts';
import { pendingFiles, useDocuments, usePendingFiles } from '../../store/documents.ts';
import { Button, cn } from '../../ui/index.ts';
import { serverError, serverReason, useT } from '../../i18n/index.ts';

/** Whether the connection of an executor of this type can be tested. */
export function canTestConnection(type: string): boolean {
  return (CONNECTION_TEST_TYPES as readonly string[]).includes(type);
}

export function ConnectionTest({
  executorId,
  type,
  className
}: {
  executorId: string;
  type: string;
  className?: string;
}) {
  const t = useT('config');
  const project = useProject();
  const pending = usePendingFiles();
  const noteId = useId();
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ConnectionTestResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const test = useMutation({
    mutationFn: () => api.testConnection(executorId),
    onMutate: () => {
      setResult(null);
      setFailure(null);
    },
    // (the result is said by its status region)
    onSuccess: answer => setResult(answer),
    onError: error => setFailure(errorMessage(error))
  });
  if (!canTestConnection(type) || !executorId) return null;

  const configFile = project.data?.configFile;
  const configUnsaved = pending.some(file => file.id === configFile);
  const run = project.data?.run;
  const refused = run && !run.supported ? (serverReason('config', run) ?? t('connection.unsupported')) : null;
  const busy = test.isPending || saving;

  const saveAndTest = async () => {
    setSaving(true);
    try {
      const outcome = await useDocuments.getState().save();
      const stillUnsaved = pendingFiles(useDocuments.getState()).some(file => file.id === configFile);
      if ((outcome === 'saved' || outcome === 'nothing') && !stillUnsaved) test.mutate();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex flex-wrap items-center gap-2">
        {configUnsaved && !refused ? (
          <Button
            size="sm"
            icon={<Save />}
            loading={saving}
            disabled={busy}
            aria-describedby={noteId}
            onClick={() => void saveAndTest()}
          >
            {t('connection.saveAndTest')}
          </Button>
        ) : (
          <Button
            size="sm"
            icon={<PlugZap />}
            loading={test.isPending}
            disabled={busy || Boolean(refused)}
            aria-describedby={noteId}
            onClick={() => test.mutate()}
          >
            {test.isPending ? t('connection.testing') : t('connection.test')}
          </Button>
        )}
        <span id={noteId} className="min-w-0 flex-1 text-2xs text-fg-3">
          {refused
            ? t('connection.refused', { reason: refused })
            : configUnsaved
              ? t('connection.unsaved', { id: executorId })
              : t('connection.note', { id: executorId })}
        </span>
      </div>
      <div role="status" aria-live="polite" className="text-xs">
        {result?.ok && (
          <p className="flex items-center gap-1.5 text-fg">
            <CircleCheck className="size-3.5 shrink-0 text-success" aria-hidden="true" />
            {t('connection.ok', { ms: result.ms })}
          </p>
        )}
        {result && !result.ok && (
          <div className="flex items-start gap-1.5">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-error" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-fg">{serverError('config', result) ?? t('connection.failed', { id: executorId })}</p>
              {result.detail && (
                <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line bg-tile px-2 py-1.5 font-mono text-[11px] text-fg-2">
                  {result.detail}
                </pre>
              )}
            </div>
          </div>
        )}
        {failure && (
          <p className="flex items-start gap-1.5 text-error">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {failure}
          </p>
        )}
      </div>
    </div>
  );
}
