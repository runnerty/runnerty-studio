/**
 * The texts of the hints (labels, help, notes, placeholders, titles) are messages of the `forms` namespace. A hint
 * file writes `text('shell.command')` where the text goes, and wraps the hints in `localized(...)`: each such
 * property becomes a getter that translates when it is read, so the same hint objects follow the language.
 */
import { getLanguage, translate } from '../../../i18n/index.ts';
import type { MessageKey } from '../../../i18n/index.ts';

const MARK = '\u0001i18n:';

/** A text of a hint, by its key in the `forms` catalog (translated when the hint is read). */
export function text(key: MessageKey<'forms'>, params?: Record<string, string | number>): string {
  return MARK + JSON.stringify([key, params ?? null]);
}

/** A copy of `raw` where every `text(...)` reads in the active language. */
export function localized<T>(raw: T): T {
  if (Array.isArray(raw)) return raw.map(item => localized(item)) as T;
  if (!raw || typeof raw !== 'object') return raw;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.startsWith(MARK)) {
      const [message, params] = JSON.parse(value.slice(MARK.length)) as [string, Record<string, unknown> | null];
      Object.defineProperty(out, key, {
        enumerable: true,
        get: () => translate(getLanguage(), 'forms', message, params ?? undefined)
      });
    } else out[key] = localized(value);
  }
  return out as T;
}
