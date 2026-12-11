/**
 * `/scheduler`: the durable scheduler's registry as `runnerty scheduler … --json` reads it. Status (the engine,
 * schedules and how far each was examined, firings by state, what is unfinished or waits for a queue), Firings
 * (filters, live refresh on the `scheduler` event, interrupted and missed ones first with Recover… / Backfill…)
 * and Deadlines (met, missed, not expected).
 */
import { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarClock, CircleAlert, Hourglass, Radio, RefreshCw, Rewind, RotateCcw } from 'lucide-react';
import type { Firing } from '../../../shared/api.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  KpiCard,
  Select,
  Skeleton,
  StatusDot,
  TBody,
  THead,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Td,
  Th,
  Tr,
  cn
} from '../../ui/index.ts';
import type { BarPart, SeriesTone } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { dateTime, relative, zoneName } from '../../lib/format.ts';
import { useChains } from '../../store/project.ts';
import { useDeadlineChecks, useFirings, useSchedulerEvents, useSchedulerStatus } from './api.ts';
import { BackfillDialog } from './BackfillDialog.tsx';
import type { BackfillStart } from './BackfillDialog.tsx';
import { RecoverDialog } from './RecoverDialog.tsx';
import { FiringState, RegistryUnavailable } from './parts.tsx';
import {
  checkKind,
  deadlineName,
  isInterrupted,
  isMissed,
  originKind,
  originText,
  readCheck,
  seconds
} from './model.ts';
import type { Check } from './model.ts';

const TABS = ['status', 'firings', 'deadlines'] as const;
type Tab = (typeof TABS)[number];
const STATES = ['pending', 'claimed', 'running', 'end', 'error', 'skipped', 'interrupted'];
const ORIGINS = ['live', 'recovered', 'backfill', 'event'];
const ENGINE_STALE_MS = 15_000;

/** `Thu 10 Dec, 06:00:05` (with seconds) in a zone. */
export function stamp(iso: string | null | undefined, tz?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const s = String(d.getUTCSeconds()).padStart(2, '0');
  return `${dateTime(d, tz)}:${s}`;
}

/** `12 s ago`, `4 min ago`, `2 h 17 min ago` (`relative` says "less than a minute" for seconds). */
export function ago(iso: string | undefined, suffix = true): string {
  if (!iso) return '—';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const text =
    ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} s` : relative(iso).replace(/ ago$/, '').replace(/^in /, '');
  return suffix ? `${text} ago` : text;
}

interface Engine {
  pid?: number;
  host?: string;
  started_at?: string;
  heartbeat_at?: string;
}

export function engineState(status: Record<string, unknown> | undefined): {
  state: 'running' | 'stopped' | 'not responding';
  engine?: Engine;
} {
  const engine = status?.engine as Engine | undefined;
  if (!engine) return { state: 'stopped' };
  const alive = engine.heartbeat_at ? Date.now() - Date.parse(engine.heartbeat_at) <= ENGINE_STALE_MS : false;
  return { state: alive ? 'running' : 'not responding', engine };
}

function FiringTime({ iso, tz }: { iso: string | null | undefined; tz?: string | null }) {
  if (!iso) return <span className="text-fg-3">—</span>;
  return (
    <span className="tabular whitespace-nowrap" title={`${iso} · ${relative(iso)}`}>
      {stamp(iso, tz ?? undefined)} <span className="text-2xs text-fg-3">{zoneName(iso, tz ?? undefined)}</span>
    </span>
  );
}

// ───────────────────────────── Status ─────────────────────────────

const STATE_TONES: Record<string, SeriesTone> = {
  end: 'end',
  error: 'error',
  interrupted: 'warning',
  skipped: 'muted',
  running: 'accent',
  claimed: 'cyan',
  pending: 'white'
};

function StatusTab({ onRecover }: { onRecover: (f: Firing) => void }) {
  const status = useSchedulerStatus();
  const firings = useFirings({ limit: 1000 });
  const deadlines = useDeadlineChecks({ missed: true });
  const s = status.data?.status;
  if (!s) return <Skeleton className="h-64" />;
  const { state, engine } = engineState(s);
  const counts = (s.firings ?? {}) as Record<string, number>;
  const total = Object.values(counts).reduce((n, v) => n + v, 0);
  const parts: BarPart[] = Object.keys(STATE_TONES).map(k => ({
    value: counts[k] ?? 0,
    tone: STATE_TONES[k],
    label: k
  }));
  const schedules = (s.schedules ?? []) as {
    schedule_key: string;
    chain_id: string;
    expression: string;
    tz: string | null;
    cursor_at: string;
  }[];
  const unfinished = (s.unfinished ?? []) as Firing[];
  const waiting = (s.waiting ?? []) as {
    kind?: string;
    firing_id?: number;
    chain_id: string;
    process_id?: string;
    queue?: string;
    since?: string;
  }[];
  const oldest = s.oldest_pending as Firing | undefined;
  const missed = (firings.data?.items ?? []).filter(isMissed).length;
  const missedDeadlines = deadlines.data?.items.length ?? 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          title="Engine"
          marker={state === 'running' ? 'end' : state === 'stopped' ? 'white' : 'error'}
          badge={
            <Badge tone={state === 'running' ? 'success' : state === 'stopped' ? 'neutral' : 'error'}>
              <StatusDot
                status={state === 'running' ? 'end' : state === 'stopped' ? 'neutral' : 'error'}
                size="xs"
                label={null}
              />
              {state}
            </Badge>
          }
          label={state === 'stopped' ? 'No engine owns the registry' : `pid ${engine?.pid} on ${engine?.host}`}
          value={state === 'running' ? 'Running' : state === 'stopped' ? 'Stopped' : 'Not responding'}
          tiles={[
            { label: 'Running for', value: ago(engine?.started_at, false) },
            { label: 'Last heartbeat', value: ago(engine?.heartbeat_at) },
            { label: 'Schedules', value: schedules.length }
          ]}
          footer={
            state === 'stopped'
              ? 'Nothing is lost: when it starts it catches up with what it missed, by policy.'
              : state === 'not responding'
                ? 'Its heartbeat is older than 15 s: another engine can take the registry over.'
                : 'It examines the registry at least every 30 s.'
          }
        />
        <KpiCard
          title="Firings"
          marker="accent"
          badge={<Badge>in the registry</Badge>}
          label="Occurrences and requested executions kept (retention)"
          value={total}
          bar={{ label: 'By state', value: `${counts.end ?? 0} ended`, parts, total }}
          tiles={[
            { label: 'Error', value: counts.error ?? 0, tone: 'error' },
            { label: 'Interrupted', value: counts.interrupted ?? 0, tone: 'warning' },
            { label: 'Skipped', value: counts.skipped ?? 0, tone: 'muted' }
          ]}
        />
        <KpiCard
          title="Needs attention"
          marker={(counts.interrupted ?? 0) + missed + missedDeadlines ? 'warning' : 'end'}
          label="Interrupted, missed and late"
          value={(counts.interrupted ?? 0) + missed + missedDeadlines}
          bar={{
            label: 'Interrupted · missed · deadlines',
            value: `${counts.interrupted ?? 0} · ${missed} · ${missedDeadlines}`,
            parts: [
              { value: counts.interrupted ?? 0, tone: 'warning', label: 'Interrupted' },
              { value: missed, tone: 'white', label: 'Missed' },
              { value: missedDeadlines, tone: 'error', label: 'Missed deadlines' }
            ]
          }}
          tiles={[
            { label: 'Running', value: counts.running ?? 0, tone: 'accent' },
            { label: 'Claimed', value: counts.claimed ?? 0, tone: 'cyan' },
            { label: 'Pending', value: counts.pending ?? 0, tone: 'white' }
          ]}
          footer={
            oldest ? (
              <span>
                Oldest pending:{' '}
                <a className="text-fg-2 hover:underline" href={paths.firing(oldest.id)}>
                  #{oldest.id}
                </a>{' '}
                {oldest.chain_id}, scheduled {relative(oldest.scheduled_at)}
              </span>
            ) : (
              'Nothing pending.'
            )
          }
        />
      </div>

      <Card>
        <CardHeader
          title="Schedules"
          description="Each schedule the engine plans, and the date it has examined so far."
        />
        {schedules.length ? (
          <Table>
            <THead>
              <tr>
                <Th>Schedule</Th>
                <Th>Expression</Th>
                <Th>Zone</Th>
                <Th>Examined until</Th>
              </tr>
            </THead>
            <TBody>
              {schedules.map(row => (
                <Tr key={row.schedule_key}>
                  <Td mono className="text-fg">
                    {row.schedule_key}
                  </Td>
                  <Td mono>{row.expression}</Td>
                  <Td>{row.tz ?? 'local'}</Td>
                  <Td>
                    <FiringTime iso={row.cursor_at} tz={row.tz} />
                    <span className="ml-2 text-2xs text-fg-3">{ago(row.cursor_at)}</span>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        ) : (
          <EmptyState
            compact
            icon={<CalendarClock />}
            title="No schedule examined"
            description="The engine has not planned any schedule yet."
          />
        )}
      </Card>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Unfinished"
            description="Claimed, running or interrupted firings."
            actions={<Badge>{unfinished.length}</Badge>}
          />
          {unfinished.length ? (
            <Table>
              <THead>
                <tr>
                  <Th>ID</Th>
                  <Th>Chain</Th>
                  <Th>Scheduled at</Th>
                  <Th>State</Th>
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {unfinished.map(f => (
                  <Tr key={f.id} interactive onClick={() => navigate(paths.firing(f.id))}>
                    <Td className="tabular">
                      <a
                        href={paths.firing(f.id)}
                        className="text-fg hover:underline"
                        onClick={e => e.stopPropagation()}
                      >
                        #{f.id}
                      </a>
                    </Td>
                    <Td mono>{f.chain_id}</Td>
                    <Td>
                      <FiringTime iso={f.scheduled_at} tz={f.tz} />
                    </Td>
                    <Td>
                      <FiringState state={f.state} reason={f.reason} />
                    </Td>
                    <Td align="right" className="w-px whitespace-nowrap">
                      {isInterrupted(f) && (
                        <Button
                          size="sm"
                          icon={<RotateCcw />}
                          onClick={e => {
                            e.stopPropagation();
                            onRecover(f);
                          }}
                        >
                          Recover…
                        </Button>
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          ) : (
            <EmptyState
              compact
              icon={<Radio />}
              title="Nothing unfinished"
              description="No firing is claimed, running or interrupted."
            />
          )}
        </Card>
        <Card>
          <CardHeader
            title="Waiting for a queue"
            description="Chains that have not started and processes without a slot, from the one that waits longest."
            actions={<Badge>{state === 'running' ? waiting.length : '—'}</Badge>}
          />
          {state !== 'running' ? (
            <EmptyState
              compact
              icon={<Hourglass />}
              title="Only while an engine runs"
              description="Nothing waits for a queue while the engine is stopped."
            />
          ) : waiting.length ? (
            <Table>
              <THead>
                <tr>
                  <Th>Firing</Th>
                  <Th>Chain</Th>
                  <Th>Process</Th>
                  <Th>Queue</Th>
                  <Th>Since</Th>
                </tr>
              </THead>
              <TBody>
                {waiting.map((w, i) => (
                  <Tr key={`${w.firing_id}${w.process_id}${i}`}>
                    <Td className="tabular">
                      {w.firing_id ? (
                        <a href={paths.firing(w.firing_id)} className="text-fg hover:underline">
                          #{w.firing_id}
                        </a>
                      ) : (
                        ''
                      )}
                    </Td>
                    <Td mono>{w.chain_id}</Td>
                    <Td mono>{w.process_id || <span className="font-sans text-fg-3">(the chain)</span>}</Td>
                    <Td mono>{w.queue}</Td>
                    <Td className="tabular whitespace-nowrap">{w.since ? ago(w.since, false) : ''}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          ) : (
            <EmptyState compact icon={<Hourglass />} title="Nothing waits" description="Every queue has room." />
          )}
        </Card>
      </div>
      {status.data?.registry && (
        <p className="text-2xs text-fg-3">
          Registry <span className="font-mono text-fg-2">{status.data.registry}</span> · read with runnerty scheduler
          status --json
        </p>
      )}
    </div>
  );
}

// ───────────────────────────── Firings ─────────────────────────────

interface MissedGroup {
  chain: string;
  firings: Firing[];
  reasons: Record<string, number>;
  first: Firing;
  last: Firing;
}

/** Missed firings by chain: after a stop they come by the hundred, one line per chain says it. */
function groupMissed(firings: Firing[]): MissedGroup[] {
  const by = new Map<string, Firing[]>();
  for (const f of firings.filter(isMissed)) by.set(f.chain_id, [...(by.get(f.chain_id) ?? []), f]);
  return [...by.entries()].map(([chain, list]) => {
    const sorted = [...list].sort((x, y) => x.scheduled_at.localeCompare(y.scheduled_at));
    const reasons: Record<string, number> = {};
    for (const f of sorted) reasons[f.reason ?? ''] = (reasons[f.reason ?? ''] ?? 0) + 1;
    return { chain, firings: sorted, reasons, first: sorted[0], last: sorted[sorted.length - 1] };
  });
}

function Attention({
  firings,
  onRecover,
  onBackfill
}: {
  firings: Firing[];
  onRecover: (f: Firing) => void;
  onBackfill: (start: BackfillStart) => void;
}) {
  const interrupted = firings.filter(isInterrupted);
  const missed = groupMissed(firings);
  if (!interrupted.length && !missed.length) return null;
  const total = interrupted.length + missed.reduce((n, g) => n + g.firings.length, 0);
  return (
    <Card className="border-warning/25">
      <CardHeader
        icon={<CircleAlert className="text-warning" />}
        title="Needs a decision"
        description="Interrupted firings have an unknown result: recover them. Missed ones never ran: run them again with a backfill (--retry). Nothing is recovered or run again on its own."
        actions={<Badge tone="warning">{total}</Badge>}
      />
      <ul className="flex flex-col divide-y divide-line border-t border-line">
        {interrupted.map(f => (
          <li key={f.id} className="flex items-center gap-3 px-4 py-2">
            <a href={paths.firing(f.id)} className="tabular w-12 shrink-0 text-xs text-fg hover:underline">
              #{f.id}
            </a>
            <span className="w-48 shrink-0 truncate font-mono text-[11.5px] text-fg">{f.chain_id}</span>
            <span className="w-64 shrink-0 text-xs text-fg-2">
              <FiringTime iso={f.scheduled_at} tz={f.tz} />
            </span>
            <span className="min-w-0 flex-1">
              <FiringState state={f.state} reason={f.reason} />
            </span>
            <Button size="sm" icon={<RotateCcw />} onClick={() => onRecover(f)}>
              Recover…
            </Button>
          </li>
        ))}
        {missed.map(g => (
          <li key={g.chain} className="flex items-center gap-3 px-4 py-2">
            <span className="tabular w-12 shrink-0 text-xs text-fg">{g.firings.length}</span>
            <span className="w-48 shrink-0 truncate font-mono text-[11.5px] text-fg">{g.chain}</span>
            <span className="w-64 shrink-0 text-xs text-fg-2">
              {g.firings.length === 1 ? (
                <FiringTime iso={g.first.scheduled_at} tz={g.first.tz} />
              ) : (
                <span className="tabular">
                  {stamp(g.first.scheduled_at, g.first.tz ?? undefined)} –{' '}
                  {stamp(g.last.scheduled_at, g.last.tz ?? undefined).replace(/^.*, /, '')}{' '}
                  <span className="text-2xs text-fg-3">{zoneName(g.last.scheduled_at, g.last.tz ?? undefined)}</span>
                </span>
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {Object.entries(g.reasons).map(([reason, n]) => (
                <span key={reason} className="flex items-center gap-1">
                  <FiringState state="skipped" reason={reason} />
                  {n > 1 && <span className="tabular text-2xs text-fg-3">×{n}</span>}
                </span>
              ))}
            </span>
            <Button
              size="sm"
              variant="subtle"
              onClick={() =>
                g.firings.length === 1
                  ? navigate(paths.firing(g.first.id))
                  : navigate(paths.scheduler({ tab: 'firings', chain: g.chain, state: 'skipped' }), { replace: true })
              }
            >
              {g.firings.length === 1 ? 'Open' : 'Show'}
            </Button>
            <Button
              size="sm"
              icon={<Rewind />}
              onClick={() =>
                onBackfill({ chain: g.chain, from: g.first.scheduled_at, to: g.last.scheduled_at, retry: true })
              }
            >
              Run again…
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function FiringsTab({
  chain,
  state,
  origin,
  onRecover,
  onBackfill
}: {
  chain?: string;
  state?: string;
  origin?: string;
  onRecover: (f: Firing) => void;
  onBackfill: (start: BackfillStart) => void;
}) {
  const chains = useChains();
  const [limit, setLimit] = useState(200);
  const firings = useFirings({ chain, state, limit });
  const attention = useFirings({ limit: 1000 });
  const items = (firings.data?.items ?? []).filter(f => !origin || originKind(f) === origin);
  const setFilter = (next: { chain?: string; state?: string; origin?: string }) =>
    navigate(paths.scheduler({ tab: 'firings', chain, state, origin, ...next }), { replace: true });
  const all = (v: string) => (v === '*' ? undefined : v);

  return (
    <div className="flex flex-col gap-3">
      <Attention firings={attention.data?.items ?? []} onRecover={onRecover} onBackfill={onBackfill} />
      <Card>
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3.5 pb-3">
          <h2 className="mr-2 text-[13px] font-semibold text-fg">Firings</h2>
          <Select
            size="sm"
            label="Chain"
            className="w-48"
            value={chain ?? '*'}
            onValueChange={v => setFilter({ chain: all(v) })}
            options={[{ value: '*', label: 'All chains' }, ...chains.map(c => ({ value: c.id, label: c.id }))]}
          />
          <Select
            size="sm"
            label="State"
            className="w-36"
            value={state ?? '*'}
            onValueChange={v => setFilter({ state: all(v) })}
            options={[{ value: '*', label: 'All states' }, ...STATES.map(s => ({ value: s, label: s }))]}
          />
          <Select
            size="sm"
            label="Origin"
            className="w-36"
            value={origin ?? '*'}
            onValueChange={v => setFilter({ origin: all(v) })}
            options={[{ value: '*', label: 'All origins' }, ...ORIGINS.map(s => ({ value: s, label: s }))]}
          />
          <span className="ml-auto flex items-center gap-1.5 text-2xs text-fg-3">
            <StatusDot status={firings.isFetching ? 'running' : 'end'} size="xs" label={null} />
            Live: refreshed when the registry changes
          </span>
        </div>
        {firings.isLoading ? (
          <div className="flex flex-col gap-2 px-4 pb-4">
            {[0, 1, 2, 3].map(i => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        ) : firings.data?.error ? (
          <EmptyState
            compact
            tone="error"
            icon={<CircleAlert />}
            title="The firings could not be read"
            description={firings.data.error}
          />
        ) : firings.isError ? (
          <EmptyState
            compact
            tone="error"
            icon={<CircleAlert />}
            title="The firings could not be read"
            description={firings.error.message}
          />
        ) : !items.length ? (
          <EmptyState
            compact
            icon={<CalendarClock />}
            title="No firings"
            description="None matches these filters in the registry."
          />
        ) : (
          <Table aria-label="Firings">
            <THead>
              <tr>
                <Th>ID</Th>
                <Th>Chain</Th>
                <Th>Scheduled at</Th>
                <Th>Origin</Th>
                <Th>State</Th>
                <Th align="right">Attempt</Th>
                <Th>Started</Th>
                <Th>Finished</Th>
                <Th align="right">Duration</Th>
                <Th>Deadline</Th>
              </tr>
            </THead>
            <TBody>
              {items.map(f => (
                <Tr
                  key={f.id}
                  interactive
                  onClick={() => navigate(paths.firing(f.id))}
                  className={cn((isInterrupted(f) || isMissed(f)) && 'bg-warning-soft/40')}
                >
                  <Td className="tabular">
                    <a href={paths.firing(f.id)} className="text-fg hover:underline" onClick={e => e.stopPropagation()}>
                      #{f.id}
                    </a>
                  </Td>
                  <Td mono className="text-fg">
                    {f.chain_id}
                  </Td>
                  <Td>
                    <FiringTime iso={f.scheduled_at} tz={f.tz} />
                  </Td>
                  <Td className="whitespace-nowrap">{originText(f)}</Td>
                  <Td>
                    <FiringState state={f.state} reason={f.reason} />
                  </Td>
                  <Td align="right" className="tabular">
                    {f.attempt}
                  </Td>
                  <Td>
                    <FiringTime iso={f.started_at} />
                  </Td>
                  <Td>
                    <FiringTime iso={f.finished_at} />
                  </Td>
                  <Td align="right" className="tabular whitespace-nowrap">
                    {seconds(f.started_at, f.finished_at) || <span className="text-fg-3">—</span>}
                  </Td>
                  <Td>
                    {f.deadline_missed ? <Badge tone="error">missed</Badge> : <span className="text-fg-3">—</span>}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        {(firings.data?.items.length ?? 0) >= limit && limit < 1000 && (
          <div className="flex items-center gap-3 border-t border-line px-4 py-2.5 text-xs text-fg-3">
            <span className="flex-1">The newest {limit} firings. The registry gives at most 1,000 at a time.</span>
            <Button size="sm" onClick={() => setLimit(l => Math.min(1000, l + 200))}>
              Show more
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

// ───────────────────────────── Deadlines ─────────────────────────────

const CHECK_TONE = { met: 'success', missed: 'error', 'not expected': 'neutral', other: 'neutral' } as const;

function DeadlinesTab() {
  const deadlines = useDeadlineChecks({});
  const checks = useMemo(() => (deadlines.data?.items ?? []).map(readCheck), [deadlines.data]);
  const missed = checks.filter(c => c.missed);
  const by = (k: string) => checks.filter(c => checkKind(c) === k).length;
  if (deadlines.isLoading) return <Skeleton className="h-64" />;
  if (deadlines.data?.error)
    return (
      <EmptyState
        tone="error"
        icon={<CircleAlert />}
        title="The deadlines could not be read"
        description={deadlines.data.error}
      />
    );
  const row = (c: Check) => (
    <Tr key={c.id}>
      <Td>
        <FiringTime iso={c.dueAt} />
      </Td>
      <Td mono className="text-fg">
        {c.chain}
      </Td>
      <Td mono className="whitespace-nowrap">
        {deadlineName(c.key)}
      </Td>
      <Td>
        <Badge tone={CHECK_TONE[checkKind(c)]}>{c.missed ? `missed: ${c.state}` : c.state}</Badge>
      </Td>
      <Td className="tabular">
        {c.firing !== undefined ? (
          <a href={paths.firing(c.firing)} className="text-fg hover:underline">
            #{c.firing}
          </a>
        ) : (
          <span className="text-fg-3">—</span>
        )}
      </Td>
      <Td className="max-w-[420px] text-fg-3">{c.missed ? c.detail : ''}</Td>
    </Tr>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[320px_minmax(0,1fr)]">
        <KpiCard
          title="Deadline checks"
          marker={missed.length ? 'error' : 'end'}
          label="Checked so far (retention)"
          value={checks.length}
          bar={{
            label: 'Met · missed · not expected',
            value: `${by('met')} · ${missed.length} · ${by('not expected')}`,
            parts: [
              { value: by('met'), tone: 'end', label: 'Met' },
              { value: missed.length, tone: 'error', label: 'Missed' },
              { value: by('not expected'), tone: 'muted', label: 'Not expected' }
            ]
          }}
          tiles={[
            { label: 'Met', value: by('met'), tone: 'end' },
            { label: 'Missed', value: missed.length, tone: 'error' },
            { label: 'Not expected', value: by('not expected'), tone: 'muted' }
          ]}
          footer="Met: ended well in time. Not expected: a calendar excluded the date."
        />
        {missed.length > 0 ? (
          <Card className="border-error/25">
            <CardHeader
              title="Missed"
              description="Where each late execution was when the deadline came, and the firing it refers to."
              actions={<Badge tone="error">{missed.length}</Badge>}
            />
            <Table aria-label="Missed deadlines">
              <THead>
                <tr>
                  <Th>Due at</Th>
                  <Th>Chain</Th>
                  <Th>Deadline</Th>
                  <Th>Result</Th>
                  <Th>Firing</Th>
                  <Th>Where it was</Th>
                </tr>
              </THead>
              <TBody>{missed.map(row)}</TBody>
            </Table>
          </Card>
        ) : (
          <Card>
            <EmptyState
              compact
              icon={<Hourglass />}
              title="No deadline missed"
              description="Every check so far was met or not expected."
            />
          </Card>
        )}
      </div>
      <Card>
        <CardHeader
          title="Every check"
          description="Chain deadlines and the deadline of schedule triggers, newest first. Checked in the scheduler's pass, at most 30 s late."
          actions={<Badge>{checks.length}</Badge>}
        />
        {checks.length ? (
          <Table aria-label="Deadline checks">
            <THead>
              <tr>
                <Th>Due at</Th>
                <Th>Chain</Th>
                <Th>Deadline</Th>
                <Th>Result</Th>
                <Th>Firing</Th>
                <Th>Where it was</Th>
              </tr>
            </THead>
            <TBody>{checks.map(row)}</TBody>
          </Table>
        ) : (
          <EmptyState
            compact
            icon={<Hourglass />}
            title="No deadline examined"
            description="No chain deadline or trigger deadline has been due yet."
          />
        )}
      </Card>
    </div>
  );
}

// ───────────────────────────── Page ─────────────────────────────

export function SchedulerPage({
  tab: tabParam,
  chain,
  state,
  origin
}: {
  tab?: string;
  chain?: string;
  state?: string;
  origin?: string;
}) {
  useSchedulerEvents();
  const status = useSchedulerStatus();
  const tab: Tab = TABS.includes(tabParam as Tab) ? (tabParam as Tab) : 'status';
  const [recover, setRecover] = useState<Firing | null>(null);
  const [backfill, setBackfill] = useState<BackfillStart | null>(null);
  const firings = useFirings({ limit: 1000 });
  const deadlines = useDeadlineChecks({ missed: true });
  const data = status.data;
  const running = data?.status ? engineState(data.status).state === 'running' : undefined;
  const attention = (firings.data?.items ?? []).filter(f => isInterrupted(f) || isMissed(f)).length;

  return (
    <Page>
      <PageHeader
        title="Scheduler"
        description="The durable scheduler's registry: every occurrence and attempt, missed and interrupted runs, deadlines, recovery and backfill."
        toolbar={
          <Button
            icon={<RefreshCw />}
            onClick={() => void status.refetch()}
            loading={status.isFetching && !status.isLoading}
          >
            Read again
          </Button>
        }
        actions={
          <>
            <Button icon={<CalendarClock />} trailing={<ArrowUpRight />} onClick={() => navigate(paths.schedules())}>
              Schedules
            </Button>
            {data?.status && (
              <Button icon={<Rewind />} onClick={() => setBackfill({ chain })}>
                Backfill…
              </Button>
            )}
          </>
        }
      />
      {status.isLoading ? (
        <Skeleton className="h-72" />
      ) : status.isError ? (
        <Card>
          <EmptyState
            tone="error"
            icon={<CircleAlert />}
            title="The registry could not be read"
            description={status.error.message}
          />
        </Card>
      ) : data && (data.code || !data.status) ? (
        <RegistryUnavailable
          code={data.code ?? (data.durable ? (data.exists === false ? 'no-registry' : undefined) : 'not-durable')}
          error={data.error}
          registry={data.registry}
        />
      ) : (
        <Tabs
          value={tab}
          onValueChange={v => navigate(paths.scheduler({ tab: v === 'status' ? undefined : v }), { replace: true })}
        >
          <TabsList variant="line" className="mb-3">
            <TabsTrigger value="status">Status</TabsTrigger>
            <TabsTrigger value="firings" count={attention || undefined}>
              Firings
            </TabsTrigger>
            <TabsTrigger value="deadlines" count={deadlines.data?.items.length || undefined}>
              Deadlines
            </TabsTrigger>
          </TabsList>
          <TabsContent value="status">
            <StatusTab onRecover={setRecover} />
          </TabsContent>
          <TabsContent value="firings">
            <FiringsTab chain={chain} state={state} origin={origin} onRecover={setRecover} onBackfill={setBackfill} />
          </TabsContent>
          <TabsContent value="deadlines">
            <DeadlinesTab />
          </TabsContent>
        </Tabs>
      )}
      {recover && (
        <RecoverDialog
          firing={recover}
          engineRunning={running}
          onClose={() => setRecover(null)}
          onBackfill={() => {
            setBackfill({ chain: recover.chain_id, from: recover.scheduled_at, to: recover.scheduled_at, retry: true });
            setRecover(null);
          }}
        />
      )}
      {backfill && <BackfillDialog start={backfill} engineRunning={running} onClose={() => setBackfill(null)} />}
    </Page>
  );
}
