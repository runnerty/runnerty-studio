import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CONNECTION_TEST_TIMEOUT_MS, CONNECTION_TEST_TYPES, type ConnectionTestResult } from '../../shared/api.ts';
import { unwrapConfig, type ConfigObject } from '../config-paths.ts';
import type { ProjectContext } from '../context.ts';
import { runSupport } from '../project.ts';
import { HttpError } from '../router.ts';
import { opt, projectArgs, spawnRunnerty } from '../runnerty-cli.ts';
import { errorFields, said, type Said } from '../text.ts';
import type { ChainShape } from './chain-shape.ts';
import { writeDerivedConfig, type DerivedConfig } from './derived-config.ts';
import { EngineApi } from './engine-api.ts';
import { chainFields } from './fields.ts';
import {
  delay,
  listProcesses,
  processInfo,
  signalVerified,
  stillRunning,
  treeOf,
  type ProcessEntry
} from './process-tree.ts';
import type { RunRecord } from './run.ts';

/**
 * "Test connection" of a SQL executor, until the engine has a command for it (`runnerty check <id>`, proposal P31):
 * a shadow chain of one process that runs the fixed command `SELECT 1` with the executor, started as a forced run
 * of the project's own runnerty (`run --force_chain_exec`) with the derived config of the runs (a private API on a
 * unix socket, servers moved to sockets) and a plan that has only that chain. The project's env file is read by
 * the engine on this machine; what comes back is `ok` and how long the process took, or the error text of the
 * module (the HTTP layer hides env values in it). Nothing from the user goes into the command.
 *
 * The files of a test live where a run's do (`<studio>/runs/<id>/`, with a `run.json` that a later Studio's sweep
 * understands), and are removed with its socket folders when it is over; the engine and everything it started are
 * ended, also on a timeout.
 */

export const SHADOW_CHAIN = 'STUDIO_CONNECTION_TEST';
export const SHADOW_PROCESS = 'SELECT_1';
/** The command of the shadow process: fixed, nothing of the user in it. */
export const SHADOW_COMMAND = 'SELECT 1';

export interface ConnectionTesterOptions {
  /** The whole test, engine start included (default 15 s). */
  timeoutMs?: number;
  pollIntervalMs?: number;
  /** After SIGINT, how long the engine has to exit before it is killed. */
  exitTimeoutMs?: number;
  /** How the engine is started (tests give a fake engine). */
  spawn?: (project: ProjectContext, args: string[]) => ChildProcess;
}

const MAX_DETAIL = 2000;
const MAX_ID = 200;

const isObject = (value: unknown): value is ConfigObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const capped = (text: string): string => (text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text);

const Text = {
  module: (executor: string): Said =>
    said(`${executor} could not connect: the module answered an error.`, 'connection-module', { executor }),
  timeout: (seconds: number): Said =>
    said(`No answer in ${seconds} s: the test was stopped.`, 'connection-timeout', { seconds }),
  exited: (code: string): Said =>
    said(`The engine ended before it ran the test (${code}).`, 'connection-exited', { code }),
  notStarted: (message: string): Said =>
    said(`The engine could not be started: ${message}`, 'connection-not-started', { message }),
  stopped: (): Said => said('The test was stopped: the Studio is closing.', 'connection-stopped')
};

/** The plan of a test: one chain, one process, the fixed command. */
export function shadowPlan(executor: string): unknown {
  return {
    chains: [
      {
        id: SHADOW_CHAIN,
        name: 'Runnerty Studio: connection test',
        processes: [{ id: SHADOW_PROCESS, exec: { id: executor, command: SHADOW_COMMAND }, retries: 0 }]
      }
    ]
  };
}

const SHAPE: ChainShape = {
  id: SHADOW_CHAIN,
  processes: [{ id: SHADOW_PROCESS, outputs: [], files: [] }],
  forEach: []
};

/** The derived config of a test: no plan of its own (the shadow plan is given), no defaults (no notifications). */
function adjustForTest(config: ConfigObject): void {
  const general = isObject(config.general) ? config.general : undefined;
  if (general) {
    delete general.plan;
    delete general.planFilePath;
  }
  delete config.defaults;
}

interface Running {
  promise: Promise<ConnectionTestResult>;
  abort: () => void;
}

export class ConnectionTester {
  readonly project: ProjectContext;
  #timeoutMs: number;
  #pollIntervalMs: number;
  #exitTimeoutMs: number;
  #spawn: (project: ProjectContext, args: string[]) => ChildProcess;
  #active = new Map<string, Running>();
  #closed = false;

  constructor(project: ProjectContext, options: ConnectionTesterOptions = {}) {
    this.project = project;
    this.#timeoutMs = options.timeoutMs ?? CONNECTION_TEST_TIMEOUT_MS;
    this.#pollIntervalMs = options.pollIntervalMs ?? 150;
    this.#exitTimeoutMs = options.exitTimeoutMs ?? 3000;
    this.#spawn = options.spawn ?? ((project, args) => spawnRunnerty(project, args));
  }

  get runsDir(): string {
    return path.join(this.project.studioDir, 'runs');
  }

  /** Whether a test of this executor is going on. */
  busy(executor: string): boolean {
    return this.#active.has(executor);
  }

  /** Checks the request against the config on disk, then runs the test. Refusals are HttpErrors. */
  async test(executor: unknown): Promise<ConnectionTestResult> {
    if (this.#closed) throw new HttpError(503, 'The Studio is closing.', 'closing');
    if (typeof executor !== 'string' || executor === '' || executor.length > MAX_ID)
      throw new HttpError(400, '`executor` must be the id of an executor.', 'bad-request');
    let configText: string;
    let config: ConfigObject;
    try {
      configText = await readFile(this.project.configPath, 'utf8');
      config = unwrapConfig(JSON.parse(configText)).config;
    } catch (error) {
      throw new HttpError(409, `config.json cannot be read: ${(error as Error).message}`, 'config-unreadable');
    }
    const executors = Array.isArray(config.executors) ? config.executors.filter(isObject) : [];
    const declared = executors.find(item => item.id === executor);
    if (!declared)
      throw new HttpError(
        404,
        `No executor ${executor} in config.json on disk (a new one is tested once it is saved).`,
        'unknown-executor'
      );
    const type = typeof declared.type === 'string' ? declared.type : '';
    if (!(CONNECTION_TEST_TYPES as readonly string[]).includes(type))
      throw new HttpError(
        409,
        `The connection of ${type || 'this executor'} cannot be tested: only ${CONNECTION_TEST_TYPES.join(', ')}.`,
        'unsupported-executor'
      );
    const support = runSupport(configText);
    if (!support.supported)
      throw new HttpError(409, support.reason ?? 'This project cannot be run from the Studio.', 'run-unsupported');
    if (this.#active.has(executor)) throw new HttpError(409, `A test of ${executor} is going on already.`, 'test-busy');

    let abort = (): void => {};
    const aborted = new Promise<void>(resolve => (abort = resolve));
    const promise = this.#run(executor, aborted).finally(() => this.#active.delete(executor));
    this.#active.set(executor, { promise, abort });
    return promise;
  }

  /** Ends the tests going on (at exit): their engines and files. */
  async close(): Promise<void> {
    this.#closed = true;
    const running = [...this.#active.values()];
    for (const item of running) item.abort();
    await Promise.all(running.map(item => item.promise.catch(() => undefined)));
  }

  async #run(executor: string, aborted: Promise<void>): Promise<ConnectionTestResult> {
    const started = Date.now();
    const id = `check-${started.toString(36)}-${randomBytes(4).toString('hex')}`;
    await mkdir(this.runsDir, { recursive: true, mode: 0o700 });
    const runDir = path.join(this.runsDir, id);
    await mkdir(runDir, { mode: 0o700 });
    const self = await processInfo(process.pid);
    const record: RunRecord = {
      version: 1,
      id,
      chain: SHADOW_CHAIN,
      kind: 'connection-test',
      owner: { pid: process.pid, started: self?.started ?? '' },
      tree: [],
      socketDirs: [],
      createdAt: new Date(started).toISOString()
    };
    const recordFile = path.join(runDir, 'run.json');
    const saveRecord = (): Promise<void> =>
      writeFile(recordFile, JSON.stringify(record, null, 2), { mode: 0o600 }).catch(() => {});
    let derived: DerivedConfig | undefined;
    const tree = new Map<number, ProcessEntry>();
    let child: ChildProcess | undefined;
    let exited: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let stderr = '';
    let settled = false;

    const refreshTree = async (): Promise<void> => {
      const pid = child?.pid;
      if (pid === undefined) return;
      const root = tree.get(pid);
      const entries = await listProcesses();
      if (!root || !entries.some(entry => entry.pid === pid && entry.started === root.started)) return;
      for (const entry of treeOf(entries, pid)) tree.set(entry.pid, entry);
      record.tree = [...tree.values()].map(({ pid, started }) => ({ pid, started }));
      await saveRecord();
    };

    try {
      await saveRecord();
      derived = await writeDerivedConfig(this.project, runDir, chainFields(SHAPE), adjustForTest);
      record.socketDirs = derived.socketDirs;
      await saveRecord();
      const planPath = path.join(runDir, 'plan.json');
      await writeFile(planPath, JSON.stringify(shadowPlan(executor), null, 2), { mode: 0o600, flag: 'wx' });

      const args = [
        'run',
        opt('--force_chain_exec', SHADOW_CHAIN),
        ...projectArgs(this.project, { configPath: derived.configPath, planPath })
      ];
      try {
        child = this.#spawn(this.project, args);
      } catch (error) {
        return this.#failed(executor, 'engine', Text.notStarted((error as Error).message));
      }
      const spawnError = new Promise<Error>(resolve => child?.once('error', resolve));
      const exit = new Promise<void>(resolve =>
        child?.once('exit', (code, signal) => {
          exited = { code, signal };
          resolve();
        })
      );
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-8192);
      });
      child.stdout?.resume();
      if (child.pid === undefined) {
        const error = await Promise.race([spawnError, delay(1000).then(() => new Error('no process'))]);
        return this.#failed(executor, 'engine', Text.notStarted(error.message));
      }
      const info = await processInfo(child.pid);
      if (info) tree.set(info.pid, info);
      record.pid = child.pid;
      record.started = info?.started;
      await saveRecord();

      const outcome = await Promise.race([
        this.#observe(derived, () => settled || exited !== undefined, refreshTree),
        exit.then(async () => {
          // (the last answer of the API may still be on its way: a moment for it)
          await delay(200);
          return { kind: 'exited' } as const;
        }),
        aborted.then(() => ({ kind: 'stopped' }) as const),
        delay(Math.max(0, this.#timeoutMs - (Date.now() - started))).then(() => ({ kind: 'timeout' }) as const)
      ]);
      settled = true;
      switch (outcome.kind) {
        case 'ok':
          return { ok: true, executor, ms: outcome.ms };
        case 'module':
          return {
            ...this.#failed(executor, 'module', Text.module(executor)),
            ...(outcome.detail ? { detail: capped(outcome.detail) } : {})
          };
        case 'timeout':
          return this.#failed(executor, 'timeout', Text.timeout(Math.round(this.#timeoutMs / 1000)));
        case 'stopped':
          return this.#failed(executor, 'engine', Text.stopped());
        default: {
          // exited
          const how = exited?.signal ? `signal ${exited.signal}` : `exit code ${String(exited?.code)}`;
          const lines = stderr
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean)
            .slice(-3)
            .join('\n');
          return { ...this.#failed(executor, 'engine', Text.exited(how)), ...(lines ? { detail: capped(lines) } : {}) };
        }
      }
    } finally {
      settled = true;
      // Nothing of the test stays: the engine (SIGINT, then killed with everything it started), its files.
      if (child?.pid !== undefined) {
        await refreshTree().catch(() => {});
        if (!exited) {
          child.kill('SIGINT');
          const until = Date.now() + this.#exitTimeoutMs;
          while (!exited && Date.now() < until) await delay(50);
        }
        await signalVerified(tree.values(), 'SIGKILL');
        const until = Date.now() + 3000;
        while (Date.now() < until && (!exited || (await stillRunning(tree.values())).length)) await delay(50);
      }
      await Promise.all([
        rm(runDir, { recursive: true, force: true }),
        ...(derived?.socketDirs ?? []).map(dir => rm(dir, { recursive: true, force: true }))
      ]).catch(() => {});
    }
  }

  /** Reads the API of the engine until the process is over. */
  async #observe(
    derived: DerivedConfig,
    gone: () => boolean,
    refreshTree: () => Promise<void>
  ): Promise<{ kind: 'ok'; ms: number } | { kind: 'module'; detail?: string }> {
    const api = new EngineApi(derived.apiSocket, derived.user, derived.password);
    let treeReadAt = 0;
    for (;;) {
      // (another branch decided: this read stops, and its answer is never used)
      if (gone()) return new Promise(() => {});
      if (Date.now() - treeReadAt > 1000) {
        treeReadAt = Date.now();
        await refreshTree().catch(() => {});
      }
      try {
        if (!api.loggedIn) await api.login();
        const answer = await api.chain(SHADOW_CHAIN);
        const processes = Array.isArray(answer?.data.processes) ? (answer.data.processes as unknown[]) : [];
        const state = processes.find(item => isObject(item) && item.id === SHADOW_PROCESS) as ConfigObject | undefined;
        if (state?.status === 'end') {
          const ms = Date.parse(String(state.ended_at)) - Date.parse(String(state.started_at));
          return { kind: 'ok', ms: Number.isFinite(ms) && ms >= 0 ? ms : 0 };
        }
        if (state?.status === 'error') {
          const detail = [state.err_output, state.msg_output].find(
            (text): text is string => typeof text === 'string' && text.trim() !== ''
          );
          return { kind: 'module', ...(detail ? { detail: detail.trim() } : {}) };
        }
      } catch {
        // Not listening yet, or between two answers: the deadline decides.
      }
      await delay(this.#pollIntervalMs);
    }
  }

  #failed(
    executor: string,
    reason: 'module' | 'timeout' | 'engine',
    text: Said
  ): Extract<ConnectionTestResult, { ok: false }> {
    return { ok: false, executor, reason, ...errorFields(text) };
  }
}
