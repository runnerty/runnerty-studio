/**
 * The List view: the next occurrences of each scheduled chain from now, as `runnerty explain --next` gives them
 * (20, up to the CLI's 100 with Show more), with what the list covers. It is a list from now, not a period.
 */
import { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarClock, TriangleAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardFooter,
  CardHeader,
  EmptyState,
  InfoTip,
  SectionLabel,
  Skeleton
} from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { useExplain } from '../../client/queries.ts';
import type { ChainInfo } from '../../lib/chains.ts';
import { dateTime, localTimeZone, zoneName } from '../../lib/format.ts';
import { useT } from '../../i18n/index.ts';
import { CoverageGrid, OccurrenceTable } from './Occurrences.tsx';
import type { TimeMode } from './Occurrences.tsx';
import type { ZoneChoice } from './period.ts';

export const STEP = 20;
const CLI_LIMIT = 100;

function ScheduleCard({ chain, zone, highlighted }: { chain: ChainInfo; zone: ZoneChoice; highlighted: boolean }) {
  const t = useT('schedules');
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

  const explained = scheduleTriggers[0];
  const about = (
    <span className="flex flex-col gap-1.5">
      {chain.name && <span className="font-medium text-fg">{chain.name}</span>}
      {explained?.description && (
        <span>
          {t('list.explained')}: {explained.description}
        </span>
      )}
      {explained?.durable_recovery && <span>{t('list.missedRecovered', { policy: explained.missed ?? '' })}</span>}
    </span>
  );

  return (
    <Card id={`schedule-${chain.id}`} className={highlighted ? 'border-accent-line' : undefined}>
      <CardHeader
        marker="accent"
        title={chain.id}
        description={chain.name || explained ? about : undefined}
        actions={
          <>
            {chain.disabled && <Badge tone="warning">{t('list.disabled')}</Badge>}
            <Button
              size="sm"
              variant="subtle"
              trailing={<ArrowUpRight />}
              onClick={() => navigate(paths.chain(chain.id))}
            >
              {t('list.openChain')}
            </Button>
          </>
        }
      />
      <p className="-mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pb-3 text-xs text-fg-3">
        <span className="font-mono text-[12px] text-fg-2" title={t('list.rule')}>
          {trigger?.rule ?? '—'}
        </span>
        <span title={t('list.timeZone')}>
          {chainTz ?? t('list.serverTime')}
          {chainTz && <span className="ml-1 text-2xs">{zoneName(new Date(), chainTz)}</span>}
        </span>
        {explained?.missed && <span>{t('list.missedPolicy', { policy: explained.missed })}</span>}
      </p>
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
          title={t('list.askFailed')}
          description={explain.error.message}
        />
      ) : data?.error ? (
        <EmptyState
          compact
          tone="error"
          icon={<TriangleAlert />}
          title={t('list.explainFailed')}
          description={data.error}
        />
      ) : occurrences.length === 0 ? (
        <EmptyState
          compact
          icon={<CalendarClock />}
          title={t('list.noUpcoming.title')}
          description={t('list.noUpcoming.description')}
        />
      ) : (
        <div className="grid grid-cols-1 border-t border-line xl:grid-cols-[minmax(0,1fr)_336px]">
          <div className="min-w-0 border-line xl:border-r">
            <OccurrenceTable
              occurrences={occurrences}
              tz={tz}
              mode={mode}
              zoneLabel={zone.kind === 'zone' ? t('list.time') : undefined}
            />
          </div>
          <div className="flex flex-col gap-3 p-4">
            <SectionLabel className="mb-0 flex items-center gap-1.5">
              {t('list.covers', { zone: tz ?? localTimeZone })}
              <InfoTip about={t('list.covers', { zone: tz ?? localTimeZone })}>{t('list.coversNote')}</InfoTip>
            </SectionLabel>
            <CoverageGrid occurrences={occurrences} tz={tz} />
          </div>
        </div>
      )}
      {last && (
        <CardFooter>
          <span className="min-w-0 flex-1 truncate">
            {t.rich('list.next', {
              shown: occurrences.length,
              until: dateTime(last.at, tz),
              b: text => <span className="font-medium text-fg-2">{text}</span>,
              t: text => <span className="tabular font-medium text-fg-2">{text}</span>
            })}
            {tz && tz !== localTimeZone
              ? ` ${t('list.untilLocal', { zone: zoneName(last.at, tz), local: dateTime(last.at) })}`
              : ''}
            {skipped ? ` · ${t('list.skippedCount', { count: skipped })}` : ''}
            {atLimit ? ` · ${t('list.atLimit')}` : fewer ? ` · ${t('list.every')}` : ''}
          </span>
          {!atLimit && !fewer && (
            <Button
              size="sm"
              onClick={() => setCount(c => Math.min(c + STEP, limit))}
              loading={explain.isFetching && explain.isPlaceholderData}
            >
              {t('list.showMore')}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

export function ListView({ chains, zone, focus }: { chains: ChainInfo[]; zone: ZoneChoice; focus?: string }) {
  const t = useT('schedules');
  if (!chains.length)
    return (
      <Card>
        <EmptyState icon={<CalendarClock />} title={t('list.empty.title')} description={t('list.empty.description')} />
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
