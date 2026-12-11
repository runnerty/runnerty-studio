/**
 * Translating: `useT(ns)` in components, `getT(ns)` outside them. Both give a `t` typed by the English catalog of
 * the namespace:
 *
 *   t('sidebar.newChain')                          // 'New chain' / 'Nueva cadena'
 *   t('topbar.unsavedFiles', { count: 3 })         // a plural: the form for 3, with {count} = '3'
 *   t.rich('status.expired.description', { code: text => <code>{text}</code> })   // a ReactNode
 *
 * A message is looked up in the active language, then in English (a missing translation can only happen if the
 * types were bypassed; it shows English rather than nothing).
 */
import { Fragment, createElement, useMemo } from 'react';
import type { ReactNode } from 'react';
import { SOURCE, TRANSLATIONS } from './catalogs.ts';
import type { Catalogs, Namespace } from './catalogs.ts';
import type { Language } from './languages.ts';
import { formatNumber, pluralCategory } from './intl.ts';
import { getLanguage, useLanguage } from './state.ts';
import type { ParamArgs, RichArgs, SourceMessage } from './types.ts';

export type MessageKey<NS extends Namespace> = keyof Catalogs[NS] & string;

export interface Translator<NS extends Namespace> {
  /** The text of a message. Tags of a rich message are dropped (their text stays). */
  <K extends MessageKey<NS>>(key: K, ...params: ParamArgs<Catalogs[NS][K]>): string;
  /** A message with React nodes: a renderer for each `<tag>…</tag>`, and nodes as placeholder values. */
  rich<K extends MessageKey<NS>>(key: K, ...params: RichArgs<Catalogs[NS][K]>): ReactNode;
  /** Whether `key` is a message of the namespace: narrows a key built from data (`code.${code}`). */
  has(key: string): key is MessageKey<NS>;
  readonly namespace: NS;
  /** The language it translates to (for `getT`, the active one at the time it is read). */
  readonly language: Language;
}

type Params = Record<string, unknown>;

function lookup(language: Language, namespace: Namespace, key: string): SourceMessage | undefined {
  if (language !== 'en') {
    const translated = (TRANSLATIONS[language][namespace] as Record<string, SourceMessage | undefined>)[key];
    if (translated !== undefined) return translated;
  }
  return (SOURCE[namespace] as Record<string, SourceMessage | undefined>)[key];
}

/** The text of a message for `count` (a plural) in a language. */
function textOf(language: Language, namespace: Namespace, key: string, params: Params | undefined): string {
  const message = lookup(language, namespace, key);
  if (message === undefined) return `${namespace}:${key}`;
  if (typeof message === 'string') return message;
  const count = typeof params?.count === 'number' ? params.count : Number.NaN;
  const forms = message as unknown as Record<string, string | undefined>;
  return forms[pluralCategory(count, language)] ?? message.other;
}

const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}|<([A-Za-z][A-Za-z0-9_-]*)>|<\/([A-Za-z][A-Za-z0-9_-]*)>/g;

function plainValue(value: unknown): string {
  if (typeof value === 'number') return formatNumber(value);
  return value === undefined || value === null ? '' : String(value);
}

/** Fills `{name}` with its parameter (numbers formatted for the language) and drops the tags. */
export function interpolate(text: string, params: Params | undefined): string {
  return text.replace(TOKEN, (whole, name: string | undefined) => {
    if (name === undefined) return '';
    return params && name in params ? plainValue(params[name]) : whole;
  });
}

/** Like `interpolate`, with nodes as values and a renderer per tag; tags may nest. */
export function interpolateRich(text: string, params: Params | undefined): ReactNode {
  interface Frame {
    tag: string | null;
    children: ReactNode[];
  }
  const stack: Frame[] = [{ tag: null, children: [] }];
  const top = () => stack[stack.length - 1];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) top().children.push(text.slice(last, index));
    last = index + match[0].length;
    const [whole, name, open, close] = match;
    if (name !== undefined) {
      if (!params || !(name in params)) top().children.push(whole);
      else {
        const value = params[name];
        top().children.push(typeof value === 'number' ? formatNumber(value) : (value as ReactNode));
      }
    } else if (open !== undefined) {
      stack.push({ tag: open, children: [] });
    } else if (close !== undefined && stack.length > 1 && top().tag === close) {
      const frame = stack.pop()!;
      const render = params?.[close];
      const inner = createElement(Fragment, null, ...frame.children);
      top().children.push(typeof render === 'function' ? (render as (c: ReactNode) => ReactNode)(inner) : inner);
    }
  }
  if (last < text.length) top().children.push(text.slice(last));
  // Tags left open: their content stays, without them.
  while (stack.length > 1) {
    const frame = stack.pop()!;
    top().children.push(...frame.children);
  }
  const children = stack[0].children;
  if (children.every(child => typeof child === 'string')) return children.join('');
  return createElement(Fragment, null, ...children);
}

/** The text of a message in a language. The typed way is `t()`; this is for code that holds keys as data. */
export function translate(
  language: Language,
  namespace: Namespace,
  key: string,
  params?: Record<string, unknown>
): string {
  return interpolate(textOf(language, namespace, key, params), params);
}

function translator<NS extends Namespace>(namespace: NS, language: () => Language): Translator<NS> {
  const t = ((key: string, params?: Params) =>
    interpolate(textOf(language(), namespace, key, params), params)) as unknown as Translator<NS>;
  Object.defineProperties(t, {
    rich: {
      value: (key: string, params?: Params) => interpolateRich(textOf(language(), namespace, key, params), params)
    },
    has: { value: (key: string) => Object.hasOwn(SOURCE[namespace], key) },
    namespace: { value: namespace },
    language: { get: language }
  });
  return t;
}

const live = new Map<Namespace, Translator<Namespace>>();

/**
 * `t` of a namespace for code outside components (stores, announcements, helpers). Each call uses the language
 * active at that moment, so it may be created once at the top of a module; but never translate at import time
 * (`const LABEL = t('x')` stays in the language of the start).
 */
export function getT<NS extends Namespace>(namespace: NS): Translator<NS> {
  let t = live.get(namespace);
  if (!t) {
    t = translator(namespace, getLanguage) as unknown as Translator<Namespace>;
    live.set(namespace, t);
  }
  return t as unknown as Translator<NS>;
}

/**
 * `t` of a namespace in a component. The component renders again when the language changes, and `t` is a new
 * function then (so memos and effects that list it run again).
 */
export function useT<NS extends Namespace>(namespace: NS): Translator<NS> {
  const language = useLanguage();
  return useMemo(() => translator(namespace, () => language), [namespace, language]);
}
