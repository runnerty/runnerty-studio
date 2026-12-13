import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  CopyPlus,
  Ellipsis,
  Eye,
  Lock,
  Maximize,
  PanelLeft,
  PencilLine,
  Play,
  Redo2,
  Save,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Undo2,
  Waypoints,
  Workflow
} from 'lucide-react';
import { parsePathString, pathStartsWith } from '../../../shared/jsonedit.ts';
import type { JsonPath } from '../../../shared/jsonedit.ts';
import { locateDiagnostic as locateInModel, type ChainGraph } from '../../../shared/model/index.ts';
import type { Diagnostic } from '../../../shared/api.ts';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  SegmentedControl,
  Skeleton,
  StatusDot,
  Tooltip
} from '../../ui/index.ts';
import type { CodeEditorHandle } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { startLineText, useLanguage, useT } from '../../i18n/index.ts';
import { useCompactToolbar } from '../../lib/compact.ts';
import { useExplain } from '../../client/queries.ts';
import { currentText, useDirtyCount, useDocuments, useFileDoc, useIsDirty } from '../../store/documents.ts';
import { diagnosticChain, useChain, useChains, useDiagnostics } from '../../store/project.ts';
import { locateDiagnostic } from '../../lib/locate.ts';
import { FileEditor } from '../editor/FileEditor.tsx';
import { ConflictBanner } from '../../app/ConflictBanner.tsx';
import { DiagnosticList } from '../problems/DiagnosticList.tsx';
import { OccurrenceTable } from '../schedules/Occurrences.tsx';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import { ChainCanvas, ChainOutline, canvasCommands, useAddProcess, useDataFlow } from '../canvas/index.ts';
import { openDeleteChain, openDuplicateChain, openRenameChain } from '../chain-actions/index.ts';
import { PreviewDialog } from '../canvas/PreviewDialog.tsx';
import { ModuleInstallHost } from '../modules/ModuleInstallDialog.tsx';
import { WebhookWizardHost } from '../inspector/chain/WebhookWizard.tsx';
import { Inspector } from '../inspector/index.ts';
import { RunPanel, openRunDialog, useRunOverlay, useRunPanelRequest } from '../run/index.ts';
import { ChainBottomPanel, ChainPageLayout } from './ChainPageLayout.tsx';
import type { BottomTab } from './ChainPageLayout.tsx';
import { useChainRows } from './model.ts';
import { ChainTestsPanel, useChainCaseCount } from '../tests/index.ts';

/** The node of the graph a focus (`?process=`) names: `SAVE`, `PER_ORDER › SAVE` or `PER_ORDER/SAVE`. */
function nodeOfProcess(graph: ChainGraph, process: string): string | undefined {
  const parts = process.split(/\s*›\s*|\//).filter(Boolean);
  if (parts.length > 1) {
    const key = `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    if (graph.nodes.some(n => n.key === key)) return key;
  }
  const id = parts[parts.length - 1];
  return graph.nodes.find(n => n.key === id)?.key ?? graph.nodes.find(n => n.kind !== 'start' && n.id === id)?.key;
}

export function ChainPage({ id, focus }: { id: string; focus: { process?: string; path?: string } }) {
  const t = useT('chains');
  const common = useT('common');
  const [toolbarElement, toolbarRef] = useState<HTMLDivElement | null>(null);
  const compact = useCompactToolbar(toolbarElement, useLanguage());
  const status = useDocuments(s => s.status);
  const chain = useChain(id);
  const editor = useChainEditor(id);
  const fileId = chain?.fileId;
  const doc = useFileDoc(fileId);
  const dirty = useIsDirty(fileId);
  const canUndo = useDocuments(s => s.past.length > 0);
  const canRedo = useDocuments(s => s.future.length > 0);
  const anyDirty = useDirtyCount() > 0;
  const saving = useDocuments(s => s.saving);
  const { undo, redo, save } = useDocuments.getState();
  const diagnostics = useDiagnostics();
  const chains = useChains();
  const { rows } = useChainRows(20);
  const row = rows.find(r => r.chain.id === id);
  const scheduled = Boolean(chain?.triggers.some(t => t.kind === 'schedule'));
  const explain = useExplain(scheduled ? id : undefined, 20);
  const jsonEditor = useRef<CodeEditorHandle>(null);
  const [view, setView] = useState<'canvas' | 'json'>('canvas');
  const [tab, setTab] = useState<BottomTab>('problems');
  const [previewOpen, setPreviewOpen] = useState(false);
  // The canvas is the page: the outline and the chain's own settings open on demand, and the inspector
  // comes in when a block or an edge is selected.
  const [outlineOpen, setOutlineOpen] = useStoredFlag('studio.chain.outline', false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const selection = useSelectionOf(id);
  const inspectorOpen = settingsOpen || selection.kind !== 'chain';
  const overlay = useRunOverlay(id);
  const panelRequest = useRunPanelRequest();
  const adder = useAddProcess(editor);
  const [dataFlow, setDataFlow] = useDataFlow(id);
  const testCount = useChainCaseCount(id);

  const parseError = chain?.parseError;
  const showJson = view === 'json' || Boolean(parseError) || !editor?.chain.value;

  const chainDiagnostics = useMemo(
    () => diagnostics.filter(d => diagnosticChain(d, chains) === id),
    [diagnostics, chains, id]
  );

  // The run view asks for the Run panel of this chain (a run was started).
  useEffect(() => {
    if (panelRequest?.chainId === id) setTab('run');
  }, [panelRequest, id]);

  // The focus of the URL (`?process=&path=`): select that node and bring its property into view.
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !editor || !focus.process) return;
    const key = nodeOfProcess(editor.graph, focus.process);
    if (!key) return;
    focused.current = true;
    let focusPath: JsonPath | null = null;
    try {
      focusPath = focus.path ? parsePathString(focus.path) : null;
    } catch {
      focusPath = null;
    }
    useEditorSelection.getState().select(id, { kind: 'node', key }, focusPath);
    window.setTimeout(() => canvasCommands(id).reveal(key), 500);
  }, [editor, focus.process, focus.path, id]);

  const focusRange = useMemo(() => {
    if (!focus.process && !focus.path) return undefined;
    return (text: string) => locateDiagnostic(text, { chain: id, process: focus.process, path: focus.path }, 'chain');
  }, [focus.process, focus.path, id]);

  if (status === 'loading' || status === 'idle') {
    return (
      <div className="flex flex-col gap-4 p-6">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-[60vh]" />
      </div>
    );
  }
  if (!chain || !fileId || !doc) {
    return (
      <EmptyState
        icon={<Workflow />}
        heading={1}
        title={t('page.notFound', { id })}
        description={t('page.notFoundHint')}
        actions={<Button onClick={() => navigate(paths.chains())}>{t('page.allChains')}</Button>}
      />
    );
  }

  const occurrences =
    explain.data?.triggers.flatMap(t => t.occurrences ?? []).sort((a, b) => a.at.localeCompare(b.at)) ?? [];
  const tz = chain.triggers.find(t => t.kind === 'schedule')?.tz;
  const writable = Boolean(editor?.writable);

  /** A diagnostic of the Problems list: select its node and focus its property (and its text in the JSON). */
  const openDiagnostic = (d: Diagnostic) => {
    if (showJson) {
      const text = currentText(useDocuments.getState(), fileId) ?? doc.text;
      const at = locateDiagnostic(text, d, 'chain');
      if (at) jsonEditor.current?.select(at.from, at.to);
    }
    if (!editor) return;
    const target = locateInModel(editor.project, d);
    const key = target?.node;
    if (!target || !key) return;
    const node = editor.graph.nodes.find(n => n.key === key);
    const focusPath = node && pathStartsWith(target.path, node.path) ? target.path.slice(node.path.length) : null;
    useEditorSelection.getState().select(id, { kind: 'node', key }, focusPath);
    canvasCommands(id).reveal(key);
  };

  // The title line: what the chain is called and its state. When and where it starts is the Start block of the graph
  // (and the Next runs panel), its file is in the actions menu and the JSON view.
  const header = (
    <div className="flex min-w-0 items-center gap-2.5">
      <h1 className="min-w-0 max-w-[70%] shrink-0 truncate text-xl font-semibold tracking-[-0.01em] text-fg">
        {chain.id}
      </h1>
      {dirty && <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>{common('file.unsaved')}</Badge>}
      {chain.disabled && <Badge tone="warning">{t('state.disabled')}</Badge>}
      {parseError && <Badge tone="error">{t('state.invalidJson')}</Badge>}
      {!doc.writable && <Badge tone="outline">{t('state.readOnly')}</Badge>}
      {chain.name && <p className="min-w-0 truncate text-[13px] text-fg-3">{chain.name}</p>}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <IconButton size="sm" variant="subtle" label={t('page.actions')} icon={<Ellipsis />} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel className="font-mono">{fileId}</DropdownMenuLabel>
          <DropdownMenuItem icon={<PencilLine />} disabled={!writable} onSelect={() => void openRenameChain(chain.id)}>
            {t('page.rename')}
          </DropdownMenuItem>
          <DropdownMenuItem icon={<CopyPlus />} onSelect={() => void openDuplicateChain(chain.id)}>
            {t('page.duplicate')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            icon={<Trash2 />}
            tone="danger"
            disabled={!writable}
            onSelect={() => void openDeleteChain(chain.id)}
          >
            {t('page.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  // The tools are icons (their name is hidden text and their tooltip), grouped by what they act on; only Save and the
  // one primary action have a label. Below the width Save's label needs, it shows its icon only too.
  const label = (text: string) => <span className="sr-only">{text}</span>;
  const tool = 'px-2 aria-pressed:bg-tile-hover aria-pressed:text-fg';
  const toolbar = (
    <div ref={toolbarRef} className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-0.5">
        <Tooltip content={common('action.undo')} keys="mod+z">
          <Button variant="subtle" icon={<Undo2 />} className={tool} disabled={!canUndo} onClick={() => undo()}>
            {label(common('action.undo'))}
          </Button>
        </Tooltip>
        <Tooltip content={common('action.redo')} keys="mod+shift+z">
          <Button variant="subtle" icon={<Redo2 />} className={tool} disabled={!canRedo} onClick={() => redo()}>
            {label(common('action.redo'))}
          </Button>
        </Tooltip>
      </div>
      <div className="flex items-center gap-0.5">
        <Tooltip content={t('toolbar.fitHint')} keys="f">
          <Button
            variant="subtle"
            icon={<Maximize />}
            className={tool}
            disabled={showJson}
            onClick={() => canvasCommands(id).fit()}
          >
            {label(t('toolbar.fit'))}
          </Button>
        </Tooltip>
        <Tooltip content={outlineOpen ? t('toolbar.hideOutline') : t('toolbar.showOutline')}>
          <Button
            variant="subtle"
            icon={<PanelLeft />}
            className={tool}
            aria-pressed={outlineOpen}
            onClick={() => setOutlineOpen(!outlineOpen)}
          >
            {label(t('toolbar.outline'))}
          </Button>
        </Tooltip>
        <Tooltip content={t('toolbar.dataFlowHint')} keys="d">
          <Button
            variant="subtle"
            icon={<Waypoints />}
            className={tool}
            aria-pressed={dataFlow}
            disabled={showJson}
            onClick={() => setDataFlow(!dataFlow)}
          >
            {label(t('toolbar.dataFlow'))}
          </Button>
        </Tooltip>
      </div>
      <SegmentedControl<'canvas' | 'json'>
        label={t('toolbar.view')}
        value={showJson ? 'json' : 'canvas'}
        onValueChange={setView}
        options={[
          { value: 'canvas', label: t('toolbar.canvas'), disabled: Boolean(parseError) || !editor?.chain.value },
          { value: 'json', label: 'JSON' }
        ]}
      />
      <div className="flex-1" data-toolbar-spacer />
      <div className="flex items-center gap-0.5">
        {scheduled && (
          <Tooltip content={t('toolbar.schedule')}>
            <Button
              variant="subtle"
              icon={<CalendarClock />}
              className={tool}
              onClick={() => navigate(paths.schedules(chain.id))}
            >
              {label(t('toolbar.schedule'))}
            </Button>
          </Tooltip>
        )}
        <Tooltip content={t('toolbar.settingsHint')}>
          <Button
            variant="subtle"
            icon={<SlidersHorizontal />}
            className={tool}
            aria-pressed={settingsOpen && selection.kind === 'chain'}
            onClick={() => {
              if (selection.kind !== 'chain') {
                useEditorSelection.getState().clear(id);
                setSettingsOpen(true);
              } else setSettingsOpen(!settingsOpen);
            }}
          >
            {label(t('toolbar.settings'))}
          </Button>
        </Tooltip>
        <Tooltip content={common('action.preview')}>
          <Button variant="subtle" icon={<Eye />} className={tool} onClick={() => setPreviewOpen(true)}>
            {label(common('action.preview'))}
          </Button>
        </Tooltip>
      </div>
      <Tooltip content={common('action.save')} keys="mod+s">
        <Button
          icon={<Save />}
          className={compact ? 'px-2' : undefined}
          disabled={!anyDirty}
          loading={saving}
          onClick={() => void save()}
        >
          <span className={compact ? 'sr-only' : undefined}>{common('action.save')}</span>
        </Button>
      </Tooltip>
      <Button variant="primary" icon={<Play />} onClick={() => openRunDialog(chain.id)}>
        {common('action.runChain')}
      </Button>
    </div>
  );

  const banner = (
    <>
      <ConflictBanner fileId={fileId} />
      {!doc.writable && (
        <div className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
          <Lock className="size-3.5 shrink-0 text-fg-3" />
          {doc.readOnlyReason ? t('readOnly.bannerReason', { reason: doc.readOnlyReason }) : t('readOnly.banner')}
        </div>
      )}
    </>
  );

  const canvas = showJson ? (
    <>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
        <h2 className="shrink-0 whitespace-nowrap font-mono text-2xs font-normal text-fg-3">{fileId}</h2>
        <div className="flex-1" />
        {parseError && (
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-error">
            <TriangleAlert className="size-3.5 shrink-0" />
            <span className="truncate">{t('json.invalid', { error: parseError })}</span>
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <FileEditor
          fileId={fileId}
          label={t('json.label', { chain: chain.id })}
          focus={focusRange}
          handle={jsonEditor}
          conflictBanner={false}
        />
      </div>
    </>
  ) : (
    <ChainCanvas chainId={id} overlay={overlay} />
  );

  return (
    <>
      <ChainPageLayout
        header={header}
        toolbar={toolbar}
        banner={banner}
        outline={
          outlineOpen && editor?.chain.value && !parseError ? (
            <ChainOutline
              editor={editor}
              adder={adder}
              editable={writable && !overlay && !showJson}
              overlay={overlay}
            />
          ) : undefined
        }
        canvas={canvas}
        inspector={inspectorOpen ? <Inspector chainId={id} /> : undefined}
        onInspectorEscape={() => canvasCommands(id).focus()}
        bottomPanel={
          <ChainBottomPanel
            tab={tab}
            onTabChange={setTab}
            height={tab === 'run' || tab === 'tests' ? 280 : 170}
            openSignal={panelRequest?.chainId === id ? panelRequest.tick : 0}
            defaultOpen={chainDiagnostics.length > 0 || Boolean(overlay)}
            problemCount={chainDiagnostics.length}
            problems={
              chainDiagnostics.length ? (
                <DiagnosticList diagnostics={chainDiagnostics} onSelect={openDiagnostic} />
              ) : (
                <EmptyState compact icon={<Check />} title={t('problems.none')} />
              )
            }
            run={<RunPanel chainId={id} />}
            tests={<ChainTestsPanel chainId={id} />}
            testCount={testCount}
            next={
              scheduled ? (
                occurrences.length ? (
                  <OccurrenceTable occurrences={occurrences} tz={tz} compact />
                ) : (
                  <div className="p-4">
                    <Skeleton className="h-24" />
                  </div>
                )
              ) : (
                <EmptyState
                  compact
                  icon={<CalendarClock />}
                  title={t('next.notScheduled')}
                  description={
                    row?.starts.length ? row.starts.map(s => startLineText(s.text)).join(' · ') : t('next.onDemand')
                  }
                />
              )
            }
          />
        }
      />
      <PreviewDialog chainId={id} open={previewOpen} onClose={() => setPreviewOpen(false)} />
      <ModuleInstallHost />
      <WebhookWizardHost />
    </>
  );
}

/** A boolean kept in localStorage (a per-browser preference of the page's layout). */
function useStoredFlag(key: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key);
      return stored === null ? initial : stored === '1';
    } catch {
      return initial;
    }
  });
  const set = (next: boolean) => {
    setValue(next);
    try {
      window.localStorage.setItem(key, next ? '1' : '0');
    } catch {
      // Private mode or blocked storage: the preference lasts for this page only.
    }
  };
  return [value, set];
}
