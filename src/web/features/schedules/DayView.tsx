/**
 * One day, one lane per chain, hours across. Times are placed by instant from the day's 00:00 to the next one in
 * the lane's zone, so a 23 or 25 hour day (DST) is drawn as it is, with its hour labels (01 03, 02 02). A schedule
 * with more than DENSE_FROM occurrences in the day is drawn as a density strip (count per hour as a dot matrix):
 * every occurrence is counted, none is dropped; a click on an hour lists them.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { cn, seriesFill } from '../../ui/index.ts';
import { paths } from '../../app/router.ts';
import { time, zoneName } from '../../lib/format.ts';
import { useT } from '../../i18n/index.ts';
import { DENSE_FROM, knownUntil, within } from './model.ts';
import type { Lane, LaneDeadline, LaneSchedule, Occ } from './model.ts';
import { DeadlineMark, SlotPopover, hatch } from './marks.tsx';
import { HOUR, dayBounds, hourTicks, shortDay } from './period.ts';

const LABEL_WIDTH = 236;

interface Frame {
  key: string;
  tz: string;
  start: number;
  end: number;
  ticks: { at: number; hour: number }[];
}

function frameOf(key: string, tz: string): Frame {
  const { start, end } = dayBounds(key, tz);
  return { key, tz, start, end, ticks: hourTicks(key, tz) };
}

const pct = (frame: Frame, t: number) => ((t - frame.start) / (frame.end - frame.start)) * 100;
const hh = (h: number) => String(h).padStart(2, '0');

function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** The faint hour lines and the "now" line behind a track. */
function TrackBackground({ frame, now }: { frame: Frame; now: number }) {
  return (
    <>
      {frame.ticks.map((tick, i) =>
        i === 0 ? null : (
          <span
            key={tick.at}
            aria-hidden="true"
            className={cn('absolute inset-y-0 w-px', tick.hour % 6 === 0 ? 'bg-line-strong' : 'bg-line')}
            style={{ left: `${pct(frame, tick.at)}%` }}
          />
        )
      )}
      {now >= frame.start && now < frame.end && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 z-10 w-px bg-accent shadow-[0_0_8px_color-mix(in_srgb,var(--rs-accent)_70%,transparent)]"
          style={{ left: `${pct(frame, now)}%` }}
        />
      )}
    </>
  );
}

function Axis({ frame, now }: { frame: Frame; now: number }) {
  const zones = frame.ticks.map(t => zoneName(new Date(t.at), frame.tz));
  return (
    <div className="relative h-9" aria-hidden="true">
      {frame.ticks.map((tick, i) => {
        const changed = i > 0 && zones[i] !== zones[i - 1];
        return (
          <Fragment key={tick.at}>
            <span
              className={cn(
                'tabular absolute bottom-1.5 -translate-x-1/2 text-[10px] leading-none',
                changed ? 'font-semibold text-warning' : tick.hour % 3 === 0 ? 'text-fg-2' : 'text-fg-3'
              )}
              style={{ left: `${pct(frame, tick.at) + 50 / frame.ticks.length}%` }}
            >
              {hh(tick.hour)}
            </span>
            {changed && (
              <span
                className="absolute top-1 -translate-x-1/2 whitespace-nowrap rounded-[3px] bg-warning-soft px-1 text-[9px] font-semibold leading-3 text-warning"
                style={{ left: `${pct(frame, tick.at)}%` }}
              >
                {zones[i]}
              </span>
            )}
          </Fragment>
        );
      })}
      {now >= frame.start && now < frame.end && (
        <span
          className="absolute top-1 z-10 -translate-x-1/2 rounded-[3px] bg-accent px-1 text-[9px] font-semibold leading-3 text-accent-fg"
          style={{ left: `${pct(frame, now)}%` }}
        >
          {time(new Date(now), frame.tz)}
        </span>
      )}
    </div>
  );
}

/** What is after the last computed instant: hatched with why. */
function NotComputed({ frame, from, text }: { frame: Frame; from: number; text: string }) {
  const left = Math.max(0, pct(frame, from));
  return (
    <div
      className="absolute inset-y-1 right-0 z-[5] flex items-center justify-center overflow-hidden rounded-[4px] border border-dashed border-line-strong"
      style={{ left: `${left}%`, ...hatch }}
      title={text}
    >
      <span className="truncate rounded-[3px] bg-card/90 px-1.5 text-2xs text-fg-2">{text}</span>
    </div>
  );
}

function hourOf(frame: Frame, t: number): { at: number; hour: number } {
  const index = Math.min(frame.ticks.length - 1, Math.max(0, Math.floor((t - frame.start) / HOUR)));
  return frame.ticks[index];
}

function slotTitle(lane: Lane, frame: Frame, at: number): string {
  return `${lane.chain} · ${time(new Date(at), frame.tz)}–${time(new Date(Math.min(at + HOUR, frame.end)), frame.tz)} ${zoneName(new Date(at), frame.tz)}`;
}

function ScheduleTrack({
  lane,
  schedule,
  frame,
  now,
  deadlinesOfDay
}: {
  lane: Lane;
  schedule: LaneSchedule;
  frame: Frame;
  now: number;
  deadlinesOfDay: { id: string; at: number; within?: string }[];
}) {
  const t = useT('schedules');
  const until = knownUntil(schedule);
  const day = useMemo(() => within(schedule.occurrences, frame.start, frame.end), [schedule, frame]);
  const dense = day.length > DENSE_FROM;
  const byHour = useMemo(() => {
    const map = new Map<number, Occ[]>();
    for (const o of day) {
      const slot = hourOf(frame, o.at).at;
      const list = map.get(slot) ?? [];
      list.push(o);
      map.set(slot, list);
    }
    return map;
  }, [day, frame]);
  const tone = seriesFill[lane.tone];
  const notComputed =
    until < frame.end - 1
      ? schedule.error
        ? t('day.notComputedError')
        : t('day.notComputedAfter', { time: time(new Date(until), frame.tz) })
      : null;
  const deadlinesIn = (slot: number) => deadlinesOfDay.filter(d => d.at >= slot && d.at < slot + HOUR);

  return (
    <div className={cn('relative', dense ? 'h-11' : 'h-8')}>
      <TrackBackground frame={frame} now={now} />
      {dense
        ? frame.ticks.map(tick => {
            if (tick.at > until) return null;
            const list = byHour.get(tick.at) ?? [];
            const width = pct(frame, Math.min(tick.at + HOUR, frame.end)) - pct(frame, tick.at);
            return (
              <SlotPopover
                key={tick.at}
                label={t('day.slotLabel', { slot: slotTitle(lane, frame, tick.at), count: list.length })}
                title={slotTitle(lane, frame, tick.at)}
                subtitle={schedule.rule}
                occurrences={list}
                tz={frame.tz}
                deadlineMs={schedule.deadlineMs}
                deadlines={deadlinesIn(tick.at)}
                trigger={
                  <button
                    type="button"
                    className="absolute inset-y-0.5 flex flex-col items-center justify-center gap-0.5 rounded-[4px] hover:bg-tile-hover focus-visible:bg-tile-hover"
                    style={{ left: `${pct(frame, tick.at)}%`, width: `${width}%` }}
                  >
                    <HourDots list={list} tone={tone} />
                    <span className="tabular text-[9.5px] leading-none text-fg-3">{list.length || ''}</span>
                  </button>
                }
              />
            );
          })
        : day.map(o => {
            if (o.at > until) return null;
            const slot = hourOf(frame, o.at).at;
            const end = schedule.deadlineMs !== undefined ? Math.min(o.at + schedule.deadlineMs, frame.end) : 0;
            return (
              <Fragment key={o.iso}>
                {schedule.deadlineMs !== undefined && o.runs && (
                  <span
                    aria-hidden="true"
                    className="absolute top-[calc(50%+6px)] h-1.5 rounded-b-[2px] border-x border-b border-warning/60"
                    style={{ left: `${pct(frame, o.at)}%`, width: `max(4px, ${pct(frame, end) - pct(frame, o.at)}%)` }}
                  />
                )}
                <SlotPopover
                  label={
                    o.runs
                      ? t('day.occurrenceLabel', { chain: lane.chain, time: time(o.iso, frame.tz) })
                      : t('day.occurrenceLabelSkipped', {
                          chain: lane.chain,
                          time: time(o.iso, frame.tz),
                          reasons: o.reasons.join('; ')
                        })
                  }
                  title={slotTitle(lane, frame, slot)}
                  subtitle={schedule.rule}
                  occurrences={byHour.get(slot) ?? [o]}
                  tz={frame.tz}
                  deadlineMs={schedule.deadlineMs}
                  deadlines={deadlinesIn(slot)}
                  trigger={
                    <button
                      type="button"
                      title={`${time(o.iso, frame.tz)} ${zoneName(o.iso, frame.tz)}${o.runs ? '' : ` · ${t('day.occurrenceSkipped', { reasons: o.reasons.join('; ') || t('verdict.noReason') })}`}`}
                      className="absolute top-1/2 z-[6] flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[3px] hover:bg-tile-hover"
                      style={{ left: `${pct(frame, o.at)}%` }}
                    >
                      <span
                        className="block size-2.5 rounded-[2px]"
                        style={o.runs ? { background: tone } : { boxShadow: `inset 0 0 0 1.5px ${tone}` }}
                      />
                    </button>
                  }
                />
              </Fragment>
            );
          })}
      {notComputed && <NotComputed frame={frame} from={Math.max(until, frame.start)} text={notComputed} />}
    </div>
  );
}

/** Up to 12 squares (3 × 4) for the occurrences of an hour; scaled when there are more, and the count says it. */
function HourDots({ list, tone }: { list: Occ[]; tone: string }) {
  const cap = 12;
  const runs = list.filter(o => o.runs).length;
  const skipped = list.length - runs;
  const scale = list.length > cap ? cap / list.length : 1;
  const lit = Math.round(runs * scale);
  const hollow = Math.min(cap - lit, Math.round(skipped * scale) || (skipped ? 1 : 0));
  return (
    <svg width={4 * 4 + 3 * 2} height={3 * 4 + 2 * 2} aria-hidden="true">
      {Array.from({ length: cap }, (_, i) => {
        const r = 2 - Math.floor(i / 4);
        const c = i % 4;
        const on = i < lit;
        const off = !on && i < lit + hollow;
        return (
          <rect
            key={i}
            x={c * 6}
            y={r * 6}
            width={4}
            height={4}
            rx={0.8}
            fill={on ? tone : off ? 'transparent' : 'color-mix(in srgb, var(--rs-ink) 5%, transparent)'}
            stroke={off ? tone : 'none'}
            strokeWidth={off ? 1 : 0}
          />
        );
      })}
    </svg>
  );
}

function DeadlineTrack({ frame, now, deadlines }: { frame: Frame; now: number; deadlines: LaneDeadline[] }) {
  const t = useT('schedules');
  const due = deadlines.flatMap(d => {
    const until = knownUntil(d);
    return within(d.due, frame.start, frame.end)
      .filter(o => o.at <= until)
      .map(o => ({ d, o }));
  });
  // Many due times in a day (a deadline every few seconds): a count per hour, as for a dense schedule.
  const dense = due.length > DENSE_FROM;
  return (
    <div className="relative h-6">
      <TrackBackground frame={frame} now={now} />
      {dense
        ? frame.ticks.map(tick => {
            const n = due.filter(x => x.o.at >= tick.at && x.o.at < tick.at + HOUR).length;
            if (!n) return null;
            const width = pct(frame, Math.min(tick.at + HOUR, frame.end)) - pct(frame, tick.at);
            return (
              <span
                key={tick.at}
                className="absolute inset-y-0 flex items-center justify-center gap-1"
                style={{ left: `${pct(frame, tick.at)}%`, width: `${width}%` }}
                title={t('day.deadlinesBetween', {
                  count: n,
                  from: time(new Date(tick.at), frame.tz),
                  to: time(new Date(Math.min(tick.at + HOUR, frame.end)), frame.tz),
                  zone: zoneName(new Date(tick.at), frame.tz)
                })}
              >
                <DeadlineMark size={6} />
                <span className="tabular text-[9.5px] text-warning">
                  <span className="sr-only">
                    {t('day.deadlinesBetweenSr', { time: time(new Date(tick.at), frame.tz) })}{' '}
                  </span>
                  {n}
                </span>
              </span>
            );
          })
        : due.map(({ d, o }) => (
            <span
              key={`${d.key}${o.iso}`}
              className="absolute top-1/2 z-[6] flex -translate-y-1/2 items-center gap-1"
              style={{ left: `calc(${pct(frame, o.at)}% - 4px)` }}
              title={`${
                d.within
                  ? t('day.deadlineTitleWithin', {
                      id: d.id,
                      time: time(o.iso, frame.tz),
                      zone: zoneName(o.iso, frame.tz),
                      within: d.within
                    })
                  : t('day.deadlineTitle', { id: d.id, time: time(o.iso, frame.tz), zone: zoneName(o.iso, frame.tz) })
              }${o.checked ? '' : ` ${t('day.deadlineNotChecked')}`}`}
            >
              <DeadlineMark size={8} />
              <span className="sr-only">
                {t('day.deadlineSr', { id: d.id, time: time(o.iso, frame.tz), zone: zoneName(o.iso, frame.tz) })}
              </span>
              {due.length <= 12 && (
                <span aria-hidden="true" className="whitespace-nowrap font-mono text-[10px] text-warning">
                  {d.id}
                </span>
              )}
            </span>
          ))}
      {deadlines.some(d => knownUntil(d) < frame.end - 1) && (
        <NotComputed
          frame={frame}
          from={Math.max(Math.min(...deadlines.map(knownUntil)), frame.start)}
          text={t('day.dueNotComputed')}
        />
      )}
    </div>
  );
}

function LaneRows({ lane, frame, now, highlighted }: { lane: Lane; frame: Frame; now: number; highlighted: boolean }) {
  const t = useT('schedules');
  const dayCount = lane.schedules.reduce((n, s) => n + within(s.occurrences, frame.start, frame.end).length, 0);
  const deadlinesOfDay = lane.deadlines.flatMap(d =>
    within(d.due, frame.start, frame.end).map(o => ({ id: d.id, at: o.at, within: d.within, checked: o.checked }))
  );
  return (
    <div
      id={`lane-${lane.chain}`}
      className={cn('grid border-t border-line first:border-t-0', highlighted && 'bg-accent-soft/40')}
      style={{ gridTemplateColumns: `${LABEL_WIDTH}px minmax(0,1fr)` }}
    >
      <div className="flex min-w-0 flex-col justify-center gap-0.5 py-2 pr-3 pl-4">
        <a
          href={paths.chain(lane.chain)}
          className="flex min-w-0 items-center gap-2 text-xs font-medium text-fg hover:underline"
        >
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-[2px]"
            style={{ background: seriesFill[lane.tone] }}
          />
          <span className="truncate font-mono text-[11.5px]">{lane.chain}</span>
          {lane.disabled && <span className="text-2xs font-normal text-warning">{t('day.disabled')}</span>}
        </a>
        {lane.schedules.map(s => (
          <span key={s.key} className="flex min-w-0 items-center gap-1.5 pl-4 text-2xs text-fg-3">
            <span className="truncate font-mono">{s.error ? s.id : s.rule}</span>
            {s.deadline && (
              <span className="shrink-0 text-warning">{t('day.scheduleDeadline', { deadline: s.deadline })}</span>
            )}
          </span>
        ))}
        {/* The chip above counts the occurrences; the row says only the deadlines due, when there are. */}
        <span className="sr-only">{t('day.occurrences', { count: dayCount })}</span>
        {deadlinesOfDay.length > 0 && (
          <span className="tabular pl-4 text-2xs text-fg-3">
            {t('day.deadlinesDue', { count: deadlinesOfDay.length })}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col justify-center py-1 pr-4">
        {lane.schedules.map(s => (
          <ScheduleTrack key={s.key} lane={lane} schedule={s} frame={frame} now={now} deadlinesOfDay={deadlinesOfDay} />
        ))}
        {lane.deadlines.length > 0 && <DeadlineTrack frame={frame} now={now} deadlines={lane.deadlines} />}
      </div>
    </div>
  );
}

export function DayView({ lanes, day, highlight }: { lanes: Lane[]; day: string; highlight?: string }) {
  const t = useT('schedules');
  const now = useNow();
  const groups = useMemo(() => {
    const map = new Map<string, Lane[]>();
    for (const lane of lanes) map.set(lane.tz, [...(map.get(lane.tz) ?? []), lane]);
    return [...map.entries()].map(([tz, list]) => ({ frame: frameOf(day, tz), lanes: list }));
  }, [lanes, day]);
  return (
    <div className="flex flex-col">
      <p className="sr-only">{t('day.summary')}</p>
      {groups.map(({ frame, lanes: list }) => {
        const hours = Math.round((frame.end - frame.start) / HOUR);
        const first = zoneName(new Date(frame.start), frame.tz);
        const last = zoneName(new Date(frame.end - 1), frame.tz);
        return (
          <section
            key={frame.tz}
            aria-label={t('day.section', { day: shortDay(day, true), zone: frame.tz })}
            className="border-t border-line"
          >
            <div
              className="sticky top-0 z-20 grid bg-card/95 backdrop-blur-sm"
              style={{ gridTemplateColumns: `${LABEL_WIDTH}px minmax(0,1fr)` }}
            >
              <div className="flex min-w-0 flex-col justify-center py-1.5 pl-4 pr-3">
                <span className="truncate text-2xs font-medium text-fg-2">{frame.tz}</span>
                {/* A day of 23 or 25 hours (a clock change) says so; an ordinary one only names its zone. */}
                <span className={cn('truncate text-2xs', hours === 24 ? 'text-fg-3' : 'text-warning')}>
                  {first === last ? first : `${first} → ${last}`}
                  {hours !== 24 ? (
                    ` · ${t('day.hours', { count: hours })}`
                  ) : (
                    <span className="sr-only"> · {t('day.hours', { count: hours })}</span>
                  )}
                </span>
              </div>
              <div className="pr-4">
                <Axis frame={frame} now={now} />
              </div>
            </div>
            {list.map(lane => (
              <LaneRows key={lane.chain} lane={lane} frame={frame} now={now} highlighted={highlight === lane.chain} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
