import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, PackagePlus, Save, TerminalSquare } from 'lucide-react';
import type { CatalogModule, LogLine, ModuleAddJob } from '../../../shared/api.ts';
import { Badge, Button, Checkbox, Dialog, Spinner, cn } from '../../ui/index.ts';
import { ApiError } from '../../client/client.ts';
import { addModule, useActiveModuleAdd, useModuleAddJob, useProject } from '../../client/queries.ts';
import { useDocuments, usePendingFiles } from '../../store/documents.ts';
import { Note } from '../forms/index.ts';
import { shortModuleName } from '../config/model.tsx';

/** The command the server runs, as the user reads it (the server adds `--config <file>`). */
export function addCommand(name: string, scaffold: boolean): string {
  return `runnerty add ${name}${scaffold ? '' : ' --without_scaffold'}`;
}

/** The most likely cause of a failed `runnerty add`, in words, from its log. */
export function likelyCause(log: LogLine[]): string {
  const text = log.map(line => line.text).join('\n');
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|getaddrinfo|network|socket hang up/i.test(text))
    return 'No network: npm could not reach the registry. Check the connection (or the proxy of npm) and try again.';
  if (/E404|404 Not Found|No matching version|ETARGET/i.test(text))
    return 'npm did not find the package, or a version of it for this Runnerty.';
  if (/E401|E403|authentication|Unauthorized/i.test(text))
    return 'The registry refused the request: check the npm login or the token of the registry.';
  if (/EACCES|EPERM/i.test(text))
    return 'npm could not write in the project: check the permissions of node_modules and package.json.';
  if (/ERESOLVE|peer dep|unable to resolve dependency/i.test(text))
    return 'npm could not fit the module among the dependencies of the project (ERESOLVE): the log says which ones.';
  if (/ENOSPC/i.test(text)) return 'There is no space left on the disk.';
  if (/did not end in|was stopped|Stopped:/i.test(text)) return 'It took too long and was stopped.';
  if (/could not run/i.test(text)) return 'runnerty could not be started in the project.';
  return 'npm or runnerty add failed: the log says why.';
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
              : `The server refused it: ${failure.message}`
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

  const title = module ? `Add ${module.title}` : `Add ${shortModuleName(name)}`;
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
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon={<PackagePlus />}
              loading={starting}
              disabled={!module || !supported || pending.length > 0 || Boolean(busyOther)}
              onClick={() => void start()}
            >
              Install and declare
            </Button>
          </>
        ) : running ? (
          <Button onClick={() => onOpenChange(false)}>Hide</Button>
        ) : done ? (
          <>
            <Button onClick={() => onOpenChange(false)}>Close</Button>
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
              Declare it
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => onOpenChange(false)}>Close</Button>
            <Button
              onClick={() => {
                setJobId(undefined);
                setError(null);
              }}
            >
              Try again
            </Button>
          </>
        )
      }
    >
      {!job ? (
        <div className="flex flex-col gap-4 text-xs text-fg-2">
          <p className="leading-relaxed">
            Installs <code className="font-mono text-fg">{name}</code>
            {module?.support ? (
              <>
                {' '}
                (<span className="font-mono">{module.support.tag}</span>, {module.support.range})
              </>
            ) : null}{' '}
            in this project with npm: <span className="text-fg">runnerty add</span> changes package.json and
            node_modules. Then the Studio declares it in config.json with a form, as an unsaved change you review and
            save.
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="text-2xs font-medium text-fg-3">Command</span>
            <code className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 font-mono text-[12px] text-fg">
              <TerminalSquare className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
              {addCommand(name, scaffold)}
            </code>
            <span className="text-2xs text-fg-3">
              It needs the network (the npm registry) and runs in the project folder.
            </span>
          </div>
          <Checkbox
            checked={scaffold}
            onCheckedChange={value => setScaffold(value === true)}
            label="Also add the module's sample (a plan_<module>_sample.json and its assets, and its entries in config.json)"
          />
          {!supported && module && (
            <Note tone="warning">
              {name} has no version for Runnerty 4 yet (it has for {module.majors.join(', ')}). It cannot be added.
            </Note>
          )}
          {pending.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2.5">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-fg">Save your changes first</p>
                <p className="mt-0.5 text-fg-2">
                  {pending.length} file{pending.length === 1 ? ' has' : 's have'} unsaved changes (
                  {pending
                    .slice(0, 3)
                    .map(file => file.id)
                    .join(', ')}
                  {pending.length > 3 ? '…' : ''}). Adding a module changes files on disk: everything must be saved
                  before it starts.
                </p>
              </div>
              <Button size="sm" icon={<Save />} loading={saving} onClick={() => void saveAll()}>
                Save all
              </Button>
            </div>
          )}
          {busyOther && (
            <Note tone="warning">{busyOther.name} is being added: one module at a time. Wait until it ends.</Note>
          )}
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

function JobView({
  job,
  installed,
  scaffold
}: {
  job: ModuleAddJob & { log: LogLine[] };
  installed: boolean;
  scaffold: boolean;
}) {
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
            running
          </Badge>
        ) : job.status === 'done' ? (
          <Badge tone="success" icon={<CircleCheck />}>
            installed
          </Badge>
        ) : (
          <Badge tone="error" icon={<CircleAlert />}>
            failed
          </Badge>
        )}
        {job.exitCode !== undefined && job.exitCode !== null && (
          <span className="tabular text-2xs text-fg-3">exit code {job.exitCode}</span>
        )}
        <span className="ml-auto text-2xs text-fg-3">{job.log.length} lines</span>
      </div>
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Output of the command"
        tabIndex={0}
        className="h-56 overflow-auto rounded-control border border-line bg-well px-3 py-2 font-mono text-[11.5px] leading-[18px]"
      >
        {job.log.length === 0 && <span className="text-fg-3">Waiting for output…</span>}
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
        (installed ? (
          <Note>
            {job.name} is installed. Declare it now: give it an id and its settings.
            {scaffold ? ' Its sample was added too: review its entries in config.json and the new plan file.' : ''}
          </Note>
        ) : (
          <p className="flex items-center gap-2 text-fg-3">
            <Spinner /> Waiting for the project to list the module…
          </p>
        ))}
      {job.status === 'failed' && <Note tone="error">{likelyCause(job.log)}</Note>}
    </div>
  );
}
