import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, PackagePlus, Save, TerminalSquare } from 'lucide-react';
import type { CatalogModule, LogLine, ModuleAddJob } from '../../../shared/api.ts';
import { Badge, Button, Checkbox, Dialog, Spinner, cn } from '../../ui/index.ts';
import { ApiError } from '../../client/client.ts';
import { addModule, useActiveModuleAdd, useModuleAddJob, useProject } from '../../client/queries.ts';
import { useDocuments, usePendingFiles } from '../../store/documents.ts';
import { Note } from '../forms/index.ts';
import { shortModuleName } from '../config/model.tsx';
import { getT, useT } from '../../i18n/index.ts';
import { list as formatList } from '../../lib/format.ts';

/** The command the server runs, as the user reads it (the server adds `--config <file>`). */
export function addCommand(name: string, scaffold: boolean): string {
  return `runnerty add ${name}${scaffold ? '' : ' --without_scaffold'}`;
}

/** The most likely cause of a failed `runnerty add`, in words, from its log. */
export function likelyCause(log: LogLine[]): string {
  const t = getT('modules');
  const text = log.map(line => line.text).join('\n');
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|getaddrinfo|network|socket hang up/i.test(text))
    return t('cause.network');
  if (/E404|404 Not Found|No matching version|ETARGET/i.test(text)) return t('cause.notFound');
  if (/E401|E403|authentication|Unauthorized/i.test(text)) return t('cause.refused');
  if (/EACCES|EPERM/i.test(text)) return t('cause.permissions');
  if (/ERESOLVE|peer dep|unable to resolve dependency/i.test(text)) return t('cause.resolve');
  if (/ENOSPC/i.test(text)) return t('cause.noSpace');
  if (/did not end in|was stopped|Stopped:/i.test(text)) return t('cause.stopped');
  if (/could not run/i.test(text)) return t('cause.couldNotRun');
  return t('cause.other');
}

/**
 * Adds an official module to the project: says what happens (npm installs it, package.json and node_modules
 * change, then the Studio declares it), shows the command, asks to save unsaved changes first, then follows the
 * job with its log. On success it hands over to the declare form, once the project lists the module.
 */
export function AddModuleDialog({
  module,
  jobId: initialJob,
  open,
  onOpenChange,
  onDeclare
}: {
  module: CatalogModule | null;
  /** A job already started (reopening the dialog of a running add). */
  jobId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Open the declare form for the installed module (its `type` in config.json). */
  onDeclare: (type: string) => void;
}) {
  const t = useT('modules');
  const common = useT('common');
  const [scaffold, setScaffold] = useState(false);
  const [jobId, setJobId] = useState<string | undefined>(initialJob);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = usePendingFiles();
  const active = useActiveModuleAdd();
  const job = useModuleAddJob(jobId);
  const project = useProject();
  const name = module?.name ?? job?.name ?? '';
  const installed = project.data?.modules.find(item => item.name === name);

  useEffect(() => {
    if (open) {
      setJobId(initialJob);
      setError(null);
      setScaffold(false);
    }
  }, [open, initialJob]);

  const busyOther = active && active.id !== jobId ? active : undefined;
  const supported = Boolean(module?.support);

  const start = async () => {
    if (!module) return;
    setStarting(true);
    setError(null);
    try {
      const started = await addModule({ name: module.name, scaffold });
      setJobId(started.id);
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.status === 409
            ? failure.message
            : failure.status === 403
              ? failure.message
              : t('add.refused', { message: failure.message })
          : (failure as Error).message
      );
    } finally {
      setStarting(false);
    }
  };

  const saveAll = async () => {
    setSaving(true);
    try {
      await useDocuments.getState().save();
    } finally {
      setSaving(false);
    }
  };

  const title = t('add.title', { name: module ? module.title : shortModuleName(name) });
  const code = (text: ReactNode) => <code className="font-mono text-fg">{text}</code>;
  const em = (text: ReactNode) => <span className="text-fg">{text}</span>;
  const running = job?.status === 'running';
  const done = job?.status === 'done';

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      icon={<PackagePlus />}
      title={title}
      description={job ? job.command : module?.description}
      footer={
        !job ? (
          <>
            <Button onClick={() => onOpenChange(false)}>{common('action.cancel')}</Button>
            <Button
              variant="primary"
              icon={<PackagePlus />}
              loading={starting}
              disabled={!module || !supported || pending.length > 0 || Boolean(busyOther)}
              onClick={() => void start()}
            >
              {t('add.install')}
            </Button>
          </>
        ) : running ? (
          <Button onClick={() => onOpenChange(false)}>{common('action.hide')}</Button>
        ) : done ? (
          <>
            <Button onClick={() => onOpenChange(false)}>{common('action.close')}</Button>
            <Button
              variant="primary"
              disabled={!installed}
              loading={!installed}
              onClick={() => {
                if (!installed) return;
                onOpenChange(false);
                onDeclare(installed.type);
              }}
            >
              {t('add.declareIt')}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => onOpenChange(false)}>{common('action.close')}</Button>
            <Button
              onClick={() => {
                setJobId(undefined);
                setError(null);
              }}
            >
              {t('add.tryAgain')}
            </Button>
          </>
        )
      }
    >
      {!job ? (
        <div className="flex flex-col gap-4 text-xs text-fg-2">
          <p className="leading-relaxed">
            {module?.support
              ? t.rich('add.introVersion', {
                  name,
                  tag: module.support.tag,
                  range: module.support.range,
                  code,
                  em,
                  mono: text => <span className="font-mono">{text}</span>
                })
              : t.rich('add.intro', { name, code, em })}
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="text-2xs font-medium text-fg-3">{t('add.command')}</span>
            <code className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 font-mono text-[12px] text-fg">
              <TerminalSquare className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
              {addCommand(name, scaffold)}
            </code>
            <span className="text-2xs text-fg-3">{t('add.network')}</span>
          </div>
          <Checkbox
            checked={scaffold}
            onCheckedChange={value => setScaffold(value === true)}
            label={t('add.scaffold', { file: 'plan_<module>_sample.json' })}
          />
          {!supported && module && (
            <Note tone="warning">{t('add.unsupported', { name, majors: formatList(module.majors.map(String)) })}</Note>
          )}
          {pending.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2.5">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-fg">{t('add.saveFirst')}</p>
                <p className="mt-0.5 text-fg-2">
                  {t('add.pending', {
                    count: pending.length,
                    files: `${pending
                      .slice(0, 3)
                      .map(file => file.id)
                      .join(', ')}${pending.length > 3 ? '…' : ''}`
                  })}
                </p>
              </div>
              <Button size="sm" icon={<Save />} loading={saving} onClick={() => void saveAll()}>
                {t('add.saveAll')}
              </Button>
            </div>
          )}
          {busyOther && <Note tone="warning">{t('add.busy', { name: busyOther.name })}</Note>}
          {error && <Note tone="error">{error}</Note>}
        </div>
      ) : (
        <JobView
          job={job}
          installed={Boolean(installed)}
          scaffold={job.command.includes('--without_scaffold') === false}
        />
      )}
    </Dialog>
  );
}

/** The job of a `runnerty add`: its state, its log and, when it failed, the likely cause. */
export function JobView({
  job,
  installed,
  scaffold,
  declareNote = true
}: {
  job: ModuleAddJob & { log: LogLine[] };
  installed: boolean;
  scaffold: boolean;
  /** Say what to do once it is installed (declare it); off when the caller declares it itself. */
  declareNote?: boolean;
}) {
  const t = useT('modules');
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [job.log.length]);
  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="flex items-center gap-2">
        {job.status === 'running' ? (
          <Badge tone="accent" icon={<Spinner />}>
            {t('job.running')}
          </Badge>
        ) : job.status === 'done' ? (
          <Badge tone="success" icon={<CircleCheck />}>
            {t('job.installed')}
          </Badge>
        ) : (
          <Badge tone="error" icon={<CircleAlert />}>
            {t('job.failed')}
          </Badge>
        )}
        {job.exitCode !== undefined && job.exitCode !== null && (
          <span className="tabular text-2xs text-fg-3">{t('job.exitCode', { code: String(job.exitCode) })}</span>
        )}
        <span className="ml-auto text-2xs text-fg-3">{t('job.lines', { count: job.log.length })}</span>
      </div>
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label={t('job.output')}
        tabIndex={0}
        className="h-56 overflow-auto rounded-control border border-line bg-well px-3 py-2 font-mono text-[11.5px] leading-[18px]"
      >
        {job.log.length === 0 && <span className="text-fg-3">{t('job.waitingOutput')}</span>}
        {job.log.map(line => (
          <div
            key={line.seq}
            className={cn(
              'whitespace-pre-wrap break-all',
              line.stream === 'stderr' ? 'text-error/90' : line.stream === 'studio' ? 'text-fg-3' : 'text-fg-2'
            )}
          >
            {line.text}
          </div>
        ))}
      </div>
      {job.status === 'done' &&
        declareNote &&
        (installed ? (
          <Note>
            {scaffold ? t('job.declareNowSample', { name: job.name }) : t('job.declareNow', { name: job.name })}
          </Note>
        ) : (
          <p className="flex items-center gap-2 text-fg-3">
            <Spinner /> {t('job.waitingList')}
          </p>
        ))}
      {job.status === 'failed' && <Note tone="error">{likelyCause(job.log)}</Note>}
    </div>
  );
}
