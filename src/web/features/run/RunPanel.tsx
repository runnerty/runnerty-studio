import { useState } from 'react';
import { Eye, EyeOff, Play } from 'lucide-react';
import type { RunSnapshot } from '../../../shared/api.ts';
import { Button, EmptyState, Select, Tabs, TabsContent, TabsList, TabsTrigger, cn } from '../../ui/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { getT, useT } from '../../i18n/index.ts';
import { LogView } from './LogView.tsx';
import { ProcessesView } from './ProcessesView.tsx';
import { LogsOnlyBanner, RunHeader } from './RunHeader.tsx';
import { openRunDialog } from './RunDialog.tsx';
import { ChainHistoryButton, ChainHistoryList } from './History.tsx';
import { DependentsList } from './Dependents.tsx';
import { chainStatusLabel, clock } from './model.ts';
import { useOpenRun } from './overlay.ts';
import { useChainRuns, useRunStore, useShownRun } from './store.ts';

/** The log of a run as the store holds it, with what to say while it is empty. */
export function useRunLog(run: RunSnapshot) {
  const lines = useRunStore(s => s.logs[run.id]);
  const fetch = useRunStore(s => s.logFetch[run.id]);
  const t = getT('run');
  const emptyText =
    fetch === 'loading' || fetch === undefined
      ? t('log.loading')
      : fetch === 'error'
        ? t('log.loadFailed')
        : run.endedAt
          ? t('log.nothing')
          : t('log.waiting');
  return { lines, emptyText };
}

function RunSelector({ chainId, run }: { chainId: string; run: RunSnapshot }) {
  const t = useT('run');
  const runs = useChainRuns(chainId);
  if (runs.length < 2) return null;
  return (
    <Select
      size="sm"
      label={t('panel.runToShow')}
      value={run.id}
      onValueChange={id => useRunStore.getState().show(chainId, id === runs[0].id ? null : id)}
      className="w-52"
      options={runs.map((item, i) => ({
        value: item.id,
        label: `${clock(item.startedAt)} · ${chainStatusLabel(item.status)}`,
        hint: i === 0 ? t('panel.latest') : `#${runs.length - i}`
      }))}
    />
  );
}

/** Processes and Log of a run as tabs (the chain's bottom panel). */
export function RunBody({ run, chainId, className }: { run: RunSnapshot; chainId: string; className?: string }) {
  const t = useT('run');
  const [tab, setTab] = useState('processes');
  const editor = useChainEditor(chainId);
  const { lines, emptyText } = useRunLog(run);
  return (
    <Tabs value={tab} onValueChange={setTab} className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-3">
        <TabsList variant="line" aria-label={t('panel.views')} className="border-b-0">
          <TabsTrigger value="processes" className="h-8">
            {t('panel.processes')}
          </TabsTrigger>
          <TabsTrigger value="log" className="h-8" count={lines?.length ?? 0}>
            {t('panel.log')}
          </TabsTrigger>
        </TabsList>
      </div>
      {run.observation === 'logs' && (
        <div className="shrink-0 px-3 pt-2">
          <LogsOnlyBanner />
        </div>
      )}
      <TabsContent value="processes" className="min-h-0 flex-1 overflow-auto data-[state=inactive]:hidden">
        <ProcessesView run={run} chainId={chainId} graph={editor?.graph ?? null} />
      </TabsContent>
      <TabsContent value="log" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <LogView lines={lines} emptyText={emptyText} className="flex-1" />
      </TabsContent>
    </Tabs>
  );
}

/**
 * The Run tab of a chain's bottom panel: the run shown (the latest by default), its header and its Processes /
 * Log views; an empty state with "Run chain" before the first run. Fills the height it is given.
 */
export function RunPanel({ chainId }: { chainId: string }) {
  const t = useT('run');
  const common = useT('common');
  const run = useShownRun(chainId);
  const hidden = useRunStore(s => s.hidden[chainId] === true);
  const status = useRunStore(s => s.status);
  useOpenRun(run?.id);

  if (!run) {
    return (
      <div className="flex h-full min-h-[200px] items-start justify-center gap-8 overflow-auto px-4 py-2">
        <EmptyState
          compact
          icon={<Play />}
          title={status === 'loading' || status === 'idle' ? t('panel.loading') : t('panel.notRun')}
          description={t('panel.notRun.description')}
          actions={
            <Button icon={<Play />} onClick={() => openRunDialog(chainId)}>
              {common('action.runChain')}
            </Button>
          }
        />
        <ChainHistoryList chainId={chainId} className="mt-3 w-[560px] shrink-0" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[200px] flex-col">
      <RunHeader
        run={run}
        className="shrink-0 border-b border-line px-3 py-1.5"
        extra={
          <>
            <RunSelector chainId={chainId} run={run} />
            <ChainHistoryButton chainId={chainId} />
            <Button
              size="sm"
              variant="subtle"
              icon={hidden ? <Eye /> : <EyeOff />}
              aria-pressed={hidden}
              onClick={() => useRunStore.getState().setHidden(chainId, !hidden)}
            >
              {hidden ? t('panel.showOnGraph') : t('panel.hideOnGraph')}
            </Button>
          </>
        }
      />
      <DependentsList run={run} compact className="shrink-0 border-b border-line px-3 py-1.5" />
      <RunBody run={run} chainId={chainId} className="min-h-0 flex-1" />
    </div>
  );
}
