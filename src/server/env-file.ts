import { randomBytes } from 'node:crypto';
import { chmod, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

/**
 * The text of an env file, `.env.example` and `.gitignore`, changed line by line, and the atomic write of a file.
 *
 * Runnerty reads its env file with dotenv (`dotenv.config({ path })`). What is written here is only `NAME=value`
 * lines, in a form dotenv reads back as the same value (test/server/env-file.test.ts round-trips through it):
 *
 *   - a value of plain characters goes as it is: `NAME=value`;
 *   - any other value is quoted, with the first quote it does not contain: `'…'`, then `` `…` ``, then `"…"`
 *     (dotenv takes the text between single quotes and backticks as it is; between double quotes it turns `\n` and
 *     `\r` into line breaks, so a value with those is not written in double quotes);
 *   - a value with a line break (also U+2028 / U+2029, which dotenv's fast parser takes as one), a NUL, or all three
 *     kinds of quote is refused: dotenv cannot read it back as it was.
 *
 * Every other line (comments, blank lines, other entries) is kept byte for byte, and so is the order.
 */

export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The longest value written (a key or a certificate fits). */
export const MAX_ENV_VALUE = 32 * 1024;

export type EnvValueProblem = 'line-break' | 'nul' | 'quotes' | 'too-long';

/** Why a value cannot be written, or null. Never says the value. */
export function envValueProblem(value: string): EnvValueProblem | null {
  if (value.length > MAX_ENV_VALUE) return 'too-long';
  if (/[\n\r\u2028\u2029]/.test(value)) return 'line-break';
  if (value.includes('\0')) return 'nul';
  if (value.includes("'") && value.includes('`') && (value.includes('"') || /\\[nr]/.test(value))) return 'quotes';
  return null;
}

/** Characters a value may have to be written without quotes. */
const PLAIN = /^[A-Za-z0-9_\-.,:/@+=%~^*?!&<>|()[\]{}$;]+$/;

/** The value as it goes after `NAME=`. The value must have no problem (`envValueProblem`). */
export function encodeEnvValue(value: string): string {
  if (value === '') return '';
  if (PLAIN.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('`')) return `\`${value}\``;
  return `"${value}"`;
}

// ───────────── lines ─────────────

interface Line {
  text: string;
  /** Its end: `\n`, `\r\n`, `\r`, or '' for the last line without one. */
  eol: string;
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  const pattern = /\r\n|\n|\r/g;
  let start = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    lines.push({ text: text.slice(start, match.index), eol: match[0] });
    start = match.index + match[0].length;
  }
  if (start < text.length) lines.push({ text: text.slice(start), eol: '' });
  return lines;
}

const joinLines = (lines: Line[]): string => lines.map(line => line.text + line.eol).join('');

/** The line end the file uses (its first one), `\n` when it has none. */
function eolOf(text: string): string {
  return /\r\n|\n|\r/.exec(text)?.[0] ?? '\n';
}

/** An entry of an env file: the lines it takes (a quoted value can go on over several), as the Studio reads it. */
export interface EnvEntrySpan {
  name: string;
  /** First and last line (indexes). */
  first: number;
  last: number;
  /** Before the name (indentation, `export `). */
  prefix: string;
  /** Between the name and the value (`=`, ` = `). */
  separator: string;
  /** After the value on its last line (whitespace and a comment). */
  tail: string;
}

const ENTRY = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_.-]*)(\s*=\s*)(.*)$/;

/** The entries of an env file, in order (the same lines `parseEnvFile` of project.ts reads). */
export function envEntrySpans(text: string): EnvEntrySpan[] {
  const lines = splitLines(text);
  const spans: EnvEntrySpan[] = [];
  for (let index = 0; index < lines.length; index++) {
    const match = ENTRY.exec(lines[index].text);
    if (!match) continue;
    const [, prefix, name, separator, value] = match;
    const first = index;
    let tail = '';
    const quote = value[0];
    if (quote === '"' || quote === "'" || quote === '`') {
      let end = value.indexOf(quote, 1);
      let last = index;
      let rest = value;
      // A quoted value can go on over several lines.
      while (end < 0 && last + 1 < lines.length) {
        rest = lines[++last].text;
        end = rest.indexOf(quote);
      }
      if (end >= 0) {
        tail = rest.slice(end + 1);
        index = last;
      }
    } else {
      tail = /\s+#.*$/.exec(value)?.[0] ?? '';
    }
    spans.push({ name, first, last: index, prefix, separator, tail });
  }
  return spans;
}

/**
 * The text with `NAME` set to `value`: its line replaced in place (the last one when the name is there more than
 * once: the one dotenv keeps), or a line added at the end. Everything else stays as it was.
 */
export function setEnvValue(text: string, name: string, value: string): string {
  const line = `${name}=${encodeEnvValue(value)}`;
  const span = envEntrySpans(text).findLast(entry => entry.name === name);
  if (!span) return appendLines(text, [line]);
  const lines = splitLines(text);
  const replaced: Line = {
    text: `${span.prefix}${name}${span.separator}${encodeEnvValue(value)}${span.tail}`,
    eol: lines[span.last].eol
  };
  lines.splice(span.first, span.last - span.first + 1, replaced);
  return joinLines(lines);
}

/** The text with `added` lines at its end (after a line end, which is added when the last line has none). */
export function appendLines(text: string, added: string[]): string {
  if (!added.length) return text;
  const eol = eolOf(text);
  const base = text === '' || /[\r\n]$/.test(text) ? text : text + eol;
  return base + added.map(line => line + eol).join('');
}

// ───────────── .env.example ─────────────

/** A line a change adds, as the preview shows it. */
export interface PreviewLine {
  text: string;
  /** An entry whose value is copied from `.env.example`: `text` is `NAME=` and the value is not shown. */
  copied?: boolean;
}

export interface TextChange {
  /** The new text of the file. */
  text: string;
  lines: PreviewLine[];
}

/**
 * The env file made from `.env.example`. With no env file: the example's lines (comments and blank lines too) with
 * every value empty, or kept when `values`. With one: its text plus the example's entries it does not have.
 */
export function envFromExample(envText: string | null, exampleText: string, values: boolean): TextChange {
  const example = splitLines(exampleText);
  const spans = envEntrySpans(exampleText);
  const have = new Set(envText === null ? [] : envEntrySpans(envText).map(span => span.name));
  const entryLines = (span: EnvEntrySpan): string[] =>
    values ? example.slice(span.first, span.last + 1).map(line => line.text) : [`${span.name}=`];
  const preview = (span: EnvEntrySpan): PreviewLine =>
    values ? { text: `${span.name}=`, copied: true } : { text: `${span.name}=` };
  if (envText === null) {
    const out: string[] = [];
    const lines: PreviewLine[] = [];
    for (let index = 0; index < example.length; index++) {
      const span = spans.find(item => item.first === index);
      if (!span) {
        out.push(example[index].text);
        lines.push({ text: example[index].text });
        continue;
      }
      out.push(...entryLines(span));
      lines.push(preview(span));
      index = span.last;
    }
    // A trailing blank line of the example is its last line end, not a line to show.
    while (lines.length && lines[lines.length - 1].text.trim() === '' && out[out.length - 1].trim() === '') {
      lines.pop();
      out.pop();
    }
    return { text: appendLines('', out), lines };
  }
  const seen = new Set<string>();
  const missing = spans.filter(span => {
    if (have.has(span.name) || seen.has(span.name)) return false;
    seen.add(span.name);
    return true;
  });
  return { text: appendLines(envText, missing.flatMap(entryLines)), lines: missing.map(preview) };
}

/** `.env.example` with a `NAME=` line for each of `names` it does not have (never a value). */
export function exampleWithNames(exampleText: string | null, names: string[]): TextChange {
  const have = new Set(exampleText === null ? [] : envEntrySpans(exampleText).map(span => span.name));
  const added = [...new Set(names)].filter(name => ENV_NAME.test(name) && !have.has(name)).map(name => `${name}=`);
  return { text: appendLines(exampleText ?? '', added), lines: added.map(text => ({ text })) };
}

// ───────────── .gitignore ─────────────

/** A gitignore pattern as a regular expression of a path relative to the folder of the file. */
function patternRegex(pattern: string): RegExp {
  const anchored = pattern.includes('/');
  const body = pattern.replace(/^\//, '');
  let source = '';
  for (let index = 0; index < body.length; index++) {
    const char = body[index];
    if (char === '*' && body[index + 1] === '*') {
      if (body[index + 2] === '/') {
        source += '(?:.*/)?';
        index += 2;
      } else {
        source += '.*';
        index += 1;
      }
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else if (char === '[') {
      const close = body.indexOf(']', index + 1);
      if (close < 0) source += '\\[';
      else {
        source += `[${body
          .slice(index + 1, close)
          .replace(/^!/, '^')
          .replace(/\\/g, '\\\\')}]`;
        index = close;
      }
    } else if (char === '\\' && index + 1 < body.length)
      source += body[++index].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    else source += char.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(`${anchored ? '^' : '^(?:.*/)?'}${source}$`);
}

/**
 * Whether the rules of a `.gitignore` ignore a file (its path relative to the folder of the `.gitignore`, with `/`):
 * the last rule that matches the file or one of its folders decides (`!` un-ignores). Only this file's rules: not
 * the ones of other folders, `.git/info/exclude` or the user's global ones.
 */
export function gitignoreCovers(text: string, file: string): boolean {
  const parts = file.split('/');
  const candidates = parts.map((_, index) => ({
    path: parts.slice(0, index + 1).join('/'),
    dir: index < parts.length - 1
  }));
  let ignored = false;
  for (const raw of text.split(/\r\n|\n|\r/)) {
    let line = raw.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) continue;
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1);
    const dirOnly = line.endsWith('/');
    if (dirOnly) line = line.slice(0, -1);
    if (!line) continue;
    const regex = patternRegex(line);
    if (candidates.some(candidate => (!dirOnly || candidate.dir) && regex.test(candidate.path))) ignored = !negate;
  }
  return ignored;
}

/** The line that ignores a file of the project: `.env` by its name, a file in a folder by its path from the root. */
export function gitignoreLine(file: string): string {
  return file.includes('/') ? `/${file}` : file;
}

// ───────────── files ─────────────

export async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Fault injection for tests. */
export interface AtomicWriteHooks {
  /** Instead of the rename of the temp file to its target. */
  rename?: (from: string, to: string) => Promise<void>;
}

/**
 * Writes a file at once or not at all: a temp file in the same folder (its name starts with a dot, so the watcher
 * leaves it), with the target's mode (or `createMode` for a new file), synced, then renamed over the target. When
 * anything fails the temp file is removed and the target is as it was.
 */
export async function writeFileAtomic(
  file: string,
  text: string,
  options: { createMode: number; hooks?: AtomicWriteHooks }
): Promise<void> {
  let mode = options.createMode;
  try {
    mode = (await stat(file)).mode & 0o7777;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const temp = path.join(path.dirname(file), `.studio-${randomBytes(6).toString('hex')}.tmp`);
  try {
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(text, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await chmod(temp, mode);
    await (options.hooks?.rename ?? rename)(temp, file);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}
