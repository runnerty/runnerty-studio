/**
 * The "Run chain" dialog. `openRunDialog(chainId)` works from anywhere: when no `<RunDialogHost />` is mounted,
 * it mounts one in a root of its own (with the app's query client), so a caller needs nothing else.
 */
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ChevronRight, Play, Save, TriangleAlert } from 'lucide-react';
import type { RunPreview } from '../../../shared/api.ts';
import { api, ApiError, errorMessage } from '../../client/client.ts';
import { queryClient, useProject } from '../../client/queries.ts';
import { useDirtyCount, useDocuments } from '../../store/documents.ts';
import { Button, CodeEditor, Dialog, Field, Select, Skeleton, TooltipProvider, cn, toast } from '../../ui/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { create } from 'zustand';
import { useRunStore } from './store.ts';

interface DialogState {
  chainId: string | null;
  /** Grows on every open, so a new open starts from a clean form. */
  tick: number;
}

const useRunDialog = create<DialogState>(() => ({ chainId: null, tick: 0 }));

let hosts = 0;
let ownRoot = false;

/** Opens the Run chain dialog for a chain. */
export function openRunDialog(chainId: string): void {
  if (hosts === 0 && !ownRoot) {
    ownRoot = true;
    const element = document.createElement('div');
    element.dataset.runDialogRoot = '';
    document.body.appendChild(element);
    createRoot(element).render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={350}>
          <RunDialogHost />
        </TooltipProvider>
      </QueryClientProvider>
    );
  }
  useRunDialog.setState(state => ({ chainId, tick: state.tick + 1 }));
}

export function closeRunDialog(): void {
  useRunDialog.setState({ chainId: null });
}

/** Renders the dialog when it is open. Optional: `openRunDialog` mounts one itself when none is mounted. */
export function RunDialogHost() {
  const chainId = useRunDialog(s => s.chainId);
  const tick = useRunDialog(s => s.tick);
  useEffect(() => {
    hosts++;
    return () => {
      hosts--;
    };
  }, []);
  if (!chainId) return null;
  return <RunDialog key={tick} chainId={chainId} />;
}

const ALL = '__whole_chain__';

type Parsed = { ok: true; value: Record<string, unknown> | undefined } | { ok: false; error: string };

function parseValues(text: string): Parsed {
  if (!text.trim()) return { ok: true, value: undefined };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `Not valid JSON: ${(error as Error).message}` };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Custom values must be a JSON object: { "name": value }.' };
  }
  return { ok: true, value: Object.keys(value).length ? (value as Record<string, unknown>) : undefined };
}

function PreviewList({ title, items, tone }: { title: string; items: string[]; tone: 'runs' | 'skipped' }) {
  return (
    <div className="min-w-0 flex-1 rounded-control border border-line bg-tile/60">
      <div className="flex items-center gap-2 border-b border-line px-2.5 py-1.5 text-2xs font-medium text-fg-3">
        <span aria-hidden="true" className={cn('size-1.5 rounded-[1px]', tone === 'runs' ? 'bg-accent' : 'bg-fg-4')} />
        {title} ({items.length})
      </div>
      <ul className="max-h-36 overflow-auto px-2.5 py-1.5">
        {items.length === 0 && <li className="py-0.5 text-xs text-fg-4">None</li>}
        {items.map(label => (
          <li
            key={label}
            className={cn('truncate py-0.5 font-mono text-[11px]', tone === 'runs' ? 'text-fg' : 'text-fg-3')}
          >
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PreviewSection({ chainId, until }: { chainId: string; until: string | undefined }) {
  const diskRevision = useDocuments(s => s.diskRevision);
  const preview = useQuery<RunPreview>({
    queryKey: ['run-preview', chainId, until ?? '', diskRevision],
    queryFn: () => api.runPreview({ chain: chainId, ...(until ? { until } : {}) }),
    staleTime: 0,
    retry: false
  });
  const data = preview.data;
  return (
    <section aria-label="Preview" className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-xs font-medium text-fg-2">
        Preview
        <span className="font-normal text-fg-3">what runnerty would run, from the files on disk</span>
      </div>
      {preview.isPending ? (
        <div className="flex gap-2">
          <Skeleton className="h-24 flex-1" />
          <Skeleton className="h-24 flex-1" />
        </div>
      ) : preview.isError ? (
        <p role="alert" className="rounded-control border border-line bg-error-soft px-2.5 py-2 text-xs text-error">
          {errorMessage(preview.error)}
        </p>
      ) : data?.error ? (
        <pre
          role="alert"
          className="max-h-40 overflow-auto whitespace-pre-wrap rounded-control border border-line bg-error-soft px-2.5 py-2 font-mono text-[11px] text-error"
        >
          {data.error}
        </pre>
      ) : data ? (
        <>
          <div className={cn('flex gap-2', preview.isFetching && 'opacity-60')}>
            <PreviewList title="Runs" items={data.runs} tone="runs" />
            <PreviewList title="Does not run" items={data.skipped} tone="skipped" />
          </div>
          {data.text && (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-2xs text-fg-3 hover:text-fg-2">
                <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
                Output of runnerty --preview
              </summary>
              <pre className="mt-1.5 max-h-48 overflow-auto rounded-control border border-line bg-canvas px-2.5 py-2 font-mono text-[11px] leading-4 text-fg-2">
                {data.text}
              </pre>
            </details>
          )}
        </>
      ) : null}
    </section>
  );
}

function RunDialog({ chainId }: { chainId: string }) {
  const project = useProject();
  const editor = useChainEditor(chainId);
  const dirty = useDirtyCount();
  const [until, setUntil] = useState<string>(ALL);
  const [valuesText, setValuesText] = useState('{\n  \n}');
  const [busy, setBusy] = useState<'save' | 'run' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => parseValues(valuesText), [valuesText]);
  const supported = project.data?.run.supported ?? true;

  // Main-chain processes that are not for_each: the only ones --until takes.
  const targets = useMemo(
    () =>
      (editor?.graph.nodes ?? []).flatMap(node =>
        node.kind === 'process' && !node.parent && !node.perRow ? [{ value: node.id, label: node.id }] : []
      ),
    [editor]
  );
  const untilValue = until === ALL ? undefined : until;

  const close = () => closeRunDialog();

  const run = async (saveFirst: boolean) => {
    if (!parsed.ok) return;
    setError(null);
    if (saveFirst) {
      setBusy('save');
      const outcome = await useDocuments.getState().save();
      if (outcome === 'validation') {
        // The store's own review dialog takes over; nothing was run.
        setBusy(null);
        close();
        toast({
          tone: 'warning',
          title: 'Not run',
          description: 'Saving needs your review first. Run the chain again once it is saved.'
        });
        return;
      }
      if (outcome !== 'saved' && outcome !== 'nothing') {
        setBusy(null);
        setError(
          outcome === 'conflict' || outcome === 'blocked'
            ? 'Not saved: a file changed on disk. Resolve the conflict, then run again. Nothing was run.'
            : 'Not saved, so nothing was run.'
        );
        return;
      }
    }
    setBusy('run');
    try {
      const snapshot = await useRunStore.getState().start({
        chain: chainId,
        ...(untilValue ? { until: untilValue } : {}),
        ...(parsed.value ? { customValues: parsed.value } : {})
      });
      const store = useRunStore.getState();
      store.show(chainId, null);
      store.setHidden(chainId, false);
      store.requestRunPanel(chainId, snapshot.id);
      close();
    } catch (err) {
      setBusy(null);
      setError(
        err instanceof ApiError && err.code === 'invalid-run-request'
          ? err.message
          : `The run did not start: ${errorMessage(err)}`
      );
    }
  };

  const footer = !supported ? (
    <Button onClick={close}>Close</Button>
  ) : (
    <>
      <Button onClick={close}>Cancel</Button>
      {dirty > 0 ? (
        <>
          <Button
            icon={<Play />}
            disabled={!parsed.ok || busy !== null}
            loading={busy === 'run'}
            onClick={() => void run(false)}
          >
            Run saved version
          </Button>
          <Button
            variant="primary"
            icon={<Save />}
            disabled={!parsed.ok || busy !== null}
            loading={busy === 'save'}
            onClick={() => void run(true)}
          >
            Save and run
          </Button>
        </>
      ) : (
        <Button
          variant="primary"
          icon={<Play />}
          disabled={!parsed.ok || busy !== null}
          loading={busy === 'run'}
          onClick={() => void run(false)}
        >
          Run
        </Button>
      )}
    </>
  );

  return (
    <Dialog
      open
      onOpenChange={open => !open && close()}
      size="lg"
      icon={<Play />}
      title={`Run ${chainId}`}
      description="A forced run of the chain as it is saved on disk, followed live in the Studio."
      footer={footer}
    >
      <div className="flex flex-col gap-4">
        {!supported ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2.5 text-xs text-fg-2"
          >
            <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
            <span>
              This project cannot be run from the Studio.{' '}
              {project.data?.run.reason ?? 'The engine does not allow a forced run here.'}
            </span>
          </p>
        ) : (
          <>
            <p className="flex items-start gap-2 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2 text-xs text-fg-2">
              <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
              <span>
                This really runs the chain&apos;s commands on this machine, with the project&apos;s config and
                environment: queries, scripts and files included.
              </span>
            </p>
            {dirty > 0 && (
              <p className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
                <Save className="mt-px size-3.5 shrink-0 text-fg-3" />
                <span>
                  A run executes what is saved on disk, and {dirty === 1 ? 'one file has' : `${dirty} files have`}{' '}
                  unsaved changes. <strong className="font-medium text-fg">Save and run</strong> saves them first;{' '}
                  <strong className="font-medium text-fg">Run saved version</strong> leaves them as drafts.
                </span>
              </p>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4">
              <Field
                label="Run until"
                hint="Runs what this process needs, then stops. Only processes of the main chain that are not for_each: the engine refuses the others."
              >
                {({ id }) => (
                  <Select
                    id={id}
                    value={until}
                    onValueChange={setUntil}
                    options={[{ value: ALL, label: 'The whole chain' }, ...targets]}
                  />
                )}
              </Field>
              <Field
                label="Custom values"
                error={parsed.ok ? undefined : parsed.error}
                hint="A JSON object. Values are data: they are not evaluated as expressions."
              >
                {() => (
                  <div
                    className={cn(
                      'h-24 overflow-hidden rounded-control border bg-tile',
                      parsed.ok ? 'border-line' : 'border-error'
                    )}
                  >
                    <CodeEditor label="Custom values" value={valuesText} onChange={setValuesText} />
                  </div>
                )}
              </Field>
            </div>
            <PreviewSection chainId={chainId} until={untilValue} />
            {error && (
              <p role="alert" className="rounded-control border border-line bg-error-soft px-3 py-2 text-xs text-error">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
