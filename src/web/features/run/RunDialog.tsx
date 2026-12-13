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
import { hasUnsavedChanges, useDirtyCount, useDocuments } from '../../store/documents.ts';
import {
  Badge,
  Button,
  Checkbox,
  CodeEditor,
  Dialog,
  Field,
  InfoTip,
  SegmentedControl,
  Select,
  Skeleton,
  TooltipProvider,
  cn,
  toast
} from '../../ui/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { create } from 'zustand';
import { formatList, getT, serverReason, useT } from '../../i18n/index.ts';
import { modeParts } from './model.ts';
import type { RunOptions } from './model.ts';
import { useRunStore } from './store.ts';
import { CustomValuesEditor, InputValuesEditor, ValueSets, useChainReads, type ValuesView } from './ValuesForm.tsx';
import { textOfElements, textOfValues } from './values.ts';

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

const t = getT('run');

function parseValues(text: string): Parsed<Record<string, unknown>> {
  if (!text.trim()) return { ok: true, value: undefined };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: t('parse.json', { error: (error as Error).message }) };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: t('parse.values') };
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
    return { ok: false, error: t('parse.json', { error: (error as Error).message }) };
  }
  if (!Array.isArray(value)) return { ok: false, error: t('parse.inputs') };
  if (!value.length) return { ok: false, error: t('parse.inputsEmpty') };
  const bad = value.findIndex(item => item === null || typeof item !== 'object' || Array.isArray(item));
  if (bad >= 0) return { ok: false, error: t('parse.inputsNotObject', { index: bad + 1 }) };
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
  const common = useT('common');
  return (
    <div className="min-w-0 flex-1 rounded-control border border-line bg-tile/60">
      <div className="flex items-center gap-2 border-b border-line px-2.5 py-1.5 text-2xs font-medium text-fg-3">
        <span aria-hidden="true" className={cn('size-1.5 rounded-[1px]', tone === 'runs' ? 'bg-accent' : 'bg-fg-4')} />
        {title} ({items.length})
      </div>
      {/* It scrolls: the keyboard can reach it to scroll it. */}
      <ul className="max-h-36 overflow-auto px-2.5 py-1.5" aria-label={title} tabIndex={0}>
        {items.length === 0 && <li className="py-0.5 text-xs text-fg-3">{common('word.none')}</li>}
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
  if (customValues) parts.push(`--custom_values <${t('dialog.command.object')}>`);
  if (options.inputValues?.length) {
    parts.push(`--input_values <${t('dialog.command.elements', { count: options.inputValues.length })}>`);
  }
  return parts.join(' ');
}

function PreviewSection({ chainId, options }: { chainId: string; options: RunOptions }) {
  const t = useT('run');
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
    <section aria-label={t('preview.title')} className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-fg-2">
        {t('preview.title')}
        <InfoTip about={t('preview.title')}>{t('preview.subtitle')}</InfoTip>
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
            <Note tone="warning">{t('preview.ignored', { count: ignored.length, options: formatList(ignored) })}</Note>
          )}
          <div className={cn('flex gap-2', preview.isFetching && 'opacity-60')}>
            <PreviewList title={t('preview.runs')} items={data.runs} tone="runs" />
            {/* An empty "does not run" list says nothing. */}
            {data.skipped.length > 0 && (
              <PreviewList title={t('preview.skipped')} items={data.skipped} tone="skipped" />
            )}
          </div>
          {options.forceChainDependents && <Note>{t('preview.chainDependents', { chain: chainId })}</Note>}
          {options.inputValues?.length ? <Note>{t('preview.inputs')}</Note> : null}
          {data.text && (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-2xs text-fg-3 hover:text-fg-2">
                <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
                {t('preview.output')}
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

const MODES = [
  { value: 'all', label: 'dialog.mode.all' },
  { value: 'until', label: 'dialog.mode.until' },
  { value: 'only', label: 'dialog.mode.only' }
] as const satisfies readonly { value: Mode; label: string }[];

function RunDialog({ chainId }: { chainId: string }) {
  const t = useT('run');
  const common = useT('common');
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
  const reads = useChainReads(chainId);
  const [valuesView, setValuesView] = useState<ValuesView | null>(null);
  const [inputsView, setInputsView] = useState<ValuesView | null>(null);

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
  // The form when the chain reads something (the JSON as before when it reads nothing); the user's choice after.
  const customView: ValuesView = valuesView ?? (reads.data?.reads.length ? 'form' : 'json');
  const elementsView: ValuesView = inputsView ?? 'form';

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
    const dialog = useRunDialog.getState();
    setError(null);
    if (saveFirst) {
      setBusy('save');
      const outcome = await useDocuments.getState().save();
      // Closing or reopening the dialog cancels the pending run, even if the save succeeds.
      if (useRunDialog.getState() !== dialog) return;
      if (outcome === 'validation') {
        // The store's own review dialog takes over; nothing was run.
        setBusy(null);
        close();
        toast({ tone: 'warning', title: t('dialog.notRun'), description: t('dialog.notRun.description') });
        return;
      }
      if (outcome !== 'saved' && outcome !== 'nothing') {
        setBusy(null);
        setError(outcome === 'conflict' ? t('dialog.conflict') : t('dialog.notSaved'));
        return;
      }
      if (hasUnsavedChanges()) {
        setBusy(null);
        setError(t('dialog.editedDuringSave'));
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
      if (useRunDialog.getState() !== dialog) return;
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
          : t('dialog.didNotStart', { error: errorMessage(err) })
      );
    }
  };

  const footer = !supported ? (
    <Button onClick={close}>{common('action.close')}</Button>
  ) : (
    <>
      <span className="mr-auto min-w-0 truncate font-mono text-[11px] text-fg-3" title={t('dialog.command')}>
        {commandLine(chainId, options, Boolean(parsed.ok && parsed.value))}
      </span>
      <Button onClick={close}>{common('action.cancel')}</Button>
      {dirty > 0 ? (
        <>
          <Button
            icon={<Play />}
            disabled={!ready || busy !== null}
            loading={busy === 'run'}
            onClick={() => void run(false)}
          >
            {t('dialog.runSaved')}
          </Button>
          <Button
            variant="primary"
            icon={<Save />}
            disabled={!ready || busy !== null}
            loading={busy === 'save'}
            onClick={() => void run(true)}
          >
            {t('dialog.saveAndRun')}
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
          {common('action.run')}
        </Button>
      )}
    </>
  );

  const inputHint = iterable
    ? [
        t(iterable === 'parallel' ? 'dialog.inputs.parallel' : 'dialog.inputs.sequential', {
          chain: chainId,
          mode: iterable
        }),
        fields.length ? t('dialog.inputs.fields', { fields: fields.join(', ') }) : ''
      ]
        .filter(Boolean)
        .join(' ')
    : t('dialog.inputs.notIterable', { chain: chainId });

  const inputEditor = iterable ? (
    <InputValuesEditor
      label={t('dialog.inputs')}
      fields={fields}
      text={inputsText}
      onText={setInputsText}
      error={inputs.ok ? undefined : inputs.error}
      hint={inputHint}
      view={elementsView}
      onView={setInputsView}
    />
  ) : (
    <Field
      label={iterable ? t('dialog.inputs') : t('dialog.inputs.flag')}
      error={inputs.ok ? undefined : inputs.error}
      hint={inputHint}
    >
      {({ describedBy }) => (
        <JsonBox
          label={t('dialog.inputs')}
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
      title={t('dialog.title', { chain: chainId })}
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
              {t('dialog.unsupported')} {serverReason('run', project.data?.run) ?? t('dialog.unsupportedReason')}
            </span>
          </p>
        ) : (
          <>
            <p className="flex items-start gap-2 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2 text-xs text-fg-2">
              <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
              <span>{t('dialog.real')}</span>
            </p>
            {dirty > 0 && (
              <p className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
                <Save className="mt-px size-3.5 shrink-0 text-fg-3" />
                <span>
                  {t.rich('dialog.dirty', {
                    count: dirty,
                    strong: text => <strong className="font-medium text-fg">{text}</strong>
                  })}
                </span>
              </p>
            )}
            <ValueSets
              chainId={chainId}
              current={
                parsed.ok && inputs.ok
                  ? {
                      ...(parsed.value ? { customValues: parsed.value } : {}),
                      ...(inputs.value ? { inputValues: inputs.value } : {})
                    }
                  : null
              }
              onLoad={set => {
                setValuesText(set.customValues ? textOfValues(set.customValues) : '{\n  \n}');
                setInputsText(set.inputValues ? textOfElements(set.inputValues) : '');
              }}
            />
            <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4">
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-fg-2">{t('dialog.whatRuns')}</span>
                    {mode !== 'only' && (
                      <InfoTip about={t('dialog.whatRuns')}>
                        {mode === 'all' ? t('dialog.all.note') : t('dialog.until.note')}
                      </InfoTip>
                    )}
                  </span>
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
                  label={t('dialog.mode')}
                  value={mode}
                  onValueChange={setMode}
                  fill
                  options={MODES.map(item => ({
                    value: item.value,
                    label: t(item.label),
                    disabled: item.value !== 'all' && targets.length === 0
                  }))}
                />
                {mode === 'until' && (
                  <>
                    <Select
                      label={t('dialog.until')}
                      value={until}
                      onValueChange={setUntil}
                      placeholder={t('dialog.until.placeholder')}
                      options={targets}
                    />
                  </>
                )}
                {mode === 'only' && (
                  <>
                    <Select
                      label={t('dialog.only')}
                      value={only}
                      onValueChange={setOnly}
                      placeholder={t('dialog.only.placeholder')}
                      options={targets}
                    />
                    <Checkbox
                      checked={withDependents}
                      onCheckedChange={value => setWithDependents(value === true)}
                      label={t('dialog.only.dependents')}
                    />
                    <Note tone="warning">{t('dialog.only.note')}</Note>
                  </>
                )}
              </div>
              <CustomValuesEditor
                chainId={chainId}
                reads={reads}
                text={valuesText}
                onText={setValuesText}
                error={parsed.ok ? undefined : parsed.error}
                view={customView}
                onView={setValuesView}
              />
            </div>
            {/* Only when some chain depends on this one: otherwise the option would do nothing. */}
            {dependents.length > 0 && (
              <section aria-label={t('dependents.label')} className="flex flex-col gap-2">
                <span className="flex items-center gap-1.5">
                  <Checkbox
                    checked={chainDependents}
                    onCheckedChange={value => setChainDependents(value === true)}
                    label={t('dialog.chainDependents')}
                  />
                  <InfoTip about={t('dependents.label')}>{t('dialog.chainDependents.note')}</InfoTip>
                </span>
                <ul className="flex flex-wrap gap-x-3 gap-y-1 pl-6" aria-label={t('dependents.short')}>
                  {dependents.map(item => (
                    <li
                      key={item.id}
                      className={cn('flex items-center gap-1.5 text-2xs text-fg-3', !chainDependents && 'opacity-70')}
                    >
                      <span className="font-mono text-[11px] text-fg">{item.id}</span>
                      <span>
                        {item.process
                          ? t('dialog.chainDependents.afterProcess', { chain: item.after, process: item.process })
                          : t('dialog.chainDependents.after', { chain: item.after })}
                      </span>
                      {item.iterable && <span className="text-fg-3">{t('dialog.chainDependents.perElement')}</span>}
                      {item.disabled && <span className="text-warning">{t('dialog.chainDependents.disabled')}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {iterable ? (
              <div className="flex flex-col gap-2">
                {inputEditor}
                <Note tone="warning">{t('dialog.inputs.iterableNote')}</Note>
              </div>
            ) : (
              <details className="group" open={inputsText.trim() !== '' || undefined}>
                <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-fg-3 hover:text-fg-2">
                  <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
                  {t('dialog.inputs.advanced')}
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
