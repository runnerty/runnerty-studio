import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { LogLine, ModuleAddJob, ModuleAddRequest } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { HttpError } from './router.ts';
import { killGroup, opt, positional, spawnRunnerty, type CliOptions } from './runnerty-cli.ts';

/**
 * `runnerty add <module>` started from the Studio: it installs a package with npm in the user's project, so:
 *
 *   - the name is a plain npm package name and nothing else (no version or tag, no path, URL or tarball, no option),
 *     checked here and given as a positional after `--` to the project's own runnerty (never a shell). The routes
 *     also only accept modules of the official list with a version for the project's Runnerty major;
 *   - `--without_scaffold` unless the request asks for the module's sample (config entries merged into the config,
 *     `plan_<module>_sample.json`, assets);
 *   - one job at a time; 10 minutes at most; ended (SIGTERM to its process group, npm included) when the Studio
 *     closes;
 *   - its output is kept as log lines (capped) and sent as events; the server hides env values in both.
 *
 * The server cannot know whether the browser has unsaved changes of config.json (a scaffold merges into it, and npm
 * writes package.json): the web app asks the user to save first. When the job ends the watcher announces the files
 * it changed, and the server re-reads the modules.
 *
 * A package outside the official list is started with `startPackage`: `<name>@<version>`, an exact version, always
 * `--without_scaffold` (see npm-package.ts for what is checked before).
 *
 * What `runnerty add` does (4.0.0-alpha.0, lib/cli/add.ts): for an official module by bare name on a prerelease of
 * Runnerty it asks `npm view <name> dist-tags` and installs `<name>@next`; then `npm install <spec> --save` (always:
 * also for a module that is installed already). It needs the network.
 */

export const PACKAGE_NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
/** An exact semver version, as `startPackage` installs it. */
const EXACT_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;
export const MODULE_ADD_TIMEOUT_MS = 10 * 60_000;
export const MAX_LOG_LINES = 5000;

/** A plain npm package name, or 400. */
export function checkPackageName(name: unknown): string {
  if (typeof name !== 'string' || !name || name.length > 214 || !PACKAGE_NAME.test(name)) {
    throw new HttpError(
      400,
      'Give a package name only (as `@runnerty/executor-http`): no version or tag, path, URL, tarball or option.',
      'bad-module-name'
    );
  }
  return name;
}

export type SpawnFn = (project: ProjectContext, args: string[], options: CliOptions) => ChildProcess;

export interface ModuleAdderOptions {
  /** How runnerty is started (tests give a fake child). */
  spawn?: SpawnFn;
  /** Extra environment of the command. */
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  maxLogLines?: number;
  /** A job changed (without its log). */
  onJob?: (job: ModuleAddJob) => void;
  onLog?: (id: string, lines: LogLine[]) => void;
  /** A job ended: re-read the modules. */
  onEnd?: (job: ModuleAddJob) => void;
}

interface Job {
  job: ModuleAddJob;
  log: LogLine[];
  seq: number;
  child: ChildProcess | null;
  done: Promise<void>;
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export class ModuleAdder {
  private readonly project: ProjectContext;
  private readonly options: ModuleAdderOptions;
  private readonly jobs = new Map<string, Job>();
  private running: Job | null = null;
  private closed = false;

  constructor(project: ProjectContext, options: ModuleAdderOptions = {}) {
    this.project = project;
    this.options = options;
  }

  /** The command as the user reads it. */
  static commandOf(name: string, scaffold: boolean): string {
    return `runnerty add ${name}${scaffold ? '' : ' --without_scaffold'}`;
  }

  get busy(): boolean {
    return this.running !== null;
  }

  get(id: string): ModuleAddJob | undefined {
    const item = this.jobs.get(id);
    return item ? { ...item.job, log: [...item.log] } : undefined;
  }

  /** Starts `runnerty add`. The name must have been checked (`checkPackageName`) and allowed by the caller. */
  start(request: ModuleAddRequest): ModuleAddJob {
    if (this.closed) throw new HttpError(503, 'The Studio is closing.', 'closing');
    const name = checkPackageName(request?.name);
    if (request.scaffold !== undefined && typeof request.scaffold !== 'boolean')
      throw new HttpError(400, '`scaffold` must be true or false.', 'bad-request');
    return this.run(name, name, request.scaffold === true);
  }

  /**
   * Starts `runnerty add <name>@<version> --without_scaffold` for a package outside the official list: an exact
   * version (the one whose metadata the user saw), never with the module's sample (it would merge into config.json
   * and copy files). The caller has checked the spec and the user's confirmation.
   */
  startPackage(name: string, version: string): ModuleAddJob {
    if (this.closed) throw new HttpError(503, 'The Studio is closing.', 'closing');
    checkPackageName(name);
    if (!EXACT_VERSION.test(version)) throw new HttpError(400, 'An exact version is needed.', 'bad-package-spec');
    return this.run(name, `${name}@${version}`, false);
  }

  private run(name: string, spec: string, scaffold: boolean): ModuleAddJob {
    if (this.running) {
      throw new HttpError(
        409,
        `${this.running.job.command} is still running: wait until it ends.`,
        'module-add-running'
      );
    }
    const job: ModuleAddJob = {
      id: randomBytes(8).toString('hex'),
      name,
      ...(spec !== name ? { spec } : {}),
      command: ModuleAdder.commandOf(spec, scaffold),
      status: 'running',
      startedAt: new Date().toISOString()
    };
    let finish: () => void = () => undefined;
    const item: Job = { job, log: [], seq: 0, child: null, done: new Promise(resolve => (finish = resolve)) };
    this.jobs.set(job.id, item);
    this.running = item;
    // Only the last jobs are kept.
    for (const id of [...this.jobs.keys()].slice(0, Math.max(0, this.jobs.size - 20))) this.jobs.delete(id);

    const args = [
      'add',
      opt('--config', this.project.configPath),
      ...(scaffold ? [] : ['--without_scaffold']),
      ...positional(spec)
    ];
    const spawn = this.options.spawn ?? spawnRunnerty;
    const end = (code: number | null, why?: string): void => {
      if (item.job.status !== 'running') return;
      clearTimeout(timer);
      if (why) this.append(item, 'studio', [why]);
      for (const stream of ['stdout', 'stderr'] as const) this.flushPartial(item, stream);
      item.job = {
        ...item.job,
        status: code === 0 && !why ? 'done' : 'failed',
        exitCode: code,
        endedAt: new Date().toISOString()
      };
      this.running = null;
      this.options.onJob?.({ ...item.job });
      this.options.onEnd?.({ ...item.job });
      finish();
    };
    const timeoutMs = this.options.timeoutMs ?? MODULE_ADD_TIMEOUT_MS;
    let timedOut = false;
    const timer = setTimeout(() => {
      if (!item.child) return;
      killGroup(item.child, 'SIGTERM');
      setTimeout(() => item.child && killGroup(item.child, 'SIGKILL'), 5000).unref();
      this.append(item, 'studio', [`Stopped: it did not end in ${Math.round(timeoutMs / 60_000)} minutes.`]);
      timedOut = true;
    }, timeoutMs);
    timer.unref();

    this.options.onJob?.({ ...job });
    this.append(item, 'studio', [`$ ${job.command}`]);
    try {
      const child = spawn(this.project, args, { group: true, env: this.options.env });
      item.child = child;
      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => this.data(item, 'stdout', chunk));
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => this.data(item, 'stderr', chunk));
      child.on('error', error => end(null, `It could not run: ${error.message}`));
      child.on('close', (code, signal) => {
        if (timedOut) end(code, 'It was stopped.');
        else if (this.closed) end(code, 'Stopped: the Studio closed.');
        else end(code, signal ? `It ended by ${signal}.` : undefined);
      });
    } catch (error) {
      end(null, `It could not run: ${(error as Error).message}`);
    }
    return { ...item.job };
  }

  private partial = new Map<string, string>();

  private data(item: Job, stream: 'stdout' | 'stderr', chunk: string): void {
    const key = `${item.job.id}\0${stream}`;
    const text = (this.partial.get(key) ?? '') + chunk;
    const lines = text.split(/\r?\n|\r/);
    this.partial.set(key, lines.pop() ?? '');
    this.append(item, stream, lines);
  }

  private flushPartial(item: Job, stream: 'stdout' | 'stderr'): void {
    const key = `${item.job.id}\0${stream}`;
    const rest = this.partial.get(key);
    this.partial.delete(key);
    if (rest) this.append(item, stream, [rest]);
  }

  private append(item: Job, stream: LogLine['stream'], texts: string[]): void {
    const at = new Date().toISOString();
    const lines: LogLine[] = [];
    for (const raw of texts) {
      const text = raw.replace(ANSI, '').trimEnd();
      if (!text) continue;
      const line: LogLine = { seq: ++item.seq, at, stream, text };
      if (stream === 'stderr') line.level = 'error';
      lines.push(line);
    }
    if (!lines.length) return;
    item.log.push(...lines);
    const max = this.options.maxLogLines ?? MAX_LOG_LINES;
    if (item.log.length > max) item.log.splice(0, item.log.length - max);
    this.options.onLog?.(item.job.id, lines);
  }

  /** Ends a running job (SIGTERM to its process group) and waits for it a few seconds. */
  async close(): Promise<void> {
    this.closed = true;
    const item = this.running;
    if (!item) return;
    if (item.child) {
      killGroup(item.child, 'SIGTERM');
      const force = setTimeout(() => item.child && killGroup(item.child, 'SIGKILL'), 3000);
      await Promise.race([item.done, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
      clearTimeout(force);
    }
  }
}
