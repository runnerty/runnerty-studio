/**
 * `Intl` for the active language: numbers, lists, dates and plural rules, with the formatters cached. These have
 * no words of their own; the helpers that do (relative times, durations, "Today") are in format.ts.
 */
import { LANGUAGES } from './languages.ts';
import type { Language } from './languages.ts';
import { getLanguage } from './state.ts';

/** The locale given to `Intl` for a language (the active one by default): `en-GB`, `es-ES`. */
export function intlLocale(language: Language = getLanguage()): string {
  return LANGUAGES[language].intl;
}

const cache = new Map<string, unknown>();
function cached<T>(key: string, make: () => T): T {
  let value = cache.get(key) as T | undefined;
  if (value === undefined) {
    value = make();
    cache.set(key, value);
  }
  return value;
}

/** The plural category of `count` in a language: `one`, `many`, `other`… */
export function pluralCategory(count: number, language: Language = getLanguage()): Intl.LDMLPluralRule {
  return cached(`plural|${language}`, () => new Intl.PluralRules(intlLocale(language))).select(count);
}

/**
 * A number as the language writes it: `1,018` / `1.018`, `1.5` / `1,5`. Groups of thousands from 1,000 in every
 * language (Spanish's own rule groups only from 10.000, which reads as a code next to other numbers).
 */
export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}): string {
  const language = getLanguage();
  return cached(
    `number|${language}|${JSON.stringify(options)}`,
    () => new Intl.NumberFormat(intlLocale(language), { useGrouping: 'always', ...options })
  ).format(value);
}

/** `a, b and c` / `a, b y c` (`conjunction`), `a, b or c` / `a, b o c` (`disjunction`). */
export function formatList(items: readonly string[], type: Intl.ListFormatType = 'conjunction'): string {
  const language = getLanguage();
  return cached(
    `list|${language}|${type}`,
    () => new Intl.ListFormat(intlLocale(language), { type, style: 'long' })
  ).format(items);
}

/**
 * A `DateTimeFormat` of the active language in a time zone (local when omitted; an unknown zone is local too).
 * Prefer the named formats of lib/format.ts; this is for the ones they do not cover.
 */
export function dateTimeFormat(options: Intl.DateTimeFormatOptions, timeZone?: string): Intl.DateTimeFormat {
  const language = getLanguage();
  return cached(`date|${language}|${timeZone ?? ''}|${JSON.stringify(options)}`, () => {
    try {
      return new Intl.DateTimeFormat(intlLocale(language), { ...options, timeZone });
    } catch {
      return new Intl.DateTimeFormat(intlLocale(language), options);
    }
  });
}

/** A date with `Intl` options in the active language: `formatDate(d, { dateStyle: 'medium' })`. */
export function formatDate(
  date: string | number | Date,
  options: Intl.DateTimeFormatOptions,
  timeZone?: string
): string {
  return dateTimeFormat(options, timeZone).format(typeof date === 'object' ? date : new Date(date));
}
