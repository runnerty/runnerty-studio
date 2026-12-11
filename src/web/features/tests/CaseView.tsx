/**
 * One case (`/tests?file=&case=`): the chain's graph, read only, with the case's last result painted on it (each
 * process's state and attempts, `when`-ignored, not run as skipped, rows aggregated); the case editor next to it;
 * below, the failures, what each process did, the notifications sent and the problems with their fixes.
 */
import { Component, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  ClipboardCheck,
  CopyPlus,
  Ellipsis,
  FlaskConical,
  Maximize,
  Network,
  Play,
  Plus,
  Redo2,
  Save,
  Trash2,
  Undo2
} from 'lucide-react';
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
  Kbd,
  StatusDot,
  Tooltip
} from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { ConflictBanner } from '../../app/ConflictBanner.tsx';
import { useProject } from '../../client/queries.ts';
import { useDirtyCount, useDocuments } from '../../store/documents.ts';
import { ChainCanvas, canvasCommands } from '../canvas/index.ts';
import { useChainEditor, useProjectModel } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import { CaseEditor, type EditorTab } from './CaseEditor.tsx';
import { caseContext } from './context.ts';
import { AddCaseDialog, DeleteCaseDialog, currentProject } from './dialogs.tsx';
import { caseKey, caseOverlay, findCase } from './model.ts';
import { CaseStatusBadge, DraftNote } from './parts.tsx';
import { RecordDialog } from './RecordDialog.tsx';
import { ResultPanel, type ResultTab } from './ResultPanel.tsx';
import { scopeKey, stateOfCase, useTestResults } from './store.ts';
import { useTestFile } from './useTestFile.ts';
import { useLanguage, useT } from '../../i18n/index.ts';
import { useCompactToolbar } from '../../lib/compact.ts';

class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Missing({ title, description }: { title: string; description: string }) {
  const t = useT('tests');
  return (
    <div className="p-6">
      <EmptyState
        icon={<FlaskConical />}
        heading={1}
        title={title}
        description={description}
        actions={<Button onClick={() => navigate(paths.tests())}>{t('word.allTests')}</Button>}
      />
    </div>
  );
}

export function CaseView({ fileId, caseParam }: { fileId: string; caseParam?: string }) {
  const t = useT('tests');
  const common = useT('common');
  const editor = useTestFile(fileId);
  const project = useProjectModel();
  const root = useProject().data?.root;
  const info = findCase(editor?.info, caseParam);
  const chainId = info?.chain ?? '';
  const chainEditor = useChainEditor(chainId);
  const graph = chainEditor?.graph ?? null;
  const key = info ? caseKey(fileId, info.name) : '';
  const stored = useTestResults(s => (key ? s.results[key] : undefined));
  const running = useTestResults(s => s.running);
  const dirty = useDirtyCount();
  const canUndo = useDocuments(s => s.past.length > 0);
  const canRedo = useDocuments(s => s.future.length > 0);
  const saving = useDocuments(s => s.saving);
  const selection = useSelectionOf(chainId);
  const selectedKey = selection.kind === 'node' ? selection.key : null;
  const selectedNode = selectedKey ? graph?.nodes.find(n => n.key === selectedKey) : undefined;
  const selectedId = selectedNode && selectedNode.kind !== 'start' ? selectedNode.id : undefined;
  const state = useMemo(
    () => (info ? stateOfCase(stored, info, project) : ({ status: 'not-run' } as const)),
    [stored, info, project]
  );
  const outcome = stored?.result.result;
  const overlay = useMemo(() => (graph && outcome ? caseOverlay(graph, outcome) : null), [graph, outcome]);
  const [editorTab, setEditorTab] = useState<EditorTab>('simulate');
  const [resultTab, setResultTab] = useState<ResultTab>(stored && !stored.result.passed ? 'failures' : 'process');
  const [recording, setRecording] = useState(false);
  const [dialog, setDialog] = useState<'add' | 'duplicate' | 'delete' | null>(null);
  const [toolbarElement, toolbarRef] = useState<HTMLDivElement | null>(null);
  // Where the labels do not fit on one line (Spanish, a narrow window), the secondary buttons keep only their icon.
  const compact = useCompactToolbar(toolbarElement, useLanguage());

  // A new result: its failures first (or that it passed).
  const resultAt = stored?.at;
  const seenAt = useRef(resultAt);
  useEffect(() => {
    if (resultAt === undefined || resultAt === seenAt.current) return;
    seenAt.current = resultAt;
    setResultTab('failures');
  }, [resultAt]);

  const context = useMemo(
    () =>
      editor && info
        ? caseContext({
            fileId,
            file: editor.info,
            info,
            project,
            chainValue: chainEditor?.chain.value ?? null,
            writable: editor.writable
          })
        : null,
    [editor, info, project, chainEditor, fileId]
  );

  if (!editor)
    return <Missing title={t('case.missingFile', { file: fileId })} description={t('case.missingFile.description')} />;
  if (!info || !context)
    return (
      <Missing
        title={t('case.missing')}
        description={t('case.missing.description', { file: fileId, count: editor.info.cases.length })}
      />
    );

  const scope = { kind: 'case' as const, fileId, name: info.name };
  const isRunning = running === scopeKey(scope);
  const runCase = () => void useTestResults.getState().run(scope, project);
  const select = (nodeKey: string | null) => {
    if (!chainId) return;
    if (nodeKey === null) useEditorSelection.getState().clear(chainId);
    else {
      useEditorSelection.getState().select(chainId, { kind: 'node', key: nodeKey });
      canvasCommands(chainId).reveal(nodeKey);
    }
  };
  const simulate = info.effective.simulate;
  const simulatedCount = simulate && typeof simulate === 'object' ? Object.keys(simulate).length : 0;
  const expectStatus =
    info.effective.expect && typeof info.effective.expect === 'object'
      ? ((info.effective.expect as Record<string, unknown>).status as string | undefined)
      : undefined;
  const position = editor.info.cases.indexOf(info);

  const header = (
    <div className="flex min-w-0 items-end gap-6">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-xl font-semibold tracking-[-0.01em] text-fg">{info.name}</h1>
          <CaseStatusBadge state={state} />
          {editor.state === 'new' && <Badge tone="accent">{t('case.newFile')}</Badge>}
          {editor.state === 'modified' && (
            <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>{common('file.unsaved')}</Badge>
          )}
          <DraftNote dirty={dirty} />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <IconButton size="sm" variant="ghost" label={t('case.actions')} icon={<Ellipsis />} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>{info.name}</DropdownMenuLabel>
              <DropdownMenuItem icon={<Plus />} disabled={!editor.writable} onSelect={() => setDialog('add')}>
                {t('case.addCase')}
              </DropdownMenuItem>
              <DropdownMenuItem icon={<CopyPlus />} disabled={!editor.writable} onSelect={() => setDialog('duplicate')}>
                {t('case.duplicate')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<Trash2 />}
                tone="danger"
                disabled={!editor.writable}
                onSelect={() => setDialog('delete')}
              >
                {editor.info.cases.length <= 1 ? t('word.deleteFile') : t('case.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <p className="mt-1 truncate text-[12.5px] text-fg-3">
          <span className="font-mono text-[11.5px] text-fg-2">{info.target ?? t('word.noChain')}</span>
          {' · '}
          <span className="font-mono text-[11.5px]">{fileId}</span>
          {editor.info.cases.length > 1 &&
            ` · ${t('case.position', { index: position + 1, total: editor.info.cases.length })}`}
        </p>
      </div>
      <dl className="hidden shrink-0 items-start gap-6 text-xs lg:flex">
        <div>
          <dt className="text-2xs text-fg-3">{t('case.at')}</dt>
          <dd className="mt-1 font-mono text-[11.5px] text-fg-2">
            {typeof info.effective.at === 'string' ? (
              info.effective.at
            ) : (
              <span className="font-sans text-fg-3">{t('case.now')}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-2xs text-fg-3">{t('case.simulated')}</dt>
          <dd className="tabular mt-1 text-fg-2">{simulatedCount}</dd>
        </div>
        <div>
          <dt className="text-2xs text-fg-3">{t('case.expects')}</dt>
          <dd className="mt-1 font-mono text-[11.5px] text-fg-2">
            {expectStatus ?? <span className="font-sans text-fg-3">—</span>}
          </dd>
        </div>
      </dl>
    </div>
  );

  const label = (text: string) => <span className={compact ? 'sr-only' : undefined}>{text}</span>;
  const iconOnly = compact ? 'px-2' : undefined;
  const toolbar = (
    <div ref={toolbarRef} className="flex flex-wrap items-center gap-2">
      <Button icon={<ArrowLeft />} onClick={() => navigate(paths.tests())}>
        {t('word.allTests')}
      </Button>
      <Tooltip content={common('action.undo')} keys="mod+z">
        <Button
          icon={<Undo2 />}
          className={iconOnly}
          disabled={!canUndo}
          onClick={() => useDocuments.getState().undo()}
        >
          {label(common('action.undo'))}
        </Button>
      </Tooltip>
      <Tooltip content={common('action.redo')} keys="mod+shift+z">
        <Button
          icon={<Redo2 />}
          className={iconOnly}
          disabled={!canRedo}
          onClick={() => useDocuments.getState().redo()}
        >
          {label(common('action.redo'))}
        </Button>
      </Tooltip>
      <Tooltip content={t('case.fit.tooltip')}>
        <Button
          icon={<Maximize />}
          className={iconOnly}
          disabled={!graph}
          onClick={() => canvasCommands(chainId).fit()}
        >
          {label(t('case.fit'))}
        </Button>
      </Tooltip>
      <Button
        variant="subtle"
        trailing={<ArrowUpRight />}
        disabled={!chainEditor}
        onClick={() => navigate(paths.chain(chainId))}
      >
        {t('word.openChain')}
      </Button>
      <Tooltip content={t('case.record.tooltip')}>
        <Button
          variant="subtle"
          icon={<ClipboardCheck />}
          className={iconOnly}
          disabled={!outcome || !editor.writable}
          onClick={() => setRecording(true)}
        >
          {label(t('case.record'))}
        </Button>
      </Tooltip>
      <div className="flex-1" data-toolbar-spacer />
      <Button
        icon={<Save />}
        disabled={!dirty}
        loading={saving}
        onClick={() => void useDocuments.getState().save()}
        trailing={<Kbd keys="mod+s" />}
      >
        {common('action.save')}
      </Button>
      <Button variant="primary" icon={<Play />} disabled={running !== null} loading={isRunning} onClick={runCase}>
        {t('word.runCase')}
      </Button>
    </div>
  );

  const canvas = !chainEditor ? (
    <EmptyState
      compact
      icon={<Network />}
      title={t('graph.unavailable')}
      description={info.chain ? t('graph.notInPlan', { chain: info.chain }) : t('graph.noChain')}
    />
  ) : (
    <CanvasBoundary
      fallback={
        <EmptyState compact icon={<Network />} title={t('graph.unavailable')} description={t('graph.failed')} />
      }
    >
      <ChainCanvas
        chainId={chainId}
        readOnly
        overlay={overlay}
        overlayNote={t(state.status === 'stale' ? 'case.overlayStale' : 'case.overlay', {
          name: info.name,
          file: fileId
        })}
      />
    </CanvasBoundary>
  );

  return (
    <div className="flex h-full min-h-[680px] flex-col">
      <div className="flex shrink-0 flex-col gap-4 px-6 pt-5 pb-4">
        {header}
        {toolbar}
        <ConflictBanner fileId={fileId} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] gap-3 px-6">
        <section
          aria-label={t('case.graph')}
          className="flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-card"
        >
          {canvas}
        </section>
        <aside
          aria-label={t('case.editor')}
          className="min-h-0 overflow-hidden rounded-card border border-line bg-card"
        >
          <CaseEditor
            context={context}
            tab={editorTab}
            onTabChange={setEditorTab}
            selectedId={selectedId}
            notSimulated={state.status === 'stale' ? undefined : outcome?.not_simulated}
            unknownSimulations={state.status === 'stale' ? undefined : outcome?.unknown_simulations}
          />
        </aside>
      </div>
      <div className="shrink-0 px-6 pt-3 pb-4">
        <ResultPanel
          context={context}
          state={state}
          graph={graph}
          selectedKey={selectedKey}
          onSelect={select}
          onRun={runCase}
          running={isRunning}
          tab={resultTab}
          onTabChange={setResultTab}
        />
      </div>
      {recording && outcome && (
        <RecordDialog
          context={context}
          outcome={outcome}
          root={root}
          onClose={() => setRecording(false)}
          onApplied={() => window.setTimeout(() => void useTestResults.getState().run(scope, currentProject()), 0)}
        />
      )}
      {(dialog === 'add' || dialog === 'duplicate') && (
        <AddCaseDialog
          open
          onClose={() => setDialog(null)}
          editor={editor}
          project={project}
          from={dialog === 'duplicate' ? info : undefined}
        />
      )}
      {dialog === 'delete' && (
        <DeleteCaseDialog open onClose={() => setDialog(null)} editor={editor} info={info} project={project} />
      )}
    </div>
  );
}
