// The catalogs of the web app: every translation has exactly the keys of its English catalog, the same placeholders
// and tags in every message, and the plural forms that Intl.PluralRules asks for in its language. tsc checks the
// keys too; this also checks what types cannot (placeholders, tags, plural categories, the language list of the
// blocking script).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOURCE, TRANSLATIONS } from '../../src/web/i18n/catalogs.ts';
import { LANGUAGES, LANGUAGE_CODES } from '../../src/web/i18n/languages.ts';
import type { Language } from '../../src/web/i18n/languages.ts';

type Message = string | Record<string, string>;
type Catalog = Record<string, Message>;

const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}|<\/?([A-Za-z][A-Za-z0-9_-]*)>/g;

/** Placeholders and tags of a message (of every form of a plural). */
function tokens(message: Message): { placeholders: string[]; tags: string[] } {
  const texts = typeof message === 'string' ? [message] : Object.values(message);
  const placeholders = new Set<string>();
  const tags = new Set<string>();
  for (const text of texts)
    for (const match of text.matchAll(TOKEN)) {
      if (match[1]) placeholders.add(match[1]);
      if (match[2]) tags.add(match[2]);
    }
  return { placeholders: [...placeholders].sort(), tags: [...tags].sort() };
}

function categories(language: Language): string[] {
  return [...new Intl.PluralRules(LANGUAGES[language].intl).resolvedOptions().pluralCategories].sort();
}

const namespaces = Object.keys(SOURCE) as (keyof typeof SOURCE)[];
const others = LANGUAGE_CODES.filter((l): l is Exclude<Language, 'en'> => l !== 'en');

describe('the languages', () => {
  it('declare the plural categories that Intl.PluralRules has for them', () => {
    for (const language of LANGUAGE_CODES)
      expect([...LANGUAGES[language].plurals].sort(), language).toEqual(categories(language));
  });

  it('are the ones the blocking script of <head> knows', () => {
    const script = readFileSync(path.join(import.meta.dirname, '../../src/web/public/theme.js'), 'utf8');
    const list = /var LANGUAGES = \[([^\]]*)\]/.exec(script)?.[1];
    expect(list?.split(',').map(item => item.trim().replace(/'/g, ''))).toEqual(LANGUAGE_CODES);
  });

  it('have a translation of every namespace', () => {
    for (const language of others) expect(Object.keys(TRANSLATIONS[language]).sort()).toEqual([...namespaces].sort());
  });
});

describe('the English catalogs', () => {
  it('write plurals with the English forms, and no message is empty', () => {
    for (const ns of namespaces) {
      for (const [key, message] of Object.entries(SOURCE[ns] as Catalog)) {
        const where = `${ns}:${key}`;
        if (typeof message === 'string') expect(message.trim(), where).not.toBe('');
        else {
          expect(Object.keys(message).sort(), where).toEqual(categories('en'));
          for (const form of Object.values(message)) expect(form.trim(), where).not.toBe('');
        }
      }
    }
  });

  it('close every tag they open', () => {
    for (const ns of namespaces)
      for (const [key, message] of Object.entries(SOURCE[ns] as Catalog)) {
        for (const text of typeof message === 'string' ? [message] : Object.values(message)) {
          const open = [...text.matchAll(/<([A-Za-z][\w-]*)>/g)].map(m => m[1]).sort();
          const close = [...text.matchAll(/<\/([A-Za-z][\w-]*)>/g)].map(m => m[1]).sort();
          expect(close, `${ns}:${key}`).toEqual(open);
        }
      }
  });
});

describe.each(others)('the %s catalogs', language => {
  it('have exactly the keys of the English ones', () => {
    for (const ns of namespaces) {
      const translation = TRANSLATIONS[language][ns] as Catalog;
      expect(Object.keys(translation).sort(), ns).toEqual(Object.keys(SOURCE[ns]).sort());
    }
  });

  it('keep the placeholders and tags of every message', () => {
    for (const ns of namespaces) {
      const translation = TRANSLATIONS[language][ns] as Catalog;
      for (const [key, source] of Object.entries(SOURCE[ns] as Catalog)) {
        const target = translation[key];
        if (target === undefined) continue; // reported by the test of the keys
        expect(tokens(target), `${ns}:${key}`).toEqual(tokens(source));
      }
    }
  });

  it('give a text for a text, and the plural forms of the language for a plural', () => {
    const forms = categories(language);
    for (const ns of namespaces) {
      const translation = TRANSLATIONS[language][ns] as Catalog;
      for (const [key, source] of Object.entries(SOURCE[ns] as Catalog)) {
        const target = translation[key];
        const where = `${ns}:${key}`;
        if (typeof source === 'string') {
          expect(typeof target, where).toBe('string');
          expect((target as string).trim(), where).not.toBe('');
        } else {
          expect(typeof target, where).toBe('object');
          expect(Object.keys(target).sort(), where).toEqual(forms);
          for (const form of Object.values(target as Record<string, string>)) expect(form.trim(), where).not.toBe('');
        }
      }
    }
  });
});
