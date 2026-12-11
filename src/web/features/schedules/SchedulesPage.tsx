/**
 * Schedules: List (next occurrences from now, as `runnerty explain` gives them) and Day · Week · Month (every
 * occurrence of a period, computed by the project's engine through POST /api/schedules/occurrences). The URL keeps
 * the view, the day and the zone: `?view=day&date=2026-12-10&tz=local|chain|Europe/Madrid`.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Database,
  List,
  RefreshCw,
  TriangleAlert
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  EmptyState,
  IconButton,
  SegmentedControl,
  Select,
  Skeleton,
  seriesFill
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useDocuments } from '../../store/documents.ts';
import { useChains } from '../../store/project.ts';
import { localTimeZone, zoneName } from '../../lib/format.ts';
import { serverError, useLanguage, useT } from '../../i18n/index.ts';
import { useChainRows } from '../chains/model.ts';
import { StartsCell } from '../chains/ChainsTable.tsx';
import { useHasDrafts, useOccurrences } from './api.ts';
import { CoverageLine } from './Coverage.tsx';
import { DayView } from './DayView.tsx';
import { ListView, STEP } from './ListView.tsx';
import { MonthView } from './MonthView.tsx';
import { WeekView } from './WeekView.tsx';
import { DeadlineMark, Legend, OccurrenceMark } from './marks.tsx';
import { chainZone, count, lanesOf } from './model.ts';
import {
  coveredDays,
  daysOf,
  isKey,
  isValidZone,
  periodHeading,
  periodLabel,
  shift,
  spanOf,
  todayKey,
  zoneOfChoice
} from './period.ts';
import type { ScheduleView, ZoneChoice } from './period.ts';

const VIEWS: ScheduleView[] = ['list', 'day', 'week', 'month'];

function choiceOf(tz: string | undefined): ZoneChoice {
  if (tz === 'chain') return { kind: 'chain' };
  if (tz && tz !== 'local' && tz !== localTimeZone && isValidZone(tz)) return { kind: 'zone', tz };
  return { kind: 'local' };
}

function tzParam(choice: ZoneChoice): string | undefined {
  return choice.kind === 'zone' ? choice.tz : choice.kind === 'chain' ? 'chain' : undefined;
}

function NotScheduled() {
  const t = useT('schedules');
  const { rows } = useChainRows(STEP);
  const unscheduled = rows.filter(r => !r.chain.triggers.some(t => t.kind === 'schedule'));
  if (!unscheduled.length) return null;
  return (
    <Card>
      <CardHeader
        title={t('notScheduled.title')}
        description={t('notScheduled.description')}
        actions={<Badge>{unscheduled.length}</Badge>}
      />
      <ul className="flex flex-col divide-y divide-line border-t border-line">
        {unscheduled.map(r => (
          <li key={r.chain.id} className="flex items-center gap-4 px-4 py-2.5">
            <a href={paths.chain(r.chain.id)} className="w-56 min-w-0 shrink-0">
              <span className="block truncate font-mono text-[11.5px] font-medium text-fg hover:underline">
                {r.chain.id}
              </span>
              {r.chain.name && <span className="block truncate text-2xs text-fg-3">{r.chain.name}</span>}
            </a>
            <div className="min-w-0 flex-1 text-xs">
              <StartsCell starts={r.starts} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function SchedulesPage({
  chain: focus,
  view: viewParam,
  date: dateParam,
  tz: zoneParam
}: {
  chain?: string;
  view?: string;
  date?: string;
  tz?: string;
}) {
  const t = useT('schedules');
  const status = useDocuments(s => s.status);
  const chains = useChains();
  const queryClient = useQueryClient();
  const hasDrafts = useHasDrafts();
  const [source, setSource] = useState<'draft' | 'saved'>('draft');
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const view: ScheduleView = VIEWS.includes(viewParam as ScheduleView)
    ? (viewParam as ScheduleView)
    : focus
      ? 'list'
      : 'day';
  const choice = useMemo(() => choiceOf(zoneParam), [zoneParam]);
  const baseZone = choice.kind === 'zone' ? choice.tz : localTimeZone;
  const day = isKey(dateParam) ? dateParam : todayKey(baseZone);
  const effectiveSource = hasDrafts ? source : 'saved';

  const scheduled = useMemo(() => chains.filter(c => c.triggers.some(t => t.kind === 'schedule')), [chains]);
  const chainZones = useMemo(() => {
    const zones = scheduled.map(c => c.triggers.find(t => t.kind === 'schedule')?.tz);
    return [...new Set(zones.filter((z): z is string => Boolean(z && isValidZone(z))))].sort();
  }, [scheduled]);
  const days = useMemo(() => daysOf(view === 'list' ? 'day' : view, day), [view, day]);
  // The days asked for: a month view shows whole weeks but covers its month only.
  const covered = useMemo(() => coveredDays(view === 'list' ? 'day' : view, day), [view, day]);
  const span = useMemo(() => {
    if (view === 'list') return null;
    const zones = choice.kind === 'chain' ? [localTimeZone, ...chainZones] : [baseZone];
    const { start, end } = spanOf(covered, zones);
    // Both bounds are inclusive: up to one millisecond before the next day keeps the period [start, end).
    return { from: start, to: end - 1 };
  }, [view, covered, choice.kind, baseZone, chainZones]);
  const occurrences = useOccurrences(span, effectiveSource);
  const result = occurrences.data;
  const language = useLanguage();
  const lanes = useMemo(
    () => (result ? lanesOf(result, c => zoneOfChoice(choice, chainZone(c))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, choice, language]
  );
  const visible = lanes.filter(l => !hidden.has(l.chain));

  const go = (next: { view?: ScheduleView; date?: string; zone?: ZoneChoice }) =>
    navigate(
      paths.schedules(focus, {
        view: next.view ?? view,
        date: next.date ?? (isKey(dateParam) ? dateParam : undefined),
        tz: tzParam(next.zone ?? choice)
      })
    );

  useEffect(() => {
    if (focus && status === 'ready')
      document
        .getElementById(view === 'list' ? `schedule-${focus}` : `lane-${focus}`)
        ?.scrollIntoView({ block: 'center' });
  }, [focus, status, view, result]);

  const extraZone =
    choice.kind === 'zone' && !chainZones.includes(choice.tz) && choice.tz !== 'UTC' && choice.tz !== localTimeZone
      ? [choice.tz]
      : [];
  const zoneOptions = [
    { value: 'local', label: t('zone.local', { zone: localTimeZone }), hint: zoneName(new Date()) },
    { value: 'chain', label: t('zone.chain') },
    ...[...new Set([...chainZones, 'UTC', ...extraZone])]
      .filter(z => z !== localTimeZone)
      .map(z => ({ value: z, label: z, hint: zoneName(new Date(), z) }))
  ];
  const zoneText =
    choice.kind === 'chain'
      ? t('zone.textChain')
      : choice.kind === 'zone'
        ? choice.tz
        : t('zone.textLocal', { zone: localTimeZone });
  const periodView = view === 'list' ? 'day' : view;
  const period = periodLabel(periodView, day);
  const computingText =
    periodView === 'day'
      ? t('period.computingDay', { period })
      : periodView === 'week'
        ? t('period.computingWeek', { period })
        : t('period.computingMonth', { period });
  const busy = occurrences.isLoading || (occurrences.isFetching && !occurrences.isSuccess);

  return (
    <Page>
      <PageHeader
        title={t('page.title')}
        description={view === 'list' ? t('page.descriptionList') : t('page.descriptionPeriod')}
        toolbar={
          <>
            <SegmentedControl
              label={t('view.label')}
              value={view}
              onValueChange={v => go({ view: v })}
              options={[
                {
                  value: 'list',
                  label: (
                    <>
                      <List />
                      {t('view.list')}
                    </>
                  )
                },
                {
                  value: 'day',
                  label: (
                    <>
                      <CalendarClock />
                      {t('view.day')}
                    </>
                  )
                },
                {
                  value: 'week',
                  label: (
                    <>
                      <CalendarRange />
                      {t('view.week')}
                    </>
                  )
                },
                {
                  value: 'month',
                  label: (
                    <>
                      <CalendarDays />
                      {t('view.month')}
                    </>
                  )
                }
              ]}
            />
            {view !== 'list' && (
              <div className="flex items-center gap-1">
                <IconButton
                  variant="ghost"
                  label={
                    view === 'day'
                      ? t('nav.previousDay')
                      : view === 'week'
                        ? t('nav.previousWeek')
                        : t('nav.previousMonth')
                  }
                  icon={<ChevronLeft />}
                  onClick={() => go({ date: shift(view, day, -1) })}
                />
                <Button onClick={() => go({ date: todayKey(baseZone) })} disabled={days.includes(todayKey(baseZone))}>
                  {t('nav.today')}
                </Button>
                <IconButton
                  variant="ghost"
                  label={view === 'day' ? t('nav.nextDay') : view === 'week' ? t('nav.nextWeek') : t('nav.nextMonth')}
                  icon={<ChevronRight />}
                  onClick={() => go({ date: shift(view, day, 1) })}
                />
                <span className="tabular ml-1.5 min-w-[150px] text-[13px] font-semibold text-fg" aria-live="polite">
                  {periodHeading(view, day)}
                </span>
              </div>
            )}
            <Select
              label={t('zone.label')}
              className="w-[236px]"
              value={choice.kind === 'zone' ? choice.tz : choice.kind}
              onValueChange={v => go({ zone: choiceOf(v) })}
              options={zoneOptions}
            />
          </>
        }
        actions={
          <>
            <IconButton
              variant="ghost"
              label={t('action.computeAgain')}
              icon={<RefreshCw />}
              onClick={() => {
                void queryClient.invalidateQueries({ queryKey: ['schedules'] });
                void queryClient.invalidateQueries({ queryKey: ['explain'] });
              }}
            />
            <Button icon={<Database />} onClick={() => navigate(paths.scheduler())}>
              {t('action.registry')}
            </Button>
          </>
        }
      />

      {status !== 'ready' ? (
        <Skeleton className="h-96" />
      ) : view === 'list' ? (
        <div className="flex min-w-0 flex-col gap-3">
          <p className="flex items-center gap-2 text-2xs text-fg-3">
            <Badge>{t('source.savedFiles')}</Badge>
            {hasDrafts ? t('list.hasDrafts') : t('list.cliLimit')}
          </p>
          <ListView chains={scheduled} zone={choice} focus={focus} />
        </div>
      ) : (
        <Card>
          <div className="flex flex-col gap-3 px-4 pt-3.5 pb-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {lanes.map(l => {
                  const n = l.schedules.reduce((sum, s) => sum + s.occurrences.length, 0);
                  return (
                    <Chip
                      key={l.chain}
                      selected={!hidden.has(l.chain)}
                      onSelectedChange={on =>
                        setHidden(prev => {
                          const next = new Set(prev);
                          if (on) next.delete(l.chain);
                          else next.add(l.chain);
                          return next;
                        })
                      }
                      icon={<span className="block size-2 rounded-[2px]" style={{ background: seriesFill[l.tone] }} />}
                      count={
                        l.schedules.every(s => s.error)
                          ? '?'
                          : l.schedules.some(s => s.error || s.truncatedAt !== undefined)
                            ? `${count(n)}+?`
                            : count(n)
                      }
                    >
                      {l.chain}
                    </Chip>
                  );
                })}
                {busy && !lanes.length && <Skeleton className="h-7 w-72" />}
              </div>
              <Legend
                items={[
                  { mark: <OccurrenceMark tone="accent" runs />, label: t('legend.runs') },
                  { mark: <OccurrenceMark tone="accent" runs={false} />, label: t('legend.skipped') },
                  { mark: <DeadlineMark />, label: t('legend.deadlineDue') },
                  ...(view === 'day'
                    ? [
                        {
                          mark: (
                            <span className="inline-block h-1.5 w-3 rounded-b-[2px] border-x border-b border-warning/70" />
                          ),
                          label: t('legend.triggerDeadline')
                        },
                        { mark: <span className="inline-block h-3 w-px bg-accent" />, label: t('legend.now') }
                      ]
                    : [])
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-2xs text-fg-3">{t('period.timesIn', { zone: zoneText })}</p>
              {hasDrafts ? (
                <span className="flex items-center gap-2 text-2xs text-fg-3">
                  <span className="size-1.5 rounded-full bg-fg" aria-hidden="true" />
                  {t('source.unsaved')}
                  <SegmentedControl
                    size="sm"
                    label={t('source.label')}
                    value={source}
                    onValueChange={setSource}
                    options={[
                      { value: 'draft', label: t('source.draft') },
                      { value: 'saved', label: t('source.saved') }
                    ]}
                  />
                </span>
              ) : (
                <Badge>{t('source.savedFiles')}</Badge>
              )}
            </div>
            {result && !result.error && !occurrences.isError && !busy && (
              <CoverageLine lanes={lanes} view={periodView} period={period} source={effectiveSource} />
            )}
          </div>
          {busy ? (
            <div className="flex flex-col gap-2 border-t border-line p-4" aria-busy="true">
              <p className="text-2xs text-fg-3">{computingText}</p>
              {[0, 1, 2].map(i => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : occurrences.isError || result?.error ? (
            <EmptyState
              tone="error"
              icon={<TriangleAlert />}
              title={t('period.error.title')}
              description={
                <>
                  {occurrences.error?.message ?? serverError('schedules', result)}
                  <br />
                  {t('period.error.description')}
                </>
              }
              actions={<Button onClick={() => void occurrences.refetch()}>{t('period.error.retry')}</Button>}
            />
          ) : !lanes.length ? (
            <EmptyState
              icon={<CalendarClock />}
              title={t('period.empty.title')}
              description={t('period.empty.description')}
            />
          ) : !visible.length ? (
            <EmptyState
              compact
              icon={<CalendarClock />}
              title={t('period.hidden.title')}
              description={t('period.hidden.description')}
            />
          ) : view === 'day' ? (
            <DayView lanes={visible} day={day} highlight={focus} />
          ) : view === 'week' ? (
            <WeekView lanes={visible} days={days} highlight={focus} tzParam={tzParam(choice) ?? 'local'} />
          ) : (
            <MonthView
              lanes={visible}
              days={days}
              covered={covered}
              month={day.slice(0, 7)}
              tzParam={tzParam(choice) ?? 'local'}
            />
          )}
        </Card>
      )}
      {status === 'ready' && <NotScheduled />}
    </Page>
  );
}
