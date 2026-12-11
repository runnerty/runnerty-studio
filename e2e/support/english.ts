// Finds English left on a page that should be in Spanish: the visible text and the accessible names (aria-label,
// aria-description, title, placeholder, alt) of the page, word by word, against a list of English words that are
// not Spanish words. Used by e2e/phase5-i18n.e2e.ts on one screen of every area, so that a text added in English
// (or a message missing from a catalog) fails a test.
//
// What is not checked, and why (keep this short):
// - Code and data, by their markup: <code>, <kbd>, <pre>, <samp>, monospace text (`.font-mono`), the code editor
//   (`.cm-editor`), and text between straight quotes ("write"). Runnerty keys, ids, paths, JSON, cron and the
//   engine's log are shown that way.
// - Strings written in the project (`projectStrings`): every string of the fixture's files (chain names, commands,
//   descriptions, test case names; ids also as the Overview writes them, `demo reset`), shown as written, whole or cut
//   with an ellipsis.
// - What the modules say of themselves: the strings of their schema.json and of the bundled list of modules
//   (catalog/modules.json: names and descriptions), and their short names (`wait`, `schedule`), which are the
//   `type` of an executor or trigger.
// - What Runnerty itself writes (`engineStrings`, `registryDetails`): the message and suggestion of each diagnostic
//   of `runnerty validate`, the detail of a deadline check in the scheduler's registry; shown as they come.
// - Tokens that are names, not words: ALL CAPS (ids, `JSON`), with a digit, `_`, `$`, `@`, `.`, `/` or `-` inside
//   (keys like `on_error`, `$end`, `@OUT`, files).
// - `ALLOWED`: English words the glossary keeps in Spanish (Runnerty's terms that are also keys), and
//   `THIRD_PARTY`: the graph library's attribution link (a product name).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { REPO } from './studio.ts';

/** English words that are not Spanish words: one of them in Spanish text is a leftover. */
const ENGLISH = new Set(
  `the and or of with without into for is are was were be been being has have had it its this that these those
  there here what which who how why yes none any every each some more less than then only also just again already
  still yet new open close closed save saved unsaved edit edited delete deleted remove removed add added show shown
  hide hidden run runs running ran start starts started stop stopped ended ends failed fails failing wait waits waiting
  queued retrying ignored skipped unknown passed chain chains process file files value values settings setting
  default defaults problem problems warning warnings preview undo redo fit outline canvas map overview schedule
  schedules scheduled scheduler firing firings recover recovered deadlines calendar queue queues notifications notify
  notification coverage case cases history loading search filter filters clear apply cancel confirm copy copied
  duplicate rename renamed refresh reset back next previous today tomorrow yesterday minute minutes hour hours day days
  week weeks month months year ago after before since where used uses unused declared installed module modules
  environment watch engine connected disconnected row rows step steps data flow view list label more both other
  others same own read write written by on off out up down left right see seen select selected choose enter
  click press drag drop open opens nothing something everything never always must should can cannot could would will
  not doesn don isn aren didn won wasn`.split(/\s+/)
);

/** English words the glossary keeps in Spanish text (Runnerty's terms, also keys): never a leftover. */
const ALLOWED = new Set(['test', 'tests', 'log', 'logs', 'timeout', 'backfill', 'schema', 'webhook', 'namespace']);

/** The canvas library's attribution: its link and the label of its panel, which name the product. */
const THIRD_PARTY = ['React Flow attribution', 'React Flow'];

/** A word of the page: letters only; anything else in a token makes it a name (see above). */
const TOKEN = /[\p{L}\p{N}_$@./-]+/gu;

function isWord(token: string): boolean {
  return /^\p{L}+$/u.test(token) && token !== token.toUpperCase();
}

/** Every string value (and key) of the JSON files under `dir`, recursively. */
function jsonStrings(dir: string, out: Set<string>): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) jsonStrings(full, out);
    else if (name.endsWith('.json')) collectFile(full, out);
  }
}

function collectFile(file: string, out: Set<string>): void {
  try {
    collect(JSON.parse(readFileSync(file, 'utf8')), out);
  } catch {
    // Missing, or not JSON (a fixture may be invalid on purpose): nothing to take from it.
  }
}

function collect(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    if (/\p{L}{2}/u.test(value)) out.add(value);
  } else if (Array.isArray(value)) value.forEach(item => collect(item, out));
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      out.add(key);
      collect(item, out);
    }
}

/**
 * The strings written in a project (its files, its ids as the Overview writes them) and what the Runnerty modules
 * say of themselves (their schema.json, the bundled list of modules, their short names).
 */
export function projectStrings(projectDir: string): string[] {
  const out = new Set<string>();
  jsonStrings(projectDir, out);
  for (const value of [...out]) if (/^[A-Z][A-Z0-9_]+$/.test(value)) out.add(value.replace(/_/g, ' ').toLowerCase());
  collectFile(path.join(REPO, 'catalog', 'modules.json'), out);
  const scope = path.join(REPO, 'node_modules', '@runnerty');
  for (const module of readdirSync(scope)) {
    const short = /^(?:executor|trigger|notifier)-(.+)$/.exec(module)?.[1];
    if (short) out.add(short);
    collectFile(path.join(scope, module, 'schema.json'), out);
  }
  return [...out, ...THIRD_PARTY];
}

/** What `runnerty validate` says (message and suggestion of each diagnostic): shown as it comes. */
export function engineStrings(diagnostics: { message: string; suggestion?: string }[]): string[] {
  return diagnostics.flatMap(d => [d.message, ...(d.suggestion ? [d.suggestion] : [])]);
}

/** The `detail` of every row of an answer of the scheduler's registry: the engine's words (a deadline check's). */
export function registryDetails(body: unknown): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object')
      for (const [key, item] of Object.entries(value)) {
        if (key === 'detail' && typeof item === 'string') out.push(item);
        else walk(item);
      }
  };
  walk(body);
  return out;
}

export interface Leftover {
  /** `text`, or the attribute the string comes from. */
  where: string;
  text: string;
  words: string[];
}

/** The texts of the page a person sees or hears: visible text and accessible names, outside code and data. */
async function pageTexts(page: Page): Promise<{ where: string; text: string }[]> {
  return page.evaluate(() => {
    const SKIP = 'code, kbd, pre, samp, .font-mono, .cm-editor, script, style, svg title';
    const ATTRIBUTES = ['aria-label', 'aria-description', 'aria-roledescription', 'title', 'placeholder', 'alt'];
    const out: { where: string; text: string }[] = [];
    const shown = (element: Element): boolean =>
      element.checkVisibility({ visibilityProperty: true }) || element.closest('.sr-only') !== null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const text = node.textContent?.trim();
      if (!parent || !text || parent.closest(SKIP) || !shown(parent)) continue;
      out.push({ where: 'text', text });
    }
    for (const element of document.body.querySelectorAll('*')) {
      if (element.closest(SKIP) || !shown(element)) continue;
      for (const name of ATTRIBUTES) {
        const value = element.getAttribute(name)?.trim();
        if (value) out.push({ where: name, text: value });
      }
    }
    return out;
  });
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `text` without the allowed strings in it (each only as whole words: `time` is not taken out of `runtime`). */
function withoutAllowed(text: string, allowed: string[]): string {
  // The text is (the start of) one allowed string: data shown whole, or cut with an ellipsis.
  const cut = text.replace(/…$/, '');
  if (allowed.some(value => value === text || (cut.length >= 8 && value.includes(cut)))) return '';
  let rest = text;
  for (const value of allowed)
    if (rest.includes(value))
      rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(value)}(?![\\p{L}\\p{N}])`, 'gu'), ' ');
  return rest.replace(/"[^"]*"/g, ' ');
}

/**
 * The English left on the page: each text or accessible name with English words in it, once the allowed strings
 * (`allowed`: the project's strings, the engine's) are taken out of it.
 */
export async function englishLeftovers(page: Page, allowed: string[]): Promise<Leftover[]> {
  const known = [...new Set(allowed)].sort((a, b) => b.length - a.length);
  const found = new Map<string, Leftover>();
  for (const { where, text } of await pageTexts(page)) {
    if (found.has(`${where}\n${text}`)) continue;
    const words = (withoutAllowed(text, known).match(TOKEN) ?? []).filter(
      token => isWord(token) && ENGLISH.has(token.toLowerCase()) && !ALLOWED.has(token.toLowerCase())
    );
    if (words.length) found.set(`${where}\n${text}`, { where, text, words });
  }
  return [...found.values()];
}
