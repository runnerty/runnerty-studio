/**
 * Formatting helpers with words: relative times and durations, in the active language. The Studio's named date
 * formats (`dateTime`, `day`, `time`, `dayWord`…) are in lib/format.ts, built on these and on intl.ts.
 */
import { getT } from './core.ts';
import { formatNumber } from './intl.ts';

const t = getT('format');

const MINUTE = 60_000;

/** The length of `ms` without a direction: `less than a minute`, `12 min`, `1 h 5 min`, `3 h`, `4 days`. */
export function formatSpan(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < MINUTE) return t('relative.lessThanMinute');
  // Round to whole minutes first, then split: rounding the parts apart gives "1 h 60 min".
  const minutes = Math.round(abs / MINUTE);
  if (minutes < 60) return `${formatNumber(minutes)} min`;
  if (minutes < 36 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m && h < 10 ? `${formatNumber(h)} h ${formatNumber(m)} min` : `${formatNumber(h)} h`;
  }
  return t('relative.days', { count: Math.round(minutes / (24 * 60)) });
}

/** `in 12 min` / `dentro de 12 min`, `2 min ago` / `hace 2 min`: from `now` to `date`. */
export function formatRelative(date: string | number | Date, now: number = Date.now()): string {
  const at = typeof date === 'object' ? date.getTime() : new Date(date).getTime();
  const diff = at - now;
  const time = formatSpan(diff);
  return diff >= 0 ? t('relative.future', { time }) : t('relative.past', { time });
}

/**
 * A duration as the Studio writes it: `850 ms`, `1.2 s` / `1,2 s`, `48 s`, `3 min 05 s`, `1 h 02 min`; `—` for
 * no valid duration. The units are the international symbols, the same in every language.
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${formatNumber(Math.round(ms))} ms`;
  if (ms < 10_000) return `${formatNumber(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${formatNumber(Math.floor(m / 60))} h ${String(m % 60).padStart(2, '0')} min`;
}
