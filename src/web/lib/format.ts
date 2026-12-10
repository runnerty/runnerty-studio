/** Dates and numbers as the Studio writes them. Everything is explicit about its time zone. */

export const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz ?? ''}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: tz });
    } catch {
      f = new Intl.DateTimeFormat('en-GB', options); // unknown zone: local
    }
    cache.set(key, f);
  }
  return f;
}

/** `Thu 11 Dec, 07:00` in a zone (local when omitted). */
export function dateTime(iso: string | Date, tz?: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return fmt(tz, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
    .format(d)
    .replace(/,? (\d\d:\d\d)$/, ', $1');
}

/** `07:00`. */
export function time(iso: string | Date, tz?: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

/** `Thu 11 Dec`. */
export function day(iso: string | Date, tz?: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return fmt(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

/** `2026-12-11` of a date in a zone: a key to group by day. */
export function dayKey(iso: string | Date, tz?: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const parts = fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Hour 0–23 of a date in a zone. */
export function hourIn(iso: string | Date, tz?: string): number {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return Number(fmt(tz, { hour: '2-digit', hourCycle: 'h23' }).format(d));
}

/** Short zone name at a date: `CET`, `GMT+1`. */
export function zoneName(iso: string | Date, tz?: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return (
    fmt(tz, { timeZoneName: 'short' })
      .formatToParts(d)
      .find(p => p.type === 'timeZoneName')?.value ??
    tz ??
    ''
  );
}

/** `in 12 min`, `in 3 h`, `in 4 days`, `2 min ago`. */
export function relative(iso: string | Date, now = Date.now()): string {
  const d = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime();
  const diff = d - now;
  const abs = Math.abs(diff);
  const minute = 60_000;
  let text: string;
  // Round to whole minutes first, then split: rounding the parts apart gives "1 h 60 min".
  const minutes = Math.round(abs / minute);
  if (abs < minute) text = 'less than a minute';
  else if (minutes < 60) text = `${minutes} min`;
  else if (minutes < 36 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    text = m && h < 10 ? `${h} h ${m} min` : `${h} h`;
  } else text = `${Math.round(minutes / (24 * 60))} days`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** `Today`, `Tomorrow` or `Thu 10`, in a zone (local when omitted). */
export function dayWord(iso: string | Date, tz?: string): string {
  const key = dayKey(iso, tz);
  const now = new Date();
  if (key === dayKey(now, tz)) return 'Today';
  if (key === dayKey(new Date(now.getTime() + 86_400_000), tz)) return 'Tomorrow';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return fmt(tz, { weekday: 'short', day: 'numeric' }).format(d);
}
