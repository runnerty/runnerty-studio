import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXECUTOR_BRANDS, executorBrand } from '../../src/web/features/canvas/brands.ts';

const slug = (type: string | null, id?: string) => executorBrand(type, id)?.slug ?? null;

describe('the logo of an executor', () => {
  it('comes from the module type, as the config and as npm write it', () => {
    expect(slug('@runnerty-executor-mysql')).toBe('mysql');
    expect(slug('@runnerty/executor-mysql')).toBe('mysql');
    expect(slug('@runnerty-executor-postgres')).toBe('postgresql');
    expect(slug('@runnerty-executor-snowflake')).toBe('snowflake');
    expect(slug('@runnerty-executor-redis')).toBe('redis');
    expect(slug('@runnerty-executor-js')).toBe('javascript');
    expect(slug('@runnerty-executor-puppeteer-export')).toBe('puppeteer');
    expect(slug('@runnerty-executor-cypress')).toBe('cypress');
    expect(slug('@runnerty-executor-mqtt')).toBe('mqtt');
    expect(slug('@runnerty-executor-twitter')).toBe('x');
    expect(slug('@example/runnerty-executor-mariadb')).toBe('mariadb');
    expect(slug('executor-pg')).toBe('postgresql');
  });

  it('is none for executors without a known logo: they keep the icon of their kind', () => {
    for (const type of ['shell', 'sqlserver', 'http', 's3', 'ec2', 'ftp', 'mail', 'wait', 'filesystem', 'amqp'])
      expect(slug(`@runnerty-executor-${type}`)).toBeNull();
    // `js` only as a word of the name.
    expect(slug('@runnerty-executor-json2csv')).toBeNull();
    expect(slug('@runnerty-executor-parse-xml-json')).toBeNull();
    expect(slug(null)).toBeNull();
  });

  it('covers notifiers and triggers too, by type or by package name', () => {
    expect(slug('@runnerty-notifier-telegram')).toBe('telegram');
    expect(slug('@runnerty/notifier-telegram')).toBe('telegram');
    expect(slug('@runnerty/trigger-twitter')).toBe('x');
    for (const name of ['notifier-console', 'notifier-mail', 'notifier-slack', 'notifier-twilio'])
      expect(slug(`@runnerty/${name}`)).toBeNull();
    for (const name of ['trigger-schedule', 'trigger-server', 'trigger-immediate', 'trigger-file-watcher'])
      expect(slug(`@runnerty/${name}`)).toBeNull();
  });

  it('falls back to the id only when there is no type', () => {
    expect(slug(null, 'mysql_default')).toBe('mysql');
    expect(slug('@runnerty-executor-shell', 'mysql_dump')).toBeNull();
  });

  it('every brand has a mark and a name', () => {
    expect(EXECUTOR_BRANDS.length).toBeGreaterThan(15);
    for (const brand of EXECUTOR_BRANDS) {
      expect(brand.path, brand.slug).toMatch(/^[Mm]/);
      expect(brand.title, brand.slug).not.toBe('');
    }
  });
});

// ── Contrast: the mark on the card of each theme, 3:1 as the other executor colours. ──

function token(css: string, selector: string, name: string): string {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('\n}', start));
  const match = new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`).exec(body);
  if (!match) throw new Error(`${name} of ${selector} is not a #rrggbb colour`);
  return match[1];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('the colours of the logos (WCAG 2.1, 3:1 on the card)', () => {
  const css = readFileSync(path.resolve(import.meta.dirname, '../../src/web/styles/tokens.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ''
  );
  const cards = { dark: token(css, ':root', '--rs-card'), light: token(css, ":root[data-theme='light']", '--rs-card') };
  for (const theme of ['dark', 'light'] as const) {
    it(`${theme} theme`, () => {
      const failures = EXECUTOR_BRANDS.map(brand => ({ slug: brand.slug, ratio: ratio(brand[theme], cards[theme]) }))
        .filter(x => x.ratio < 3)
        .map(x => `${x.slug}: ${x.ratio.toFixed(2)} < 3`);
      expect(failures).toEqual([]);
    });
  }
});
