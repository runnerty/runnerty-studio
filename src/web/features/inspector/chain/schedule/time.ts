/**
 * Time zones and dates for the schedule builder: the IANA list of the browser, the offset of a zone at a date,
 * and the conversion between an ISO date and the wall time of a zone (for date-time pickers).
 */

/** The IANA time zones the browser knows (UTC first). */
export const TIME_ZONES: readonly string[] = (() => {
  try {
    const zones = Intl.supportedValuesOf('timeZone');
    return ['UTC', ...zones.filter(zone => zone !== 'UTC')];
  } catch {
    return ['UTC', 'Europe/Madrid', 'Europe/London', 'America/New_York', 'Asia/Tokyo'];
  }
})();

/** The time zone of this browser (what "local" means here). */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

/** Whether the browser knows a time zone. */
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Minutes a zone is ahead of UTC at an instant (Europe/Madrid in winter: 60). */
export function offsetMinutes(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((wall - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** `UTC+01:00`, `UTC−05:00`, `UTC`. */
export function offsetText(zone: string, at = new Date()): string {
  if (!isZone(zone)) return '';
  const minutes = offsetMinutes(zone, at);
  if (minutes === 0) return 'UTC';
  const sign = minutes > 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `+01:00` for an ISO date. */
function isoOffset(minutes: number): string {
  if (minutes === 0) return 'Z';
  const sign = minutes > 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** The wall time (`YYYY-MM-DDTHH:MM`, for <input type="datetime-local">) of an ISO date in a zone, or null. */
export function wallTime(iso: string, zone: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || !isZone(zone)) return null;
  const shifted = new Date(date.getTime() + offsetMinutes(zone, date) * 60_000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/** An ISO date with the zone's offset (`2030-01-31T00:00:00+01:00`) for a wall time in that zone, or null. */
export function isoFromWall(wall: string, zone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(wall);
  if (!match || !isZone(zone)) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi, Number.isNaN(s) ? 0 : s);
  let offset = offsetMinutes(zone, new Date(guess));
  offset = offsetMinutes(zone, new Date(guess - offset * 60_000));
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${pad(Number.isNaN(s) ? 0 : s)}${isoOffset(offset)}`;
}

/** A date in a zone, short: `Thu 10 Dec, 19:50`. */
export function formatIn(date: Date, zone: string | undefined, withYear = false): string {
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(withYear ? { year: 'numeric' } : {})
  };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...options, ...(zone ? { timeZone: zone } : {}) }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-GB', options).format(date);
  }
}
