/**
 * A month as a calendar (whole weeks, Monday first). Each day lists the chains with occurrences that day: a
 * marker, the count, and a short row of dots scaled to that chain's busiest day. A day a calendar excludes is
 * hatched; deadlines due are amber diamonds; what was not computed says so. A click opens the day.
 */
import { useMemo } from 'react';
import { cn, seriesFill } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { time } from '../../lib/format.ts';
import { formatDate, getT, useT } from '../../i18n/index.ts';
import { count, knownUntil, statsByDay, within } from './model.ts';
import type { DayStats, Lane } from './model.ts';
import { DeadlineMark, hatch } from './marks.tsx';
import { dayBounds, parseKey, shortDay, todayKey } from './period.ts';

/** `Mon` … `Sun` / `lun` … `dom`: the week from 7 Dec 2026, a Monday. */
function weekdays(): string[] {
  return Array.from({ length: 7 }, (_, i) =>
    formatDate(new Date(Date.UTC(2026, 11, 7 + i, 12)), { weekday: 'short' }, 'UTC')
  );
}

/** `holidays` from `the date is in the calendar "holidays" (disallow)`: the calendars named in the reasons. */
function calendarNames(reasons: string[]): string {
  const names = reasons.map(r => /calendar "([^"]+)"/.exec(r)?.[1]).filter((n): n is string => Boolean(n));
  return [...new Set(names)].join(', ');
}

/** ` · holidays` from `the date is in the calendar "holidays" (disallow)`. */
export function calendarOf(reasons: string[]): string {
  const names = calendarNames(reasons);
  return names ? ` · ${names}` : '';
}
const DOTS = 8;

interface LaneDay {
  lane: Lane;
  /** Summed over the lane's schedules. */
  stats: DayStats;
  deadlines: { id: string; at: number }[];
}

function merge(list: DayStats[], key: string): DayStats {
  const out: DayStats = {
    key,
    count: 0,
    runs: 0,
    skipped: 0,
    hours: Array.from({ length: 24 }, () => 0),
    reasons: [],
    complete: true,
    unknown: list.length > 0
  };
  for (const s of list) {
    out.count += s.count;
    out.runs += s.runs;
    out.skipped += s.skipped;
    for (const r of s.reasons) if (!out.reasons.includes(r)) out.reasons.push(r);
    out.complete = out.complete && s.complete;
    out.unknown = out.unknown && s.unknown;
    if (s.first !== undefined) out.first = out.first === undefined ? s.first : Math.min(out.first, s.first);
    if (s.last !== undefined) out.last = out.last === undefined ? s.last : Math.max(out.last, s.last);
  }
  return out;
}

function LaneLine({ item, max }: { item: LaneDay; max: number }) {
  const t = useT('schedules');
  const { lane, stats } = item;
  const tone = seriesFill[lane.tone];
  if (stats.unknown) {
    return (
      <div
        className="flex h-4 items-center gap-1.5 rounded-[3px] px-1 text-[10px] text-fg-3"
        style={hatch}
        title={t('month.chainNotComputed', { chain: lane.chain })}
      >
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-[1px]" style={{ background: tone }} />
        {t('month.notComputed')}
      </div>
    );
  }
  if (!stats.count && !item.deadlines.length) return null;
  const excluded = stats.count > 0 && stats.runs === 0;
  // One dot per occurrence up to DOTS; beyond that, scaled to the chain's busiest day of the month.
  const lit = stats.runs <= DOTS ? stats.runs : Math.max(1, Math.round((stats.runs / Math.max(max, DOTS)) * DOTS));
  const title = [
    t('month.title', { chain: lane.chain, count: stats.count }),
    stats.skipped ? t('month.titleSkipped', { count: stats.skipped, reasons: stats.reasons.join('; ') }) : '',
    item.deadlines.length
      ? t('month.titleDeadlines', {
          count: item.deadlines.length,
          list: item.deadlines.map(d => `${d.id} ${time(new Date(d.at), lane.tz)}`).join(', ')
        })
      : '',
    stats.complete ? '' : t('month.titlePartial')
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div
      className={cn(
        'flex h-4 min-w-0 items-center gap-1.5 rounded-[3px] px-1',
        excluded && 'border border-dashed border-line-strong'
      )}
      style={excluded ? hatch : undefined}
      title={title}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-[1px]" style={{ background: tone }} />
      {stats.count > 0 && (
        <span className={cn('tabular w-7 shrink-0 text-[10px] font-semibold', excluded ? 'text-fg-3' : 'text-fg-2')}>
          {excluded ? '—' : count(stats.runs)}
        </span>
      )}
      {excluded ? (
        <span className="truncate text-[10px] text-fg-3">
          {t('month.excluded')}
          {calendarOf(stats.reasons)}
        </span>
      ) : (
        stats.count > 0 && (
          <svg width={DOTS * 5 - 1} height={4} aria-hidden="true" className="shrink-0">
            {Array.from({ length: DOTS }, (_, i) => (
              <rect
                key={i}
                x={i * 5}
                y={0}
                width={4}
                height={4}
                rx={0.8}
                fill={i < lit ? tone : 'color-mix(in srgb, var(--rs-ink) 6%, transparent)'}
              />
            ))}
          </svg>
        )
      )}
      {stats.skipped > 0 && !excluded && (
        <span className="text-[10px] text-fg-3">{t('month.skipped', { count: stats.skipped })}</span>
      )}
      {!stats.complete && <span className="text-[10px] text-warning">+?</span>}
      {item.deadlines.length > 0 && (
        <span className="ml-auto flex shrink-0 items-center gap-0.5 text-[10px] text-warning">
          <DeadlineMark size={5} />
          {item.deadlines.length > 1 ? item.deadlines.length : ''}
        </span>
      )}
    </div>
  );
}

/**
 * A chain's day in words, for the day's accessible name: `STOCK_ALERTS 2` (its occurrences) and what the marks
 * say (skipped and why, deadlines due, not computed).
 */
function dayText({ lane, stats, deadlines }: LaneDay): string {
  const t = getT('schedules');
  if (stats.unknown) return t('month.chainNotComputed', { chain: lane.chain });
  if (!stats.count && !deadlines.length) return `${lane.chain} 0`;
  const parts: string[] = [];
  const calendars = calendarNames(stats.reasons);
  if (stats.count > 0 && stats.runs === 0)
    parts.push(calendars ? t('month.noneRunsBy', { calendars }) : t('month.noneRuns'));
  else if (stats.skipped)
    parts.push(
      calendars
        ? t('month.skippedBy', { count: stats.skipped, calendars })
        : t('month.skippedText', { count: stats.skipped })
    );
  if (!stats.complete) parts.push(t('month.partial'));
  if (deadlines.length)
    parts.push(
      t('month.deadlinesDue', {
        count: deadlines.length,
        list: deadlines.map(d => t('month.deadlineAt', { id: d.id, time: time(new Date(d.at), lane.tz) })).join(', ')
      })
    );
  return `${lane.chain} ${stats.count}${parts.length ? `, ${parts.join(', ')}` : ''}`;
}

export function MonthView({
  lanes,
  days,
  covered,
  month,
  tzParam
}: {
  lanes: Lane[];
  days: string[];
  /** The days computed (the month): the others of the grid are outside the period. */
  covered: string[];
  /** `YYYY-MM` of the month shown. */
  month: string;
  tzParam: string;
}) {
  const { byDay, max } = useMemo(() => {
    const perLane = lanes.map(lane => {
      const perSchedule = lane.schedules.map(s => statsByDay(s.occurrences, covered, lane.tz, knownUntil(s)));
      return { lane, perSchedule };
    });
    const map = new Map<string, LaneDay[]>();
    const maxOf = new Map<string, number>();
    for (const key of covered) {
      map.set(
        key,
        perLane.map(({ lane, perSchedule }) => {
          const stats = merge(
            perSchedule.map(m => m.get(key)).filter((s): s is DayStats => Boolean(s)),
            key
          );
          if (!lane.schedules.length) stats.unknown = false;
          maxOf.set(lane.chain, Math.max(maxOf.get(lane.chain) ?? 1, stats.runs));
          const { start, end } = dayBounds(key, lane.tz);
          const deadlines = lane.deadlines.flatMap(d => within(d.due, start, end).map(o => ({ id: d.id, at: o.at })));
          return { lane, stats, deadlines };
        })
      );
    }
    return { byDay: map, max: maxOf };
  }, [lanes, covered]);
  const today = todayKey(lanes[0]?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const open = (key: string) => navigate(paths.schedules(undefined, { view: 'day', date: key, tz: tzParam }));
  const t = useT('schedules');

  return (
    <div className="border-t border-line">
      <p className="sr-only">{t('month.summary')}</p>
      <div className="grid grid-cols-7 border-b border-line" aria-hidden="true">
        {weekdays().map(d => (
          <div key={d} className="px-3 py-2 text-2xs font-medium text-fg-3">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((key, i) => {
          const inMonth = key.startsWith(month);
          const items = byDay.get(key) ?? [];
          const { d } = parseKey(key);
          const date = { date: key, day: shortDay(key, true) };
          const label = inMonth
            ? `${key === today ? t('month.dayToday', date) : t('month.day', date)}${items.length ? '. ' : ''}${items
                .map(dayText)
                .filter(Boolean)
                .join('; ')}`
            : t('month.dayOutside', date);
          return (
            // The whole cell opens the day on click; the day number is the button for the keyboard and screen readers.
            <div
              key={key}
              onClick={() => open(key)}
              title={inMonth ? undefined : t('month.outsideTitle')}
              className={cn(
                'flex min-h-[112px] min-w-0 cursor-pointer flex-col gap-1 border-line p-1.5 text-left transition-colors hover:bg-tile/60',
                i % 7 !== 6 && 'border-r',
                i < days.length - 7 && 'border-b',
                !inMonth && 'bg-canvas/40'
              )}
            >
              <button
                type="button"
                aria-label={label}
                aria-current={key === today ? 'date' : undefined}
                className={cn(
                  'tabular mb-0.5 flex size-5 items-center justify-center rounded-[5px] text-2xs font-semibold',
                  key === today ? 'bg-pill text-on-light' : inMonth ? 'text-fg' : 'text-fg-3'
                )}
              >
                {d}
              </button>
              <div className="flex min-w-0 flex-col gap-0.5" aria-hidden="true">
                {items.map(item => (
                  <LaneLine key={item.lane.chain} item={item} max={max.get(item.lane.chain) ?? 1} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
