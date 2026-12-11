/**
 * The Studio server's own sentences in the active language. Beside a text it writes in English (`reason`, `error`)
 * the server gives a code and parameters (`reasonCode` / `reasonParams`, `errorCode` / `errorParams`: `ServerText`
 * of src/shared/api.ts). The namespace of the feature that shows them has a message per code, `reason.<code>` or
 * `error.<code>`; a parameter that is itself a `ServerText` is translated the same way.
 *
 *   serverReason('run', process)        // 'Detenida desde el Studio.'  (English: process.reason, as it came)
 *   serverError('watch', watch)         // the error of the watch
 *
 * English shows the server's text as it is. Without a code, or with a code (or a part) the catalog does not have,
 * the English text is shown in every language. They read the language when called.
 */
import type { ServerParams, ServerText } from '../../shared/api.ts';
import type { Namespace } from './catalogs.ts';
import { getT, translate } from './core.ts';
import type { Language } from './languages.ts';
import { getLanguage } from './state.ts';

type Kind = 'reason' | 'error';

function render(language: Language, namespace: Namespace, kind: Kind, text: ServerText): string | undefined {
  const key = `${kind}.${text.code}`;
  if (!getT(namespace).has(key)) return undefined;
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(text.params ?? {})) {
    if (typeof value === 'object' && value !== null) {
      const part = render(language, namespace, kind, value);
      if (part === undefined) return undefined;
      params[name] = part;
    } else params[name] = value;
  }
  return translate(language, namespace, key, params);
}

/** A server sentence in the active language (or `language`); `english` when it cannot be translated. */
export function serverText(
  namespace: Namespace,
  kind: Kind,
  text: ServerText | undefined,
  english: string,
  language: Language = getLanguage()
): string {
  if (!text || language === 'en') return english;
  return render(language, namespace, kind, text) ?? english;
}

interface ReasonFields {
  reason?: string;
  reasonCode?: string;
  reasonParams?: ServerParams;
}

interface ErrorFields {
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
}

/** `reason` of a state of the server in the active language, or undefined when it has none. */
export function serverReason(
  namespace: Namespace,
  item: ReasonFields | undefined | null,
  language: Language = getLanguage()
): string | undefined {
  if (!item?.reason) return undefined;
  const text = item.reasonCode ? { code: item.reasonCode, params: item.reasonParams } : undefined;
  return serverText(namespace, 'reason', text, item.reason, language);
}

/** `error` of an answer of the server in the active language, or undefined when it has none. */
export function serverError(
  namespace: Namespace,
  item: ErrorFields | undefined | null,
  language: Language = getLanguage()
): string | undefined {
  if (!item?.error) return undefined;
  const text = item.errorCode ? { code: item.errorCode, params: item.errorParams } : undefined;
  return serverText(namespace, 'error', text, item.error, language);
}
