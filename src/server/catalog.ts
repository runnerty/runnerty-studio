import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { CatalogModule, ModuleCatalog } from '../shared/api.ts';
import { installedVersion } from './modules.ts';

/**
 * The list of official modules (`catalog/modules.json`, format 1, see `catalog/modules.schema.json`).
 *
 * Read by the SERVER, never by the browser: a plain GET of the official URL with no cookie and no header that says
 * anything of the user or the project (only `User-Agent: runnerty-studio/<version>`), 5 s at most, 1 MB at most,
 * https only, and a redirect only to the same host. The file is validated strictly: a file that breaks a rule of
 * the format is not used; an entry that breaks one is dropped (and counted).
 *
 * Where the list comes from, in order: the URL (at most once every 6 hours, unless a refresh is asked; a failure is
 * tried again after 5 minutes) → the last good copy in the user's cache folder → the copy shipped with the Studio.
 * `offline`: the URL is never read (cache, else the shipped copy). `source`: another list, an https URL or a file.
 */

export const OFFICIAL_CATALOG_URL = 'https://raw.githubusercontent.com/runnerty/modules/master/modules.json';
export const CATALOG_MAX_BYTES = 1024 * 1024;
export const CATALOG_TIMEOUT_MS = 5000;
export const CATALOG_REFRESH_MS = 6 * 60 * 60_000;
const RETRY_FAILED_MS = 5 * 60_000;
const MAX_REDIRECTS = 3;

type Kind = CatalogModule['kind'];
type Support = NonNullable<CatalogModule['support']>;

/** An entry of the file, validated. */
export interface CatalogEntry {
  name: string;
  kind: Kind;
  title: string;
  description: string;
  repository: string;
  docs?: string;
  tags: string[];
  runnerty: Record<string, Support>;
  deprecated?: string;
}

export interface ValidCatalog {
  entries: CatalogEntry[];
  /** Entries left out because they break a rule. */
  dropped: number;
}

// ───────────── validation (every rule of modules.schema.json) ─────────────

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: JsonObject, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));

const NAME = /^@runnerty\/(executor|notifier|trigger)-[a-z0-9][a-z0-9.-]*$/;
const REPOSITORY = /^https:\/\/github\.com\/runnerty\/[A-Za-z0-9._-]+$/;
const TAG = /^[a-z0-9-]+$/;
const DIST_TAG = /^[a-z][a-z0-9-]*$/;
const MAJOR = /^[1-9][0-9]*$/;
const KINDS = { executors: 'executor', notifiers: 'notifier', triggers: 'trigger' } as const;
const MODULE_KEYS = ['name', 'title', 'description', 'repository', 'docs', 'tags', 'runnerty', 'deprecated'] as const;

/** JSON Schema counts characters (code points), not UTF-16 units. */
const length = (text: string): number => [...text].length;

function isDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function supportOf(value: unknown): Support | null {
  if (!isObject(value) || !onlyKeys(value, ['tag', 'range', 'status'])) return null;
  if (typeof value.tag !== 'string' || !DIST_TAG.test(value.tag) || typeof value.range !== 'string') return null;
  const support: Support = { tag: value.tag, range: value.range };
  if (value.status !== undefined) {
    if (value.status !== 'stable' && value.status !== 'beta' && value.status !== 'alpha') return null;
    support.status = value.status;
  }
  return support;
}

/** An entry of a list of the file, or null when it breaks a rule (or is of another kind than its list). */
export function entryOf(value: unknown, kind: Kind): CatalogEntry | null {
  if (!isObject(value) || !onlyKeys(value, MODULE_KEYS)) return null;
  const { name, title, description, repository, docs, tags, runnerty, deprecated } = value;
  if (typeof name !== 'string' || !NAME.test(name) || !name.startsWith(`@runnerty/${kind}-`)) return null;
  if (typeof title !== 'string' || length(title) > 60) return null;
  if (typeof description !== 'string' || length(description) > 240) return null;
  if (typeof repository !== 'string' || !REPOSITORY.test(repository)) return null;
  if (docs !== undefined && (typeof docs !== 'string' || !docs.startsWith('https://'))) return null;
  if (deprecated !== undefined && typeof deprecated !== 'string') return null;
  if (tags !== undefined) {
    if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string' || !TAG.test(tag))) return null;
    if (new Set(tags).size !== tags.length) return null;
  }
  if (!isObject(runnerty) || !Object.keys(runnerty).length) return null;
  const majors: Record<string, Support> = {};
  for (const [major, item] of Object.entries(runnerty)) {
    const support = supportOf(item);
    if (!MAJOR.test(major) || !support) return null;
    majors[major] = support;
  }
  const entry: CatalogEntry = {
    name,
    kind,
    title,
    description,
    repository,
    tags: (tags as string[] | undefined) ?? [],
    runnerty: majors
  };
  if (docs !== undefined) entry.docs = docs as string;
  if (deprecated !== undefined) entry.deprecated = deprecated as string;
  return entry;
}

/** Validates a parsed file. Throws when the file itself breaks a rule; drops the entries that do. */
export function validateCatalog(json: unknown): ValidCatalog {
  if (!isObject(json)) throw new Error('The list of modules must be a JSON object.');
  if (!onlyKeys(json, ['$schema', 'format', 'updated', 'executors', 'notifiers', 'triggers']))
    throw new Error('The list of modules has properties that format 1 does not have.');
  if (json.format !== 1) throw new Error(`Unknown format of the list of modules: ${JSON.stringify(json.format)}.`);
  if (json.$schema !== undefined && typeof json.$schema !== 'string') throw new Error('"$schema" must be a text.');
  if (json.updated !== undefined && !isDate(json.updated)) throw new Error('"updated" must be a date (YYYY-MM-DD).');
  const entries: CatalogEntry[] = [];
  let dropped = 0;
  for (const [list, kind] of Object.entries(KINDS)) {
    const items = json[list];
    if (!Array.isArray(items)) throw new Error(`"${list}" must be a list.`);
    for (const item of items) {
      const entry = entryOf(item, kind);
      // (a name given twice: the first one counts)
      if (!entry || entries.some(known => known.name === entry.name)) dropped++;
      else entries.push(entry);
    }
  }
  return { entries, dropped };
}

// ───────────── where it is read from ─────────────

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface CatalogOptions {
  /** Never read a URL: the cache, else the shipped copy. */
  offline?: boolean;
  /** `--catalog`: another list, an https URL or a file path (default: the official URL). */
  source?: string;
  /** Injected in tests. */
  fetch?: FetchFn;
  /** Folder of the user cache; null: no cache on disk. Default: the user's cache folder. */
  cacheDir?: string | null;
  /** The shipped copy (default: catalog/modules.json of the package). */
  bundledPath?: string;
  timeoutMs?: number;
  refreshMs?: number;
  now?: () => number;
  /** `User-Agent` version. */
  studioVersion?: string;
}

/** The user's cache folder for the Studio. */
export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.XDG_CACHE_HOME) return path.join(env.XDG_CACHE_HOME, 'runnerty-studio');
  if (platform === 'darwin') return path.join(homedir(), 'Library', 'Caches', 'runnerty-studio');
  if (platform === 'win32')
    return path.join(env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'), 'runnerty-studio');
  return path.join(homedir(), '.cache', 'runnerty-studio');
}

/** The copy shipped with the Studio: `dist/catalog/modules.json` when built, `catalog/modules.json` in the repo. */
export function defaultBundledPath(): string {
  const candidates = [
    path.resolve(import.meta.dirname, '..', 'catalog', 'modules.json'),
    path.resolve(import.meta.dirname, '..', '..', 'catalog', 'modules.json')
  ];
  return candidates.find(file => existsSync(file)) ?? candidates[candidates.length - 1];
}

function isUrl(source: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(source) && !/^[a-z]:[\\/]/i.test(source);
}

/** Reads a body up to `limit` bytes. */
async function readLimited(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw new Error(`the list is larger than ${limit} bytes`);
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`the list is larger than ${limit} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** A plain GET: https only, a redirect only to the same host, nothing of the user sent. */
export async function fetchCatalogText(
  url: string,
  options: { fetch?: FetchFn; timeoutMs?: number; studioVersion?: string } = {}
): Promise<string> {
  const fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
  let current = new URL(url);
  if (current.protocol !== 'https:') throw new Error('only an https URL is read');
  if (current.username || current.password) throw new Error('a URL with credentials is not read');
  const host = current.host;
  const signal = AbortSignal.timeout(options.timeoutMs ?? CATALOG_TIMEOUT_MS);
  for (let redirects = 0; ; redirects++) {
    let response: Response;
    try {
      response = await fetchFn(current.href, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        signal,
        headers: { 'user-agent': `runnerty-studio/${options.studioVersion ?? '0.0.0'}`, accept: 'application/json' }
      });
    } catch (error) {
      if (signal.aborted)
        throw new Error(`no answer in ${Math.round((options.timeoutMs ?? CATALOG_TIMEOUT_MS) / 1000)} s`);
      throw error;
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!location) throw new Error(`HTTP ${response.status} without a location`);
      const next = new URL(location, current);
      if (next.protocol !== 'https:' || next.host !== host)
        throw new Error(`a redirect to another host (${next.host}) is not followed`);
      if (redirects >= MAX_REDIRECTS) throw new Error('too many redirects');
      current = next;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${response.status}`);
    }
    return readLimited(response, CATALOG_MAX_BYTES);
  }
}

interface Loaded {
  catalog: ValidCatalog;
  source: ModuleCatalog['source'];
  url?: string;
  fetchedAt?: string;
  error?: string;
  /** When this was decided (ms): the next read of the URL waits for the refresh time. */
  at: number;
}

interface CacheFile {
  url: string;
  fetchedAt: string;
  catalog: unknown;
}

export class CatalogSource {
  private readonly options: CatalogOptions;
  private loaded: Loaded | null = null;
  private pending: Promise<Loaded> | null = null;
  /** Reads of the URL or file (for tests). */
  reads = 0;

  constructor(options: CatalogOptions = {}) {
    this.options = options;
  }

  private get url(): string {
    return this.options.source ?? OFFICIAL_CATALOG_URL;
  }

  private get remote(): boolean {
    return isUrl(this.url);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private cacheFile(): string | null {
    // Only lists read from a URL are cached; a local file is read again.
    if (!this.remote) return null;
    const dir = this.options.cacheDir === undefined ? defaultCacheDir() : this.options.cacheDir;
    return dir ? path.join(dir, 'modules.json') : null;
  }

  private async readCache(): Promise<{ catalog: ValidCatalog; fetchedAt: string } | null> {
    const file = this.cacheFile();
    if (!file) return null;
    try {
      const json = JSON.parse(await readFile(file, 'utf8')) as CacheFile;
      if (json.url !== this.url || typeof json.fetchedAt !== 'string' || Number.isNaN(Date.parse(json.fetchedAt)))
        return null;
      return { catalog: validateCatalog(json.catalog), fetchedAt: json.fetchedAt };
    } catch {
      return null;
    }
  }

  private async writeCache(json: unknown, fetchedAt: string): Promise<void> {
    const file = this.cacheFile();
    if (!file) return;
    try {
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify({ url: this.url, fetchedAt, catalog: json } satisfies CacheFile), {
        mode: 0o600
      });
      await rename(temp, file).catch(async error => {
        await rm(temp, { force: true });
        throw error;
      });
    } catch {
      // A cache that cannot be written only means reading the URL again next time.
    }
  }

  private async bundled(error?: string): Promise<Loaded> {
    const file = this.options.bundledPath ?? defaultBundledPath();
    const loaded: Loaded = {
      catalog: validateCatalog(JSON.parse(await readFile(file, 'utf8'))),
      source: 'bundled',
      at: this.now()
    };
    if (error) loaded.error = error;
    return loaded;
  }

  private async load(refresh: boolean): Promise<Loaded> {
    const refreshMs = this.options.refreshMs ?? CATALOG_REFRESH_MS;
    const cached = await this.readCache();
    const fresh = cached && this.now() - Date.parse(cached.fetchedAt) < refreshMs;
    const fromCache = (error?: string): Loaded | null => {
      if (!cached) return null;
      const loaded: Loaded = {
        catalog: cached.catalog,
        source: 'cache',
        url: this.url,
        fetchedAt: cached.fetchedAt,
        // (fresh: its age counts from when it was read; an old one used for an error is retried later)
        at: error ? this.now() : Date.parse(cached.fetchedAt)
      };
      if (error) loaded.error = error;
      return loaded;
    };
    if (this.remote && this.options.offline) return fromCache() ?? this.bundled();
    if (this.remote && fresh && !refresh) return fromCache() as Loaded;

    let json: unknown;
    try {
      this.reads++;
      const text = this.remote
        ? await fetchCatalogText(this.url, {
            fetch: this.options.fetch,
            timeoutMs: this.options.timeoutMs,
            studioVersion: this.options.studioVersion
          })
        : await readLocal(this.url);
      try {
        json = JSON.parse(text) as unknown;
      } catch {
        throw new Error('it is not valid JSON');
      }
      const catalog = validateCatalog(json);
      const fetchedAt = new Date(this.now()).toISOString();
      if (this.remote) await this.writeCache(json, fetchedAt);
      return { catalog, source: 'remote', url: this.url, fetchedAt, at: this.now() };
    } catch (error) {
      const why = `The list of modules at ${this.url} could not be used: ${(error as Error).message}.`;
      return fromCache(why) ?? this.bundled(why);
    }
  }

  /** The list, as cached, or read again when it is old (or failed a while ago), or when `refresh`. */
  async get(refresh = false): Promise<Loaded> {
    const loaded = this.loaded;
    const refreshMs = this.options.refreshMs ?? CATALOG_REFRESH_MS;
    if (loaded && !refresh) {
      const age = this.now() - loaded.at;
      const failed = loaded.error !== undefined || (loaded.source === 'bundled' && !this.options.offline);
      if (age < (failed ? RETRY_FAILED_MS : refreshMs)) return loaded;
    }
    this.pending ??= this.load(refresh).finally(() => {
      this.pending = null;
    });
    this.loaded = await this.pending;
    return this.loaded;
  }
}

async function readLocal(file: string): Promise<string> {
  const text = await readFile(path.resolve(file), 'utf8');
  if (Buffer.byteLength(text) > CATALOG_MAX_BYTES)
    throw new Error(`the list is larger than ${CATALOG_MAX_BYTES} bytes`);
  return text;
}

/** The Runnerty major of an engine version (`4.0.0-alpha.0` → 4). */
export function majorOf(version: string): number {
  const match = /^v?(\d+)\./.exec(version);
  return match ? Number(match[1]) : 0;
}

/** The answer of GET /api/modules/catalog for a project. */
export async function moduleCatalog(
  source: CatalogSource,
  project: { root: string; engineVersion: string },
  refresh = false
): Promise<ModuleCatalog> {
  const loaded = await source.get(refresh);
  const major = majorOf(project.engineVersion);
  const modules = await Promise.all(
    loaded.catalog.entries.map(async entry => {
      const version = await installedVersion(project.root, entry.name);
      const item: CatalogModule = {
        name: entry.name,
        kind: entry.kind,
        title: entry.title,
        description: entry.description,
        repository: entry.repository,
        tags: [...entry.tags],
        majors: Object.keys(entry.runnerty)
          .map(Number)
          .sort((a, b) => a - b),
        installed: version !== null
      };
      if (entry.docs) item.docs = entry.docs;
      const support = entry.runnerty[String(major)];
      if (support) item.support = { ...support };
      if (entry.deprecated) item.deprecated = entry.deprecated;
      if (version !== null) item.installedVersion = version;
      return item;
    })
  );
  const answer: ModuleCatalog = { modules, major, source: loaded.source };
  if (loaded.url && loaded.source !== 'bundled') answer.url = loaded.url;
  if (loaded.fetchedAt && loaded.source !== 'bundled') answer.fetchedAt = loaded.fetchedAt;
  if (loaded.error) answer.error = loaded.error;
  return answer;
}
