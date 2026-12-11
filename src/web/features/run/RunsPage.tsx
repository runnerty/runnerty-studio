import { Component, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Clock3, FilterX, GitCompareArrows, History, Network, Play } from 'lucide-react';
import type { ChainRunStatus, ProcessRunStatus, RunSnapshot } from '../../../shared/api.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths, useRoute } from '../../app/router.ts';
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
  SegmentedControl,
  Select,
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
import { LogsOnlyBanner, RunHeader, RunStatusPill, showsReason, useModeParts, useNow } from './RunHeader.tsx';
import { useRunLog } from './RunPanel.tsx';
import { DependentsList } from './Dependents.tsx';
import { openRunDialog } from './RunDialog.tsx';
import {
  WHOLE_CHAIN_TITLE,
  chainStatusLabel,
  clock,
  countStates,
  dateClock,
  dayKey,
  dayLabel,
  durationOf,
  isActive,
  processStatusLabel
} from './model.ts';
import { buildOverlay, useOpenRun, useOverlayOfRun } from './overlay.ts';
import { useAnyRun, useHistory, useHistoryList, useRunStore } from './store.ts';
import type { HistoryRun } from './store.ts';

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

// ───────────────────────────── Filters (in the URL: /runs?chain=X&status=error&session=1) ─────────────────────────────

type StatusFilter = 'all' | 'active' | ChainRunStatus;

interface Filters {
  chain: string;
  status: StatusFilter;
  session: boolean;
}

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Any status' },
  { value: 'active', label: 'Not over yet' },
  { value: 'end', label: chainStatusLabel.end },
  { value: 'error', label: chainStatusLabel.error },
  { value: 'stopped', label: chainStatusLabel.stopped },
  { value: 'unknown', label: chainStatusLabel.unknown },
  { value: 'failed-to-start', label: chainStatusLabel['failed-to-start'] }
];

const ALL_CHAINS = '__all__';

function useFilters(): [Filters, (next: Partial<Filters>) => void] {
  useRoute();
  const query = new URLSearchParams(window.location.search);
  const status = query.get('status') as StatusFilter | null;
  const filters: Filters = {
    chain: query.get('chain') ?? '',
    status: status && STATUS_FILTERS.some(item => item.value === status) ? status : 'all',
    session: query.get('session') === '1'
  };
  const update = (next: Partial<Filters>) => {
    const merged = { ...filters, ...next };
    const out = new URLSearchParams();
    if (merged.chain) out.set('chain', merged.chain);
    if (merged.status !== 'all') out.set('status', merged.status);
    if (merged.session) out.set('session', '1');
    const q = out.toString();
    navigate(q ? `${paths.runs()}?${q}` : paths.runs(), { replace: true });
  };
  return [filters, update];
}

function matches(item: HistoryRun, filters: Filters): boolean {
  if (filters.chain && item.run.chain !== filters.chain) return false;
  if (filters.session && !item.session) return false;
  if (filters.status === 'active') return isActive(item.run);
  if (filters.status !== 'all' && item.run.status !== filters.status) return false;
  return true;
}

function ModeCell({ run }: { run: RunSnapshot }) {
  const parts = useModeParts(run);
  if (!parts.length)
    return (
      <span className="text-fg-3" title={WHOLE_CHAIN_TITLE}>
        whole chain
      </span>
    );
  return (
    <span
      className="block max-w-[220px] truncate font-mono text-[11px] text-fg-2"
      title={parts.map(p => p.title).join('\n')}
    >
      {parts.map(part => part.text).join(' · ')}
    </span>
  );
}

function RunRow({ item, now }: { item: HistoryRun; now: number }) {
  const { run } = item;
  return (
    <Tr interactive onClick={() => navigate(paths.run(run.id))}>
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
      <Td className="tabular whitespace-nowrap">
        {clock(run.startedAt)}
        {!item.session && (
          <span className="ml-2 text-2xs text-fg-3" title="Started by an earlier session of the Studio">
            earlier session
          </span>
        )}
      </Td>
      <Td className="tabular whitespace-nowrap">{durationOf(run.startedAt, run.endedAt, now) ?? '—'}</Td>
      <Td>
        <ModeCell run={run} />
      </Td>
      <Td className="w-[28%]">
        <StatesBar run={run} />
      </Td>
    </Tr>
  );
}

/** How many day groups are drawn at first; "Show older days" adds more. */
const DAYS_STEP = 7;

/** `/runs`: every run started from the Studio, this session's and earlier sessions', grouped by day. */
export function RunsPage() {
  useHistory();
  const all = useHistoryList();
  const status = useRunStore(s => s.status);
  const historyStatus = useRunStore(s => s.historyStatus);
  const historyError = useRunStore(s => s.historyError);
  const chains = useChains();
  const [filters, setFilters] = useFilters();
  const [days, setDays] = useState(DAYS_STEP);
  const shown = useMemo(() => all.filter(item => matches(item, filters)), [all, filters]);
  const groups = useMemo(() => {
    const out: { key: string; items: HistoryRun[] }[] = [];
    for (const item of shown) {
      const key = dayKey(item.run.startedAt);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(item);
      else out.push({ key, items: [item] });
    }
    return out;
  }, [shown]);
  const anyActive = shown.some(item => isActive(item.run));
  const now = useNow(anyActive);
  const earlier = all.filter(item => !item.session).length;
  const chainOptions = useMemo(() => {
    const ids = new Set(chains.map(chain => chain.id));
    for (const item of all) ids.add(item.run.chain);
    if (filters.chain) ids.add(filters.chain);
    return [{ value: ALL_CHAINS, label: 'All chains' }, ...[...ids].sort().map(id => ({ value: id, label: id }))];
  }, [chains, all, filters.chain]);
  const filtered = Boolean(filters.chain) || filters.status !== 'all' || filters.session;
  const loading = status === 'idle' || historyStatus === 'idle' || (historyStatus === 'loading' && !all.length);

  return (
    <Page>
      <PageHeader
        title="Runs"
        description="Chains run from the Studio, in this session and earlier ones: states, rows, log, outputs and files."
        actions={<RunChainMenu />}
      />
      <Card>
        <CardHeader
          title="History"
          description="Only states the engine reported are shown: what could not be learnt is unknown, with why."
          actions={all.length ? <Badge>{filtered ? `${shown.length} of ${all.length}` : all.length}</Badge> : undefined}
        />
        <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <Select
            size="sm"
            label="Chain"
            className="w-56"
            value={filters.chain || ALL_CHAINS}
            onValueChange={value => setFilters({ chain: value === ALL_CHAINS ? '' : value })}
            options={chainOptions}
          />
          <Select
            size="sm"
            label="Status"
            className="w-40"
            value={filters.status}
            onValueChange={value => setFilters({ status: value as StatusFilter })}
            options={STATUS_FILTERS}
          />
          <SegmentedControl
            size="sm"
            label="Sessions"
            value={filters.session ? 'session' : 'all'}
            onValueChange={value => setFilters({ session: value === 'session' })}
            options={[
              { value: 'all', label: 'All sessions' },
              { value: 'session', label: 'From this session' }
            ]}
          />
          {filtered && (
            <Button
              size="sm"
              variant="subtle"
              icon={<FilterX />}
              onClick={() => setFilters({ chain: '', status: 'all', session: false })}
            >
              Clear filters
            </Button>
          )}
          <span className="ml-auto text-2xs text-fg-3">
            {historyStatus === 'error'
              ? `Earlier sessions could not be loaded: ${historyError ?? 'no answer'}`
              : historyStatus === 'ready'
                ? `${earlier} run${earlier === 1 ? '' : 's'} of earlier sessions`
                : ''}
          </span>
        </div>
        {loading ? (
          <div className="flex flex-col gap-2 px-4 pb-4">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : historyStatus === 'error' && status === 'error' && !all.length ? (
          <EmptyState
            tone="error"
            icon={<History />}
            title="Runs could not be loaded"
            description={historyError}
            actions={
              <Button
                onClick={() => {
                  void useRunStore.getState().load();
                  void useRunStore.getState().loadHistory();
                }}
              >
                Try again
              </Button>
            }
          />
        ) : all.length === 0 ? (
          <EmptyState
            icon={<History />}
            title="No runs yet"
            description="Runs started from the Studio appear here, with those of earlier sessions. A run executes what is saved on disk."
            actions={<Button onClick={() => navigate(paths.chains())}>Choose a chain</Button>}
          />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<FilterX />}
            title="No run matches these filters"
            description={`${all.length} run${all.length === 1 ? '' : 's'} in the history.`}
            actions={
              <Button onClick={() => setFilters({ chain: '', status: 'all', session: false })}>Clear filters</Button>
            }
          />
        ) : (
          <>
            <Table aria-label="Runs">
              <THead>
                <tr>
                  <Th>Chain</Th>
                  <Th>Status</Th>
                  <Th>Started</Th>
                  <Th>Duration</Th>
                  <Th>Mode</Th>
                  <Th>Processes</Th>
                </tr>
              </THead>
              {groups.slice(0, days).map(group => (
                <TBody key={group.key}>
                  <tr>
                    <th
                      scope="rowgroup"
                      colSpan={6}
                      className="h-8 border-b border-line bg-tile/40 px-4 text-left text-2xs font-medium text-fg-3"
                    >
                      <span className="flex items-center gap-2">
                        <Clock3 className="size-3 text-fg-4" />
                        <span className="text-fg-2">{dayLabel(group.key)}</span>
                        <span>
                          {group.items.length} run{group.items.length === 1 ? '' : 's'}
                        </span>
                      </span>
                    </th>
                  </tr>
                  {group.items.map(item => (
                    <RunRow key={item.run.id} item={item} now={now} />
                  ))}
                </TBody>
              ))}
            </Table>
            {groups.length > days && (
              <div className="flex justify-center border-t border-line px-4 py-2.5">
                <Button size="sm" variant="subtle" onClick={() => setDays(days + DAYS_STEP)}>
                  Show older days ({groups.length - days} more)
                </Button>
              </div>
            )}
          </>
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
  const item = useAnyRun(id);
  const status = useRunStore(s => s.status);
  const fetch = useRunStore(s => s.logFetch[id]);
  useOpenRun(status === 'ready' || item ? id : undefined);

  if (!item) {
    const missing = fetch === 'missing' || (status === 'ready' && fetch !== 'loading' && fetch !== undefined);
    return (
      <Page>
        <PageHeader title="Run" description={<span className="font-mono">{id}</span>} />
        <Card>
          {missing || fetch === 'error' ? (
            <EmptyState
              icon={<History />}
              title={fetch === 'error' ? 'This run could not be loaded' : 'This run is not in the history'}
              description={
                fetch === 'error'
                  ? 'The Studio server did not answer. Try again in a moment.'
                  : 'The Studio server does not know this run: it is not one of this session nor of the history it keeps, or the link is from another project.'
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
  return <RunDetail run={item.run} session={item.session} />;
}

/** Nodes of the run (processes, for_each and row processes) that the chain's graph no longer has. */
function useMissingFromGraph(run: RunSnapshot): string[] {
  const editor = useChainEditor(run.chain);
  const graph = editor?.graph ?? null;
  return useMemo(() => {
    if (!graph) return [];
    const keys = new Set(graph.nodes.map(node => node.key));
    const overlay = buildOverlay(run, graph);
    const ids = [...Object.keys(overlay.nodes), ...Object.keys(overlay.containers)];
    return [...new Set(ids)].filter(key => !keys.has(key)).map(key => key.replace('/', ' › '));
  }, [run, graph]);
}

function EarlierSessionNote({ run }: { run: RunSnapshot }) {
  return (
    <div
      role="note"
      className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2"
    >
      <History className="mt-px size-3.5 shrink-0 text-fg-3" />
      <span>
        <strong className="font-medium text-fg">From an earlier session.</strong> The Studio was started again since
        this run{run.endedAt ? '' : ' and it had not recorded its end'}: what is shown is what was recorded then.
      </span>
    </div>
  );
}

function ChangedChainNote() {
  return (
    <div
      role="note"
      className="flex items-start gap-2 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2 text-xs text-fg-2"
    >
      <GitCompareArrows className="mt-px size-3.5 shrink-0 text-warning" />
      <span>
        The chain has changed since: processes that no longer exist are listed below the graph. The graph is the chain
        as it is now.
      </span>
    </div>
  );
}

function RunDetail({ run, session }: { run: RunSnapshot; session: boolean }) {
  const editor = useChainEditor(run.chain);
  const { lines, emptyText } = useRunLog(run);
  const missing = useMissingFromGraph(run);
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
      {!session && <EarlierSessionNote run={run} />}
      <Card className="flex flex-col gap-2.5 px-4 py-3">
        <RunHeader run={run} size="md" />
        <DependentsList run={run} className="border-t border-line pt-2.5" />
      </Card>
      {run.observation === 'logs' && <LogsOnlyBanner />}
      {missing.length > 0 && <ChangedChainNote />}
      <Card className="h-[420px] overflow-hidden">
        <RunGraph run={run} />
      </Card>
      {missing.length > 0 && (
        <Card>
          <CardHeader
            title="No longer in the chain"
            description="The run reported these, but the chain as it is now does not have them: they are not on the graph."
            actions={<Badge tone="warning">{missing.length}</Badge>}
          />
          <ul className="flex flex-wrap gap-1.5 px-4 pb-3.5" aria-label="Processes no longer in the chain">
            {missing.map(id => (
              <li
                key={id}
                className="rounded-[5px] border border-line bg-tile px-1.5 py-0.5 font-mono text-[11px] text-fg-2"
              >
                {id}
              </li>
            ))}
          </ul>
        </Card>
      )}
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
