import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { JsonSchema, ModuleInfo, ModuleKind, ProjectInfo } from '../shared/api.ts';

/**
 * Runnerty modules installed for the project: packages in `node_modules` (and its `@scope` folders), from the root
 * upward as Node resolves them, whose `schema.json` has `definitions.config` and `definitions.params`.
 */

type JsonObject = Record<string, unknown>;

async function readJson(file: string): Promise<JsonObject | null> {
  try {
    const json = JSON.parse(await readFile(file, 'utf8')) as unknown;
    return json && typeof json === 'object' && !Array.isArray(json) ? (json as JsonObject) : null;
  } catch {
    return null;
  }
}

const KIND = /^@?runnerty-(executor|notifier|trigger)-/;

export function moduleKind(title: unknown, name: string, keywords: unknown): ModuleKind {
  if (typeof title === 'string') {
    const match = KIND.exec(title);
    if (match) return match[1] as ModuleKind;
  }
  const byName = /(?:^|[/-])(executor|notifier|trigger)-/.exec(name);
  if (byName) return byName[1] as ModuleKind;
  if (Array.isArray(keywords)) {
    for (const kind of ['executor', 'notifier', 'trigger'] as const) if (keywords.includes(kind)) return kind;
  }
  return 'unknown';
}

/** What config.json writes in `type`: the schema's title, else the name with its first `/` turned into `-`. */
export function moduleType(title: unknown, name: string): string {
  return typeof title === 'string' && title ? title : name.replace('/', '-');
}

// ───────────── samples ─────────────

/** Keys whose value is a secret, compared without case and without `_`/`-`. */
const SECRET_KEY =
  /pass(word|wd|phrase)?$|^pwd$|secret|token|apikey|privatekey|credential|accesskey|clientkey|sessionkey|signature|cookie/;

export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key.toLowerCase().replace(/[^a-z0-9]/g, ''));
}

/** `privateKey` → `PRIVATE_KEY`, `api-key` → `API_KEY`. */
function envPart(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
}

/** The name part of a module for env names: `@runnerty/executor-mysql` → `MYSQL`. */
export function envPrefixOf(name: string): string {
  return envPart(name.replace(/^@[^/]+\//, '').replace(/^(executor|notifier|trigger)-/, '')) || 'MODULE';
}

/**
 * A copy of a sample entry where the value of every key that looks like a secret (and everything inside it) is an
 * `@ENV(<MODULE>_<KEY>)` suggestion: `"password": "mysqlpass"` → `"password": "@ENV(MYSQL_PASSWORD)"`. A value that is
 * already an expression (`@ENV(...)`) is kept.
 */
export function redactSample(entry: JsonObject, prefix: string): JsonObject {
  const walk = (value: unknown, keys: string[], secret: boolean): unknown => {
    if (Array.isArray(value)) return value.map((item, index) => walk(item, [...keys, String(index)], secret));
    if (value && typeof value === 'object') {
      const out: JsonObject = {};
      for (const [key, inner] of Object.entries(value as JsonObject))
        out[key] = walk(inner, [...keys, key], secret || isSecretKey(key));
      return out;
    }
    if (!secret || value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string' && value.startsWith('@')) return value;
    return `@ENV(${[prefix, ...keys.map(envPart)].filter(Boolean).join('_')})`;
  };
  return walk(entry, [], false) as JsonObject;
}

/** The entries of the module's `scaffold/config.json` for its own type, without secrets. */
async function sampleOf(dir: string, info: Pick<ModuleInfo, 'name' | 'type' | 'kind'>): Promise<JsonObject[]> {
  const scaffold = await readJson(path.join(dir, 'scaffold', 'config.json'));
  if (!scaffold) return [];
  const config = scaffold.config && typeof scaffold.config === 'object' ? (scaffold.config as JsonObject) : scaffold;
  const lists = info.kind === 'unknown' ? ['executors', 'notifiers', 'triggers'] : [`${info.kind}s`];
  const prefix = envPrefixOf(info.name);
  const sample: JsonObject[] = [];
  for (const list of lists) {
    const items = config[list];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      if ((item as JsonObject).type !== info.type) continue;
      sample.push(redactSample(item as JsonObject, prefix));
    }
  }
  return sample;
}

async function moduleAt(dir: string): Promise<ModuleInfo | null> {
  const schema = await readJson(path.join(dir, 'schema.json'));
  const definitions = schema?.definitions as JsonObject | undefined;
  if (!definitions || typeof definitions !== 'object' || !definitions.config || !definitions.params) return null;
  const pkg = (await readJson(path.join(dir, 'package.json'))) ?? {};
  const name = typeof pkg.name === 'string' ? pkg.name : path.basename(dir);
  const info: ModuleInfo = {
    name,
    type: moduleType(schema?.title, name),
    kind: moduleKind(schema?.title, name, pkg.keywords),
    version: typeof pkg.version === 'string' ? pkg.version : '',
    schema: { config: definitions.config as JsonSchema, params: definitions.params as JsonSchema }
  };
  const sample = await sampleOf(dir, info);
  if (sample.length) info.sample = sample;
  return info;
}

async function folders(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter(entry => (entry.isDirectory() || entry.isSymbolicLink()) && !entry.name.startsWith('.'))
      .map(entry => entry.name);
  } catch {
    return [];
  }
}

export async function scanModules(root: string): Promise<ModuleInfo[]> {
  const modules = new Map<string, ModuleInfo>();
  let dir = root;
  for (;;) {
    const nodeModules = path.join(dir, 'node_modules');
    for (const name of await folders(nodeModules)) {
      const candidates = name.startsWith('@')
        ? (await folders(path.join(nodeModules, name))).map(inner => path.join(nodeModules, name, inner))
        : [path.join(nodeModules, name)];
      for (const candidate of candidates) {
        const info = await moduleAt(candidate);
        // The closest one wins, as Node resolves it.
        if (info && !modules.has(info.name)) modules.set(info.name, info);
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return [...modules.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ───────────── installed packages ─────────────

/** The version of a package installed for the project (node_modules from the root upward), or null. */
export async function installedVersion(root: string, name: string): Promise<string | null> {
  for (let dir = root; ; dir = path.dirname(dir)) {
    const pkg = await readJson(path.join(dir, 'node_modules', ...name.split('/'), 'package.json'));
    if (pkg) return typeof pkg.version === 'string' ? pkg.version : '';
    if (path.dirname(dir) === dir) return null;
  }
}

/** The engine's own schemas: `<runnerty>/dist/lib/schemas/{config,plan,chain,process}.json`. */
export async function engineSchemas(runnertyPackageDir: string): Promise<ProjectInfo['engineSchemas']> {
  const schemas: ProjectInfo['engineSchemas'] = {};
  for (const name of ['config', 'plan', 'chain', 'process'] as const) {
    const schema = await readJson(path.join(runnertyPackageDir, 'dist', 'lib', 'schemas', `${name}.json`));
    if (schema) schemas[name] = schema;
  }
  return schemas;
}
