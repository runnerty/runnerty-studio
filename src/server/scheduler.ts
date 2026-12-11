import { unwatchFile, watchFile, type Stats } from 'node:fs';
import { access, constants, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  BackfillRequest,
  DeadlineCheck,
  Firing,
  FiringFile,
  FiringStep,
  RecoverRequest,
  SchedulerActionResult,
  SchedulerList,
  SchedulerStatusResult
} from '../shared/api.ts';
import { unwrapConfig } from './config-paths.ts';
import type { ProjectContext } from './context.ts';
import { HttpError } from './router.ts';
import { errorFields, said, type Said } from './text.ts';
import { opt, runRunnerty, type CliResult } from './runnerty-cli.ts';

/**
 * The registry of the durable scheduler (`general.scheduler.durable`), read through `runnerty scheduler <action>
 * --json` of the project's own engine: the CLI opens it read-only for reads and never keeps it open. One CLI call
 * at a time. `recover` and `backfill` write to it (the engine acts on what they register); their `--preview` does
 * not.
 *
 * Only a SQLite registry: a PostgreSQL store (`general.scheduler.store.type: "postgres"`) is not read (the Studio
 * would connect to a database).
 */

export type SchedulerCode = NonNullable<SchedulerList<unknown>['code']>;

export const FIRING_STATES = ['pending', 'claimed', 'running', 'end', 'error', 'skipped', 'interrupted'];
const MAX_LIMIT = 1000;
const DEFAULT_REGISTRY = '.runnerty/scheduler.sqlite';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export interface SchedulerConfig {
  durable: boolean;
  postgres: boolean;
  /** Absolute path of the registry, when it can be known. */
  registry?: string;
  /** Why the registry cannot be located (an expression in `general.scheduler.path`, an unreadable config). */
  problem?: Said;
}

/**
 * Why the Studio cannot read the registry, in its own words (the web translates them: `error.<code>` of its
 * `scheduler` namespace). What the CLI answers is shown as it comes.
 */
export const RegistryError = {
  configUnreadable: (detail: string): Said =>
    said(`The config cannot be read: ${detail}`, 'config-unreadable', { detail }),
  pathNotAPath: (): Said => said('general.scheduler.path is not a path.', 'path-not-a-path'),
  pathExpression: (file: string): Said =>
    said(`general.scheduler.path uses an expression (${file}): the Studio cannot locate it.`, 'path-expression', {
      path: file
    }),
  inMemory: (): Said => said('The registry is in memory: there is no file to read.', 'registry-in-memory'),
  postgres: (): Said =>
    said(
      'The registry of this project is in PostgreSQL (general.scheduler.store.type): the Studio only reads a SQLite registry. Use runnerty scheduler or the API of the engine.',
      'registry-postgres'
    ),
  notDurable: (): Said =>
    said(
      'The durable scheduler is not enabled: set "durable": true in general.scheduler of config.json and start runnerty; it creates the registry and registers there what it schedules.',
      'scheduler-off'
    ),
  unreachable: (registry: string): Said =>
    said(`The registry ${registry} cannot be reached by this user.`, 'registry-unreachable', { registry }),
  missing: (registry: string): Said =>
    said(
      `There is no registry yet (${registry}): runnerty creates it when it starts with the durable scheduler.`,
      'registry-missing',
      { registry }
    ),
  unreadable: (registry: string): Said =>
    said(
      `The registry ${registry} cannot be read by this user: it is only for the user of runnerty.`,
      'registry-unreadable',
      { registry }
    )
};

/** What the config on disk says about the durable scheduler (as the engine reads it). */
export async function schedulerConfigOf(project: ProjectContext): Promise<SchedulerConfig> {
  let config: Json;
  try {
    config = unwrapConfig(JSON.parse(await readFile(project.configPath, 'utf8'))).config;
  } catch (error) {
    return { durable: false, postgres: false, problem: RegistryError.configUnreadable((error as Error).message) };
  }
  const general = isObject(config.general) ? config.general : {};
  const scheduler = isObject(general.scheduler) ? general.scheduler : {};
  // (an expression, as @ENV(...), is only known to the engine: the CLI does not take it as disabled either)
  const durable = scheduler.durable === true || typeof scheduler.durable === 'string';
  const postgres = isObject(scheduler.store) && scheduler.store.type === 'postgres';
  const file = scheduler.path === undefined || scheduler.path === null ? DEFAULT_REGISTRY : scheduler.path;
  if (typeof file !== 'string' || file === '') return { durable, postgres, problem: RegistryError.pathNotAPath() };
  if (file.includes('@')) return { durable, postgres, problem: RegistryError.pathExpression(file) };
  if (file === ':memory:') return { durable, postgres, problem: RegistryError.inMemory() };
  // Relative to the config's folder, as the engine resolves it.
  const registry = path.isAbsolute(file) ? file : path.join(path.dirname(project.configPath), file);
  return { durable, postgres, registry };
}

/** Code of a failure of the CLI: `cli-error` when it is none of the known causes. */
function codeOf(message: string): SchedulerCode {
  if (/durable scheduler is not enabled/i.test(message)) return 'not-durable';
  if (/registry not found/i.test(message)) return 'no-registry';
  if (/cannot be read by this user|not a SQLite database|EACCES|permission denied/i.test(message)) return 'unreadable';
  if (/PostgreSQL/i.test(message)) return 'postgres';
  return 'cli-error';
}

function checkId(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 500 || value.includes('\0'))
    throw new HttpError(400, `\`${name}\` must be a text.`, 'bad-request');
  return value;
}

function checkLimit(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > MAX_LIMIT)
    throw new HttpError(400, `\`limit\` must be a number from 1 to ${MAX_LIMIT}.`, 'bad-request');
  return number;
}

function checkFiring(value: unknown): number {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1)
    throw new HttpError(400, 'The firing must be the number of a firing.', 'bad-request');
  return number;
}

function checkDate(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length > 64 || Number.isNaN(Date.parse(value)))
    throw new HttpError(400, `\`${name}\` must be a date in ISO 8601.`, 'bad-request');
  return value;
}

function checkProcesses(value: unknown, name: string): string[] {
  if (value === undefined || value === null) return [];
  if (
    !Array.isArray(value) ||
    value.some(item => typeof item !== 'string' || item === '' || item.includes(',') || item.length > 500)
  ) {
    throw new HttpError(400, `\`${name}\` must be a list of process ids.`, 'bad-request');
  }
  return value as string[];
}

function checkPreview(value: unknown): boolean {
  if (typeof value !== 'boolean')
    throw new HttpError(400, '`preview` is required: true to see what would be done, false to do it.', 'bad-request');
  return value;
}

export interface SchedulerOptions {
  /** Debounce of the `scheduler` event after the registry file changes (ms). */
  debounceMs?: number;
  /** How often the registry files are looked at (ms). */
  pollMs?: number;
  /** Time limit of a CLI call. */
  timeoutMs?: number;
}

export class SchedulerService {
  readonly project: ProjectContext;
  readonly options: SchedulerOptions;
  #tail: Promise<unknown> = Promise.resolve();
  #watched: string[] = [];
  #timer: NodeJS.Timeout | undefined;
  #onChange: (() => void) | undefined;
  #closed = false;
  /** CLI calls made (tests). */
  calls = 0;

  constructor(project: ProjectContext, options: SchedulerOptions = {}) {
    this.project = project;
    this.options = options;
  }

  /** One CLI call at a time. */
  #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(task);
    this.#tail = result.catch(() => undefined);
    return result;
  }

  async #cli(action: string, options: string[], withPlan = false): Promise<CliResult> {
    const args = ['scheduler', opt('--config', this.project.configPath)];
    if (this.project.envFile) args.push(opt('--env-file', this.project.envFile));
    if (withPlan && this.project.planPath) args.push(opt('--plan', this.project.planPath));
    args.push(...options, '--json', '--', action);
    return this.#exclusive(() => {
      this.calls++;
      return runRunnerty(this.project, args, { timeoutMs: this.options.timeoutMs ?? 60_000 });
    });
  }

  /** The command as the user would type it (paths relative to the project). */
  #command(action: string, options: string[], withPlan = false): string {
    const relative = (file: string): string => path.relative(this.project.root, file) || '.';
    const parts = ['runnerty', 'scheduler', action];
    if (
      path.basename(this.project.configPath) !== 'config.json' ||
      path.dirname(this.project.configPath) !== this.project.root
    )
      parts.push(opt('--config', relative(this.project.configPath)));
    if (withPlan && this.project.planPath && relative(this.project.planPath) !== 'plan.json')
      parts.push(opt('--plan', relative(this.project.planPath)));
    for (const option of options) parts.push(/[\s'"]/.test(option) ? `'${option.replace(/'/g, `'\\''`)}'` : option);
    return parts.join(' ');
  }

  /** Answer of the CLI as JSON, or an error with its code. */
  #parse(result: CliResult): { data?: unknown; error?: string; code?: SchedulerCode } {
    const text = result.stdout.trim();
    if (!text) {
      const error =
        result.stderr.trim().replace(/^✖\s*/, '') || `runnerty exited with code ${result.code} and no output`;
      return { error, code: codeOf(error) };
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: `runnerty did not print JSON: ${text.slice(0, 300)}`, code: 'cli-error' };
    }
    if (isObject(data) && typeof data.error === 'string' && Object.keys(data).length === 1)
      return { error: data.error, code: codeOf(data.error) };
    return { data };
  }

  /** Why the registry cannot be read before calling the CLI, or undefined. */
  async #precheck(): Promise<{ config: SchedulerConfig; error?: Said; code?: SchedulerCode; exists?: boolean }> {
    const config = await schedulerConfigOf(this.project);
    if (config.postgres) return { config, code: 'postgres', error: RegistryError.postgres() };
    if (!config.durable) return { config, code: 'not-durable', error: RegistryError.notDurable() };
    if (!config.registry) return { config, code: 'unreadable', error: config.problem };
    let exists = true;
    try {
      await stat(config.registry);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EACCES')
        return {
          config,
          exists: undefined,
          code: 'unreadable',
          error: RegistryError.unreachable(config.registry)
        };
      exists = false;
    }
    if (!exists) {
      return {
        config,
        exists,
        code: 'no-registry',
        error: RegistryError.missing(config.registry)
      };
    }
    try {
      await access(config.registry, constants.R_OK);
    } catch {
      return {
        config,
        exists,
        code: 'unreadable',
        error: RegistryError.unreadable(config.registry)
      };
    }
    return { config, exists };
  }

  async status(): Promise<SchedulerStatusResult> {
    const check = await this.#precheck();
    const result: SchedulerStatusResult = { durable: check.config.durable };
    if (check.config.registry) result.registry = check.config.registry;
    if (check.exists !== undefined) result.exists = check.exists;
    if (check.error) return { ...result, ...errorFields(check.error), code: check.code };
    const answer = this.#parse(await this.#cli('status', []));
    if (answer.error !== undefined) return { ...result, error: answer.error, code: answer.code };
    if (isObject(answer.data)) result.status = answer.data;
    else return { ...result, error: 'runnerty scheduler status did not answer an object.', code: 'cli-error' };
    return result;
  }

  async #list<T>(action: string, options: string[]): Promise<SchedulerList<T>> {
    const check = await this.#precheck();
    if (check.error) return { items: [], ...errorFields(check.error), code: check.code };
    const answer = this.#parse(await this.#cli(action, options));
    if (answer.error !== undefined) return { items: [], error: answer.error, code: answer.code };
    if (!Array.isArray(answer.data))
      return { items: [], error: `runnerty scheduler ${action} did not answer a list.`, code: 'cli-error' };
    return { items: answer.data as T[] };
  }

  firings(query: { chain?: unknown; state?: unknown; limit?: unknown }): Promise<SchedulerList<Firing>> {
    const options: string[] = [];
    const chain = checkId(query.chain, 'chain');
    if (chain) options.push(opt('--chain', chain));
    const state = checkId(query.state, 'state');
    if (state) {
      if (!FIRING_STATES.includes(state))
        throw new HttpError(400, `\`state\` must be one of ${FIRING_STATES.join(', ')}.`, 'bad-request');
      options.push(opt('--state', state));
    }
    const limit = checkLimit(query.limit);
    if (limit) options.push(opt('--limit', limit));
    return this.#list<Firing>('firings', options);
  }

  steps(firing: unknown): Promise<SchedulerList<FiringStep>> {
    return this.#list<FiringStep>('steps', [opt('--firing', checkFiring(firing))]);
  }

  files(firing: unknown): Promise<SchedulerList<FiringFile>> {
    return this.#list<FiringFile>('files', [opt('--firing', checkFiring(firing))]);
  }

  deadlines(query: { chain?: unknown; missed?: unknown; limit?: unknown }): Promise<SchedulerList<DeadlineCheck>> {
    const options: string[] = [];
    const chain = checkId(query.chain, 'chain');
    if (chain) options.push(opt('--chain', chain));
    if (query.missed === '1' || query.missed === 'true' || query.missed === true)
      options.push(opt('--state', 'missed'));
    const limit = checkLimit(query.limit);
    if (limit) options.push(opt('--limit', limit));
    return this.#list<DeadlineCheck>('deadlines', options);
  }

  async #action(action: 'recover' | 'backfill', options: string[]): Promise<SchedulerActionResult> {
    const command = this.#command(action, options, true);
    const check = await this.#precheck();
    // (a registry that does not exist yet can take a backfill: the engine creates it, the CLI too)
    if (check.error && !(check.code === 'no-registry' && action === 'backfill'))
      return { ok: false, command, ...errorFields(check.error) };
    const result = await this.#cli(action, options, true);
    const answer = this.#parse(result);
    if (answer.error !== undefined)
      return { ok: false, command, error: answer.error, ...(answer.data ? { result: answer.data } : {}) };
    const done: SchedulerActionResult = { ok: result.code === 0, command, result: answer.data };
    if (result.code !== 0) {
      const blocked =
        isObject(answer.data) && Array.isArray(answer.data.blocked) ? answer.data.blocked.map(String) : [];
      done.error = blocked.length
        ? blocked.join(' ')
        : result.stderr.trim() || `runnerty exited with code ${result.code}`;
    }
    return done;
  }

  recover(request: RecoverRequest): Promise<SchedulerActionResult> {
    if (!isObject(request)) throw new HttpError(400, 'The body must be a JSON object.', 'bad-request');
    const preview = checkPreview(request.preview);
    const options = [opt('--firing', checkFiring(request.firing))];
    const run = checkProcesses(request.run, 'run');
    const assumeEnded = checkProcesses(request.assumeEnded, 'assumeEnded');
    if (run.length) options.push(opt('--run', run.join(',')));
    if (assumeEnded.length) options.push(opt('--assume-ended', assumeEnded.join(',')));
    if (request.force !== undefined && typeof request.force !== 'boolean')
      throw new HttpError(400, '`force` must be true or false.', 'bad-request');
    if (request.force) options.push('--force');
    if (preview) options.push('--preview');
    return this.#action('recover', options);
  }

  backfill(request: BackfillRequest): Promise<SchedulerActionResult> {
    if (!isObject(request)) throw new HttpError(400, 'The body must be a JSON object.', 'bad-request');
    const preview = checkPreview(request.preview);
    const chain = checkId(request.chain, 'chain');
    if (!chain) throw new HttpError(400, '`chain` is required.', 'bad-request');
    const from = checkDate(request.from, 'from');
    const to = checkDate(request.to, 'to');
    if (Date.parse(to) < Date.parse(from)) throw new HttpError(400, '`to` must not be before `from`.', 'bad-request');
    const options = [opt('--chain', chain), opt('--from', from), opt('--to', to)];
    if (request.retry !== undefined && typeof request.retry !== 'boolean')
      throw new HttpError(400, '`retry` must be true or false.', 'bad-request');
    if (request.retry) options.push('--retry');
    const limit = checkLimit(request.limit);
    if (limit) options.push(opt('--limit', limit));
    if (preview) options.push('--preview');
    return this.#action('backfill', options);
  }

  // ───────────── watching the registry ─────────────

  /** Calls `onChange` (debounced) when the registry file or its WAL changes. Call again after the config changes. */
  async watch(onChange: () => void): Promise<void> {
    this.#onChange = onChange;
    await this.refreshWatch();
  }

  async refreshWatch(): Promise<void> {
    if (this.#closed || !this.#onChange) return;
    const config = await schedulerConfigOf(this.project);
    const files =
      config.registry && config.durable && !config.postgres ? [config.registry, `${config.registry}-wal`] : [];
    if (files.join('\0') === this.#watched.join('\0')) return;
    this.#unwatch();
    this.#watched = files;
    for (const file of files)
      watchFile(file, { interval: this.options.pollMs ?? 1000, persistent: false }, this.#listener);
  }

  #listener = (current: Stats, previous: Stats): void => {
    if (current.mtimeMs === previous.mtimeMs && current.size === previous.size && current.ino === previous.ino) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (!this.#closed) this.#onChange?.();
    }, this.options.debounceMs ?? 500);
    this.#timer.unref();
  };

  #unwatch(): void {
    for (const file of this.#watched) unwatchFile(file, this.#listener);
    this.#watched = [];
  }

  close(): void {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#unwatch();
  }
}
