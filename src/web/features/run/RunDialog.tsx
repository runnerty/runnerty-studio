/**
 * The "Run chain" dialog. `openRunDialog(chainId)` works from anywhere: when no `<RunDialogHost />` is mounted,
 * it mounts one in a root of its own (with the app's query client), so a caller needs nothing else.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ChevronRight, Info, Play, Save, TriangleAlert } from 'lucide-react';
import type { RunPreview, RunPreviewRequest, RunRequest } from '../../../shared/api.ts';
import { deriveProjectGraph } from '../../../shared/model/index.ts';
import type { ProjectModel } from '../../../shared/model/index.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import { ApiError, errorMessage, request } from '../../client/client.ts';
import { queryClient, useProject } from '../../client/queries.ts';
import { useDirtyCount, useDocuments } from '../../store/documents.ts';
import {
  Badge,
  Button,
  Checkbox,
  CodeEditor,
  Dialog,
  Field,
  SegmentedControl,
  Select,
  Skeleton,
  TooltipProvider,
  cn,
  toast
} from '../../ui/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { create } from 'zustand';
import { modeParts } from './model.ts';
import type { RunOptions } from './model.ts';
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

type Mode = 'all' | 'until' | 'only';

type Parsed<T> = { ok: true; value: T | undefined } | { ok: false; error: string };

function parseValues(text: string): Parsed<Record<string, unknown>> {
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

/** `--input_values`: a JSON list of objects, one per element. Empty text: none. */
export function parseInputs(text: string): Parsed<Record<string, unknown>[]> {
  if (!text.trim()) return { ok: true, value: undefined };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `Not valid JSON: ${(error as Error).message}` };
  }
  if (!Array.isArray(value)) {
    return { ok: false, error: 'Input values must be a JSON list of objects: [{ "field": value }, …].' };
  }
  if (!value.length) return { ok: false, error: 'The list is empty: give at least one element, or clear the field.' };
  const bad = value.findIndex(item => item === null || typeof item !== 'object' || Array.isArray(item));
  if (bad >= 0) return { ok: false, error: `Element ${bad + 1} is not an object: each element is { "field": value }.` };
  return { ok: true, value: value as Record<string, unknown>[] };
}

export interface DependentChain {
  id: string;
  /** The chain it waits for (the chain run, or another dependent). */
  after: string;
  /** The process of `after` it waits for. */
  process?: string;
  disabled: boolean;
  iterable: boolean;
}

/** Chains that start after this one, directly or through another dependent (`depends_chains`), in that order. */
export function dependentChains(project: ProjectModel, chainId: string): DependentChain[] {
  const graph = deriveProjectGraph(project);
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const found: DependentChain[] = [];
  const seen = new Set([chainId]);
  const pending = [chainId];
  while (pending.length) {
    const current = pending.shift() as string;
    for (const edge of graph.edges) {
      if (edge.from !== current || seen.has(edge.to)) continue;
      seen.add(edge.to);
      pending.push(edge.to);
      const value = project.chains.find(chain => chain.id === edge.to)?.value;
      found.push({
        id: edge.to,
        after: current,
        ...(edge.process ? { process: edge.process } : {}),
        disabled: byId.get(edge.to)?.disabled === true,
        iterable: value?.iterable !== undefined
      });
    }
  }
  return found;
}

/** The fields an iterable chain reads from each element (`input: [{ "value": "field" }]`). */
function inputFields(input: unknown): string[] {
  const list = Array.isArray(input) ? input : input !== undefined ? [input] : [];
  const fields: string[] = [];
  for (const item of list) {
    if (isObject(item)) for (const field of Object.values(item)) if (typeof field === 'string') fields.push(field);
  }
  return [...new Set(fields)];
}

function PreviewList({ title, items, tone }: { title: string; items: string[]; tone: 'runs' | 'skipped' }) {
  return (
    <div className="min-w-0 flex-1 rounded-control border border-line bg-tile/60">
      <div className="flex items-center gap-2 border-b border-line px-2.5 py-1.5 text-2xs font-medium text-fg-3">
        <span aria-hidden="true" className={cn('size-1.5 rounded-[1px]', tone === 'runs' ? 'bg-accent' : 'bg-fg-4')} />
        {title} ({items.length})
      </div>
      {/* It scrolls: the keyboard can reach it to scroll it. */}
      <ul className="max-h-36 overflow-auto px-2.5 py-1.5" aria-label={title} tabIndex={0}>
        {items.length === 0 && <li className="py-0.5 text-xs text-fg-3">None</li>}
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

function Note({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'warning' }) {
  return (
    <p className="flex items-start gap-2 text-2xs leading-4 text-fg-3">
      {tone === 'warning' ? (
        <TriangleAlert className="mt-px size-3 shrink-0 text-warning" />
      ) : (
        <Info className="mt-px size-3 shrink-0 text-fg-4" />
      )}
      <span>{children}</span>
    </p>
  );
}

/** The command the run is, for the user to read (`runnerty -f CHAIN --force_process P …`). */
function commandLine(chainId: string, options: RunOptions, customValues: boolean): string {
  const parts = ['runnerty', '-f', chainId];
  if (options.until) parts.push('--until', options.until);
  if (options.forceProcess) parts.push('--force_process', options.forceProcess);
  if (options.forceProcessDependents) parts.push('--force_process_dependents');
  if (options.forceChainDependents) parts.push('--force_chain_dependents');
  if (customValues) parts.push('--custom_values <object>');
  if (options.inputValues?.length) {
    const n = options.inputValues.length;
    parts.push(`--input_values <${n} element${n === 1 ? '' : 's'}>`);
  }
  return parts.join(' ');
}

function PreviewSection({ chainId, options }: { chainId: string; options: RunOptions }) {
  const diskRevision = useDocuments(s => s.diskRevision);
  // The engine's preview takes --until and --force_process (with its dependents); not the input values nor the
  // chains that depend on this one (said below the lists).
  const body: RunPreviewRequest = {
    chain: chainId,
    ...(options.until ? { until: options.until } : {}),
    ...(options.forceProcess ? { forceProcess: options.forceProcess } : {}),
    ...(options.forceProcessDependents ? { forceProcessDependents: true } : {})
  };
  const preview = useQuery<RunPreview>({
    queryKey: ['run-preview', JSON.stringify(body), diskRevision],
    queryFn: () => request<RunPreview>('POST', '/api/runs/preview', body),
    staleTime: 0,
    retry: false
  });
  const data = preview.data;
  const heading = data?.text.split('\n').find(line => line.trim()) ?? '';
  const ignored: string[] = [];
  if (data && !data.error && data.text) {
    if (options.forceProcess && !heading.includes(`from ${options.forceProcess}`)) ignored.push('--force_process');
    if (options.until && !heading.includes(`until ${options.until}`)) ignored.push('--until');
  }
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
          {ignored.length > 0 && (
            <Note tone="warning">
              The preview did not take {ignored.join(' and ')}: it lists what the chain runs without{' '}
              {ignored.length === 1 ? 'it' : 'them'}. The run itself is started with every option.
            </Note>
          )}
          <div className={cn('flex gap-2', preview.isFetching && 'opacity-60')}>
            <PreviewList title="Runs" items={data.runs} tone="runs" />
            <PreviewList title="Does not run" items={data.skipped} tone="skipped" />
          </div>
          {options.forceChainDependents && (
            <Note>
              The preview does not take the chains that depend on {chainId}: it lists the processes of {chainId} only.
              The others start after it.
            </Note>
          )}
          {options.inputValues?.length ? (
            <Note>
              The preview does not take the input values: it lists the processes once, and an iterable chain runs them
              once per element.
            </Note>
          ) : null}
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

function JsonBox({
  label,
  value,
  onChange,
  invalid,
  className,
  describedBy
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  invalid: boolean;
  className?: string;
  /** Help and error of the field: the editor sits in a group they describe. */
  describedBy?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      className={cn(
        'overflow-hidden rounded-control border bg-tile',
        invalid ? 'border-error' : 'border-line',
        className ?? 'h-24'
      )}
    >
      <CodeEditor label={label} value={value} onChange={onChange} />
    </div>
  );
}

const MODES: { value: Mode; label: string }[] = [
  { value: 'all', label: 'Whole chain' },
  { value: 'until', label: 'Until a process' },
  { value: 'only', label: 'Only one process' }
];

function RunDialog({ chainId }: { chainId: string }) {
  const project = useProject();
  const editor = useChainEditor(chainId);
  const dirty = useDirtyCount();
  const [mode, setMode] = useState<Mode>('all');
  const [until, setUntil] = useState<string>('');
  const [only, setOnly] = useState<string>('');
  const [withDependents, setWithDependents] = useState(false);
  const [chainDependents, setChainDependents] = useState(false);
  const [valuesText, setValuesText] = useState('{\n  \n}');
  const [inputsText, setInputsText] = useState('');
  const [busy, setBusy] = useState<'save' | 'run' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => parseValues(valuesText), [valuesText]);
  const inputs = useMemo(() => parseInputs(inputsText), [inputsText]);
  const supported = project.data?.run.supported ?? true;

  // Main-chain processes that are not for_each: the only ones --until and --force_process take.
  const targets = useMemo(
    () =>
      (editor?.graph.nodes ?? []).flatMap(node =>
        node.kind === 'process' && !node.parent && !node.perRow ? [{ value: node.id, label: node.id }] : []
      ),
    [editor]
  );
  const dependents = useMemo(() => (editor ? dependentChains(editor.project, chainId) : []), [editor, chainId]);
  const chainValue = editor?.chain.value ?? null;
  const iterable = chainValue?.iterable !== undefined ? String(chainValue?.iterable) : null;
  const fields = useMemo(() => inputFields(chainValue?.input), [chainValue]);

  const options: RunOptions = useMemo(() => {
    const out: RunOptions = {};
    if (mode === 'until' && until) out.until = until;
    if (mode === 'only' && only) {
      out.forceProcess = only;
      if (withDependents) out.forceProcessDependents = true;
    }
    if (chainDependents) out.forceChainDependents = true;
    if (inputs.ok && inputs.value) out.inputValues = inputs.value;
    return out;
  }, [mode, until, only, withDependents, chainDependents, inputs]);
  const choiceMissing = (mode === 'until' && !until) || (mode === 'only' && !only);
  // The Studio runs an iterable chain only with its input values (the server refuses it without them).
  const inputsMissing = iterable !== null && inputs.ok && !inputs.value;
  const ready = parsed.ok && inputs.ok && !choiceMissing && !inputsMissing;

  const close = () => closeRunDialog();

  const run = async (saveFirst: boolean) => {
    if (!ready) return;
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
      const body: RunRequest = {
        chain: chainId,
        ...options,
        ...(parsed.ok && parsed.value ? { customValues: parsed.value } : {})
      };
      const snapshot = await useRunStore.getState().start(body);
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
      <span className="mr-auto min-w-0 truncate font-mono text-[11px] text-fg-3" title="The run, as a command">
        {commandLine(chainId, options, Boolean(parsed.ok && parsed.value))}
      </span>
      <Button onClick={close}>Cancel</Button>
      {dirty > 0 ? (
        <>
          <Button
            icon={<Play />}
            disabled={!ready || busy !== null}
            loading={busy === 'run'}
            onClick={() => void run(false)}
          >
            Run saved version
          </Button>
          <Button
            variant="primary"
            icon={<Save />}
            disabled={!ready || busy !== null}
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
          disabled={!ready || busy !== null}
          loading={busy === 'run'}
          onClick={() => void run(false)}
        >
          Run
        </Button>
      )}
    </>
  );

  const inputEditor = (
    <Field
      label={iterable ? 'Input values' : 'Input values (--input_values)'}
      error={inputs.ok ? undefined : inputs.error}
      hint={
        iterable
          ? `Required: a JSON list of objects. ${chainId} is iterable (${iterable}): it runs once per element${
              iterable === 'parallel' ? ', several at once' : ', one after another'
            }.${fields.length ? ` Each element gives ${fields.join(', ')} (the chain's input).` : ''}`
          : `A JSON list of objects. ${chainId} is not iterable: the engine takes only the first element, as the chain's input. It is meant for iterable chains, which run once per element.`
      }
    >
      {({ describedBy }) => (
        <JsonBox
          label="Input values"
          describedBy={describedBy}
          value={inputsText}
          onChange={setInputsText}
          invalid={!inputs.ok}
          className="h-20"
        />
      )}
    </Field>
  );

  const parts = modeParts(options);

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
            <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4">
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg-2">What runs</span>
                  {parts.length > 0 && (
                    <span className="flex min-w-0 gap-1">
                      {parts.map(part => (
                        <Badge key={part.key} tone="outline" className="truncate">
                          {part.text}
                        </Badge>
                      ))}
                    </span>
                  )}
                </div>
                <SegmentedControl
                  label="Mode"
                  value={mode}
                  onValueChange={setMode}
                  fill
                  options={MODES.map(item => ({
                    ...item,
                    disabled: item.value !== 'all' && targets.length === 0
                  }))}
                />
                {mode === 'all' && <Note>Every process of the chain, as its dependencies and conditions decide.</Note>}
                {mode === 'until' && (
                  <>
                    <Select
                      label="Run until"
                      value={until}
                      onValueChange={setUntil}
                      placeholder="Choose the last process"
                      options={targets}
                    />
                    <Note>
                      Runs this process and what it needs, then stops. Only processes of the main chain that are not
                      for_each: the engine refuses the others.
                    </Note>
                  </>
                )}
                {mode === 'only' && (
                  <>
                    <Select
                      label="Only this process"
                      value={only}
                      onValueChange={setOnly}
                      placeholder="Choose the process"
                      options={targets}
                    />
                    <Checkbox
                      checked={withDependents}
                      onCheckedChange={value => setWithDependents(value === true)}
                      label="And what depends on it"
                    />
                    <Note tone="warning">
                      The processes it depends on do not run: whatever it reads from them (their outputs, files and
                      values) is empty.
                    </Note>
                  </>
                )}
              </div>
              <Field
                label="Custom values"
                error={parsed.ok ? undefined : parsed.error}
                hint="A JSON object. Values are data: they are not evaluated as expressions."
              >
                {({ describedBy }) => (
                  <JsonBox
                    label="Custom values"
                    describedBy={describedBy}
                    value={valuesText}
                    onChange={setValuesText}
                    invalid={!parsed.ok}
                  />
                )}
              </Field>
            </div>
            <section
              aria-label="Chains that depend on it"
              className="flex flex-col gap-2 rounded-control border border-line bg-tile/40 px-3 py-2.5"
            >
              <Checkbox
                checked={chainDependents}
                disabled={dependents.length === 0}
                onCheckedChange={value => setChainDependents(value === true)}
                label="Also run the chains that depend on it"
              />
              {dependents.length === 0 ? (
                <Note>No chain of the plan depends on {chainId} (depends_chains).</Note>
              ) : (
                <>
                  <ul className="flex flex-wrap gap-1.5" aria-label="Dependent chains">
                    {dependents.map(item => (
                      <li
                        key={item.id}
                        className={cn(
                          'flex items-center gap-1.5 rounded-[5px] border border-line bg-tile px-1.5 py-0.5 text-2xs text-fg-3',
                          !chainDependents && 'opacity-70'
                        )}
                      >
                        <span className="font-mono text-[11px] text-fg">{item.id}</span>
                        <span>
                          after {item.after}
                          {item.process ? ` › ${item.process}` : ''}
                        </span>
                        {item.iterable && <span className="text-fg-3">· once per element</span>}
                        {item.disabled && <span className="text-warning">· disabled: not loaded</span>}
                      </li>
                    ))}
                  </ul>
                  <Note>
                    From the plan&apos;s depends_chains. Without this option a forced run starts none of them; with it,
                    each starts when what it waits for ends, as in a normal run.
                  </Note>
                </>
              )}
            </section>
            {iterable ? (
              <div className="flex flex-col gap-2">
                {inputEditor}
                <Note tone="warning">
                  The engine&apos;s API does not show the iterations of a forced iterable chain: this run is followed
                  through its log only. Its process states stay unknown, and its result comes from the engine&apos;s
                  exit code.
                </Note>
              </div>
            ) : (
              <details className="group" open={inputsText.trim() !== '' || undefined}>
                <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-fg-3 hover:text-fg-2">
                  <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
                  Advanced: input values
                </summary>
                <div className="mt-2">{inputEditor}</div>
              </details>
            )}
            <PreviewSection chainId={chainId} options={options} />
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
