/**
 * Days, weeks and months in a time zone, as instants. A day is from its wall-clock 00:00 to the next one, so a
 * day with a DST change lasts 23 or 25 hours, and the views place times by instant, never by wall-clock hour.
 * Day keys are `YYYY-MM-DD` in the zone.
 */
import { formatDate } from '../../i18n/index.ts';
import { dayKey, localTimeZone } from '../../lib/format.ts';

export type ScheduleView = 'list' | 'day' | 'week' | 'month';

/** Which zone times are shown in: the browser's, one chosen zone, or each chain's own. */
export type ZoneChoice = { kind: 'local' } | { kind: 'chain' } | { kind: 'zone'; tz: string };

export const HOUR = 3_600_000;
export const DAY = 86_400_000;

const partsCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23'
    });
    partsCache.set(tz, f);
  }
  return f;
}

/** Wall-clock fields of an instant in a zone. */
export function wallClock(
  at: number,
  tz: string
): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const p: Record<string, string> = {};
  for (const part of formatter(tz).formatToParts(new Date(at))) p[part.type] = part.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}

/** Offset of a zone at an instant, in ms (wall clock minus UTC). */
function offsetAt(at: number, tz: string): number {
  const w = wallClock(at, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(at / 1000) * 1000;
}

/**
 * The first instant of a wall-clock time in a zone. A time that does not exist (in a DST gap) gives the first
 * instant after the gap.
 */
export function instantOf(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let guess = wall - offsetAt(wall, tz);
  guess = wall - offsetAt(guess, tz);
  // Two instants can show this wall time (the repeated hour): take the earlier one.
  const earlier = guess - HOUR;
  const e = wallClock(earlier, tz);
  if (e.y === y && e.mo === mo && e.d === d && e.h === h && e.mi === mi) return earlier;
  return guess;
}

export function isValidZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function zoneOfChoice(choice: ZoneChoice, chainTz: string | undefined): string {
  if (choice.kind === 'zone') return choice.tz;
  if (choice.kind === 'chain') return chainTz && isValidZone(chainTz) ? chainTz : localTimeZone;
  return localTimeZone;
}

// ───────────────────────────── Day keys ─────────────────────────────

export function parseKey(key: string): { y: number; mo: number; d: number } {
  const [y, mo, d] = key.split('-').map(Number);
  return { y, mo, d };
}

export function addDays(key: string, days: number): string {
  const { y, mo, d } = parseKey(key);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

export function addMonths(key: string, months: number): string {
  const { y, mo } = parseKey(key);
  return new Date(Date.UTC(y, mo - 1 + months, 1)).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(key: string): number {
  const { y, mo, d } = parseKey(key);
  return (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7;
}

export function isKey(text: string | undefined): text is string {
  return Boolean(text && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)));
}

export function todayKey(tz: string): string {
  return dayKey(new Date(), tz);
}

/** Instants of the start of a day and of the next day, in a zone. */
export function dayBounds(key: string, tz: string): { start: number; end: number } {
  const a = parseKey(key);
  const b = parseKey(addDays(key, 1));
  return { start: instantOf(a.y, a.mo, a.d, 0, 0, tz), end: instantOf(b.y, b.mo, b.d, 0, 0, tz) };
}

/** The days of a view: one for a day, Monday to Sunday for a week, whole weeks around the month for a month. */
export function daysOf(view: ScheduleView, key: string): string[] {
  if (view === 'week') {
    const monday = addDays(key, -weekdayOf(key));
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }
  if (view === 'month') {
    const first = `${key.slice(0, 7)}-01`;
    const next = addMonths(first, 1);
    const start = addDays(first, -weekdayOf(first));
    const out: string[] = [];
    for (let k = start; out.length < 42; k = addDays(k, 1)) {
      if (k >= next && weekdayOf(k) === 0) break;
      out.push(k);
    }
    return out;
  }
  return [key];
}

/** The days whose occurrences count (a month view shows whole weeks but covers its month). */
export function coveredDays(view: ScheduleView, key: string): string[] {
  if (view !== 'month') return daysOf(view, key);
  const month = key.slice(0, 7);
  return daysOf(view, key).filter(k => k.startsWith(month));
}

/** Instants covering some days in several zones: what to ask the server for. */
export function spanOf(days: string[], zones: string[]): { start: number; end: number } {
  let start = Infinity;
  let end = -Infinity;
  for (const tz of zones.length ? zones : [localTimeZone]) {
    start = Math.min(start, dayBounds(days[0], tz).start);
    end = Math.max(end, dayBounds(days[days.length - 1], tz).end);
  }
  return { start, end };
}

/** One step back or forward: a day, a week or a month. */
export function shift(view: ScheduleView, key: string, step: number): string {
  if (view === 'week') return addDays(key, 7 * step);
  if (view === 'month') return addMonths(key, step);
  return addDays(key, step);
}

/** A day key in words, in the active language (the key is a calendar date: formatted in UTC). */
const label = (key: string, options: Intl.DateTimeFormatOptions) =>
  formatDate(new Date(`${key}T12:00:00Z`), options, 'UTC');

/** `Thu, 10 Dec 2026`, `7 – 13 Dec 2026`, `December 2026` / `jue, 10 dic 2026`, `7 – 13 dic 2026`, `diciembre de 2026`. */
export function periodLabel(view: ScheduleView, key: string): string {
  if (view === 'month') return label(key, { month: 'long', year: 'numeric' });
  if (view === 'week') {
    const days = daysOf('week', key);
    const a = days[0];
    const b = days[6];
    const sameMonth = a.slice(0, 7) === b.slice(0, 7);
    const sameYear = a.slice(0, 4) === b.slice(0, 4);
    const first = label(a, sameMonth ? { day: 'numeric' } : sameYear ? { day: 'numeric', month: 'short' } : {});
    return `${sameMonth || sameYear ? first : label(a, { day: 'numeric', month: 'short', year: 'numeric' })} – ${label(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  return label(key, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** The period as a heading: `December 2026` / `Diciembre de 2026` (a month name is lowercase in Spanish). */
export function periodHeading(view: ScheduleView, key: string): string {
  const text = periodLabel(view, key);
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/** `Thu 10`, `Mon 7 Dec` / `jue 10`, `lun, 7 dic`. */
export function shortDay(key: string, withMonth = false): string {
  return label(
    key,
    withMonth ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' }
  );
}

/** Hour ticks of a day: one per elapsed hour, labelled with the wall-clock hour (so DST shows as 01 03 or 02 02). */
export function hourTicks(key: string, tz: string): { at: number; hour: number }[] {
  const { start, end } = dayBounds(key, tz);
  const out: { at: number; hour: number }[] = [];
  for (let at = start; at < end; at += HOUR) out.push({ at, hour: wallClock(at, tz).h });
  return out;
}

/** Parses a Runnerty duration: `90s`, `15m`, `2h`, `1d`, or milliseconds. */
export function durationMs(text: string | number | undefined): number | undefined {
  if (text === undefined || text === '') return undefined;
  if (typeof text === 'number') return text;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)?\s*$/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  const unit = (m[2] ?? 'ms').toLowerCase();
  return n * (unit === 'd' ? DAY : unit === 'h' ? HOUR : unit === 'm' ? 60_000 : unit === 's' ? 1000 : 1);
}
