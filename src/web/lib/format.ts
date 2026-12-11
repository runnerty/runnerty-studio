/**
 * Dates and numbers as the Studio writes them, in the active language (i18n/). Everything is explicit about its
 * time zone. The examples are English / Spanish.
 */
import { dateTimeFormat, formatDuration, formatList, formatNumber, formatRelative, getT } from '../i18n/index.ts';

export const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const t = getT('format');

function toDate(iso: string | Date): Date {
  return typeof iso === 'string' ? new Date(iso) : iso;
}

/** Formatters for parsing parts (day keys, hours): the same in every language. */
const partsCache = new Map<string, Intl.DateTimeFormat>();
function partsFormat(tz: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz ?? ''}|${JSON.stringify(options)}`;
  let f = partsCache.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: tz });
    } catch {
      f = new Intl.DateTimeFormat('en-GB', options); // unknown zone: local
    }
    partsCache.set(key, f);
  }
  return f;
}

/** `Thu 11 Dec, 07:00` / `jue, 11 dic, 07:00` in a zone (local when omitted). */
export function dateTime(iso: string | Date, tz?: string): string {
  return dateTimeFormat(
    { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    tz
  )
    .format(toDate(iso))
    .replace(/,? (\d\d:\d\d)$/, ', $1');
}

/** `11 Dec 2026, 07:40` / `11 dic 2026, 07:40` in a zone (local when omitted): a date that may be far away. */
export function fullDateTime(iso: string | Date, tz?: string): string {
  return dateTimeFormat(
    { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    tz
  )
    .format(toDate(iso))
    .replace(/,? (\d\d:\d\d)$/, ', $1');
}

/** `07:00`. */
export function time(iso: string | Date, tz?: string): string {
  return dateTimeFormat({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, tz).format(toDate(iso));
}

/** `Thu 11 Dec` / `jue, 11 dic`. */
export function day(iso: string | Date, tz?: string): string {
  return dateTimeFormat({ weekday: 'short', day: 'numeric', month: 'short' }, tz).format(toDate(iso));
}

/** `2026-12-11` of a date in a zone: a key to group by day. */
export function dayKey(iso: string | Date, tz?: string): string {
  const parts = partsFormat(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(toDate(iso));
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Hour 0–23 of a date in a zone. */
export function hourIn(iso: string | Date, tz?: string): number {
  return Number(partsFormat(tz, { hour: '2-digit', hourCycle: 'h23' }).format(toDate(iso)));
}

/** Short zone name at a date: `CET`, `GMT+1`. */
export function zoneName(iso: string | Date, tz?: string): string {
  return (
    dateTimeFormat({ timeZoneName: 'short' }, tz)
      .formatToParts(toDate(iso))
      .find(p => p.type === 'timeZoneName')?.value ??
    tz ??
    ''
  );
}

/** `in 12 min`, `in 3 h`, `in 4 days`, `2 min ago` / `dentro de 12 min`, `hace 2 min`. */
export function relative(iso: string | Date, now = Date.now()): string {
  return formatRelative(iso, now);
}

/** `850 ms`, `1.2 s` / `1,2 s`, `48 s`, `3 min 05 s`, `1 h 02 min`. */
export function duration(ms: number): string {
  return formatDuration(ms);
}

/** `1,018` / `1.018`. */
export function number(n: number, options?: Intl.NumberFormatOptions): string {
  return formatNumber(n, options);
}

/** `a, b and c` / `a, b y c`. */
export function list(items: readonly string[], type?: Intl.ListFormatType): string {
  return formatList(items, type);
}

/**
 * `3 files`: English only, kept for the code not translated yet. Use a plural message instead
 * (`t('count.files', { count })` of the `common` namespace).
 * @deprecated
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** `Today`, `Tomorrow` or `Thu 10` / `Hoy`, `Mañana` o `jue 10`, in a zone (local when omitted). */
export function dayWord(iso: string | Date, tz?: string): string {
  const key = dayKey(iso, tz);
  const now = new Date();
  if (key === dayKey(now, tz)) return t('day.today');
  if (key === dayKey(new Date(now.getTime() + 86_400_000), tz)) return t('day.tomorrow');
  return dateTimeFormat({ weekday: 'short', day: 'numeric' }, tz).format(toDate(iso));
}
