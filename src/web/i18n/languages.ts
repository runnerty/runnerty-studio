/**
 * The languages of the Studio. English is the source of every message and the fallback; each other language is
 * one catalog per namespace under `messages/<code>/`. Adding a language: one entry here, its catalogs, its row in
 * `catalogs.ts`, and the check of `public/theme.js` (which picks the language before the first paint).
 */
export const LANGUAGES = {
  en: {
    /** Its own name: how the setting lists it, whatever the language of the page. */
    name: 'English',
    /** The locale given to `Intl` (dates, numbers, lists, plurals). en-GB: 24-hour clock, day before month. */
    intl: 'en-GB',
    /** The plural categories of `Intl.PluralRules` for it (checked by test/web/i18n-catalogs.test.ts). */
    plurals: ['one', 'other']
  },
  es: {
    name: 'Español',
    intl: 'es-ES',
    // `many` is for exact millions: "1.000.000 de ficheros".
    plurals: ['one', 'many', 'other']
  }
} as const;

export type Language = keyof typeof LANGUAGES;

/** The source language: messages are written in it, and it is what a missing translation shows. */
export const SOURCE_LANGUAGE = 'en' satisfies Language;

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[];

export type PluralCategory<L extends Language> = (typeof LANGUAGES)[L]['plurals'][number];

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
}

/**
 * The language for a list of the browser's languages (`navigator.languages`, most preferred first): the first
 * one the Studio has, by its primary subtag (`es-MX` → Spanish). The source language when none matches.
 *
 * Note: English is a language the Studio has, so `['en-US', 'es-ES']` is English.
 */
export function matchLanguage(preferred: readonly string[] | undefined): Language {
  for (const tag of preferred ?? []) {
    const primary = tag.toLowerCase().split('-')[0];
    if (isLanguage(primary)) return primary;
  }
  return SOURCE_LANGUAGE;
}
