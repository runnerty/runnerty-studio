import { Component, useMemo } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, History, Network, Play } from 'lucide-react';
import type { ProcessRunStatus, RunSnapshot } from '../../../shared/api.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useChains } from '../../store/project.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  EmptyState,
  SegmentedBar,
  Skeleton,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr
} from '../../ui/index.ts';
import type { BarPart, SeriesTone } from '../../ui/index.ts';
import { ChainCanvas } from '../canvas/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { LogView } from './LogView.tsx';
import { ProcessesView } from './ProcessesView.tsx';
import { LogsOnlyBanner, RunHeader, RunStatusPill, showsReason, useNow } from './RunHeader.tsx';
import { useRunLog } from './RunPanel.tsx';
import { openRunDialog } from './RunDialog.tsx';
import { countStates, dateClock, durationOf, isActive, processStatusLabel } from './model.ts';
import { useOpenRun, useOverlayOfRun } from './overlay.ts';
import { useRunList, useRunStore } from './store.ts';

const BAR_ORDER: { status: ProcessRunStatus; tone: SeriesTone }[] = [
  { status: 'end', tone: 'end' },
  { status: 'error', tone: 'error' },
  { status: 'running', tone: 'accent' },
  { status: 'retrying', tone: 'accent' },
  { status: 'queued', tone: 'warning' },
  { status: 'waiting', tone: 'warning' },
  { status: 'unknown', tone: 'muted' },
  { status: 'stopped', tone: 'muted' },
  { status: 'skipped', tone: 'muted' },
  { status: 'ignored', tone: 'muted' }
];

function StatesBar({ run }: { run: RunSnapshot }) {
  const counts = countStates(run);
  const parts: BarPart[] = BAR_ORDER.flatMap(({ status, tone }) =>
    counts[status] ? [{ value: counts[status] as number, tone, label: processStatusLabel[status] }] : []
  );
  const text = parts.map(part => `${part.value} ${part.label?.toLowerCase()}`).join(' · ');
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <SegmentedBar parts={parts} segments={16} className="h-2 w-28 shrink-0" label={text || 'No processes'} />
      <span className="truncate text-2xs text-fg-3" title={text}>
        {text || '—'}
      </span>
    </div>
  );
}

function RunChainMenu() {
  const chains = useChains();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="primary" icon={<Play />} trailing={<ChevronDown />}>
          Run a chain
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-auto">
        <DropdownMenuLabel>Chains</DropdownMenuLabel>
        {chains.map(chain => (
          <DropdownMenuItem key={chain.id} onSelect={() => openRunDialog(chain.id)}>
            <span className="font-mono text-[11.5px]">{chain.id}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** `/runs`: the runs started from the Studio in this session, newest first. */
export function RunsPage() {
  const runs = useRunList();
  const status = useRunStore(s => s.status);
  const error = useRunStore(s => s.error);
  const anyActive = runs.some(isActive);
  const now = useNow(anyActive);
  return (
    <Page>
      <PageHeader
        title="Runs"
        description="Chains run from the Studio in this session: states, rows, log, outputs and files."
        actions={<RunChainMenu />}
      />
      <Card>
        <CardHeader
          title="This session"
          description="Only states the engine reported are shown: what could not be learnt is unknown, with why."
          actions={runs.length ? <Badge>{runs.length}</Badge> : undefined}
        />
        {status === 'idle' || (status === 'loading' && !runs.length) ? (
          <div className="flex flex-col gap-2 px-4 pb-4">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : status === 'error' && !runs.length ? (
          <EmptyState
            tone="error"
            icon={<History />}
            title="Runs could not be loaded"
            description={error}
            actions={<Button onClick={() => void useRunStore.getState().load()}>Try again</Button>}
          />
        ) : runs.length === 0 ? (
          <EmptyState
            icon={<History />}
            title="No runs yet"
            description="Runs started from the Studio in this session appear here. A run executes what is saved on disk; the list starts empty each time the Studio starts."
            actions={<Button onClick={() => navigate(paths.chains())}>Choose a chain</Button>}
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Chain</Th>
                <Th>Status</Th>
                <Th>Started</Th>
                <Th>Duration</Th>
                <Th>Until</Th>
                <Th>Processes</Th>
              </tr>
            </THead>
            <TBody>
              {runs.map(run => (
                <Tr key={run.id} interactive onClick={() => navigate(paths.run(run.id))}>
                  <Td>
                    <a href={paths.run(run.id)} className="font-mono text-[11.5px] text-fg hover:underline">
                      {run.chain}
                    </a>
                  </Td>
                  <Td className="max-w-[360px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <RunStatusPill run={run} />
                      {showsReason(run) && (
                        <span className="truncate text-2xs text-fg-3" title={run.reason}>
                          {run.reason}
                        </span>
                      )}
                      {run.observation === 'logs' && <Badge tone="warning">log only</Badge>}
                    </div>
                  </Td>
                  <Td className="tabular whitespace-nowrap">{dateClock(run.startedAt)}</Td>
                  <Td className="tabular whitespace-nowrap">{durationOf(run.startedAt, run.endedAt, now) ?? '—'}</Td>
                  <Td mono>{run.until ?? <span className="text-fg-4">—</span>}</Td>
                  <Td className="w-[30%]">
                    <StatesBar run={run} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </Page>
  );
}

// ───────────────────────────── Run detail ─────────────────────────────

class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function GraphUnavailable({ text }: { text: string }) {
  return <EmptyState compact icon={<Network />} title="The graph is not available" description={text} />;
}

function RunGraph({ run }: { run: RunSnapshot }) {
  const editor = useChainEditor(run.chain);
  const overlay = useOverlayOfRun(run);
  if (!editor) {
    return <GraphUnavailable text={`The chain ${run.chain} is not in the plan as it is now.`} />;
  }
  return (
    <CanvasBoundary fallback={<GraphUnavailable text="The graph could not be drawn." />}>
      <ChainCanvas chainId={run.chain} readOnly overlay={overlay} />
    </CanvasBoundary>
  );
}

/** `/runs/:id`: the run's header, the chain's graph with the run on it, then its processes and log. */
export function RunDetailPage({ id }: { id: string }) {
  const run = useRunStore(s => s.runs[id]);
  const status = useRunStore(s => s.status);
  const fetch = useRunStore(s => s.logFetch[id]);
  useOpenRun(status === 'ready' || run ? id : undefined);

  if (!run) {
    const missing = fetch === 'missing' || (status === 'ready' && fetch !== 'loading' && fetch !== undefined);
    return (
      <Page>
        <PageHeader title="Run" description={<span className="font-mono">{id}</span>} />
        <Card>
          {missing || fetch === 'error' ? (
            <EmptyState
              icon={<History />}
              title={fetch === 'error' ? 'This run could not be loaded' : 'This run is not in this session'}
              description={
                fetch === 'error'
                  ? 'The Studio server did not answer. Try again in a moment.'
                  : 'Runs live as long as the Studio server that started them. It was restarted, or the link is from another session.'
              }
              actions={<Button onClick={() => navigate(paths.runs())}>All runs</Button>}
            />
          ) : (
            <div className="flex flex-col gap-2 p-4">
              <Skeleton className="h-8" />
              <Skeleton className="h-40" />
            </div>
          )}
        </Card>
      </Page>
    );
  }
  return <RunDetail run={run} />;
}

function RunDetail({ run }: { run: RunSnapshot }) {
  const editor = useChainEditor(run.chain);
  const { lines, emptyText } = useRunLog(run);
  const values = useMemo(
    () => (run.customValues && Object.keys(run.customValues).length ? JSON.stringify(run.customValues) : null),
    [run.customValues]
  );
  return (
    <Page>
      <PageHeader
        title={run.chain}
        description={
          <>
            Run of {dateClock(run.startedAt)} · <span className="font-mono">{run.id}</span>
            {values && (
              <>
                {' '}
                · custom values <span className="font-mono text-fg-2">{values}</span>
              </>
            )}
          </>
        }
        actions={
          <>
            <Button icon={<Network />} onClick={() => navigate(paths.chain(run.chain))}>
              Open chain
            </Button>
            <Button variant="primary" icon={<Play />} onClick={() => openRunDialog(run.chain)}>
              Run again
            </Button>
          </>
        }
      />
      <Card className="px-4 py-3">
        <RunHeader run={run} size="md" />
      </Card>
      {run.observation === 'logs' && <LogsOnlyBanner />}
      <Card className="h-[420px] overflow-hidden">
        <RunGraph run={run} />
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title="Processes" description="In the order of the chain file. Click a process for its output." />
        <div className="max-h-[640px] overflow-auto border-t border-line">
          <ProcessesView run={run} chainId={run.chain} graph={editor?.graph ?? null} />
        </div>
      </Card>
      <Card className="flex h-[520px] flex-col overflow-hidden">
        <CardHeader title="Log" description="What the engine printed, and the Studio's own notes." />
        <LogView lines={lines} emptyText={emptyText} className="min-h-0 flex-1 border-t border-line" />
      </Card>
    </Page>
  );
}
