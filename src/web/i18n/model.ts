/**
 * The texts of the model (`src/shared/model`) in the active language. The model gives each text twice: its English
 * string (`result.message`, `problem.message`, `row.text`…) and a `ModelText` (`{ key, params }`) in the object's
 * non-enumerable `texts`. These helpers render the `ModelText` with the `model` namespace, nested texts and lists
 * included; without one they show the English string.
 *
 *   modelText(describeScheduleText(rule))          // 'A las 07:30, todos los días'
 *   modelField(result, 'message')                  // a refusal, in the active language
 *   modelField(row, 'text')                        // 'horario 0 7 * * *'
 *
 * They read the language when called: a memoized component calls `useLanguage()` so it renders again on a change.
 */
import { renderText, say, type ModelText, type ModelTexts, type TextRenderer } from '../../shared/model/messages.ts';
import { SOURCE, TRANSLATIONS } from './catalogs.ts';
import { intlLocale, pluralCategory } from './intl.ts';
import type { Language } from './languages.ts';
import { getLanguage } from './state.ts';

type Forms = Record<string, string | undefined>;

const numberFormats = new Map<Language, Intl.NumberFormat>();
/** As `formatNumber`, for a given language (groups of thousands from 1,000). */
function numberIn(language: Language, value: number): string {
  let format = numberFormats.get(language);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(language), { useGrouping: 'always' });
    numberFormats.set(language, format);
  }
  return format.format(value);
}

function rendererFor(language: Language): TextRenderer {
  return {
    message(key, count) {
      const source = (SOURCE.model as Record<string, string | Forms | undefined>)[key];
      const translated =
        language === 'en'
          ? undefined
          : (TRANSLATIONS[language].model as Record<string, string | Forms | undefined>)[key];
      const message = translated ?? source;
      if (message === undefined) return key;
      if (typeof message === 'string') return message;
      const n = count ?? Number.NaN;
      return message[pluralCategory(n, language)] ?? message.other ?? '';
    },
    number: value => numberIn(language, value)
  };
}

/** A text of the model in the active language (or in `language`); `fallback` when there is no text. */
export function modelText(
  text: ModelText | undefined | null,
  fallback = '',
  language: Language = getLanguage()
): string {
  return text ? renderText(text, rendererFor(language)) : fallback;
}

type TextField = Exclude<keyof ModelTexts, 'starts'>;

/**
 * A field of a model object in the active language: its structured text (`object.texts[field]`), or its English
 * string when it has none (an object copied with a spread, or built by hand).
 */
export function modelField<T extends object, F extends TextField & keyof T>(
  object: T | undefined | null,
  field: F,
  language: Language = getLanguage()
): string {
  if (!object) return '';
  const texts = (object as { texts?: ModelTexts }).texts;
  const english = (object as Record<string, unknown>)[field];
  return modelText(texts?.[field], typeof english === 'string' ? english : '', language);
}

/** The start lines of a chain of the map (`ProjectGraphNode.starts`) in the active language. */
export function modelStarts(
  node: { starts: string[]; texts?: ModelTexts },
  language: Language = getLanguage()
): string[] {
  const texts = node.texts?.starts;
  if (!texts || texts.length !== node.starts.length) return node.starts;
  return texts.map(text => modelText(text, '', language));
}

/**
 * A start line as the model or `runnerty inspect` writes it in English (`schedule 0 7 * * * (Europe/Madrid)`,
 * `after CHAIN › P`, `on demand`, `disabled: never`, `immediate`), in the active language. Other lines (a server
 * route, `trigger ID`) are ids and are left as they are.
 */
export function startLineText(text: string, language: Language = getLanguage()): string {
  if (language === 'en') return text;
  const schedule = /^schedule (.+)$/.exec(text);
  if (schedule) return modelText(say('start.schedule', { rule: schedule[1] }), text, language);
  const afterProcess = /^after (\S+) › (\S+)$/.exec(text);
  if (afterProcess)
    return modelText(say('start.afterProcess', { chain: afterProcess[1], process: afterProcess[2] }), text, language);
  const after = /^after (\S+)$/.exec(text);
  if (after) return modelText(say('start.after', { chain: after[1] }), text, language);
  if (text === 'on demand') return modelText(say('start.onDemand'), text, language);
  if (text === 'disabled: never') return modelText(say('start.disabled'), text, language);
  if (text === 'immediate') return modelText(say('start.immediate'), text, language);
  return text;
}
