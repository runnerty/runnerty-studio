import type { ChildProcess } from 'node:child_process';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ChainRunStatus, LogLine, RunRequest, RunSnapshot } from '../../shared/api.ts';
import type { ProjectContext } from '../context.ts';
import { opt, projectArgs, spawnRunnerty } from '../runnerty-cli.ts';
import type { ChainShape } from './chain-shape.ts';
import type { DerivedConfig } from './derived-config.ts';
import { EngineApi } from './engine-api.ts';
import { RunLog } from './log.ts';
import {
  delay,
  listProcesses,
  processInfo,
  signalVerified,
  stillRunning,
  treeOf,
  type ProcessEntry
} from './process-tree.ts';
import { chainStatus, degrade, initialObservation, observe, type Observation } from './snapshot.ts';

/**
 * One forced run: `runnerty run --force_chain_exec=CHAIN` of the project's engine, without `--end` (the engine
 * stays idle with the final states readable), observed through its API on a private unix socket.
 *
 * The result comes from the API, never from the exit code (after SIGINT it is 0 even if the chain failed) nor
 * from the log. When the Studio cannot read the final state, what it had not seen final is `unknown`.
 */

export interface RunTimings {
  /** Time between two reads of the API. */
  pollIntervalMs: number;
  /** How long the engine has to answer its API after it is spawned. */
  apiTimeoutMs: number;
  /** Errors of the API for this long, with the engine alive: the run is `unknown` until it answers again. */
  apiLostAfterMs: number;
  /** The engine answers but does not have the chain for this long: it did not start it. */
  notQueuedTimeoutMs: number;
  /** After SIGINT, how long the engine has to exit before it is forced. */
  exitTimeoutMs: number;
  /** How often the tree of processes of the run is read (to close all of it). */
  treeIntervalMs: number;
  logLimit: number;
}

export const DEFAULT_TIMINGS: RunTimings = {
  pollIntervalMs: 250,
  apiTimeoutMs: 60_000,
  apiLostAfterMs: 5000,
  notQueuedTimeoutMs: 30_000,
  exitTimeoutMs: 15_000,
  treeIntervalMs: 1000,
  logLimit: 5000
};

/** What `<runDir>/run.json` keeps, so a later Studio can end an engine this one left. */
export interface RunRecord {
  version: 1;
  id: string;
  chain: string;
  /** The Studio that started it: only an orphan (its Studio is gone) is swept. */
  owner: { pid: number; started: string };
  /** The spawned process (the supervisor), with its start time to recognize it. */
  pid?: number;
  started?: string;
  /** Every process of the run seen so far. */
  tree: { pid: number; started: string }[];
  socketDirs: string[];
  createdAt: string;
}

export interface RunHooks {
  onChange(run: ActiveRun): void;
  onLog(run: ActiveRun, lines: LogLine[]): void;
  /** The run is over (its engine has exited): called once, before its files are removed. */
  onFinal?(run: ActiveRun): Promise<void>;
}

/** A chain that a run with `forceChainDependents` follows after its chain ends: it and the chains it waits for. */
export interface DependentChain {
  id: string;
  dependsOn: string[];
}

/** How long a dependent chain has to start once what it waits for has ended well. */
const DEPENDENT_START_GRACE_MS = 10_000;

const LARGE_ANSWER = 256 * 1024;
const MAX_POLL_INTERVAL_MS = 5000;

export class ActiveRun {
  readonly id: string;
  readonly shape: ChainShape;
  readonly runDir: string;
  readonly log: RunLog;
  readonly done: Promise<void>;
  snapshot: RunSnapshot;

  #project: ProjectContext;
  #derived: DerivedConfig;
  #api: EngineApi;
  #hooks: RunHooks;
  #timings: RunTimings;
  #record: RunRecord;
  #child: ChildProcess | undefined;
  #exited: { code: number | null; signal: NodeJS.Signals | null } | undefined;
  #closed = false;
  #finalized = false;
  #everLoggedIn = false;
  #stopRequested = false;
  #forced = false;
  #lost = false;
  #uniqueId: string | undefined;
  #last: Pick<Observation, 'processes' | 'forEach'>;
  #lastEmitted = '';
  #tree = new Map<number, ProcessEntry>();
  #treeSaved = '';
  #wake: (() => void) | undefined;
  #shutdown: Promise<void> | undefined;
  #resolveDone!: () => void;
  #request: RunRequest;
  #dependents: DependentChain[];

  constructor(options: {
    id: string;
    project: ProjectContext;
    request: RunRequest;
    shape: ChainShape;
    runDir: string;
    derived: DerivedConfig;
    record: RunRecord;
    hooks: RunHooks;
    timings: RunTimings;
    dependents?: DependentChain[];
  }) {
    this.id = options.id;
    this.shape = options.shape;
    this.runDir = options.runDir;
    this.#project = options.project;
    this.#derived = options.derived;
    this.#hooks = options.hooks;
    this.#timings = options.timings;
    this.#record = options.record;
    this.#request = options.request;
    this.#dependents = options.dependents ?? [];
    this.log = new RunLog(options.timings.logLimit);
    this.#api = new EngineApi(options.derived.apiSocket, options.derived.user, options.derived.password);
    this.#last = initialObservation(options.shape);
    this.snapshot = {
      id: options.id,
      chain: options.request.chain,
      status: 'starting',
      observation: 'api',
      startedAt: new Date().toISOString(),
      processes: this.#last.processes,
      forEach: this.#last.forEach,
      revision: 0
    };
    // The options of the request, echoed in every snapshot (and so in the history).
    const request = options.request;
    if (request.until) this.snapshot.until = request.until;
    if (request.customValues) this.snapshot.customValues = request.customValues;
    if (request.inputValues) this.snapshot.inputValues = request.inputValues;
    if (request.forceProcess) this.snapshot.forceProcess = request.forceProcess;
    if (request.forceProcessDependents) this.snapshot.forceProcessDependents = true;
    if (request.forceChainDependents) this.snapshot.forceChainDependents = true;
    // (a dependent chain is `starting` until the engine shows it started)
    if (this.#dependents.length)
      this.snapshot.dependents = this.#dependents.map(item => ({ chain: item.id, status: 'starting' }));
    this.done = new Promise(resolve => (this.#resolveDone = resolve));
  }

  get finished(): boolean {
    return this.#closed;
  }

  /** Spawns the engine and starts observing it. */
  async launch(request: RunRequest): Promise<void> {
    const args = [
      'run',
      opt('--force_chain_exec', request.chain),
      ...projectArgs(this.#project, { configPath: this.#derived.configPath })
    ];
    if (request.customValues) args.push(opt('--custom_values', JSON.stringify(request.customValues)));
    if (request.inputValues) args.push(opt('--input_values', JSON.stringify(request.inputValues)));
    if (request.until) args.push(opt('--until', request.until));
    if (request.forceProcess) args.push(opt('--force_process', request.forceProcess));
    if (request.forceProcessDependents) args.push('--force_process_dependents');
    if (request.forceChainDependents) args.push('--force_chain_dependents');
    // The iterations of an iterable chain are not chains of the plan: the API never shows them. The engine is
    // asked to exit when they are over (its exit code says whether one failed).
    if (this.shape.iterable) args.push('--end');
    const shown = [`runnerty run --force_chain_exec=${request.chain}`];
    if (request.until) shown.push(`--until=${request.until}`);
    if (request.forceProcess) shown.push(`--force_process=${request.forceProcess}`);
    if (request.forceProcessDependents) shown.push('--force_process_dependents');
    if (request.forceChainDependents) shown.push('--force_chain_dependents');
    if (request.inputValues) shown.push(`--input_values=<${request.inputValues.length} element(s)>`);
    if (request.customValues) shown.push(`--custom_values=<${Object.keys(request.customValues).length} value(s)>`);
    if (this.shape.iterable) shown.push('--end');
    this.#note(shown.join(' '));

    let child: ChildProcess;
    try {
      child = spawnRunnerty(this.#project, args);
    } catch (error) {
      await this.#failedToStart(`The engine could not be started: ${(error as Error).message}`);
      return;
    }
    this.#child = child;
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => this.#emitLog(this.log.write('stdout', chunk)));
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => this.#emitLog(this.log.write('stderr', chunk)));
    const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
    child.once('error', error => {
      // (spawn failed: there is no process; 'exit' may not come)
      if (child.pid === undefined) void this.#failedToStart(`The engine could not be started: ${error.message}`);
    });
    child.once('exit', (code, signal) => {
      this.#exited = { code, signal };
      // The output may still be arriving: a moment for it, not more (a grandchild can keep the pipe open).
      void Promise.race([closed, delay(1000)]).then(() => this.#onExit());
    });
    if (child.pid === undefined) return;

    const info = await processInfo(child.pid);
    this.#record.pid = child.pid;
    if (info) {
      this.#record.started = info.started;
      this.#tree.set(info.pid, info);
    }
    await this.#saveRecord();
    void this.#observe();
    void this.#watchTree();
  }

  // ───────────── observation ─────────────

  async #observe(): Promise<void> {
    const timings = this.#timings;
    if (this.shape.iterable) {
      const reason =
        'The iterations of an iterable chain are not visible through the API of the engine: only the log shows them.';
      this.snapshot.observation = 'logs';
      this.snapshot.status = 'running';
      this.snapshot.processes = this.snapshot.processes.map(process => ({ ...process, status: 'unknown', reason }));
      this.#note(reason);
      this.#changed();
      return;
    }
    const spawnedAt = Date.now();
    while (!this.#exited && !this.#everLoggedIn) {
      try {
        await this.#api.login();
        this.#everLoggedIn = true;
      } catch {
        if (Date.now() - spawnedAt > timings.apiTimeoutMs) {
          this.#logsOnly(`The API of the engine did not answer within ${Math.round(timings.apiTimeoutMs / 1000)} s.`);
          return;
        }
        await delay(100);
      }
    }
    if (!this.#everLoggedIn) return;

    let interval = timings.pollIntervalMs;
    let failingSince: number | undefined;
    const loggedInAt = Date.now();
    while (!this.#exited && !this.#finalized) {
      await this.#sleep(interval);
      if (this.#exited || this.#finalized) return;
      try {
        if (!this.#api.loggedIn) await this.#api.login();
        const answer = await this.#api.chain(this.shape.id);
        failingSince = undefined;
        if (this.#lost) {
          this.#lost = false;
          this.#note('The API of the engine answers again.');
        }
        if (!answer) {
          if (Date.now() - loggedInAt > timings.notQueuedTimeoutMs && this.snapshot.status === 'starting') {
            await this.#notQueued();
            return;
          }
          continue;
        }
        interval =
          answer.bytes > LARGE_ANSWER
            ? Math.min(MAX_POLL_INTERVAL_MS, timings.pollIntervalMs * Math.ceil(answer.bytes / LARGE_ANSWER))
            : timings.pollIntervalMs;
        const observation = observe(this.shape, answer.data, this.#observeOptions());
        if (this.#exited || this.#finalized) return;
        this.#apply(observation);
        if (observation.finished) {
          await this.#finish(observation);
          return;
        }
      } catch (error) {
        if (this.#exited || this.#finalized) return;
        failingSince ??= Date.now();
        if (!this.#lost && Date.now() - failingSince > timings.apiLostAfterMs) {
          this.#lost = true;
          this.#unknown(
            `The API of the engine stopped answering (${(error as Error).message}): the states are not known.`
          );
        }
        interval = Math.max(timings.pollIntervalMs, 500);
      }
    }
  }

  #observeOptions(): { until?: string; forceProcess?: string; stopRequested: boolean } {
    return {
      until: this.snapshot.until,
      forceProcess: this.#request.forceProcess,
      stopRequested: this.#stopRequested
    };
  }

  #apply(observation: Observation): void {
    if (observation.uniqueId) this.#uniqueId = observation.uniqueId;
    this.#last = { processes: observation.processes, forEach: observation.forEach };
    const snapshot = this.snapshot;
    snapshot.processes = observation.processes;
    snapshot.forEach = observation.forEach;
    snapshot.status = observation.status === 'stopped' && !this.#stopRequested ? 'running' : observation.status;
    if (observation.executionId) snapshot.executionId = observation.executionId;
    if (snapshot.status === 'stopped') snapshot.reason = 'Stopped from the Studio.';
    else delete snapshot.reason;
    this.#changed();
  }

  /** The chain is over: one last read, then the engine is ended. */
  async #finish(observation: Observation): Promise<void> {
    let final = observation;
    try {
      const answer = await this.#api.chain(this.shape.id);
      if (answer) {
        const last = observe(this.shape, answer.data, this.#observeOptions());
        // (a chain that is retried by then is not over: the loop goes on reading)
        if (last.finished) final = last;
      }
    } catch {
      // The read that said it is over was the engine's: it stands.
    }
    if (this.#exited || this.#finalized) return;
    if (this.#dependents.length && !this.#stopRequested) {
      this.#apply(final);
      if (final.status === 'end') await this.#followDependents(final.endedAt);
      else {
        this.#note('The chains that depend on it do not start: it did not end well.');
        for (const item of this.#dependents)
          this.#setDependent(
            item.id,
            'unknown',
            `Not started: ${this.shape.id} did not end well (the engine starts it only when it does).`
          );
      }
      if (this.#exited || this.#finalized) return;
    }
    this.#finalized = true;
    this.#apply(final);
    this.snapshot.endedAt = final.endedAt ?? new Date().toISOString();
    this.#changed();
    await this.#shutdownEngine();
  }

  /**
   * `forceChainDependents`: the chains that depend on this one start when it ends well, and theirs when they do.
   * They are followed until each one is over (or did not start), and the engine is kept alive meanwhile. The status
   * the engine reports for each goes to `dependents` of the snapshot (`unknown`, with why, when it was not seen) and
   * to the log; their processes are not followed: the rest of the snapshot is the chain that was asked for.
   */
  async #followDependents(mainEndedAt: string | undefined): Promise<void> {
    const ids = this.#dependents.map(item => item.id);
    this.#note(`Following the chains that depend on it: ${ids.join(', ')}.`);
    const done = new Map<string, 'end' | 'error' | 'not-started' | 'unknown'>([[this.shape.id, 'end']]);
    const endedAt = new Map<string, number>([[this.shape.id, Date.parse(mainEndedAt ?? '') || Date.now()]]);
    let failingSince: number | undefined;
    while (!this.#exited && !this.#stopRequested) {
      for (const dependent of this.#dependents) {
        if (done.has(dependent.id)) continue;
        let answer;
        try {
          answer = await this.#api.chain(dependent.id);
          failingSince = undefined;
        } catch (error) {
          failingSince ??= Date.now();
          if (Date.now() - failingSince > this.#timings.apiLostAfterMs) {
            for (const item of this.#dependents)
              if (!done.has(item.id)) {
                done.set(item.id, 'unknown');
                this.#note(`${item.id}: not known (${(error as Error).message}).`, 'warn');
                this.#setDependent(
                  item.id,
                  'unknown',
                  `The API of the engine stopped answering (${(error as Error).message}): its state is not known.`
                );
              }
          }
          break;
        }
        const raw = answer?.data;
        const status = raw?.status;
        const started = typeof raw?.started_at === 'string' && raw.started_at !== '';
        const retrying = raw?.retrying === true || raw?.retryStarting === true;
        if (started && (status === 'end' || status === 'error') && typeof raw?.ended_at === 'string' && !retrying) {
          done.set(dependent.id, status);
          endedAt.set(dependent.id, Date.parse(raw.ended_at) || Date.now());
          this.#note(
            `${dependent.id} ${status === 'end' ? 'ended' : 'failed'} (reported by the engine).`,
            status === 'end' ? 'info' : 'warn'
          );
          this.#setDependent(dependent.id, status);
          continue;
        }
        if (started && raw) {
          // Not over yet: what the engine says now (an `end` / `error` without its end is still running).
          const now = chainStatus(raw, this.#stopRequested);
          if (now === 'unknown')
            this.#setDependent(dependent.id, now, `The engine reported the status ${JSON.stringify(status)}.`);
          else this.#setDependent(dependent.id, now === 'stopped' ? now : 'running');
          continue;
        }
        // Not started: it starts once every chain it waits for (among the ones followed) has ended well.
        const parents = dependent.dependsOn.filter(id => id === this.shape.id || ids.includes(id));
        if (
          parents.some(id => done.get(id) === 'error' || done.get(id) === 'not-started' || done.get(id) === 'unknown')
        ) {
          done.set(dependent.id, 'not-started');
          this.#note(`${dependent.id} did not start: a chain it depends on did not end well.`);
          this.#setDependent(
            dependent.id,
            'unknown',
            'Not started: a chain it depends on did not end well (or its end is not known).'
          );
          continue;
        }
        if (parents.every(id => done.get(id) === 'end')) {
          const since = Math.max(...parents.map(id => endedAt.get(id) ?? Date.now()));
          if (Date.now() - since > DEPENDENT_START_GRACE_MS) {
            done.set(dependent.id, 'not-started');
            this.#note(`${dependent.id} did not start within ${DEPENDENT_START_GRACE_MS / 1000} s.`, 'warn');
            this.#setDependent(
              dependent.id,
              'unknown',
              `The engine did not start it within ${DEPENDENT_START_GRACE_MS / 1000} s of the end of what it waits for.`
            );
          }
        }
      }
      if (this.#dependents.every(item => done.has(item.id))) return;
      await this.#sleep(this.#timings.pollIntervalMs);
    }
  }

  /** Sets what is known of a dependent chain (a new revision when it changes). */
  #setDependent(chain: string, status: ChainRunStatus, reason?: string): void {
    const item = this.snapshot.dependents?.find(entry => entry.chain === chain);
    if (!item) return;
    item.status = status;
    if (reason) item.reason = reason;
    else delete item.reason;
    this.#changed();
  }

  /** At the end of the run: a dependent chain not seen to its end is `unknown`. */
  #settleDependents(): void {
    for (const item of this.snapshot.dependents ?? [])
      if (item.status === 'starting' || item.status === 'running')
        this.#setDependent(
          item.chain,
          'unknown',
          item.status === 'running'
            ? 'The run ended before the engine reported its end.'
            : 'The run ended before the engine started it.'
        );
  }

  #logsOnly(reason: string): void {
    this.snapshot.observation = 'logs';
    this.#unknown(`${reason} Only the log is known; stop the run when it is over.`);
  }

  /** States not seen final become `unknown`, and so does the run (it may still be running). */
  #unknown(reason: string): void {
    const degraded = degrade(this.#last, reason);
    this.snapshot.processes = degraded.processes;
    this.snapshot.forEach = degraded.forEach;
    this.snapshot.status = 'unknown';
    this.snapshot.reason = reason;
    this.#note(reason, 'warn');
    this.#changed();
  }

  async #notQueued(): Promise<void> {
    this.#finalized = true;
    this.snapshot.status = 'failed-to-start';
    this.snapshot.reason = `The engine did not start the chain ${this.shape.id}: see the log.`;
    this.snapshot.processes = this.snapshot.processes.map(process => ({
      ...process,
      status: 'unknown',
      reason: 'The chain was not started.'
    }));
    this.#note(this.snapshot.reason, 'error');
    this.#changed();
    await this.#shutdownEngine();
  }

  async #failedToStart(reason: string): Promise<void> {
    if (this.#closed) return;
    this.#finalized = true;
    this.snapshot.status = 'failed-to-start';
    this.snapshot.reason = reason;
    this.snapshot.endedAt = new Date().toISOString();
    this.#note(reason, 'error');
    await this.#cleanup();
  }

  async #onExit(): Promise<void> {
    if (this.#closed) return;
    const exit = this.#exited ?? { code: null, signal: null };
    this.#emitLog(this.log.flush());
    const how = exit.signal ? `signal ${exit.signal}` : `code ${exit.code}`;
    this.snapshot.exitCode = exit.code;
    this.snapshot.exitSignal = exit.signal;
    if (!this.#finalized && this.shape.iterable) {
      this.#finalized = true;
      if (this.#stopRequested) {
        this.snapshot.status = 'stopped';
        this.snapshot.reason = 'Stopped from the Studio.';
      } else if (exit.code === 0) {
        this.snapshot.status = 'end';
        this.snapshot.reason = 'Reported by the exit code of the engine (--end): every iteration ended well.';
      } else {
        this.snapshot.status = 'unknown';
        this.snapshot.reason = `The engine exited (${how}): an iteration failed, or the engine did. See the log.`;
      }
    } else if (!this.#finalized) {
      this.#finalized = true;
      if (!this.#everLoggedIn) {
        this.snapshot.observation = 'logs';
        const reason = `The engine exited (${how}) before its API answered: the run was not observed. See the log.`;
        this.snapshot.processes = this.snapshot.processes.map(process => ({
          ...process,
          status: 'unknown',
          reason: 'Not observed: the API of the engine never answered.'
        }));
        this.snapshot.forEach = this.snapshot.forEach.map(item => ({ ...item, status: 'unknown', reason }));
        this.snapshot.status = this.#stopRequested ? 'stopped' : 'unknown';
        this.snapshot.reason = this.#stopRequested ? `Stopped from the Studio. ${reason}` : reason;
        this.#note(reason, 'warn');
      } else {
        const reason = this.#forced
          ? `The engine was killed from the Studio (${how}) before the final states were read.`
          : `The engine exited (${how}) before the Studio read the final state.`;
        const degraded = degrade(this.#last, reason);
        this.snapshot.processes = degraded.processes;
        this.snapshot.forEach = degraded.forEach;
        this.snapshot.status = this.#stopRequested ? 'stopped' : 'unknown';
        this.snapshot.reason = this.#stopRequested ? `Stopped from the Studio. ${reason}` : reason;
        this.#note(reason, 'warn');
      }
    }
    this.#note(`The engine exited (${how}).`);
    this.snapshot.endedAt ??= new Date().toISOString();
    await this.#cleanup();
  }

  async #cleanup(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#wake?.();
    // Nothing the run started stays alive: a process of its tree that is still the same process is killed.
    const survivors = await signalVerified(this.#tree.values(), 'SIGKILL');
    if (survivors.length)
      this.#note(
        `Ended ${survivors.length} process(es) the engine left: ${survivors.map(s => s.pid).join(', ')}.`,
        'warn'
      );
    // The history first: a Studio that dies from here on has recorded the run, and its folder says nothing more.
    this.snapshot.endedAt ??= new Date().toISOString();
    this.#settleDependents();
    await this.#hooks
      .onFinal?.(this)
      .catch(error => this.#note(`The run could not be written to the history: ${(error as Error).message}`, 'warn'));
    await Promise.all([
      rm(this.runDir, { recursive: true, force: true }),
      ...this.#derived.socketDirs.map(dir => rm(dir, { recursive: true, force: true }))
    ]).catch(error => this.#note(`Files of the run could not be removed: ${(error as Error).message}`, 'warn'));
    this.#changed();
    this.#resolveDone();
  }

  // ───────────── stop ─────────────

  async stop(force = false): Promise<void> {
    if (this.#closed) return;
    if (force || this.#stopRequested) {
      this.#stopRequested = true;
      this.#forced = true;
      this.snapshot.reason = 'Stopped from the Studio.';
      this.#note('Killing the engine and every process it started.', 'warn');
      await this.#killTree();
      await this.#waitDone(this.#timings.exitTimeoutMs);
      return;
    }
    this.#stopRequested = true;
    this.snapshot.reason = 'Stopped from the Studio.';
    this.#note('Stop requested.');
    this.#changed();
    await this.#refreshTree();
    if (this.#api.loggedIn && !this.#finalized) {
      try {
        await this.#api.stopChain(this.shape.id, this.#uniqueId ?? `${this.shape.id}_main`);
      } catch (error) {
        this.#note(`The engine did not take the stop request: ${(error as Error).message}`, 'warn');
      }
      // The loop reads the stopped states, takes the last read and ends the engine.
      this.#wake?.();
      await Promise.race([this.done, this.#waitFinalized(this.#timings.exitTimeoutMs)]);
    }
    if (!this.#closed) await this.#shutdownEngine();
    await this.done;
  }

  async #waitFinalized(timeoutMs: number): Promise<void> {
    const until = Date.now() + timeoutMs;
    while (!this.#finalized && !this.#closed && Date.now() < until) await delay(50);
  }

  async #waitDone(timeoutMs: number): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const result = await Promise.race([
      this.done.then(() => true),
      new Promise<boolean>(resolve => (timer = setTimeout(() => resolve(false), timeoutMs)))
    ]);
    clearTimeout(timer);
    return result;
  }

  /** SIGINT to the spawned process only (the supervisor relays it); forced if it does not exit. */
  #shutdownEngine(): Promise<void> {
    this.#shutdown ??= (async () => {
      const child = this.#child;
      if (!child || this.#exited) return;
      await this.#refreshTree();
      child.kill('SIGINT');
      if (await this.#waitExit(this.#timings.exitTimeoutMs)) return;
      this.#note('The engine did not exit after SIGINT: it is asked again (forced).', 'warn');
      child.kill('SIGINT');
      if (await this.#waitExit(5000)) return;
      this.#forced = true;
      await this.#killTree();
    })();
    return this.#shutdown;
  }

  async #waitExit(timeoutMs: number): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    while (!this.#exited && Date.now() < until) await delay(50);
    return Boolean(this.#exited);
  }

  async #killTree(): Promise<void> {
    await this.#refreshTree();
    await signalVerified(this.#tree.values(), 'SIGKILL');
  }

  // ───────────── the tree of processes ─────────────

  async #refreshTree(): Promise<void> {
    const pid = this.#child?.pid;
    if (pid === undefined) return;
    const entries = await listProcesses();
    const root = this.#tree.get(pid);
    // (only when the spawned pid is still the process that was spawned)
    if (!root || !entries.some(entry => entry.pid === pid && entry.started === root.started)) return;
    for (const entry of treeOf(entries, pid)) this.#tree.set(entry.pid, entry);
    await this.#saveRecord();
  }

  async #watchTree(): Promise<void> {
    while (!this.#exited && !this.#closed) {
      await this.#refreshTree().catch(() => {});
      await delay(this.#timings.treeIntervalMs);
    }
  }

  async #saveRecord(): Promise<void> {
    if (this.#closed) return;
    this.#record.tree = [...this.#tree.values()].map(({ pid, started }) => ({ pid, started }));
    const text = JSON.stringify(this.#record, null, 2);
    if (text === this.#treeSaved) return;
    this.#treeSaved = text;
    await writeFile(path.join(this.runDir, 'run.json'), text, { mode: 0o600 }).catch(() => {});
  }

  /** Processes of the run still alive (for tests and diagnostics). */
  async aliveProcesses(): Promise<ProcessEntry[]> {
    return stillRunning(this.#tree.values());
  }

  // ───────────── events ─────────────

  #sleep(ms: number): Promise<void> {
    return new Promise(resolve => {
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        resolve();
      }
      this.#wake = done;
    });
  }

  #note(text: string, level: LogLine['level'] = 'info'): void {
    this.#emitLog([this.log.note(text, level)]);
  }

  #emitLog(lines: LogLine[]): void {
    if (lines.length) this.#hooks.onLog(this, lines);
  }

  #changed(): void {
    const { revision: _revision, log: _log, ...rest } = this.snapshot;
    const key = JSON.stringify(rest);
    if (key === this.#lastEmitted) return;
    this.#lastEmitted = key;
    this.snapshot.revision += 1;
    this.#hooks.onChange(this);
  }

  /** A copy of the snapshot, with or without its log. */
  view(withLog: boolean): RunSnapshot {
    const copy = structuredClone(this.snapshot);
    if (withLog) copy.log = this.log.lines;
    else delete copy.log;
    return copy;
  }
}
