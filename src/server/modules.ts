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

async function moduleAt(dir: string): Promise<ModuleInfo | null> {
  const schema = await readJson(path.join(dir, 'schema.json'));
  const definitions = schema?.definitions as JsonObject | undefined;
  if (!definitions || typeof definitions !== 'object' || !definitions.config || !definitions.params) return null;
  const pkg = (await readJson(path.join(dir, 'package.json'))) ?? {};
  const name = typeof pkg.name === 'string' ? pkg.name : path.basename(dir);
  return {
    name,
    type: moduleType(schema?.title, name),
    kind: moduleKind(schema?.title, name, pkg.keywords),
    version: typeof pkg.version === 'string' ? pkg.version : '',
    schema: { config: definitions.config as JsonSchema, params: definitions.params as JsonSchema }
  };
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

/** The engine's own schemas: `<runnerty>/dist/lib/schemas/{config,plan,chain,process}.json`. */
export async function engineSchemas(runnertyPackageDir: string): Promise<ProjectInfo['engineSchemas']> {
  const schemas: ProjectInfo['engineSchemas'] = {};
  for (const name of ['config', 'plan', 'chain', 'process'] as const) {
    const schema = await readJson(path.join(runnertyPackageDir, 'dist', 'lib', 'schemas', `${name}.json`));
    if (schema) schemas[name] = schema;
  }
  return schemas;
}
