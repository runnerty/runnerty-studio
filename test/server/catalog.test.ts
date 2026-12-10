import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CatalogSource,
  defaultCacheDir,
  entryOf,
  moduleCatalog,
  OFFICIAL_CATALOG_URL,
  validateCatalog,
  type FetchFn
} from '../../src/server/catalog.ts';
import { REPO } from './helpers.ts';

const BUNDLED = path.join(REPO, 'catalog', 'modules.json');
const SCHEMA = path.join(REPO, 'catalog', 'modules.schema.json');
const bundledJson = (): any => JSON.parse(readFileSync(BUNDLED, 'utf8'));
/** This repo: runnerty 4 and some @runnerty modules are installed in its node_modules. */
const PROJECT = { root: REPO, engineVersion: '4.0.0-alpha.0' };

let dir: string;
beforeEach(() => {
  dir = path.join(REPO, '.tmp', `catalog-${randomBytes(6).toString('hex')}`);
  mkdirSync(dir, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A remote list: what the official URL would serve. */
function remoteList(): any {
  const json = bundledJson();
  json.executors[0].description = 'From the remote list.';
  return json;
}

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn: FetchFn = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return { fn, calls };
}

const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

describe('the bundled list (catalog/modules.json)', () => {
  it('follows every rule of modules.schema.json and is Prettier-formatted', async () => {
    const data = bundledJson();
    const schema = JSON.parse(readFileSync(SCHEMA, 'utf8'));
    // The rules of the schema, checked one by one (no validator dependency):
    expect(Object.keys(data).every(key => Object.keys(schema.properties).includes(key))).toBe(true);
    for (const key of schema.required) expect(data).toHaveProperty(key);
    expect(data.format).toBe(1);
    expect(data.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const module = schema.definitions.module;
    const support = schema.definitions.support;
    const names = new Set<string>();
    for (const list of ['executors', 'notifiers', 'triggers']) {
      for (const entry of data[list]) {
        for (const key of module.required) expect(entry, entry.name).toHaveProperty(key);
        expect(
          Object.keys(entry).every(key => key in module.properties),
          entry.name
        ).toBe(true);
        expect(entry.name).toMatch(new RegExp(module.properties.name.pattern));
        expect(entry.name.startsWith(`@runnerty/${list.slice(0, -1)}-`)).toBe(true);
        expect([...entry.title].length).toBeLessThanOrEqual(module.properties.title.maxLength);
        expect([...entry.description].length).toBeLessThanOrEqual(module.properties.description.maxLength);
        expect(entry.repository).toMatch(new RegExp(module.properties.repository.pattern));
        expect(entry.repository).toBe(`https://github.com/runnerty/${entry.name.slice('@runnerty/'.length)}`);
        for (const tag of entry.tags ?? []) expect(tag).toMatch(new RegExp(module.properties.tags.items.pattern));
        expect(new Set(entry.tags).size).toBe(entry.tags.length);
        expect(Object.keys(entry.runnerty).length).toBeGreaterThan(0);
        for (const [major, item] of Object.entries<any>(entry.runnerty)) {
          expect(major).toMatch(new RegExp(module.properties.runnerty.propertyNames.pattern));
          for (const key of support.required) expect(item).toHaveProperty(key);
          expect(Object.keys(item).every(key => key in support.properties)).toBe(true);
          expect(item.tag).toMatch(new RegExp(support.properties.tag.pattern));
          expect(item.range).toMatch(/^\^\d+\.\d+\.\d+(-[a-z]+\.\d+)?$/);
          if (item.status) expect(support.properties.status.enum).toContain(item.status);
        }
        expect(names.has(entry.name)).toBe(false);
        names.add(entry.name);
      }
    }
    expect(names.size).toBe(39);
    // And the Studio's own validator keeps every entry.
    expect(validateCatalog(data).dropped).toBe(0);
    const text = readFileSync(BUNDLED, 'utf8');
    expect(await prettier.format(text, { ...(await prettier.resolveConfig(BUNDLED)), filepath: BUNDLED })).toBe(text);
  });

  it('16 modules have a version for Runnerty 4; the others only for 3', () => {
    const entries = validateCatalog(bundledJson()).entries;
    expect(entries.filter(entry => entry.runnerty['4']).length).toBe(16);
    expect(entries.find(entry => entry.name === '@runnerty/executor-sqlserver')?.runnerty).toEqual({
      '4': { tag: 'next', range: '^5.0.0-alpha.0', status: 'alpha' },
      '3': { tag: 'latest', range: '^4.0.0' }
    });
  });
});

describe('validation', () => {
  it('drops an entry that breaks a rule and refuses a file that does', () => {
    const good = bundledJson().executors[0];
    const bad = [
      { ...good, name: 'executor-x' },
      { ...good, name: '@runnerty/notifier-x' },
      { ...good, title: 'x'.repeat(61) },
      { ...good, description: 'x'.repeat(241) },
      { ...good, repository: 'https://evil.example.com/runnerty/x' },
      { ...good, docs: 'http://docs' },
      { ...good, tags: ['Bad Tag'] },
      { ...good, tags: ['a', 'a'] },
      { ...good, runnerty: {} },
      { ...good, runnerty: { '04': { tag: 'next', range: '^4' } } },
      { ...good, runnerty: { '4': { tag: 'next' } } },
      { ...good, runnerty: { '4': { tag: 'next', range: '^4', status: 'beta-ish' } } },
      { ...good, extra: true },
      'text'
    ];
    for (const item of bad) expect(entryOf(item, 'executor'), JSON.stringify(item).slice(0, 80)).toBeNull();
    const file = { format: 1, executors: [good, ...bad, good], notifiers: [], triggers: [] };
    expect(validateCatalog(file)).toMatchObject({ entries: [{ name: good.name }], dropped: bad.length + 1 });
    for (const broken of [
      [],
      { ...file, format: 2 },
      { ...file, executors: {} },
      { ...file, more: 1 },
      { ...file, updated: '2026-13-45' },
      { executors: [], notifiers: [], triggers: [] }
    ])
      expect(() => validateCatalog(broken)).toThrow();
  });
});

describe('where the list comes from (no network: the fetch is injected)', () => {
  const source = (fn: FetchFn, extra: object = {}) =>
    new CatalogSource({ fetch: fn, cacheDir: dir, timeoutMs: 200, studioVersion: '9.9.9', ...extra });

  it('reads the official URL with a plain GET and caches it on disk', async () => {
    const remote = fakeFetch(() => json(remoteList()));
    const catalog = await moduleCatalog(source(remote.fn), PROJECT);
    expect(catalog.source).toBe('remote');
    expect(catalog.url).toBe(OFFICIAL_CATALOG_URL);
    expect(catalog.fetchedAt).toBeTruthy();
    expect(catalog.error).toBeUndefined();
    expect(catalog.modules[0].description).toBe('From the remote list.');
    expect(remote.calls).toHaveLength(1);
    const { init } = remote.calls[0];
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('manual');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({ 'user-agent': 'runnerty-studio/9.9.9', accept: 'application/json' });
    const cached = JSON.parse(readFileSync(path.join(dir, 'modules.json'), 'utf8'));
    expect(cached.url).toBe(OFFICIAL_CATALOG_URL);
    expect(cached.catalog.executors[0].description).toBe('From the remote list.');
  });

  it('support is the entry for the project major (4 here); majors lists all', async () => {
    const catalog = await moduleCatalog(source(fakeFetch(() => json(remoteList())).fn), PROJECT);
    expect(catalog.major).toBe(4);
    const shell = catalog.modules.find(item => item.name === '@runnerty/executor-shell')!;
    expect(shell).toMatchObject({ kind: 'executor', majors: [3, 4], installed: true });
    expect(shell.support).toEqual({ tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' });
    expect(shell.installedVersion).toMatch(/^4\./);
    const postgres = catalog.modules.find(item => item.name === '@runnerty/executor-postgres')!;
    expect(postgres).toMatchObject({ majors: [3], installed: false });
    expect(postgres.support).toBeUndefined();
    const three = await moduleCatalog(source(fakeFetch(() => json(remoteList())).fn), {
      ...PROJECT,
      engineVersion: '3.2.0'
    });
    expect(three.modules.find(item => item.name === '@runnerty/executor-postgres')!.support).toEqual({
      tag: 'latest',
      range: '^3.0.0'
    });
  });

  for (const [name, handler, error] of [
    [
      'a timeout',
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      /no answer/
    ],
    ['a 404', () => new Response('Not found', { status: 404 }), /HTTP 404/],
    ['invalid JSON', () => new Response('{ nope', { status: 200 }), /not valid JSON/],
    ['an unknown format', () => json({ ...remoteList(), format: 2 }), /Unknown format/],
    [
      'a redirect to another host',
      () => new Response(null, { status: 302, headers: { location: 'https://evil.example.com/x.json' } }),
      /another host/
    ],
    ['a body over 1 MB', () => new Response('x'.repeat(1024 * 1024 + 1)), /larger/]
  ] as const) {
    it(`${name}: the bundled copy, with the reason`, async () => {
      const remote = fakeFetch(handler as never);
      const catalog = await moduleCatalog(source(remote.fn), PROJECT);
      expect(catalog.source).toBe('bundled');
      expect(catalog.error).toMatch(error);
      expect(catalog.url).toBeUndefined();
      expect(catalog.modules).toHaveLength(39);
      expect(remote.calls.every(call => !call.url.includes('evil'))).toBe(true);
    });
  }

  it('a redirect to the same host is followed', async () => {
    const remote = fakeFetch(url =>
      url === OFFICIAL_CATALOG_URL
        ? new Response(null, { status: 301, headers: { location: '/runnerty/modules/main/modules.json' } })
        : json(remoteList())
    );
    const catalog = await moduleCatalog(source(remote.fn), PROJECT);
    expect(catalog.source).toBe('remote');
    expect(remote.calls[1].url).toBe('https://raw.githubusercontent.com/runnerty/modules/main/modules.json');
  });

  it('invalid entries are dropped, the rest is used', async () => {
    const list = remoteList();
    list.executors.push({ name: '../evil', title: 'x' });
    const catalog = await moduleCatalog(source(fakeFetch(() => json(list)).fn), PROJECT);
    expect(catalog.source).toBe('remote');
    expect(catalog.modules).toHaveLength(39);
  });

  it('uses the cache when fresh, refreshes it when old or asked, and falls back to it when the URL fails', async () => {
    let now = Date.parse('2026-12-10T10:00:00Z');
    let fail = false;
    const remote = fakeFetch(() => (fail ? new Response('down', { status: 503 }) : json(remoteList())));
    const options = { now: () => now };
    expect((await moduleCatalog(source(remote.fn, options), PROJECT)).source).toBe('remote');
    // A new Studio an hour later: the copy of its cache, no request.
    now += 60 * 60_000;
    const second = source(remote.fn, options);
    const cached = await moduleCatalog(second, PROJECT);
    expect(cached.source).toBe('cache');
    expect(cached.fetchedAt).toBe('2026-12-10T10:00:00.000Z');
    expect(remote.calls).toHaveLength(1);
    // Asked to refresh: read again.
    expect((await moduleCatalog(second, PROJECT, true)).source).toBe('remote');
    expect(remote.calls).toHaveLength(2);
    // 7 hours later the URL fails: the old cache, with the reason.
    now += 7 * 60 * 60_000;
    fail = true;
    const third = await moduleCatalog(source(remote.fn, options), PROJECT);
    expect(third.source).toBe('cache');
    expect(third.error).toMatch(/HTTP 503/);
    expect(remote.calls).toHaveLength(3);
  });

  it('--offline never reads the URL: the cache, else the bundled copy', async () => {
    const remote = fakeFetch(() => json(remoteList()));
    expect((await moduleCatalog(source(remote.fn, { offline: true }), PROJECT)).source).toBe('bundled');
    expect(remote.calls).toHaveLength(0);
    await moduleCatalog(source(remote.fn), PROJECT);
    const offline = await moduleCatalog(source(remote.fn, { offline: true }), PROJECT);
    expect(offline.source).toBe('cache');
    expect(remote.calls).toHaveLength(1);
  });

  it('--catalog with a local file; an http URL is refused', async () => {
    const file = path.join(dir, 'mine.json');
    writeFileSync(file, JSON.stringify(remoteList()));
    const remote = fakeFetch(() => json({}));
    const local = await moduleCatalog(source(remote.fn, { source: file }), PROJECT);
    expect(local.source).toBe('remote');
    expect(local.url).toBe(file);
    expect(local.modules[0].description).toBe('From the remote list.');
    const http = await moduleCatalog(source(remote.fn, { source: 'http://example.com/list.json' }), PROJECT);
    expect(http.source).toBe('bundled');
    expect(http.error).toMatch(/https/);
    expect(remote.calls).toHaveLength(0);
  });

  it('the cache folder follows the platform', () => {
    expect(defaultCacheDir({ XDG_CACHE_HOME: '/x/cache' }, 'linux')).toBe('/x/cache/runnerty-studio');
    expect(defaultCacheDir({}, 'darwin')).toMatch(/Library\/Caches\/runnerty-studio$/);
    expect(defaultCacheDir({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'win32')).toContain('runnerty-studio');
  });
});
