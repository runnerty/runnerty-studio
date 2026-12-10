/**
 * Next occurrences of a five-field cron rule in a time zone, for the mock API only (the real Studio asks
 * `runnerty explain`). Supports `*`, `*\/n`, `a-b`, `a-b/n` and lists; day of month and day of week combine
 * as in cron (either matches when both are restricted).
 */

function field(spec: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const [range, stepText] = part.split('/');
    const step = stepText ? Number(stepText) : 1;
    let from = min;
    let to = max;
    if (range !== '*') {
      const [a, b] = range.split('-').map(Number);
      from = a;
      to = b === undefined || Number.isNaN(b) ? (stepText ? max : a) : b;
    }
    for (let v = from; v <= to; v += step) out.add(max === 7 && v === 7 ? 0 : v);
  }
  return out;
}

function partsIn(date: Date, tz: string): { y: number; mo: number; d: number; h: number; mi: number; dow: number } {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
    hourCycle: 'h23'
  });
  const p = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  const dows = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, dow: dows.indexOf(p.weekday) };
}

/** The instant of a wall-clock time in a zone. */
function instant(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = partsIn(new Date(guess), tz);
  const offset = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - guess;
  return new Date(guess - offset);
}

export function nextOccurrences(rule: string, tz: string, count: number, from = new Date()): Date[] {
  const fields = rule.trim().split(/\s+/);
  if (fields.length !== 5) return [];
  const minutes = [...field(fields[0], 0, 59)].sort((a, b) => a - b);
  const hours = [...field(fields[1], 0, 23)].sort((a, b) => a - b);
  const doms = field(fields[2], 1, 31);
  const months = field(fields[3], 1, 12);
  const dows = field(fields[4], 0, 7);
  const domAny = fields[2] === '*';
  const dowAny = fields[4] === '*';
  const out: Date[] = [];
  const start = partsIn(from, tz);
  let cursor = Date.UTC(start.y, start.mo - 1, start.d);
  for (let i = 0; i < 800 && out.length < count; i++, cursor += 86_400_000) {
    const day = new Date(cursor);
    const y = day.getUTCFullYear();
    const mo = day.getUTCMonth() + 1;
    const d = day.getUTCDate();
    const dow = day.getUTCDay();
    if (!months.has(mo)) continue;
    const domOk = doms.has(d);
    const dowOk = dows.has(dow);
    const dayOk = domAny && dowAny ? true : domAny ? dowOk : dowAny ? domOk : domOk || dowOk;
    if (!dayOk) continue;
    for (const h of hours) {
      for (const mi of minutes) {
        const at = instant(y, mo, d, h, mi, tz);
        if (at.getTime() <= from.getTime()) continue;
        out.push(at);
        if (out.length >= count) return out;
      }
    }
  }
  return out;
}
