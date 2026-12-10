import { useCallback, useMemo, useRef } from 'react';
import { CalendarClock, Play, Redo2, RotateCcw, Save, TriangleAlert, Undo2, Workflow } from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  KeyValue,
  Kbd,
  Skeleton,
  StatTile,
  StatusDot,
  Tooltip,
  cn
} from '../../ui/index.ts';
import type { CodeEditorHandle } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { useExplain } from '../../client/queries.ts';
import { useDocuments, useFileText, useIsDirty } from '../../store/documents.ts';
import { diagnosticChain, useChain, useChains, useDiagnostics } from '../../store/project.ts';
import { locateDiagnostic, locateProcess } from '../../lib/locate.ts';
import { dateTime, relative } from '../../lib/format.ts';
import type { ProcessInfo } from '../../lib/chains.ts';
import { FileEditor } from '../editor/FileEditor.tsx';
import { ConflictBanner } from '../../app/ConflictBanner.tsx';
import { DiagnosticList } from '../problems/DiagnosticList.tsx';
import { OccurrenceTable } from '../schedules/Occurrences.tsx';
import { ChainBottomPanel, ChainPageLayout } from './ChainPageLayout.tsx';
import { StartsCell } from './ChainsTable.tsx';
import { useChainRows } from './model.ts';

function Outline({
  chainId,
  processes,
  onSelect,
  focus
}: {
  chainId: string;
  processes: ProcessInfo[];
  onSelect: (p: ProcessInfo) => void;
  focus?: string;
}) {
  const diagnostics = useDiagnostics();
  const chains = useChains();
  const flagged = useMemo(() => {
    const map = new Map<string, 'error' | 'warning'>();
    for (const d of diagnostics) {
      if (!d.process || diagnosticChain(d, chains) !== chainId) continue;
      const id = d.process.split(/\s*›\s*/).pop() as string;
      if (d.level === 'error' || (d.level === 'warning' && map.get(id) !== 'error'))
        map.set(id, d.level === 'error' ? 'error' : 'warning');
    }
    return map;
  }, [diagnostics, chains, chainId]);
  return (
    <nav aria-label="Processes" className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <h2 className="text-xs font-semibold text-fg">Processes</h2>
        <span className="tabular text-2xs text-fg-3">{processes.length}</span>
      </div>
      <ul className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-1.5 pb-2">
        {processes.map(p => {
          const flag = flagged.get(p.id);
          return (
            <li key={`${p.parent ?? ''}/${p.id}`}>
              <button
                type="button"
                onClick={() => onSelect(p)}
                className={cn(
                  'flex h-8 w-full items-center gap-2 rounded-control px-2 text-left text-xs transition-colors hover:bg-tile',
                  focus === p.id ? 'bg-tile text-fg' : 'text-fg-2',
                  p.parent && 'pl-6'
                )}
              >
                {p.forEach ? (
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px] border border-cyan" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-[3px] bg-tile-hover ring-1 ring-line-strong"
                  />
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{p.id}</span>
                {flag && <StatusDot status={flag} />}
                {p.executor && !flag && <span className="truncate text-[10.5px] text-fg-4">{p.executor}</span>}
              </button>
            </li>
          );
        })}
        {processes.length === 0 && <li className="px-2 py-2 text-2xs text-fg-3">No processes.</li>}
      </ul>
    </nav>
  );
}

export function ChainPage({ id, focus }: { id: string; focus: { process?: string; path?: string } }) {
  const status = useDocuments(s => s.status);
  const chain = useChain(id);
  const fileId = chain?.fileId;
  const doc = useDocuments(s => (fileId ? s.docs[fileId] : undefined));
  const text = useFileText(fileId);
  const dirty = useIsDirty(fileId);
  const canUndo = useDocuments(s => s.past.length > 0);
  const canRedo = useDocuments(s => s.future.length > 0);
  const saving = useDocuments(s => s.saving);
  const { undo, redo, revert, save } = useDocuments.getState();
  const diagnostics = useDiagnostics();
  const chains = useChains();
  const { rows } = useChainRows(20);
  const row = rows.find(r => r.chain.id === id);
  const scheduled = Boolean(chain?.triggers.some(t => t.kind === 'schedule'));
  const explain = useExplain(scheduled ? id : undefined, 20);
  const editor = useRef<CodeEditorHandle>(null);

  const chainDiagnostics = useMemo(
    () => diagnostics.filter(d => diagnosticChain(d, chains) === id),
    [diagnostics, chains, id]
  );

  const focusRange = useCallback(
    (t: string) => {
      if (!focus.process && !focus.path) return null;
      return locateDiagnostic(t, { chain: id, process: focus.process, path: focus.path }, 'chain');
    },
    [focus.process, focus.path, id]
  );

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
        title={`There is no chain ${id}`}
        description="It is not in the plan, or its file was removed."
        actions={<Button onClick={() => navigate(paths.chains())}>All chains</Button>}
      />
    );
  }

  const occurrences =
    explain.data?.triggers.flatMap(t => t.occurrences ?? []).sort((a, b) => a.at.localeCompare(b.at)) ?? [];
  const tz = chain.triggers.find(t => t.kind === 'schedule')?.tz;
  const inspected = row?.inspected;

  const header = (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-xl font-semibold tracking-[-0.01em] text-fg">{chain.id}</h1>
            {dirty && <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>unsaved</Badge>}
            {chain.disabled && <Badge tone="warning">disabled</Badge>}
            {chain.parseError && <Badge tone="error">invalid JSON</Badge>}
            {!doc.writable && <Badge tone="outline">read only</Badge>}
          </div>
          <p className="mt-1 truncate text-[12.5px] text-fg-3">
            {chain.name ?? 'No name'} · <span className="font-mono text-[11.5px]">{fileId}</span>
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label="Starts"
          value={row ? <StartsCell starts={row.starts} compact /> : '…'}
          className="col-span-2 md:col-span-1 xl:col-span-2"
        />
        <StatTile label="Queue" value={chain.queue ?? 'none'} />
        <StatTile
          label="Processes"
          value={`${row?.processCount ?? chain.processes.length}${row?.rowProcessCount ? ` + ${row.rowProcessCount} per row` : ''}`}
        />
        <StatTile
          label="Next occurrence"
          value={row?.next ? dateTime(row.next.at) : scheduled ? '…' : 'not scheduled'}
          hint={row?.next ? relative(row.next.at) : undefined}
        />
      </div>
    </div>
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <Tooltip content="Undo" keys="mod+z">
        <Button icon={<Undo2 />} disabled={!canUndo} onClick={() => undo()}>
          Undo
        </Button>
      </Tooltip>
      <Tooltip content="Redo" keys="mod+shift+z">
        <Button icon={<Redo2 />} disabled={!canRedo} onClick={() => redo()}>
          Redo
        </Button>
      </Tooltip>
      <Button icon={<RotateCcw />} disabled={!dirty} onClick={() => revert(fileId)}>
        Revert file
      </Button>
      {scheduled && (
        <Button icon={<CalendarClock />} onClick={() => navigate(paths.schedules(chain.id))}>
          Schedule
        </Button>
      )}
      <div className="flex-1" />
      <Tooltip content="Runs arrive with the run view">
        <span tabIndex={0}>
          <Button icon={<Play />} disabled>
            Run chain
          </Button>
        </span>
      </Tooltip>
      <Button
        variant="primary"
        icon={<Save />}
        disabled={!dirty}
        loading={saving}
        onClick={() => void save()}
        trailing={<Kbd keys="mod+s" className="border-white/25 bg-white/10 text-white/80" />}
      >
        Save
      </Button>
    </div>
  );

  const selectProcess = (p: ProcessInfo) => {
    if (!text) return;
    const at = locateProcess(text, chain.id, p.id);
    if (at) editor.current?.select(at.from, at.to);
  };

  return (
    <ChainPageLayout
      header={header}
      toolbar={toolbar}
      banner={<ConflictBanner fileId={fileId} />}
      outline={
        <Outline chainId={chain.id} processes={chain.processes} onSelect={selectProcess} focus={focus.process} />
      }
      canvas={
        <>
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
            <h2 className="text-xs font-semibold text-fg">JSON</h2>
            <span className="font-mono text-2xs text-fg-3">{fileId}</span>
            <div className="flex-1" />
            <span className="text-2xs text-fg-3">The graph of the chain takes this place.</span>
          </div>
          <div className="min-h-0 flex-1">
            <FileEditor
              fileId={fileId}
              label={`JSON of ${chain.id}`}
              focus={focusRange}
              handle={editor}
              conflictBanner={false}
            />
          </div>
        </>
      }
      inspector={
        <div className="flex flex-col gap-4 p-4">
          <div>
            <h2 className="text-xs font-semibold text-fg">Chain</h2>
            <p className="mt-0.5 text-2xs text-fg-3">Effective values, as runnerty inspect reads them from disk.</p>
          </div>
          {focus.process && (
            <div className="rounded-control border border-accent-line bg-accent-soft px-3 py-2 text-xs text-fg">
              Focus: <span className="font-mono">{focus.process}</span>
              {focus.path && <span className="font-mono text-fg-2"> · {focus.path}</span>}
            </div>
          )}
          {inspected ? (
            <KeyValue
              labelWidth="w-24"
              items={[
                {
                  key: 'starts',
                  label: 'Starts',
                  value: inspected.starts.length ? inspected.starts.join('\n') : 'on demand',
                  mono: true
                },
                { key: 'queue', label: 'Queue', value: inspected.queue ?? '—', mono: true },
                { key: 'priority', label: 'Priority', value: inspected.priority ?? '—' },
                { key: 'retries', label: 'Retries', value: inspected.retries ?? '—' },
                {
                  key: 'notifications',
                  label: 'Notifications',
                  value: inspected.notifications.length ? (
                    <span className="flex flex-wrap gap-1">
                      {inspected.notifications.map(n => (
                        <Badge key={n} mono tone={inspected.inherited.includes(n) ? 'outline' : 'neutral'}>
                          {n}
                          {inspected.inherited.includes(n) ? ' *' : ''}
                        </Badge>
                      ))}
                    </span>
                  ) : (
                    '—'
                  )
                },
                {
                  key: 'deadlines',
                  label: 'Deadlines',
                  value: inspected.deadlines.length ? inspected.deadlines.join('\n') : '—'
                },
                {
                  key: 'for_each',
                  label: 'for_each',
                  value: row?.subChains.length ? row.subChains.map(c => c.id.split('__')[1]).join(', ') : '—',
                  mono: true
                }
              ]}
            />
          ) : row ? (
            <p className="text-xs text-fg-3">
              inspect has no data for this chain{chain.parseError ? ': its file is not valid JSON.' : '.'}
            </p>
          ) : (
            <Skeleton className="h-40" />
          )}
          {inspected?.inherited.length ? (
            <p className="text-2xs text-fg-3">* inherited from the defaults of config.json</p>
          ) : null}
        </div>
      }
      bottomPanel={
        <ChainBottomPanel
          problemCount={chainDiagnostics.length}
          problems={
            chainDiagnostics.length ? (
              <DiagnosticList
                diagnostics={chainDiagnostics}
                onSelect={d => {
                  if (!text) return;
                  const at = locateDiagnostic(text, d, 'chain');
                  if (at) editor.current?.select(at.from, at.to);
                }}
              />
            ) : (
              <EmptyState
                compact
                icon={<TriangleAlert />}
                title="No problems"
                description="runnerty validate has nothing to say about this chain."
              />
            )
          }
          run={
            <EmptyState
              compact
              icon={<Play />}
              title="Not run in this session"
              description="Runs and their log appear here."
            />
          }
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
                title="Not scheduled"
                description={row?.starts.length ? row.starts.map(s => s.text).join(' · ') : 'It runs on demand.'}
              />
            )
          }
        />
      }
    />
  );
}
