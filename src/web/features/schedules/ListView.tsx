/**
 * The List view: the next occurrences of each scheduled chain from now, as `runnerty explain --next` gives them
 * (20, up to the CLI's 100 with Show more), with what the list covers. It is a list from now, not a period.
 */
import { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarClock, Info, TriangleAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardFooter,
  CardHeader,
  EmptyState,
  SectionLabel,
  Skeleton,
  StatTile
} from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { useExplain } from '../../client/queries.ts';
import type { ChainInfo } from '../../lib/chains.ts';
import { dateTime, localTimeZone, zoneName } from '../../lib/format.ts';
import { CoverageGrid, OccurrenceTable } from './Occurrences.tsx';
import type { TimeMode } from './Occurrences.tsx';
import type { ZoneChoice } from './period.ts';

export const STEP = 20;
const CLI_LIMIT = 100;

function ScheduleCard({ chain, zone, highlighted }: { chain: ChainInfo; zone: ZoneChoice; highlighted: boolean }) {
  const [count, setCount] = useState(STEP);
  const explain = useExplain(chain.id, count);
  const trigger = chain.triggers.find(t => t.kind === 'schedule');
  const chainTz = trigger?.tz;
  // The table's zone: the chosen one, or the chain's own (with local time beside it), or local.
  const tz = zone.kind === 'zone' ? zone.tz : chainTz;
  const mode: TimeMode = zone.kind === 'local' ? 'local' : zone.kind === 'zone' ? 'chain' : 'both';
  const data = explain.data;
  const scheduleTriggers = useMemo(() => data?.triggers.filter(t => t.occurrences) ?? [], [data]);
  const occurrences = useMemo(
    () => scheduleTriggers.flatMap(t => t.occurrences ?? []).sort((a, b) => a.at.localeCompare(b.at)),
    [scheduleTriggers]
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
        <StatTile
          label="Time zone"
          value={chainTz ?? 'server time'}
          hint={chainTz ? zoneName(new Date(), chainTz) : undefined}
        />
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
            <OccurrenceTable
              occurrences={occurrences}
              tz={tz}
              mode={mode}
              zoneLabel={zone.kind === 'zone' ? 'Time' : undefined}
            />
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
              Hours with a listed occurrence. An empty hour is outside the list, not an hour without runs: the Day, Week
              and Month views show every occurrence of a period.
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

export function ListView({ chains, zone, focus }: { chains: ChainInfo[]; zone: ZoneChoice; focus?: string }) {
  if (!chains.length)
    return (
      <Card>
        <EmptyState
          icon={<CalendarClock />}
          title="No scheduled chains"
          description="No chain of the plan has a schedule trigger."
        />
      </Card>
    );
  return (
    <>
      {chains.map(c => (
        <ScheduleCard key={c.id} chain={c} zone={zone} highlighted={focus === c.id} />
      ))}
    </>
  );
}
