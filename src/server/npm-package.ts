import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModuleKind, PackageMetadata, RunnertySign } from '../shared/api.ts';
import { HttpError } from './router.ts';

/**
 * A package outside the official list of modules, installed on the user's request as a Runnerty module.
 *
 * Installing it runs `npm install`, which can run code of the package (and of its dependencies) on this machine, so
 * nothing is installed before the user has seen what the registry says of it:
 *
 *   - the spec is a plain package name, optionally with an exact version or a dist-tag, and nothing else, checked
 *     here with a strict expression (no range, path, URL, git, tarball, alias or option);
 *   - its metadata is read by the server with a plain GET of the registry (no program is run for it: the only
 *     program the Studio runs is the project's runnerty), from the registry npm installs from (`npm_config_registry`,
 *     else the project's `.npmrc`, else registry.npmjs.org): https only (http only to this machine), no credentials,
 *     no cookie, nothing about the project, 10 s and 10 MB at most, a redirect only to the same host;
 *   - the version installed is the exact version that was shown (`<name>@<version>`), never what a tag points to
 *     later.
 */

export const REGISTRY_TIMEOUT_MS = 10_000;
export const REGISTRY_MAX_BYTES = 10 * 1024 * 1024;
export const DEFAULT_REGISTRY = 'https://registry.npmjs.org/';
const MAX_REDIRECTS = 3;

/** A package name as npm publishes it today: lower case, an optional scope. */
const NAME = '(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*';
/** An exact semver version (with an optional prerelease; no build metadata, no range). */
const VERSION = '(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?';
/** A dist-tag: a word that npm cannot read as a range (`x`, `v1`… are ranges, so they are refused). */
const TAG = '[a-z][a-z0-9-]*';
export const PACKAGE_SPEC = new RegExp(`^(${NAME})(?:@(${VERSION}|${TAG}))?$`);
const RANGE_LIKE_TAG = /^(x|v\d.*)$/;

/** Packages that are the Studio or the engine itself: never added as a module. */
export const PROTECTED_PACKAGES = [
  'runnerty',
  '@runnerty/studio',
  '@runnerty/module-core',
  '@runnerty/interpreter-core'
];

export interface PackageSpec {
  /** As asked. */
  spec: string;
  name: string;
  version?: string;
  tag?: string;
}

/** A plain package name with an optional exact version or dist-tag, or 400. */
export function parsePackageSpec(spec: unknown): PackageSpec {
  const refuse = (): never => {
    throw new HttpError(
      400,
      'Give a package name, optionally with an exact version or a tag (`name`, `@scope/name`, `name@1.2.3`, ' +
        '`name@next`): no range, path, URL, git, tarball, alias or option.',
      'bad-package-spec'
    );
  };
  if (typeof spec !== 'string' || spec.length > 260) return refuse();
  const match = PACKAGE_SPEC.exec(spec);
  if (!match || match[1].length > 214) return refuse();
  const [, name, suffix] = match;
  if (suffix === undefined) return { spec, name };
  if (/^\d/.test(suffix)) return { spec, name, version: suffix };
  if (RANGE_LIKE_TAG.test(suffix)) return refuse();
  return { spec, name, tag: suffix };
}

/** The name without its scope: `@runnerty/executor-mysql` → `executor-mysql`. */
const bare = (name: string): string => name.replace(/^@[^/]+\//, '');

/** Levenshtein distance, giving up (returning `max + 1`) once it is over `max`. */
export function editDistance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      current.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

/**
 * Official modules whose name is close to `name`: the same name in another scope (or without one), or at most two
 * edits away. A package named like an official one is a classic way to get installed by mistake.
 */
export function similarOfficial(name: string, official: readonly string[]): PackageMetadata['similar'] {
  const found: PackageMetadata['similar'] = [];
  for (const other of official) {
    if (other === name) continue;
    if (bare(other) === bare(name)) found.push({ name: other, why: 'scope' });
    else if (editDistance(name, other, 2) <= 2) found.push({ name: other, why: 'distance' });
  }
  return found;
}

// ───────────── the registry ─────────────

const isLoopback = (host: string): boolean => ['127.0.0.1', 'localhost', '[::1]'].includes(host);

/** A registry URL the Studio reads from: https (http only to this machine), without credentials; or null. */
export function checkRegistryUrl(text: string): URL | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) return null;
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

/** `${NAME}` in an .npmrc value, from the environment (as npm does). */
const expand = (value: string, env: Record<string, string | undefined>): string =>
  value.replace(/\$\{([^}]+)\}/g, (_, key: string) => env[key] ?? '');

/** The `registry` (or `@scope:registry`) of an .npmrc text. */
export function registryInNpmrc(text: string, scope: string | undefined, env: Record<string, string | undefined>) {
  let general: string | undefined;
  let scoped: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const match = /^([^=\s]+)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const value = expand(match[2].replace(/^(["'])(.*)\1$/, '$2'), env);
    if (match[1] === 'registry') general = value;
    else if (scope && match[1] === `${scope}:registry`) scoped = value;
  }
  return scoped ?? general;
}

/**
 * The registry npm installs `name` from, as far as the Studio can tell without running npm: `npm_config_registry`
 * (npm reads it before any .npmrc), else the project's `.npmrc` (`@scope:registry`, then `registry`), else the
 * public registry. The user's own ~/.npmrc is not read (it is outside the project).
 */
export async function registryFor(
  root: string,
  name: string,
  env: Record<string, string | undefined> = process.env
): Promise<URL> {
  const scope = name.startsWith('@') ? name.slice(0, name.indexOf('/')) : undefined;
  const fromEnv =
    (scope && (env[`npm_config_${scope}:registry`] ?? env[`NPM_CONFIG_${scope}:registry`])) ||
    env.npm_config_registry ||
    env.NPM_CONFIG_REGISTRY;
  let chosen = fromEnv;
  if (!chosen) {
    try {
      chosen = registryInNpmrc(await readFile(path.join(root, '.npmrc'), 'utf8'), scope, env);
    } catch {
      // no .npmrc in the project
    }
  }
  const url = checkRegistryUrl(chosen || DEFAULT_REGISTRY);
  if (!url)
    throw new HttpError(
      409,
      `The npm registry of the project (${chosen}) is not one the Studio reads (https, or http on this machine, without credentials): install the package in a terminal.`,
      'registry-not-read'
    );
  return url;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

async function readLimited(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw new Error(`the answer is larger than ${limit} bytes`);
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
      throw new Error(`the answer is larger than ${limit} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * The registry's document of a package (its "packument"), or 404 when it does not have it. A plain GET: nothing of
 * the user or the project is sent.
 */
export async function fetchPackument(
  registry: URL,
  name: string,
  options: { fetch?: FetchFn; timeoutMs?: number; studioVersion?: string } = {}
): Promise<Record<string, unknown>> {
  const fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? REGISTRY_TIMEOUT_MS;
  const signal = AbortSignal.timeout(timeoutMs);
  let current = new URL(name.replace('/', '%2f'), registry);
  const failed = (why: string): HttpError =>
    new HttpError(502, `The npm registry (${registry.origin}) could not be read: ${why}.`, 'registry-failed');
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
      throw failed(signal.aborted ? `no answer in ${Math.round(timeoutMs / 1000)} s` : (error as Error).message);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      const next = location ? new URL(location, current) : null;
      if (!next || next.host !== current.host || next.protocol !== current.protocol || redirects >= MAX_REDIRECTS)
        throw failed('a redirect to another place is not followed');
      current = next;
      continue;
    }
    if (response.status === 404) {
      await response.body?.cancel().catch(() => undefined);
      throw new HttpError(404, `${name} is not in the npm registry (${registry.origin}).`, 'package-not-found');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw failed(`HTTP ${response.status}`);
    }
    let text: string;
    try {
      text = await readLimited(response, REGISTRY_MAX_BYTES);
    } catch (error) {
      throw failed(signal.aborted ? `no answer in ${Math.round(timeoutMs / 1000)} s` : (error as Error).message);
    }
    try {
      const json = JSON.parse(text) as unknown;
      if (json && typeof json === 'object' && !Array.isArray(json)) return json as Record<string, unknown>;
    } catch {
      // below
    }
    throw failed('its answer is not a package document');
  }
}

// ───────────── what is shown of it ─────────────

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);

/** A text of the package's author, on one line and shortened. */
function short(value: unknown, max = 300): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A person: `name` of `{ name, email }` or of `"Name <mail> (url)"` (the e-mail is not kept). */
function person(value: unknown): string | undefined {
  if (isObject(value)) return short(value.name, 100);
  if (typeof value === 'string') return short(value.replace(/<[^>]*>|\([^)]*\)/g, ''), 100);
  return undefined;
}

function repositoryOf(value: unknown): string | undefined {
  const raw = isObject(value) ? value.url : value;
  if (typeof raw !== 'string') return undefined;
  return short(raw.replace(/^git\+/, '').replace(/\.git$/, ''), 200);
}

const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'] as const;

/** Whether a name says a kind of module: `executor-x`, `@scope/notifier-x`, `runnerty-trigger-x`. */
function kindOf(name: string, keywords: string[]): ModuleKind {
  const byName = /(?:^|[/-])(executor|notifier|trigger)-/.exec(name);
  if (byName) return byName[1] as ModuleKind;
  for (const kind of ['executor', 'notifier', 'trigger'] as const) if (keywords.includes(kind)) return kind;
  return 'unknown';
}

/**
 * What is shown of a package before it is installed, from its registry document: the version the spec resolves to
 * (an exact version, a dist-tag, or `latest`), who publishes it, when, whether npm runs scripts of it when
 * installing it, and whether it looks like a Runnerty module. 404 when the version or the tag does not exist.
 */
export function describePackage(
  packument: JsonObject,
  spec: PackageSpec,
  extra: { registry: string; official: readonly string[]; installed?: string | null }
): PackageMetadata {
  const tags = isObject(packument['dist-tags']) ? packument['dist-tags'] : {};
  const versions = isObject(packument.versions) ? packument.versions : {};
  const tag = spec.version ? undefined : (spec.tag ?? 'latest');
  const version = spec.version ?? (tag && typeof tags[tag] === 'string' ? (tags[tag] as string) : undefined);
  const manifest = version !== undefined ? versions[version] : undefined;
  if (!version || !isObject(manifest)) {
    throw new HttpError(
      404,
      spec.version
        ? `${spec.name} has no version ${spec.version} in the npm registry.`
        : `${spec.name} has no version with the tag "${tag}" in the npm registry.`,
      'version-not-found'
    );
  }
  const keywords = (Array.isArray(manifest.keywords) ? manifest.keywords : [])
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.toLowerCase());
  const deps = (key: string): JsonObject => (isObject(manifest[key]) ? (manifest[key] as JsonObject) : {});
  const signs: RunnertySign[] = [];
  if (keywords.includes('runnerty')) signs.push('keyword');
  if ('@runnerty/module-core' in deps('dependencies') || '@runnerty/module-core' in deps('peerDependencies'))
    signs.push('module-core');
  if ('runnerty' in deps('peerDependencies')) signs.push('peer-runnerty');
  const kind = kindOf(spec.name, keywords);
  if (kind !== 'unknown' && /(^|[/-])(executor|notifier|trigger)-/.test(spec.name)) signs.push('name');
  const scripts = isObject(manifest.scripts) ? manifest.scripts : {};
  const installScripts = INSTALL_SCRIPTS.flatMap(name => {
    const command = short(scripts[name], 200);
    return command ? [{ name, command }] : [];
  });
  // npm builds a native addon (node-gyp) when the package has a binding.gyp, also without an install script.
  if (!installScripts.some(item => item.name === 'install') && manifest.gypfile === true)
    installScripts.push({ name: 'install', command: 'node-gyp rebuild' });
  if (installScripts.length === 0 && manifest.hasInstallScript === true)
    installScripts.push({ name: 'install', command: '?' });
  const time = isObject(packument.time) ? packument.time : {};
  const published = typeof time[version] === 'string' && !Number.isNaN(Date.parse(time[version] as string));
  // Each version lists its maintainers; the package document has them too (older registries only there).
  const people = Array.isArray(manifest.maintainers)
    ? manifest.maintainers
    : Array.isArray(packument.maintainers)
      ? packument.maintainers
      : [];
  const maintainers = people
    .map(person)
    .filter((item): item is string => Boolean(item))
    .slice(0, 10);
  const metadata: PackageMetadata = {
    spec: spec.spec,
    name: spec.name,
    version,
    maintainers,
    installScripts,
    runnerty: { likely: signs.length > 0, signs },
    kind,
    similar: similarOfficial(spec.name, extra.official),
    registry: extra.registry,
    command: `runnerty add ${spec.name}@${version} --without_scaffold`
  };
  if (tag) metadata.tag = tag;
  const optional: Partial<PackageMetadata> = {
    description: short(manifest.description),
    license: short(isObject(manifest.license) ? manifest.license.type : manifest.license, 80),
    author: person(manifest.author),
    repository: repositoryOf(manifest.repository),
    homepage: short(manifest.homepage, 200),
    publishedAt: published ? new Date(time[version] as string).toISOString() : undefined,
    deprecated: short(manifest.deprecated)
  };
  for (const [key, value] of Object.entries(optional))
    if (value !== undefined) (metadata as unknown as JsonObject)[key] = value;
  if (extra.installed) metadata.installed = extra.installed;
  return metadata;
}
