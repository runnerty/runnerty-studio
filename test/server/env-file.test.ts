import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  appendLines,
  encodeEnvValue,
  envEntrySpans,
  envFromExample,
  envValueProblem,
  exampleWithNames,
  gitignoreCovers,
  gitignoreLine,
  setEnvValue,
  writeFileAtomic
} from '../../src/server/env-file.ts';
import { EnvRedactor, parseEnvFile } from '../../src/server/project.ts';
import { REPO } from './helpers.ts';

// The parser Runnerty reads its env file with: the dotenv of the runnerty package (`dotenv.config({ path })`).
const fromRunnerty = createRequire(createRequire(path.join(REPO, '/')).resolve('runnerty/package.json'));
const dotenv = fromRunnerty('dotenv') as { parse(text: string, options?: { fast?: boolean }): Record<string, string> };

/** What Runnerty would read (both of dotenv's parsers), and what the Studio reads (names, redactor). */
function readBack(text: string): {
  legacy: Record<string, string>;
  fast: Record<string, string>;
  studio: Map<string, string>;
} {
  return { legacy: dotenv.parse(text), fast: dotenv.parse(text, { fast: true }), studio: parseEnvFile(text) };
}

const AWKWARD = [
  'plain',
  'with spaces inside',
  '  leading and trailing  ',
  'a#b',
  'x #not a comment',
  '#starts-with-hash',
  "it's",
  'say "hi"',
  'back`tick',
  `both ' and "`,
  "both ' and `",
  'both " and `',
  '$HOME and ${PATH}',
  'a=b=c',
  '=starts',
  'ends=',
  'ünïcødé ✓ 日本語 🙂',
  'tab\there',
  'back\\slash',
  'ends with backslash\\',
  '\\n is not a line break',
  "'quoted'",
  '"quoted"',
  '`quoted`',
  'p@ss:w0rd/with?query&x=1',
  '\'single\' and "double" and \\n',
  ' ',
  ''
];

describe('the values written are read back as they are', () => {
  it('round-trips awkward values through dotenv (as Runnerty) and the Studio parser', () => {
    for (const value of AWKWARD) {
      expect(envValueProblem(value), JSON.stringify(value)).toBeNull();
      const text = setEnvValue('# header\nOTHER=1\n', 'SECRET', value);
      const read = readBack(text);
      expect(read.legacy.SECRET, `dotenv: ${JSON.stringify(value)} as ${text}`).toBe(value);
      expect(read.fast.SECRET, `dotenv fast: ${JSON.stringify(value)} as ${text}`).toBe(value);
      expect(read.studio.get('SECRET'), `studio: ${JSON.stringify(value)}`).toBe(value);
      expect(read.legacy.OTHER).toBe('1');
    }
  });

  it('the redactor hides a value as it was written, quoted or not', () => {
    let text = setEnvValue('', 'QUOTED', "it's a secret");
    text = setEnvValue(text, 'PLAIN', 'plain-secret');
    const redactor = new EnvRedactor();
    redactor.update(parseEnvFile(text), [], '/project');
    expect(redactor.text("log: it's a secret, plain-secret!")).toBe('log: ‹hidden›, ‹hidden›!');
    expect(redactor.value({ lines: ["it's a secret"] })).toEqual({ lines: ['‹hidden›'] });
  });

  it('writes plain values without quotes and the rest quoted', () => {
    expect(encodeEnvValue('abc-123_x.y:z/@+=')).toBe('abc-123_x.y:z/@+=');
    expect(encodeEnvValue('a b')).toBe("'a b'");
    expect(encodeEnvValue("it's")).toBe("`it's`");
    expect(encodeEnvValue("' and `")).toBe('"\' and `"');
    expect(encodeEnvValue('')).toBe('');
  });

  it('refuses line breaks, NUL, the three quotes and very long values', () => {
    expect(envValueProblem('a\nb')).toBe('line-break');
    expect(envValueProblem('a\r\nb')).toBe('line-break');
    expect(envValueProblem('a\rb')).toBe('line-break');
    expect(envValueProblem('a b')).toBe('line-break');
    expect(envValueProblem('a b')).toBe('line-break');
    expect(envValueProblem('a\0b')).toBe('nul');
    expect(envValueProblem(`' \` "`)).toBe('quotes');
    expect(envValueProblem("' ` \\n")).toBe('quotes');
    expect(envValueProblem('x'.repeat(32 * 1024 + 1))).toBe('too-long');
    expect(envValueProblem('x'.repeat(32 * 1024))).toBeNull();
  });
});

describe('the rest of the file stays as it was', () => {
  const FILE = [
    '# Database',
    'export DB_HOST = localhost   # the host',
    '',
    'DB_PASSWORD=old-secret # rotate monthly',
    "MULTI='line one",
    "line two' # kept",
    '   # indented comment',
    'DB_PASSWORD=second-definition',
    'LAST=1'
  ].join('\r\n');

  it('replaces a name in place, keeping its prefix, separator and comment', () => {
    const text = setEnvValue(FILE, 'DB_HOST', 'db.example.com');
    expect(text).toBe(
      FILE.replace('export DB_HOST = localhost   # the host', 'export DB_HOST = db.example.com   # the host')
    );
    expect(dotenv.parse(text).DB_HOST).toBe('db.example.com');
  });

  it('replaces the last definition of a name (the one dotenv keeps)', () => {
    const text = setEnvValue(FILE, 'DB_PASSWORD', 'new secret');
    expect(text).toBe(FILE.replace('DB_PASSWORD=second-definition', "DB_PASSWORD='new secret'"));
    expect(dotenv.parse(text).DB_PASSWORD).toBe('new secret');
  });

  it('replaces a value over several lines with one line', () => {
    const text = setEnvValue(FILE, 'MULTI', 'one');
    expect(text).toBe(FILE.replace("MULTI='line one\r\nline two' # kept", 'MULTI=one # kept'));
    expect(dotenv.parse(text).MULTI).toBe('one');
    expect(dotenv.parse(text).LAST).toBe('1');
  });

  it('adds a new name at the end, with the line end of the file', () => {
    expect(setEnvValue(FILE, 'NEW', 'v')).toBe(`${FILE}\r\nNEW=v\r\n`);
    expect(setEnvValue('A=1\n', 'NEW', 'v')).toBe('A=1\nNEW=v\n');
    expect(setEnvValue('', 'NEW', 'v')).toBe('NEW=v\n');
    expect(appendLines('A=1', ['B=2'])).toBe('A=1\nB=2\n');
  });

  it('reads the entries of a file with where they are', () => {
    expect(envEntrySpans(FILE).map(span => [span.name, span.first, span.last])).toEqual([
      ['DB_HOST', 1, 1],
      ['DB_PASSWORD', 3, 3],
      ['MULTI', 4, 5],
      ['DB_PASSWORD', 7, 7],
      ['LAST', 8, 8]
    ]);
  });
});

describe('.env.example and .gitignore', () => {
  const EXAMPLE = '# MySQL\nMYSQL_HOST=127.0.0.1\nMYSQL_PASSWORD=change-me # a placeholder\n\n# API\nAPI_KEY=\n';

  it('creates the env file from the example with empty values, comments kept', () => {
    const change = envFromExample(null, EXAMPLE, false);
    expect(change.text).toBe('# MySQL\nMYSQL_HOST=\nMYSQL_PASSWORD=\n\n# API\nAPI_KEY=\n');
    expect(change.lines.map(line => line.text)).toEqual([
      '# MySQL',
      'MYSQL_HOST=',
      'MYSQL_PASSWORD=',
      '',
      '# API',
      'API_KEY='
    ]);
    expect(change.lines.some(line => line.copied)).toBe(false);
  });

  it('copies the values of the example only when asked, and never shows them in the preview', () => {
    const change = envFromExample(null, EXAMPLE, true);
    expect(dotenv.parse(change.text)).toEqual({ MYSQL_HOST: '127.0.0.1', MYSQL_PASSWORD: 'change-me', API_KEY: '' });
    expect(JSON.stringify(change.lines)).not.toContain('127.0.0.1');
    expect(JSON.stringify(change.lines)).not.toContain('change-me');
    expect(change.lines.filter(line => line.copied).map(line => line.text)).toEqual([
      'MYSQL_HOST=',
      'MYSQL_PASSWORD=',
      'API_KEY='
    ]);
  });

  it('adds only the names the env file does not have', () => {
    const change = envFromExample('MYSQL_HOST=db\n', EXAMPLE, false);
    expect(change.text).toBe('MYSQL_HOST=db\nMYSQL_PASSWORD=\nAPI_KEY=\n');
    expect(change.lines).toEqual([{ text: 'MYSQL_PASSWORD=' }, { text: 'API_KEY=' }]);
    expect(envFromExample('MYSQL_HOST=db\nMYSQL_PASSWORD=x\nAPI_KEY=y', EXAMPLE, false).lines).toEqual([]);
  });

  it('adds names to the example with empty values', () => {
    const change = exampleWithNames(EXAMPLE, ['MYSQL_HOST', 'NEW_ONE', 'bad name', 'NEW_ONE']);
    expect(change.text).toBe(`${EXAMPLE}NEW_ONE=\n`);
    expect(change.lines).toEqual([{ text: 'NEW_ONE=' }]);
    expect(exampleWithNames(null, ['A']).text).toBe('A=\n');
  });

  it('tells whether a .gitignore covers the env file', () => {
    expect(gitignoreCovers('node_modules\n.env\n', '.env')).toBe(true);
    expect(gitignoreCovers('node_modules\n', '.env')).toBe(false);
    expect(gitignoreCovers('', '.env')).toBe(false);
    expect(gitignoreCovers('.env*\n', '.env')).toBe(true);
    expect(gitignoreCovers('*.env\n', 'config/prod.env')).toBe(true);
    expect(gitignoreCovers('/.env\n', '.env')).toBe(true);
    expect(gitignoreCovers('/.env\n', 'sub/.env')).toBe(false);
    expect(gitignoreCovers('.env\n', 'sub/.env')).toBe(true);
    expect(gitignoreCovers('secrets/\n', 'secrets/app.env')).toBe(true);
    expect(gitignoreCovers('.env\n!.env\n', '.env')).toBe(false);
    expect(gitignoreCovers('.env*\n!.env.example\n', '.env')).toBe(true);
    expect(gitignoreCovers('# .env\n', '.env')).toBe(false);
    expect(gitignoreCovers('**/.env\n', 'a/b/.env')).toBe(true);
    expect(gitignoreCovers('.env/\n', '.env')).toBe(false);
    expect(gitignoreLine('.env')).toBe('.env');
    expect(gitignoreLine('config/app.env')).toBe('/config/app.env');
  });
});

describe('the atomic write', () => {
  const base = path.join(REPO, '.tmp', `env-file-${randomBytes(5).toString('hex')}`);
  mkdirSync(base, { recursive: true });
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it('creates a file with the mode given (0600 for an env file)', async () => {
    const file = path.join(base, '.env');
    await writeFileAtomic(file, 'A=1\n', { createMode: 0o600 });
    expect(readFileSync(file, 'utf8')).toBe('A=1\n');
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('keeps the mode of a file that exists', async () => {
    const file = path.join(base, 'kept.env');
    writeFileSync(file, 'A=1\n', { mode: 0o640 });
    await writeFileAtomic(file, 'A=2\n', { createMode: 0o600 });
    expect(readFileSync(file, 'utf8')).toBe('A=2\n');
    expect(statSync(file).mode & 0o777).toBe(0o640);
  });

  it('leaves the file as it was, and no temp file, when the rename fails', async () => {
    const file = path.join(base, 'fail.env');
    writeFileSync(file, 'A=before\n', { mode: 0o600 });
    const before = readdirSync(base).sort();
    await expect(
      writeFileAtomic(file, 'A=after\n', {
        createMode: 0o600,
        hooks: {
          rename: async () => {
            throw new Error('rename failed');
          }
        }
      })
    ).rejects.toThrow('rename failed');
    expect(readFileSync(file, 'utf8')).toBe('A=before\n');
    expect(readdirSync(base).sort()).toEqual(before);
  });
});
