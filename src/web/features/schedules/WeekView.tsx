/**
 * Seven days, one row per schedule of each chain: each cell is that day's occurrences as a 24-hour dot matrix
 * (two rows of twelve hours, brighter = more), with the count and the first and last time. Days a calendar excludes
 * are hatched with the reason; what was not computed says so. A click opens the day.
 */
import { useId, useMemo } from 'react';
import { cn, seriesFill } from '../../ui/index.ts';
import { navigate, paths } from '../../app/router.ts';
import { time } from '../../lib/format.ts';
import { getT, useT } from '../../i18n/index.ts';
import { count, knownUntil, statsByDay, within } from './model.ts';
import type { DayStats, Lane, LaneSchedule } from './model.ts';
import { DeadlineMark, hatch } from './marks.tsx';
import { calendarOf } from './MonthView.tsx';
import { dayBounds, shortDay, todayKey } from './period.ts';

const LABEL_WIDTH = 208;

function HourMatrix({ stats, tone }: { stats: DayStats; tone: string }) {
  const max = Math.max(1, ...stats.hours);
  const allSkipped = stats.count > 0 && stats.runs === 0;
  return (
    <svg width={12 * 8 - 2} height={2 * 8 - 2} aria-hidden="true" className="shrink-0">
      {stats.hours.map((n, h) => {
        const x = (h % 12) * 8;
        const y = Math.floor(h / 12) * 8;
        if (!n)
          return (
            <rect
              key={h}
              x={x}
              y={y}
              width={6}
              height={6}
              rx={1.2}
              fill="color-mix(in srgb, var(--rs-ink) 5%, transparent)"
            />
          );
        return allSkipped ? (
          <rect
            key={h}
            x={x + 0.5}
            y={y + 0.5}
            width={5}
            height={5}
            rx={1.2}
            fill="none"
            stroke={tone}
            strokeWidth={1}
          />
        ) : (
          <rect key={h} x={x} y={y} width={6} height={6} rx={1.2} fill={tone} fillOpacity={0.4 + 0.6 * (n / max)} />
        );
      })}
    </svg>
  );
}

function Cell({
  lane,
  schedule,
  stats,
  deadlines
}: {
  lane: Lane;
  schedule: LaneSchedule;
  stats: DayStats | undefined;
  deadlines: { id: string; at: number }[];
}) {
  const t = useT('schedules');
  const tone = seriesFill[lane.tone];
  if (!stats || stats.unknown) {
    return (
      <div
        className="flex h-full items-center justify-center rounded-[6px] border border-dashed border-line-strong px-1 text-center text-[10px] leading-3 text-fg-3"
        style={hatch}
        title={schedule.error ?? t('week.notKnown')}
      >
        {t('week.notComputed')}
      </div>
    );
  }
  const excluded = stats.count > 0 && stats.runs === 0;
  const title = [
    t('week.title', { chain: lane.chain, day: shortDay(stats.key, true), count: stats.count }),
    stats.skipped ? t('week.titleSkipped', { count: stats.skipped, reasons: stats.reasons.join('; ') }) : '',
    !stats.complete ? t('week.titlePartial') : ''
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <div
      className={cn(
        'flex h-full flex-col justify-center gap-1 rounded-[6px] px-2 py-1.5',
        excluded ? 'border border-dashed border-line-strong' : 'bg-tile/60'
      )}
      style={excluded ? hatch : undefined}
      title={title}
    >
      <HourMatrix stats={stats} tone={tone} />
      <div className="flex min-w-0 items-baseline gap-1.5 text-[10.5px] leading-3">
        {stats.count === 0 ? (
          <span className="text-fg-3">{t('week.none')}</span>
        ) : excluded ? (
          <span className="truncate text-fg-2">
            {t('week.excluded')}
            {calendarOf(stats.reasons)}
          </span>
        ) : (
          <>
            <span className="tabular font-semibold text-fg">{count(stats.count)}</span>
            <span className="tabular truncate text-fg-3">
              {stats.first !== undefined && time(new Date(stats.first), lane.tz)}
              {stats.last !== undefined && stats.last !== stats.first && `–${time(new Date(stats.last), lane.tz)}`}
            </span>
          </>
        )}
        {!stats.complete && <span className="text-warning">+?</span>}
      </div>
      {(stats.skipped > 0 && !excluded) || deadlines.length ? (
        <div className="flex min-w-0 items-center gap-1.5 text-[10px] leading-3 text-fg-3">
          {stats.skipped > 0 && !excluded && (
            <span className="truncate">{t('week.skipped', { count: stats.skipped })}</span>
          )}
          {deadlines.length > 2 ? (
            <span className="flex shrink-0 items-center gap-1 text-warning" title={t('week.dueTitle')}>
              <DeadlineMark size={5} />
              {t('week.due', { count: deadlines.length })}
            </span>
          ) : (
            deadlines.map(d => (
              <span key={`${d.id}${d.at}`} className="flex shrink-0 items-center gap-1 text-warning">
                <DeadlineMark size={5} />
                {time(new Date(d.at), lane.tz)}
              </span>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

/** What the marks of a cell say, in words: why occurrences are skipped and which deadlines are due. */
function cellSuffix(stats: DayStats | undefined, deadlines: { id: string; at: number }[], tz: string): string {
  const t = getT('schedules');
  const parts: string[] = [];
  if (stats && !stats.unknown) {
    if (stats.skipped)
      parts.push(t('week.skippedBecause', { reasons: stats.reasons.join('; ') || t('verdict.noReason') }));
    if (!stats.complete) parts.push(t('week.partial'));
  }
  if (deadlines.length)
    parts.push(
      t('week.deadlinesDue', {
        count: deadlines.length,
        list: deadlines.map(d => t('week.deadlineAt', { id: d.id, time: time(new Date(d.at), tz) })).join(', ')
      })
    );
  return parts.length ? `, ${parts.join(', ')}` : '';
}

export function WeekView({
  lanes,
  days,
  highlight,
  tzParam
}: {
  lanes: Lane[];
  days: string[];
  highlight?: string;
  tzParam: string;
}) {
  const rows = useMemo(
    () =>
      lanes.map(lane => {
        const stats = lane.schedules.map(s => statsByDay(s.occurrences, days, lane.tz, knownUntil(s)));
        const deadlines = days.map(key => {
          const { start, end } = dayBounds(key, lane.tz);
          return lane.deadlines.flatMap(d => within(d.due, start, end).map(o => ({ id: d.id, at: o.at })));
        });
        return { lane, stats, deadlines };
      }),
    [lanes, days]
  );
  const today = todayKey(lanes[0]?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const open = (key: string) => navigate(paths.schedules(undefined, { view: 'day', date: key, tz: tzParam }));
  const t = useT('schedules');
  const summaryId = useId();
  const columns = `${LABEL_WIDTH}px repeat(7, minmax(0, 1fr))`;
  return (
    <>
      <p id={summaryId} className="sr-only">
        {t('week.summary')}
      </p>
      <div
        className="flex flex-col border-t border-line"
        role="table"
        aria-label={t('week.table')}
        aria-describedby={summaryId}
      >
        <div className="grid border-b border-line" style={{ gridTemplateColumns: columns }} role="row">
          <div className="px-4 py-2 text-2xs text-fg-3" role="columnheader">
            {t('week.header')}
          </div>
          {days.map(key => (
            <div key={key} className="px-1.5 py-2" role="columnheader">
              <button
                type="button"
                onClick={() => open(key)}
                aria-current={key === today ? 'date' : undefined}
                className={cn(
                  'tabular rounded-[5px] px-1.5 py-0.5 text-2xs font-medium transition-colors hover:bg-tile hover:text-fg',
                  key === today ? 'bg-pill text-on-light hover:bg-pill hover:text-on-light' : 'text-fg-2'
                )}
              >
                {shortDay(key, true)}
              </button>
            </div>
          ))}
        </div>
        {rows.map(({ lane, deadlines }) =>
          lane.schedules.length ? null : (
            <div
              key={lane.chain}
              role="row"
              className="grid border-b border-line last:border-b-0"
              style={{ gridTemplateColumns: columns }}
            >
              <div className="flex min-w-0 flex-col justify-center gap-0.5 py-2 pr-2 pl-4" role="rowheader">
                <span className="truncate font-mono text-[11.5px] font-medium text-fg">{lane.chain}</span>
                <span className="pl-0 text-2xs text-fg-3">{t('week.deadlinesOnly')}</span>
              </div>
              {days.map((key, d) => (
                <div key={key} className="flex flex-wrap items-center gap-1.5 p-2 text-[10px] text-warning" role="cell">
                  {deadlines[d].map(x => (
                    <span key={`${x.id}${x.at}`} className="flex items-center gap-1">
                      <DeadlineMark size={5} />
                      <span className="sr-only">{t('week.deadlineSr', { id: x.id })}</span>
                      {time(new Date(x.at), lane.tz)}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )
        )}
        {rows.map(({ lane, stats, deadlines }) =>
          lane.schedules.map((s, i) => (
            <div
              key={s.key}
              role="row"
              className={cn(
                'grid border-b border-line last:border-b-0',
                highlight === lane.chain && 'bg-accent-soft/40'
              )}
              style={{ gridTemplateColumns: columns }}
            >
              <div className="flex min-w-0 flex-col justify-center gap-0.5 py-2 pr-2 pl-4" role="rowheader">
                <a href={paths.chain(lane.chain)} className="flex min-w-0 items-center gap-2 hover:underline">
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-[2px]"
                    style={{ background: seriesFill[lane.tone] }}
                  />
                  <span className="truncate font-mono text-[11.5px] font-medium text-fg">{lane.chain}</span>
                </a>
                <span className="truncate pl-4 font-mono text-2xs text-fg-3">{s.error ? s.id : s.rule}</span>
                {lane.disabled && <span className="pl-4 text-2xs text-warning">{t('week.disabled')}</span>}
              </div>
              {days.map((key, d) => (
                <div key={key} className="p-1" role="cell">
                  {/* The name is the visible text between a prefix (chain, day) and a suffix (what the marks say). */}
                  <button
                    type="button"
                    onClick={() => open(key)}
                    className="relative block h-full min-h-[62px] w-full rounded-[6px] text-left outline-offset-1 hover:ring-1 hover:ring-line-strong"
                  >
                    <span className="sr-only">
                      {t('week.cellPrefix', { chain: lane.chain, day: shortDay(key, true) })}{' '}
                    </span>
                    <Cell lane={lane} schedule={s} stats={stats[i].get(key)} deadlines={i === 0 ? deadlines[d] : []} />
                    <span className="sr-only">
                      {cellSuffix(stats[i].get(key), i === 0 ? deadlines[d] : [], lane.tz)}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </>
  );
}
