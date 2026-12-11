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
import { dateTime, number, relative, zoneName } from '../../lib/format.ts';
import { formatSpan, getT, serverError, useT } from '../../i18n/index.ts';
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
  originLabel,
  originText,
  readCheck,
  seconds,
  stateLabel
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

/** `12 s ago`, `4 min ago`, `2 h 17 min ago` / `hace 12 s` (`formatSpan` says "less than a minute" for seconds). */
export function ago(iso: string | undefined, suffix = true): string {
  if (!iso) return '—';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const text = ms < 60_000 ? `${number(Math.max(0, Math.round(ms / 1000)))} s` : formatSpan(ms);
  return suffix ? getT('scheduler')('time.ago', { time: text }) : text;
}

interface Engine {
  pid?: number;
  host?: string;
  started_at?: string;
  heartbeat_at?: string;
}

/** The engine's state as the badge (lowercase) and as the big value. */
const ENGINE_STATE = {
  running: 'engine.state.running',
  stopped: 'engine.state.stopped',
  'not responding': 'engine.state.notResponding'
} as const;
const ENGINE_VALUE = {
  running: 'engine.value.running',
  stopped: 'engine.value.stopped',
  'not responding': 'engine.value.notResponding'
} as const;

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
    // The zone may go under the time when the column is narrow (a table of several times at 1280 px).
    <span className="tabular" title={`${iso} · ${relative(iso)}`}>
      <span className="whitespace-nowrap">{stamp(iso, tz ?? undefined)}</span>{' '}
      <span className="whitespace-nowrap text-2xs text-fg-3">{zoneName(iso, tz ?? undefined)}</span>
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
  const t = useT('scheduler');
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
    label: stateLabel(k)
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
          title={t('engine.title')}
          marker={state === 'running' ? 'end' : state === 'stopped' ? 'white' : 'error'}
          badge={
            <Badge tone={state === 'running' ? 'success' : state === 'stopped' ? 'neutral' : 'error'}>
              <StatusDot
                status={state === 'running' ? 'end' : state === 'stopped' ? 'neutral' : 'error'}
                size="xs"
                label={null}
              />
              {t(ENGINE_STATE[state])}
            </Badge>
          }
          label={
            state === 'stopped'
              ? t('engine.noOwner')
              : t('engine.pidOn', { pid: String(engine?.pid ?? ''), host: engine?.host ?? '' })
          }
          value={t(ENGINE_VALUE[state])}
          tiles={[
            { label: t('engine.runningFor'), value: ago(engine?.started_at, false) },
            { label: t('engine.lastHeartbeat'), value: ago(engine?.heartbeat_at) },
            { label: t('engine.schedules'), value: number(schedules.length) }
          ]}
          footer={
            state === 'stopped'
              ? t('engine.footer.stopped')
              : state === 'not responding'
                ? t('engine.footer.notResponding')
                : t('engine.footer.running')
          }
        />
        <KpiCard
          title={t('kpi.firings.title')}
          marker="accent"
          badge={<Badge>{t('kpi.firings.badge')}</Badge>}
          label={t('kpi.firings.label')}
          value={number(total)}
          bar={{
            label: t('kpi.firings.byState'),
            value: t('kpi.firings.ended', { count: counts.end ?? 0 }),
            parts,
            total
          }}
          tiles={[
            { label: t('tile.error'), value: number(counts.error ?? 0), tone: 'error' },
            { label: t('tile.interrupted'), value: number(counts.interrupted ?? 0), tone: 'warning' },
            { label: t('tile.skipped'), value: number(counts.skipped ?? 0), tone: 'muted' }
          ]}
        />
        <KpiCard
          title={t('kpi.attention.title')}
          marker={(counts.interrupted ?? 0) + missed + missedDeadlines ? 'warning' : 'end'}
          label={t('kpi.attention.label')}
          value={number((counts.interrupted ?? 0) + missed + missedDeadlines)}
          bar={{
            label: t('kpi.attention.bar'),
            value: `${number(counts.interrupted ?? 0)} · ${number(missed)} · ${number(missedDeadlines)}`,
            parts: [
              { value: counts.interrupted ?? 0, tone: 'warning', label: t('tile.interrupted') },
              { value: missed, tone: 'white', label: t('tile.missed') },
              { value: missedDeadlines, tone: 'error', label: t('tile.missedDeadlines') }
            ]
          }}
          tiles={[
            { label: t('tile.running'), value: number(counts.running ?? 0), tone: 'accent' },
            { label: t('tile.claimed'), value: number(counts.claimed ?? 0), tone: 'cyan' },
            { label: t('tile.pending'), value: number(counts.pending ?? 0), tone: 'white' }
          ]}
          footer={
            oldest ? (
              <span>
                {t.rich('kpi.attention.oldest', {
                  id: String(oldest.id),
                  chain: oldest.chain_id,
                  when: relative(oldest.scheduled_at),
                  link: text => (
                    <a className="text-fg-2 hover:underline" href={paths.firing(oldest.id)}>
                      {text}
                    </a>
                  )
                })}
              </span>
            ) : (
              t('kpi.attention.nothingPending')
            )
          }
        />
      </div>

      <Card>
        <CardHeader title={t('schedules.title')} description={t('schedules.description')} />
        {schedules.length ? (
          <Table>
            <THead>
              <tr>
                <Th>{t('col.schedule')}</Th>
                <Th>{t('col.expression')}</Th>
                <Th>{t('col.zone')}</Th>
                <Th>{t('col.examinedUntil')}</Th>
              </tr>
            </THead>
            <TBody>
              {schedules.map(row => (
                <Tr key={row.schedule_key}>
                  <Td mono className="text-fg">
                    {row.schedule_key}
                  </Td>
                  <Td mono>{row.expression}</Td>
                  <Td>{row.tz ?? t('zone.local')}</Td>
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
            title={t('schedules.empty.title')}
            description={t('schedules.empty.description')}
          />
        )}
      </Card>

      {/* Side by side only where the table of unfinished firings fits its card (its Recover button included). */}
      <div className="grid grid-cols-1 gap-3 min-[1440px]:grid-cols-2">
        <Card>
          <CardHeader
            title={t('unfinished.title')}
            description={t('unfinished.description')}
            actions={<Badge>{number(unfinished.length)}</Badge>}
          />
          {unfinished.length ? (
            <Table>
              <THead>
                <tr>
                  <Th>{t('col.id')}</Th>
                  <Th>{t('col.chain')}</Th>
                  <Th>{t('col.scheduledAt')}</Th>
                  <Th>{t('col.state')}</Th>
                  <Th>
                    <span className="sr-only">{t('col.actions')}</span>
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
                    <Td mono className="[overflow-wrap:anywhere]">
                      {f.chain_id}
                    </Td>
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
                          {t('action.recover')}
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
              title={t('unfinished.empty.title')}
              description={t('unfinished.empty.description')}
            />
          )}
        </Card>
        <Card>
          <CardHeader
            title={t('waiting.title')}
            description={t('waiting.description')}
            actions={<Badge>{state === 'running' ? number(waiting.length) : '—'}</Badge>}
          />
          {state !== 'running' ? (
            <EmptyState
              compact
              icon={<Hourglass />}
              title={t('waiting.stopped.title')}
              description={t('waiting.stopped.description')}
            />
          ) : waiting.length ? (
            <Table>
              <THead>
                <tr>
                  <Th>{t('col.firing')}</Th>
                  <Th>{t('col.chain')}</Th>
                  <Th>{t('col.process')}</Th>
                  <Th>{t('col.queue')}</Th>
                  <Th>{t('col.since')}</Th>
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
                    <Td mono>{w.process_id || <span className="font-sans text-fg-3">{t('waiting.theChain')}</span>}</Td>
                    <Td mono>{w.queue}</Td>
                    <Td className="tabular whitespace-nowrap">{w.since ? ago(w.since, false) : ''}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          ) : (
            <EmptyState
              compact
              icon={<Hourglass />}
              title={t('waiting.empty.title')}
              description={t('waiting.empty.description')}
            />
          )}
        </Card>
      </div>
      {status.data?.registry && (
        <p className="text-2xs text-fg-3">
          {t.rich('registry.readWith', {
            registry: status.data.registry,
            path: text => <span className="font-mono text-fg-2">{text}</span>
          })}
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
  const t = useT('scheduler');
  const common = useT('common');
  const interrupted = firings.filter(isInterrupted);
  const missed = groupMissed(firings);
  if (!interrupted.length && !missed.length) return null;
  const total = interrupted.length + missed.reduce((n, g) => n + g.firings.length, 0);
  return (
    <Card className="border-warning/25">
      <CardHeader
        icon={<CircleAlert className="text-warning" />}
        title={t('attention.title')}
        description={t('attention.description')}
        actions={<Badge tone="warning">{number(total)}</Badge>}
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
              {t('action.recover')}
            </Button>
          </li>
        ))}
        {missed.map(g => (
          <li key={g.chain} className="flex items-center gap-3 px-4 py-2">
            <span className="tabular w-12 shrink-0 text-xs text-fg">{number(g.firings.length)}</span>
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
                  {n > 1 && <span className="tabular text-2xs text-fg-3">×{number(n)}</span>}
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
              {g.firings.length === 1 ? common('action.open') : common('action.show')}
            </Button>
            <Button
              size="sm"
              icon={<Rewind />}
              onClick={() =>
                onBackfill({ chain: g.chain, from: g.first.scheduled_at, to: g.last.scheduled_at, retry: true })
              }
            >
              {t('action.runAgain')}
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
  const t = useT('scheduler');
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
          <h2 className="mr-2 text-[13px] font-semibold text-fg">{t('firings.title')}</h2>
          <Select
            size="sm"
            label={t('filter.chain')}
            className="w-48"
            value={chain ?? '*'}
            onValueChange={v => setFilter({ chain: all(v) })}
            options={[{ value: '*', label: t('filter.allChains') }, ...chains.map(c => ({ value: c.id, label: c.id }))]}
          />
          <Select
            size="sm"
            label={t('filter.state')}
            className="w-44"
            value={state ?? '*'}
            onValueChange={v => setFilter({ state: all(v) })}
            options={[
              { value: '*', label: t('filter.allStates') },
              ...STATES.map(s => ({ value: s, label: stateLabel(s) }))
            ]}
          />
          <Select
            size="sm"
            label={t('filter.origin')}
            className="w-44"
            value={origin ?? '*'}
            onValueChange={v => setFilter({ origin: all(v) })}
            options={[
              { value: '*', label: t('filter.allOrigins') },
              ...ORIGINS.map(s => ({ value: s, label: originLabel(s) }))
            ]}
          />
          <span className="ml-auto flex items-center gap-1.5 text-2xs text-fg-3">
            <StatusDot status={firings.isFetching ? 'running' : 'end'} size="xs" label={null} />
            {t('firings.live')}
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
            title={t('firings.unreadable')}
            description={serverError('scheduler', firings.data)}
          />
        ) : firings.isError ? (
          <EmptyState
            compact
            tone="error"
            icon={<CircleAlert />}
            title={t('firings.unreadable')}
            description={firings.error.message}
          />
        ) : !items.length ? (
          <EmptyState
            compact
            icon={<CalendarClock />}
            title={t('firings.empty.title')}
            description={t('firings.empty.description')}
          />
        ) : (
          <Table aria-label={t('firings.table')}>
            <THead>
              <tr>
                <Th>{t('col.id')}</Th>
                <Th>{t('col.chain')}</Th>
                <Th>{t('col.scheduledAt')}</Th>
                <Th>{t('col.origin')}</Th>
                <Th>{t('col.state')}</Th>
                <Th align="right">{t('col.attempt')}</Th>
                <Th>{t('col.started')}</Th>
                <Th>{t('col.finished')}</Th>
                <Th align="right">{t('col.duration')}</Th>
                <Th>{t('col.deadline')}</Th>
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
                    {f.deadline_missed ? (
                      <Badge tone="error">{t('deadline.missed')}</Badge>
                    ) : (
                      <span className="text-fg-3">—</span>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        {(firings.data?.items.length ?? 0) >= limit && limit < 1000 && (
          <div className="flex items-center gap-3 border-t border-line px-4 py-2.5 text-xs text-fg-3">
            <span className="flex-1">{t('firings.more', { limit, max: 1000 })}</span>
            <Button size="sm" onClick={() => setLimit(l => Math.min(1000, l + 200))}>
              {t('action.showMore')}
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
  const t = useT('scheduler');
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
        title={t('deadlines.unreadable')}
        description={serverError('scheduler', deadlines.data)}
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
        <Badge tone={CHECK_TONE[checkKind(c)]}>
          {c.missed
            ? t('check.badgeMissed', { state: c.state })
            : checkKind(c) === 'met'
              ? t('check.badgeMet')
              : checkKind(c) === 'not expected'
                ? t('check.badgeNotExpected')
                : c.state}
        </Badge>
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
          title={t('checks.title')}
          marker={missed.length ? 'error' : 'end'}
          label={t('checks.label')}
          value={number(checks.length)}
          bar={{
            label: t('checks.bar'),
            value: `${number(by('met'))} · ${number(missed.length)} · ${number(by('not expected'))}`,
            parts: [
              { value: by('met'), tone: 'end', label: t('check.met') },
              { value: missed.length, tone: 'error', label: t('check.missed') },
              { value: by('not expected'), tone: 'muted', label: t('check.notExpected') }
            ]
          }}
          tiles={[
            { label: t('check.met'), value: number(by('met')), tone: 'end' },
            { label: t('check.missed'), value: number(missed.length), tone: 'error' },
            { label: t('check.notExpected'), value: number(by('not expected')), tone: 'muted' }
          ]}
          footer={t('checks.footer')}
        />
        {missed.length > 0 ? (
          <Card className="border-error/25">
            <CardHeader
              title={t('missed.title')}
              description={t('missed.description')}
              actions={<Badge tone="error">{number(missed.length)}</Badge>}
            />
            <Table aria-label={t('missed.table')}>
              <THead>
                <tr>
                  <Th>{t('col.dueAt')}</Th>
                  <Th>{t('col.chain')}</Th>
                  <Th>{t('col.deadline')}</Th>
                  <Th>{t('col.result')}</Th>
                  <Th>{t('col.firing')}</Th>
                  <Th>{t('col.whereItWas')}</Th>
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
              title={t('missed.empty.title')}
              description={t('missed.empty.description')}
            />
          </Card>
        )}
      </div>
      <Card>
        <CardHeader
          title={t('every.title')}
          description={t('every.description')}
          actions={<Badge>{number(checks.length)}</Badge>}
        />
        {checks.length ? (
          <Table aria-label={t('every.table')}>
            <THead>
              <tr>
                <Th>{t('col.dueAt')}</Th>
                <Th>{t('col.chain')}</Th>
                <Th>{t('col.deadline')}</Th>
                <Th>{t('col.result')}</Th>
                <Th>{t('col.firing')}</Th>
                <Th>{t('col.whereItWas')}</Th>
              </tr>
            </THead>
            <TBody>{checks.map(row)}</TBody>
          </Table>
        ) : (
          <EmptyState
            compact
            icon={<Hourglass />}
            title={t('every.empty.title')}
            description={t('every.empty.description')}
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
  const t = useT('scheduler');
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
        title={t('page.title')}
        description={t('page.description')}
        toolbar={
          <Button
            icon={<RefreshCw />}
            onClick={() => void status.refetch()}
            loading={status.isFetching && !status.isLoading}
          >
            {t('page.readAgain')}
          </Button>
        }
        actions={
          <>
            <Button icon={<CalendarClock />} trailing={<ArrowUpRight />} onClick={() => navigate(paths.schedules())}>
              {t('page.schedules')}
            </Button>
            {data?.status && (
              <Button icon={<Rewind />} onClick={() => setBackfill({ chain })}>
                {t('action.backfill')}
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
            title={t('page.unreadable')}
            description={status.error.message}
          />
        </Card>
      ) : data && (data.code || !data.status) ? (
        <RegistryUnavailable
          code={data.code ?? (data.durable ? (data.exists === false ? 'no-registry' : undefined) : 'not-durable')}
          error={serverError('scheduler', data)}
          registry={data.registry}
        />
      ) : (
        <Tabs
          value={tab}
          onValueChange={v => navigate(paths.scheduler({ tab: v === 'status' ? undefined : v }), { replace: true })}
        >
          <TabsList variant="line" className="mb-3">
            <TabsTrigger value="status">{t('tab.status')}</TabsTrigger>
            <TabsTrigger value="firings" count={attention || undefined}>
              {t('tab.firings')}
            </TabsTrigger>
            <TabsTrigger value="deadlines" count={deadlines.data?.items.length || undefined}>
              {t('tab.deadlines')}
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
