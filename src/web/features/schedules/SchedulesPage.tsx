import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CalendarClock, Info, RefreshCw, TriangleAlert } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardFooter,
  CardHeader,
  Chip,
  EmptyState,
  SectionLabel,
  SegmentedControl,
  Skeleton,
  StatTile
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useExplain } from '../../client/queries.ts';
import { useDocuments } from '../../store/documents.ts';
import { useChains } from '../../store/project.ts';
import type { ChainInfo } from '../../lib/chains.ts';
import { dateTime, localTimeZone, zoneName } from '../../lib/format.ts';
import { useChainRows } from '../chains/model.ts';
import { StartsCell } from '../chains/ChainsTable.tsx';
import { CoverageGrid, OccurrenceTable } from './Occurrences.tsx';
import type { TimeMode } from './Occurrences.tsx';

const STEP = 20;
const CLI_LIMIT = 100;

function ScheduleCard({ chain, mode, highlighted }: { chain: ChainInfo; mode: TimeMode; highlighted: boolean }) {
  const [count, setCount] = useState(STEP);
  const explain = useExplain(chain.id, count);
  const trigger = chain.triggers.find(t => t.kind === 'schedule');
  const tz = trigger?.tz;
  const data = explain.data;
  const scheduleTriggers = data?.triggers.filter(t => t.occurrences) ?? [];
  const occurrences = useMemo(
    () => scheduleTriggers.flatMap(t => t.occurrences ?? []).sort((a, b) => a.at.localeCompare(b.at)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data]
  );
  const limit = data?.limit ?? CLI_LIMIT;
  const last = occurrences[occurrences.length - 1];
  const skipped = occurrences.filter(o => !o.runs).length;
  const atLimit = count >= limit;
  const fewer = data && occurrences.length < (data.requested ?? count) && scheduleTriggers.length === 1;

  return (
    <Card id={`schedule-${chain.id}`} className={highlighted ? 'border-accent-line' : undefined}>
      <CardHeader
        marker="accent"
        title={chain.id}
        description={chain.name}
        actions={
          <>
            {chain.disabled && <Badge tone="warning">disabled</Badge>}
            <Button
              size="sm"
              variant="subtle"
              trailing={<ArrowUpRight />}
              onClick={() => navigate(paths.chain(chain.id))}
            >
              Open chain
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-1.5 px-4 pb-3 lg:grid-cols-4">
        <StatTile label="Rule" value={<span className="font-mono text-[12px]">{trigger?.rule ?? '—'}</span>} />
        <StatTile label="Time zone" value={tz ?? 'server time'} hint={tz ? zoneName(new Date(), tz) : undefined} />
        <StatTile
          label="As the CLI explains it"
          value={
            <span className="text-xs font-medium">
              {scheduleTriggers[0]?.description ?? (explain.isLoading ? '…' : '—')}
            </span>
          }
        />
        <StatTile
          label="Missed runs"
          value={scheduleTriggers[0]?.missed ?? '—'}
          hint={scheduleTriggers[0]?.durable_recovery ? 'recovered by the durable scheduler' : undefined}
        />
      </div>
      {explain.isLoading && !data ? (
        <div className="flex flex-col gap-2 px-4 pb-4">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-7" />
          ))}
        </div>
      ) : explain.isError ? (
        <EmptyState
          compact
          tone="error"
          icon={<TriangleAlert />}
          title="Could not ask the scheduler"
          description={explain.error.message}
        />
      ) : data?.error ? (
        <EmptyState
          compact
          tone="error"
          icon={<TriangleAlert />}
          title="runnerty explain failed"
          description={data.error}
        />
      ) : occurrences.length === 0 ? (
        <EmptyState
          compact
          icon={<CalendarClock />}
          title="No upcoming occurrences"
          description="The rule gives no date from now on."
        />
      ) : (
        <div className="grid grid-cols-1 border-t border-line xl:grid-cols-[minmax(0,1fr)_336px]">
          <div className="min-w-0 border-line xl:border-r">
            <OccurrenceTable occurrences={occurrences} tz={tz} mode={mode} />
          </div>
          <div className="flex flex-col gap-3 p-4">
            {last && (
              <p className="text-xs text-fg-2">
                <span className="font-semibold text-fg">Next {occurrences.length}</span> · covers until{' '}
                <span className="tabular font-medium text-fg">{dateTime(last.at, tz)}</span>
              </p>
            )}
            <SectionLabel className="mb-0">What the list covers · {tz ?? localTimeZone}</SectionLabel>
            <CoverageGrid occurrences={occurrences} tz={tz} />
            <p className="text-2xs leading-relaxed text-fg-3">
              Hours with a listed occurrence. An empty hour is outside the list, not an hour without runs.
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              <StatTile label="Shown" value={occurrences.length} tone="accent" />
              <StatTile label="Skipped" value={skipped} tone={skipped ? 'white' : 'muted'} />
              <StatTile label="Limit" value={limit} tone="muted" />
            </div>
          </div>
        </div>
      )}
      {last && (
        <CardFooter>
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              <span className="font-medium text-fg-2">Next {occurrences.length}</span> · covers until{' '}
              <span className="tabular font-medium text-fg-2">{dateTime(last.at, tz)}</span>
              {tz && tz !== localTimeZone ? ` ${zoneName(last.at, tz)} (${dateTime(last.at)} local)` : ''}
              {atLimit
                ? ' · The CLI returns at most 100 occurrences per chain.'
                : fewer
                  ? ' · That is every occurrence the rule gives.'
                  : ''}
            </span>
          </span>
          {!atLimit && !fewer && (
            <Button
              size="sm"
              onClick={() => setCount(c => Math.min(c + STEP, limit))}
              loading={explain.isFetching && explain.isPlaceholderData}
            >
              Show more
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

export function SchedulesPage({ chain: focusChain }: { chain?: string }) {
  const status = useDocuments(s => s.status);
  const chains = useChains();
  const { rows } = useChainRows(STEP);
  const queryClient = useQueryClient();
  const scheduled = useMemo(() => chains.filter(c => c.triggers.some(t => t.kind === 'schedule')), [chains]);
  const unscheduled = rows.filter(r => !r.chain.triggers.some(t => t.kind === 'schedule'));
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<TimeMode>('both');
  const zones = new Set(scheduled.map(c => c.triggers.find(t => t.kind === 'schedule')?.tz ?? localTimeZone));
  const allLocal = zones.size === 1 && zones.has(localTimeZone);

  useEffect(() => {
    if (focusChain) document.getElementById(`schedule-${focusChain}`)?.scrollIntoView({ block: 'start' });
  }, [focusChain, status]);

  return (
    <Page>
      <PageHeader
        title="Schedules"
        description="Next occurrences of every scheduled chain, as runnerty explain computes them from now."
        toolbar={
          <Button icon={<RefreshCw />} onClick={() => void queryClient.invalidateQueries({ queryKey: ['explain'] })}>
            Recompute from now
          </Button>
        }
      />
      {status !== 'ready' ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[264px_minmax(0,1fr)]">
          <Card className="flex flex-col gap-5 p-4 lg:sticky lg:top-5">
            <h2 className="text-[13px] font-semibold text-fg">Occurrences</h2>
            <div>
              <SectionLabel>Scheduled chains</SectionLabel>
              {scheduled.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {scheduled.map(c => (
                    <Chip
                      key={c.id}
                      selected={!hidden.has(c.id)}
                      onSelectedChange={on =>
                        setHidden(prev => {
                          const next = new Set(prev);
                          if (on) next.delete(c.id);
                          else next.add(c.id);
                          return next;
                        })
                      }
                      count={c.triggers.filter(t => t.kind === 'schedule').length}
                    >
                      {c.id}
                    </Chip>
                  ))}
                </div>
              ) : (
                <p className="text-2xs text-fg-3">None.</p>
              )}
              <p className="mt-2 text-2xs text-fg-3">Counts are schedules per chain.</p>
            </div>
            <div className="border-t border-line pt-4">
              <SectionLabel>Show times in</SectionLabel>
              <SegmentedControl
                fill
                label="Show times in"
                value={allLocal ? 'local' : mode}
                onValueChange={setMode}
                options={[
                  { value: 'both', label: 'Both', disabled: allLocal },
                  { value: 'chain', label: 'Chain', disabled: allLocal },
                  { value: 'local', label: 'Local' }
                ]}
              />
              <p className="mt-2 text-2xs text-fg-3">
                {allLocal ? `Every chain runs in your zone (${localTimeZone}).` : `Your zone is ${localTimeZone}.`}
              </p>
            </div>
            <div className="border-t border-line pt-4">
              <SectionLabel>What this shows</SectionLabel>
              <p className="text-2xs leading-4 text-fg-3">
                The next {STEP} occurrences per chain from now, up to {CLI_LIMIT} with Show more: the most the CLI
                returns. A chain every 10 minutes runs 144 times a day, so there is no day or week view: it could not be
                complete.
              </p>
            </div>
          </Card>

          <div className="flex min-w-0 flex-col gap-3">
            {scheduled.length === 0 && (
              <Card>
                <EmptyState
                  icon={<CalendarClock />}
                  title="No scheduled chains"
                  description="No chain of the plan has a schedule trigger."
                />
              </Card>
            )}
            {scheduled
              .filter(c => !hidden.has(c.id))
              .map(c => (
                <ScheduleCard key={c.id} chain={c} mode={mode} highlighted={focusChain === c.id} />
              ))}
            {unscheduled.length > 0 && (
              <Card>
                <CardHeader
                  title="Not scheduled"
                  description="These chains do not depend on the date. How each one starts:"
                  actions={<Badge>{unscheduled.length}</Badge>}
                />
                <ul className="flex flex-col divide-y divide-line border-t border-line">
                  {unscheduled.map(r => (
                    <li key={r.chain.id} className="flex items-center gap-4 px-4 py-2.5">
                      <a href={paths.chain(r.chain.id)} className="w-56 min-w-0 shrink-0">
                        <span className="block truncate text-xs font-medium text-fg hover:underline">{r.chain.id}</span>
                        {r.chain.name && <span className="block truncate text-2xs text-fg-3">{r.chain.name}</span>}
                      </a>
                      <div className="min-w-0 flex-1 text-xs">
                        <StartsCell starts={r.starts} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
