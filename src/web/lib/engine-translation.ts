import { create } from 'zustand';
import { useEffect } from 'react';
import { getLanguage, useLanguage } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';
import { engineParts } from './engine-parts.ts';
import type { EnginePart } from './engine-parts.ts';

/**
 * Translating what the engine says (its diagnostics, in English) into the language of the Studio, on demand, with
 * the browser's own on-device Translator API (Chrome and Edge). Nothing leaves the machine: the model runs in the
 * browser (the browser downloads it once, on the first use). Where the API does not exist (Safari, Firefox) or has
 * no model for the pair, the Studio offers nothing and shows the English text.
 *
 * Code is never translated: the parts of a text that are code (see `engineParts`) are replaced by numbered marks
 * before translating and put back after; if the translation lost or repeated a mark, each piece of prose is
 * translated on its own instead, so code always comes back exactly as the engine wrote it.
 */

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface TranslatorInstance {
  translate(text: string): Promise<string>;
}

interface TranslatorOptions {
  sourceLanguage: string;
  targetLanguage: string;
  monitor?: (monitor: EventTarget) => void;
  signal?: AbortSignal;
}

interface TranslatorApi {
  availability(options: TranslatorOptions): Promise<Availability>;
  create(options: TranslatorOptions): Promise<TranslatorInstance>;
}

const SOURCE = 'en';
/** Kept in localStorage: the user turned translation on. */
export const TRANSLATE_KEY = 'studio.translateEngine';

function translatorApi(): TranslatorApi | null {
  const api = (globalThis as { Translator?: TranslatorApi }).Translator;
  return api && typeof api.availability === 'function' && typeof api.create === 'function' ? api : null;
}

function readOn(): boolean {
  try {
    return window.localStorage.getItem(TRANSLATE_KEY) === 'on';
  } catch {
    return false;
  }
}

function writeOn(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(TRANSLATE_KEY, 'on');
    else window.localStorage.removeItem(TRANSLATE_KEY);
  } catch {
    // Not kept: it still applies to this page.
  }
}

/** `none`: nothing to offer (no API, English, no model for the pair). `ready`: it can be turned on. */
export type TranslationSupport = 'checking' | 'none' | 'ready';

interface TranslationState {
  support: TranslationSupport;
  /** Turned on, and a translator is there for the current language. */
  active: boolean;
  /** Creating the translator (downloading the model, the first time). */
  busy: boolean;
  /** Download progress, 0 to 1, while the model downloads. */
  progress: number | null;
  failed: boolean;
  /** Must run from a click: the first creation may download the model, which needs a user gesture. */
  enable: () => Promise<void>;
  /** Stops a download that is taking too long (or never ends: a browser that cannot download). */
  cancel: () => void;
  disable: () => void;
}

const translators = new Map<Language, Promise<TranslatorInstance>>();
const cache = new Map<string, Promise<EnginePart[]>>();

function translatorFor(
  language: Language,
  onProgress?: (loaded: number) => void,
  signal?: AbortSignal
): Promise<TranslatorInstance> {
  const api = translatorApi();
  if (!api) return Promise.reject(new Error('No Translator API'));
  let translator = translators.get(language);
  if (!translator) {
    translator = api.create({
      sourceLanguage: SOURCE,
      targetLanguage: language,
      signal,
      monitor: monitor =>
        monitor.addEventListener('downloadprogress', event => onProgress?.((event as ProgressEvent).loaded))
    });
    translators.set(language, translator);
    translator.catch(() => translators.delete(language));
  }
  return translator;
}

let pending: AbortController | null = null;

export const useEngineTranslation = create<TranslationState>(set => ({
  support: 'checking',
  active: false,
  busy: false,
  progress: null,
  failed: false,
  enable: async () => {
    const language = getLanguage();
    const controller = new AbortController();
    pending = controller;
    set({ busy: true, failed: false, progress: null });
    try {
      await translatorFor(language, loaded => set({ progress: loaded }), controller.signal);
      if (pending !== controller) return;
      writeOn(true);
      set({ active: true, busy: false, progress: null });
    } catch {
      if (pending !== controller) return;
      set({ active: false, busy: false, progress: null, failed: !controller.signal.aborted });
    } finally {
      if (pending === controller) pending = null;
    }
  },
  cancel: () => {
    pending?.abort();
    pending = null;
    translators.delete(getLanguage());
    set({ busy: false, progress: null });
  },
  disable: () => {
    writeOn(false);
    set({ active: false, failed: false });
  }
}));

/**
 * Keeps the support in step with the language of the Studio, and turns translation back on after a reload when
 * the user had it on and the model is already there (creating it then needs no gesture). Mount once.
 */
export function useEngineTranslationSupport(): void {
  const language = useLanguage();
  useEffect(() => {
    const api = translatorApi();
    const set = useEngineTranslation.setState;
    if (!api || language === SOURCE) {
      set({ support: 'none', active: false });
      return;
    }
    let live = true;
    set({ support: 'checking', active: false });
    api
      .availability({ sourceLanguage: SOURCE, targetLanguage: language })
      .then(async availability => {
        if (!live) return;
        if (availability === 'unavailable') {
          set({ support: 'none', active: false });
          return;
        }
        set({ support: 'ready' });
        if (availability === 'available' && readOn()) {
          await translatorFor(language);
          if (live) set({ active: true });
        }
      })
      .catch(() => live && set({ support: 'none', active: false }));
    return () => {
      live = false;
    };
  }, [language]);
}

// A mark for the n-th piece of code: digits in brackets that a translator keeps as they are.
const mark = (index: number): string => `[${index + 1}]`;
const MARK = /\[(\d+)\]/g;

/** The text translated into `language`, cut into prose and code like `engineParts`. Cached by language and text. */
export function translateEngineText(text: string, language: Language): Promise<EnginePart[]> {
  const key = `${language}\u0000${text}`;
  let result = cache.get(key);
  if (!result) {
    result = translateParts(text, language);
    cache.set(key, result);
    result.catch(() => cache.delete(key));
  }
  return result;
}

async function translateParts(text: string, language: Language): Promise<EnginePart[]> {
  const parts = engineParts(text);
  if (!parts.some(part => !part.code && /\p{L}/u.test(part.text))) return parts;
  const translator = await translatorFor(language);
  const code = parts.filter(part => part.code).map(part => part.text);
  // Brackets that the engine wrote itself would be taken for marks: then go piece by piece.
  if (!/\[\d+\]/.test(text)) {
    let index = 0;
    const masked = parts.map(part => (part.code ? mark(index++) : part.text)).join('');
    const translated = await translator.translate(masked);
    const restored = restoreMarks(translated, code);
    if (restored) return restored;
  }
  return Promise.all(
    parts.map(async part => {
      if (part.code || !/\p{L}/u.test(part.text)) return part;
      const [, lead, body, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(part.text) ?? ['', '', part.text, ''];
      return { text: lead + (await translator.translate(body)) + trail, code: false };
    })
  );
}

/** Puts the code back in place of its marks; null when a mark is missing, repeated or unknown. */
export function restoreMarks(translated: string, code: string[]): EnginePart[] | null {
  const seen = new Set<number>();
  const parts: EnginePart[] = [];
  let at = 0;
  for (const match of translated.matchAll(MARK)) {
    const index = Number(match[1]) - 1;
    if (index < 0 || index >= code.length || seen.has(index)) return null;
    seen.add(index);
    const start = match.index ?? 0;
    if (start > at) parts.push({ text: translated.slice(at, start), code: false });
    parts.push({ text: code[index], code: true });
    at = start + match[0].length;
  }
  if (seen.size !== code.length) return null;
  if (at < translated.length) parts.push({ text: translated.slice(at), code: false });
  return parts;
}
