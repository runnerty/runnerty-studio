/**
 * The answer of `POST /api/schedules/occurrences` arranged for the views: one lane per chain, its schedules and
 * deadlines with instants, and counts per day and per hour in the zone the lane is shown in. What the engine did
 * not compute (a schedule with an error, the part after `truncatedAt`) is kept apart: never counted as zero.
 */
import { DISABLED_OCCURRENCE_REASON } from '../../../shared/api.ts';
import type { ChainOccurrences, OccurrencesResult, ScheduleOccurrence } from '../../../shared/api.ts';
import type { SeriesTone } from '../../ui/index.ts';
import { dayKey, number } from '../../lib/format.ts';
import { getT, serverError } from '../../i18n/index.ts';
import { dayBounds, durationMs, wallClock } from './period.ts';

export interface Occ {
  at: number;
  iso: string;
  runs: boolean;
  reasons: string[];
  /** False when the calendars were not checked for it (`runs` is then not known). */
  checked: boolean;
}

export interface LaneSchedule {
  key: string;
  trigger: number;
  id: string;
  rule: string;
  tz?: string;
  description: string;
  deadline?: string;
  deadlineMs?: number;
  occurrences: Occ[];
  /** The last occurrence the server gave when it stopped at its limit: nothing after it is known. */
  truncatedAt?: number;
  error?: string;
}

export interface LaneDeadline {
  key: string;
  id: string;
  rule: string;
  tz?: string;
  within?: string;
  due: Occ[];
  truncatedAt?: number;
  error?: string;
}

export interface Lane {
  chain: string;
  disabled: boolean;
  /** The zone the lane is drawn in. */
  tz: string;
  tone: SeriesTone;
  schedules: LaneSchedule[];
  deadlines: LaneDeadline[];
}

export const LANE_TONES: SeriesTone[] = ['accent', 'cyan', 'white', 'info', 'end', 'warning'];

function occ(list: ScheduleOccurrence[]): Occ[] {
  return list
    .map(o => ({
      at: Date.parse(o.at),
      iso: o.at,
      runs: o.runs,
      reasons: (o.reasons ?? []).map(reason =>
        reason === DISABLED_OCCURRENCE_REASON ? getT('schedules')('reason.chainDisabled') : reason
      ),
      checked: o.checked !== false
    }))
    .filter(o => !Number.isNaN(o.at))
    .sort((a, b) => a.at - b.at);
}

function at(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? undefined : t;
}

export function lanesOf(result: OccurrencesResult, zoneOf: (chain: ChainOccurrences) => string): Lane[] {
  return result.chains.map((c, i) => ({
    chain: c.chain,
    disabled: c.disabled === true,
    tz: zoneOf(c),
    tone: LANE_TONES[i % LANE_TONES.length],
    schedules: c.schedules.map(s => ({
      key: `${c.chain}#${s.trigger}`,
      trigger: s.trigger,
      id: s.id,
      rule: s.rule,
      tz: s.tz,
      description: s.description,
      deadline: s.deadline,
      deadlineMs: durationMs(s.deadline),
      occurrences: occ(s.occurrences ?? []),
      truncatedAt: at(s.truncatedAt),
      // (in the active language: the lanes are built again when it changes)
      error: serverError('schedules', s)
    })),
    deadlines: c.deadlines.map((d, j) => ({
      key: `${c.chain}#deadline#${d.id || j}`,
      id: d.id,
      rule: d.at,
      tz: d.tz,
      within: d.within,
      due: occ(d.due ?? []),
      truncatedAt: at(d.truncatedAt),
      error: serverError('schedules', d)
    }))
  }));
}

/** The zone of a chain: the one of its first schedule (deadlines have their own). */
export function chainZone(chain: ChainOccurrences): string | undefined {
  return chain.schedules.find(s => s.tz)?.tz ?? chain.deadlines.find(d => d.tz)?.tz;
}

/**
 * Until when a list is known: `Infinity` when complete, the truncation instant when it stopped at the limit,
 * `-Infinity` when it could not be computed at all.
 */
export function knownUntil(item: { truncatedAt?: number; error?: string }): number {
  if (item.error) return -Infinity;
  return item.truncatedAt ?? Infinity;
}

export interface DayStats {
  key: string;
  count: number;
  runs: number;
  skipped: number;
  first?: number;
  last?: number;
  /** Occurrences per wall-clock hour 0–23 in the lane's zone. */
  hours: number[];
  /** Reasons of the skipped ones, deduplicated. */
  reasons: string[];
  /** False when part of the day is after what the server computed. */
  complete: boolean;
  /** True when nothing of the day was computed. */
  unknown: boolean;
}

/** Occurrences of a list grouped by day in a zone, for the given days. */
export function statsByDay(list: Occ[], days: string[], tz: string, until: number): Map<string, DayStats> {
  const out = new Map<string, DayStats>();
  for (const key of days) {
    const { start, end } = dayBounds(key, tz);
    out.set(key, {
      key,
      count: 0,
      runs: 0,
      skipped: 0,
      hours: Array.from({ length: 24 }, () => 0),
      reasons: [],
      complete: until >= end - 1,
      unknown: until < start
    });
  }
  for (const o of list) {
    const stats = out.get(dayKey(new Date(o.at), tz));
    if (!stats) continue;
    stats.count++;
    if (o.runs) stats.runs++;
    else {
      stats.skipped++;
      for (const r of o.reasons) if (!stats.reasons.includes(r)) stats.reasons.push(r);
    }
    stats.first = stats.first === undefined ? o.at : Math.min(stats.first, o.at);
    stats.last = stats.last === undefined ? o.at : Math.max(stats.last, o.at);
    stats.hours[wallClock(o.at, tz).h]++;
  }
  return out;
}

/** Above this many occurrences in a day, a schedule is drawn as a density strip (count per hour). */
export const DENSE_FROM = 48;

/** Occurrences within `[start, end)`. Lists are sorted, so this is two binary searches. */
export function within(list: Occ[], start: number, end: number): Occ[] {
  const lo = lowerBound(list, start);
  const hi = lowerBound(list, end);
  return list.slice(lo, hi);
}

function lowerBound(list: Occ[], t: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].at < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** `5,000` / `5.000`. */
export function count(n: number): string {
  return number(n);
}
