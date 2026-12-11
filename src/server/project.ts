import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { EnvName, FileDoc, ProjectInfo } from '../shared/api.ts';
import { TESTED_ENGINE_VERSION } from '../shared/api.ts';
import { studioDirOf, type ProjectContext } from './context.ts';
import { unwrapConfig } from './config-paths.ts';
import { isInside, resolvePlanPath, toId } from './documents.ts';
import { engineSchemas, scanModules } from './modules.ts';
import { reasonFields, said } from './text.ts';
import type { Recovery } from './txsave.ts';
import { checkEngineVersion, type EngineVersionCheck } from './version.ts';

/** Finding the project and its runnerty, and what GET /api/project answers. */

export class StartError extends Error {}

export interface FoundRunnerty {
  /** Folder of the runnerty package. */
  packageDir: string;
  bin: string;
  version: string;
}

/** The project's own runnerty, as Node resolves it from the root. Throws StartError when it is not installed. */
export function findRunnerty(root: string): FoundRunnerty {
  let packageJson: string;
  try {
    packageJson = createRequire(path.join(root, '/')).resolve('runnerty/package.json');
  } catch {
    throw new StartError(
      `runnerty is not installed in this project (${root}).\n` +
        `Runnerty Studio uses the project's own runnerty. Install it with:\n\n  npm i runnerty@next\n`
    );
  }
  const packageDir = path.dirname(packageJson);
  const pkg = JSON.parse(readFileSync(packageJson, 'utf8')) as {
    version?: string;
    bin?: string | Record<string, string>;
  };
  const binField = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin?.runnerty ?? 'dist/index.js');
  const bin = path.resolve(packageDir, binField);
  if (!existsSync(bin))
    throw new StartError(`The runnerty of this project has no CLI at ${bin}. Reinstall it: npm i runnerty@next`);
  return { packageDir, bin, version: String(pkg.version ?? '') };
}

export interface LocateOptions {
  /** Folder of the project (default: the current directory). */
  dir?: string;
  /** `-c`: the config file (default `<dir>/config.json`). */
  config?: string;
  /** `--env-file`: relative to the current folder (not to `dir`). */
  envFile?: string;
}

export interface LocatedProject {
  project: ProjectContext;
  runnerty: FoundRunnerty;
  version: EngineVersionCheck;
}

/** Builds the ProjectContext. Throws StartError with a message for the terminal when it cannot. */
export function locateProject(options: LocateOptions = {}): LocatedProject {
  const dir = path.resolve(options.dir ?? process.cwd());
  const configGiven = options.config ? path.resolve(dir, options.config) : path.join(dir, 'config.json');
  if (!existsSync(configGiven) || !statSync(configGiven).isFile()) {
    throw new StartError(
      `No Runnerty config at ${configGiven}.\nStart runnerty-studio in a Runnerty project, or give the config with -c <path>.`
    );
  }
  const configPath = realpathSync(configGiven);
  const root = path.dirname(configPath);
  let envFile: string | null = null;
  if (options.envFile) {
    // Relative to the folder the Studio is started in, as Node itself reads it: Node 24 checks that a
    // `--env-file` it sees on the command line exists from there (and stops with "node: <path>: not found"),
    // even when the option comes after the script and belongs to the Studio.
    envFile = path.resolve(options.envFile);
    if (!existsSync(envFile)) throw new StartError(`The env file ${envFile} does not exist.`);
    envFile = realpathSync(envFile);
  }
  const runnerty = findRunnerty(root);
  const version = checkEngineVersion(runnerty.version);
  if (!version.ok) throw new StartError(version.message ?? `Unsupported runnerty ${runnerty.version}.`);
  const project: ProjectContext = {
    root,
    configPath,
    planPath: resolvePlanPath(root, configPath),
    envFile,
    runnertyBin: runnerty.bin,
    engineVersion: runnerty.version,
    studioDir: studioDirOf(root)
  };
  return { project, runnerty, version };
}

/** Re-reads where the plan is (after the config changed). */
export function refreshPlanPath(project: ProjectContext): void {
  project.planPath = resolvePlanPath(project.root, project.configPath);
}

// ───────────── .env ─────────────

/** The entries of an env file (dotenv syntax). Values never leave the server. */
export function parseEnvFile(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let index = 0; index < lines.length; index++) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(lines[index]);
    if (!match) continue;
    let value = match[2];
    const quote = value[0];
    if (quote === '"' || quote === "'" || quote === '`') {
      let rest = value.slice(1);
      let end = rest.indexOf(quote);
      // A quoted value can go on over several lines.
      while (end < 0 && index + 1 < lines.length) {
        rest += '\n' + lines[++index];
        end = rest.indexOf(quote);
      }
      value = end < 0 ? rest : rest.slice(0, end);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    entries.set(match[1], value);
  }
  return entries;
}

export function envFileOf(project: ProjectContext): string {
  return project.envFile ?? path.join(project.root, '.env');
}

export async function readEnvEntries(project: ProjectContext): Promise<Map<string, string> | null> {
  try {
    return parseEnvFile(await readFile(envFileOf(project), 'utf8'));
  } catch {
    return null;
  }
}

export function envNames(entries: Map<string, string> | null): EnvName[] {
  return [...(entries ?? new Map<string, string>())].map(([name, value]) => ({ name, set: value.trim() !== '' }));
}

/**
 * Hides the values of the env file in anything the server answers. A value that is written in the project's
 * own files or their paths (a port that is also in the config) cannot be told apart from that text and is left;
 * any other value of 3 characters or more is replaced.
 */
export class EnvRedactor {
  private values: string[] = [];

  update(entries: Map<string, string> | null, docs: FileDoc[], root = ''): void {
    // What the browser shows anyway: the files and their paths.
    const texts = [root, ...docs.flatMap(doc => [doc.text, doc.path])];
    this.values = [...new Set([...(entries?.values() ?? [])].map(value => value.trim()))]
      .filter(value => value.length >= 3 && !texts.some(text => text.includes(value)))
      .sort((a, b) => b.length - a.length);
  }

  text(value: string): string {
    let result = value;
    for (const secret of this.values) if (result.includes(secret)) result = result.split(secret).join('‹hidden›');
    return result;
  }

  /** A deep copy with every string redacted. */
  value<T>(input: T): T {
    if (!this.values.length) return input;
    const walk = (item: unknown): unknown => {
      if (typeof item === 'string') return this.text(item);
      if (Array.isArray(item)) return item.map(walk);
      if (item && typeof item === 'object') {
        const out: Record<string, unknown> = {};
        for (const [key, inner] of Object.entries(item)) out[this.text(key)] = walk(inner);
        return out;
      }
      return item;
    };
    return walk(input) as T;
  }
}

// ───────────── GET /api/project ─────────────

function studioVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')) as {
      version?: string;
    };
    return String(pkg.version ?? '0.0.0');
  } catch {
    return '0.0.0';
  }
}

export const STUDIO_VERSION = studioVersion();

function projectName(root: string): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: unknown };
    if (typeof pkg.name === 'string' && pkg.name) return pkg.name;
  } catch {
    // no package.json
  }
  return path.basename(root);
}

/** Whether a forced run is possible: the engine refuses `-f` with the PostgreSQL scheduler store. */
export function runSupport(configText: string): ProjectInfo['run'] {
  try {
    const { config } = unwrapConfig(JSON.parse(configText));
    const general = (config.general ?? {}) as Record<string, unknown>;
    const scheduler = (general.scheduler ?? {}) as Record<string, unknown>;
    const store = (scheduler.store ?? {}) as Record<string, unknown>;
    if (store && typeof store === 'object' && store.type === 'postgres') {
      return {
        supported: false,
        ...reasonFields(
          said(
            'The project uses the PostgreSQL scheduler store (general.scheduler.store.type: "postgres"), and runnerty refuses a forced run (-f) with it.',
            'postgres-store'
          )
        )
      };
    }
  } catch {
    // An invalid config is reported by validate.
  }
  return { supported: true };
}

export class ProjectInfoSource {
  private readonly project: ProjectContext;
  private readonly runnertyPackageDir: string;
  private modules: Promise<ProjectInfo['modules']> | null = null;
  private schemas: Promise<ProjectInfo['engineSchemas']> | null = null;
  recovered?: Recovery;

  constructor(project: ProjectContext, runnertyPackageDir?: string) {
    this.project = project;
    this.runnertyPackageDir = runnertyPackageDir ?? packageDirOfBin(project.runnertyBin);
  }

  /** Modules or the engine may have changed. */
  invalidate(): void {
    this.modules = null;
    this.schemas = null;
  }

  async info(): Promise<ProjectInfo> {
    const project = this.project;
    this.modules ??= scanModules(project.root);
    this.schemas ??= engineSchemas(this.runnertyPackageDir);
    const configText = await readFile(project.configPath, 'utf8').catch(() => '');
    const planPath = resolvePlanPath(project.root, project.configPath, configText);
    const check = checkEngineVersion(project.engineVersion);
    const envPath = envFileOf(project);
    const entries = await readEnvEntries(project);
    const info: ProjectInfo = {
      root: project.root,
      name: projectName(project.root),
      configFile: toId(project.root, project.configPath),
      planFile: planPath && existsSync(planPath) ? toId(project.root, planPath) : null,
      engine: { version: project.engineVersion, tested: check.tested, testedVersion: TESTED_ENGINE_VERSION },
      node: process.version,
      studio: STUDIO_VERSION,
      env: {
        file: entries ? (isInside(project.root, envPath) ? toId(project.root, envPath) : envPath) : null,
        names: envNames(entries)
      },
      modules: await this.modules,
      engineSchemas: await this.schemas,
      run: runSupport(configText)
    };
    if (this.recovered && (this.recovered.restored.length || this.recovered.untouched.length))
      info.recovered = this.recovered;
    return info;
  }
}

/** The package folder of a runnerty bin (`<pkg>/dist/index.js`): the closest folder upward with a package.json. */
export function packageDirOfBin(bin: string): string {
  let dir = path.dirname(bin);
  for (;;) {
    if (existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.dirname(bin);
    dir = parent;
  }
}
