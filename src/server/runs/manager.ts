import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { LogLine, RunPreview, RunPreviewRequest, RunRequest, RunSnapshot } from '../../shared/api.ts';
import type { ProjectContext } from '../context.ts';
import { opt, projectArgs, runRunnerty } from '../runnerty-cli.ts';
import { ChainShapeError, loadChainShape, loadDependentShapes, type ChainShape } from './chain-shape.ts';
import { SOCKET_DIR_PREFIX, writeDerivedConfig } from './derived-config.ts';
import { chainFields } from './fields.ts';
import { RunHistory, type RunHistoryOptions } from './history.ts';
import { parsePreview } from './preview.ts';
import {
  delay,
  isAlive,
  listProcesses,
  processInfo,
  signalVerified,
  stillRunning,
  treeOf,
  type ProcessEntry
} from './process-tree.ts';
import { ActiveRun, DEFAULT_TIMINGS, type DependentChain, type RunRecord, type RunTimings } from './run.ts';
import type { RunService } from './service.ts';

/**
 * Runs chains by hand: each run is `runnerty run --force_chain_exec=CHAIN` of the project's own engine, observed
 * through that engine's API on a private unix socket (see run.ts). Files of a run live in
 * `<root>/.runnerty/studio/runs/<id>/` (the derived config and `run.json`) and are removed when it is over.
 */

/** A request the Studio refuses before starting anything (unknown chain, `until` that is not allowed...). */
export class RunRequestError extends Error {
  readonly code = 'invalid-run-request';
}

export type RunManagerOptions = Partial<RunTimings> & { history?: RunHistoryOptions };

/** Biggest custom values (and input values) accepted (they go as one argument of the command line). */
const MAX_CUSTOM_VALUES_BYTES = 64 * 1024;
/** Most elements of `inputValues`. */
const MAX_INPUT_VALUES = 1000;
/** A run folder without run.json older than this is a leftover. */
const LEFTOVER_AGE_MS = 60_000;

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

export class RunManager implements RunService {
  readonly project: ProjectContext;
  #timings: RunTimings;
  #runs = new Map<string, ActiveRun>();
  #runListeners = new Set<(run: RunSnapshot) => void>();
  #logListeners = new Set<(id: string, lines: LogLine[]) => void>();
  #owner: Promise<{ pid: number; started: string }> | undefined;
  #redact: <T>(value: T) => T = value => value;
  readonly history: RunHistory;

  constructor(project: ProjectContext, options: RunManagerOptions = {}) {
    this.project = project;
    const { history, ...timings } = options;
    this.#timings = { ...DEFAULT_TIMINGS, ...timings };
    this.history = new RunHistory(path.join(project.studioDir, 'history'), history);
  }

  /** What hides env values in what the browser gets: the history is written with it too. */
  setRedactor(redact: <T>(value: T) => T): void {
    this.#redact = redact;
  }

  get runsDir(): string {
    return path.join(this.project.studioDir, 'runs');
  }

  // ───────────── preview ─────────────

  async preview(request: RunPreviewRequest): Promise<RunPreview> {
    let forced: { forceProcess?: string; forceProcessDependents?: boolean } = {};
    try {
      const shape = await this.#shapeFor(request.chain);
      if (request.until !== undefined && request.until !== null) this.#checkUntil(shape, request.until);
      forced = this.#checkForceProcess(shape, request);
    } catch (error) {
      return { text: '', runs: [], skipped: [], error: (error as Error).message };
    }
    const args = ['run', opt('--force_chain_exec', request.chain), ...projectArgs(this.project)];
    if (request.until) args.push(opt('--until', request.until));
    if (forced.forceProcess) args.push(opt('--force_process', forced.forceProcess));
    if (forced.forceProcessDependents) args.push('--force_process_dependents');
    args.push('--preview');
    let result;
    try {
      result = await runRunnerty(this.project, args, { timeoutMs: 60_000 });
    } catch (error) {
      return { text: '', runs: [], skipped: [], error: `runnerty could not be run: ${(error as Error).message}` };
    }
    const text = result.stdout.trimEnd();
    if (result.code !== 0) {
      const message = (result.stderr.trim() || text || `runnerty exited with code ${result.code}`).replace(/^✖\s*/, '');
      return { text, runs: [], skipped: [], error: message };
    }
    return { text, ...parsePreview(text) };
  }

  // ───────────── start ─────────────

  async #shapeFor(chain: unknown): Promise<ChainShape> {
    if (typeof chain !== 'string' || chain === '') throw new RunRequestError('A chain id is required.');
    // `-f` takes a list separated by commas: an id with one would run other chains.
    if (chain.includes(',')) throw new RunRequestError(`The chain id ${JSON.stringify(chain)} is not valid.`);
    try {
      return await loadChainShape(this.project, chain);
    } catch (error) {
      if (error instanceof ChainShapeError) throw new RunRequestError(error.message);
      throw error;
    }
  }

  #checkUntil(shape: ChainShape, until: unknown): void {
    if (typeof until !== 'string' || until === '') throw new RunRequestError('until must be a process id.');
    if (shape.processes.some(process => process.id === until)) return;
    if (shape.forEach.some(item => item.id === until)) {
      throw new RunRequestError(
        `${until} is a for_each: a run can stop after a process of the chain, not after rows (the engine refuses it).`
      );
    }
    if (shape.forEach.some(item => item.processes.some(process => process.id === until))) {
      throw new RunRequestError(`${until} is a process of the rows of a for_each: until takes a process of the chain.`);
    }
    throw new RunRequestError(`The process ${until} is not in the chain ${shape.id}.`);
  }

  /** `forceProcess` (a process of the chain, not with `until`) and `forceProcessDependents` (only with it). */
  #checkForceProcess(
    shape: ChainShape,
    request: { until?: unknown; forceProcess?: unknown; forceProcessDependents?: unknown }
  ): { forceProcess?: string; forceProcessDependents?: boolean } {
    const { forceProcess, forceProcessDependents } = request;
    if (
      forceProcessDependents !== undefined &&
      forceProcessDependents !== null &&
      typeof forceProcessDependents !== 'boolean'
    )
      throw new RunRequestError('forceProcessDependents must be true or false.');
    if (forceProcess === undefined || forceProcess === null || forceProcess === '') {
      if (forceProcessDependents) throw new RunRequestError('forceProcessDependents needs forceProcess.');
      return {};
    }
    if (typeof forceProcess !== 'string') throw new RunRequestError('forceProcess must be a process id.');
    if (request.until !== undefined && request.until !== null && request.until !== '')
      throw new RunRequestError('until and forceProcess cannot be used together (the engine refuses it).');
    if (!shape.processes.some(process => process.id === forceProcess)) {
      if (shape.forEach.some(item => item.id === forceProcess))
        throw new RunRequestError(`${forceProcess} is a for_each: a run can be forced from a process of the chain.`);
      if (shape.forEach.some(item => item.processes.some(process => process.id === forceProcess)))
        throw new RunRequestError(
          `${forceProcess} is a process of the rows of a for_each: forceProcess takes a process of the chain.`
        );
      throw new RunRequestError(`The process ${forceProcess} is not in the chain ${shape.id}.`);
    }
    return forceProcessDependents ? { forceProcess, forceProcessDependents: true } : { forceProcess };
  }

  #checkInputValues(shape: ChainShape, values: unknown): Record<string, unknown>[] | undefined {
    if (values === undefined || values === null) {
      if (shape.iterable)
        throw new RunRequestError(
          `${shape.id} is an iterable chain: it runs once per element of inputValues, give them.`
        );
      return undefined;
    }
    if (!Array.isArray(values) || !values.length || values.some(item => !isPlainObject(item)))
      throw new RunRequestError('inputValues must be a list of objects: [{ "NAME": "value" }, ...].');
    if (values.length > MAX_INPUT_VALUES)
      throw new RunRequestError(`inputValues has more than ${MAX_INPUT_VALUES} elements.`);
    let text: string;
    try {
      text = JSON.stringify(values);
    } catch (error) {
      throw new RunRequestError(`inputValues cannot be written as JSON: ${(error as Error).message}`);
    }
    if (Buffer.byteLength(text) > MAX_CUSTOM_VALUES_BYTES)
      throw new RunRequestError(`inputValues is too large (more than ${MAX_CUSTOM_VALUES_BYTES / 1024} KB).`);
    return JSON.parse(text) as Record<string, unknown>[];
  }

  #checkCustomValues(values: unknown): Record<string, unknown> | undefined {
    if (values === undefined || values === null) return undefined;
    if (!isPlainObject(values)) throw new RunRequestError('customValues must be an object: { "NAME": "value" }.');
    let text: string;
    try {
      text = JSON.stringify(values);
    } catch (error) {
      throw new RunRequestError(`customValues cannot be written as JSON: ${(error as Error).message}`);
    }
    if (Buffer.byteLength(text) > MAX_CUSTOM_VALUES_BYTES) {
      throw new RunRequestError(`customValues is too large (more than ${MAX_CUSTOM_VALUES_BYTES / 1024} KB).`);
    }
    return JSON.parse(text) as Record<string, unknown>;
  }

  #ownerInfo(): Promise<{ pid: number; started: string }> {
    this.#owner ??= processInfo(process.pid).then(info => ({ pid: process.pid, started: info?.started ?? '' }));
    return this.#owner;
  }

  async start(request: RunRequest): Promise<RunSnapshot> {
    if (!request || typeof request !== 'object') throw new RunRequestError('A run request is required.');
    const shape = await this.#shapeFor(request.chain);
    if (request.until !== undefined && request.until !== null) this.#checkUntil(shape, request.until);
    const forced = this.#checkForceProcess(shape, request);
    const customValues = this.#checkCustomValues(request.customValues);
    const inputValues = this.#checkInputValues(shape, request.inputValues);
    const { forceChainDependents } = request;
    if (
      forceChainDependents !== undefined &&
      forceChainDependents !== null &&
      typeof forceChainDependents !== 'boolean'
    )
      throw new RunRequestError('forceChainDependents must be true or false.');
    const clean: RunRequest = { chain: shape.id };
    if (typeof request.until === 'string') clean.until = request.until;
    if (customValues) clean.customValues = customValues;
    if (inputValues) clean.inputValues = inputValues;
    Object.assign(clean, forced);
    if (forceChainDependents) clean.forceChainDependents = true;

    // The chains that start after it (followed through the API too): only for a chain the API shows.
    let dependents: DependentChain[] = [];
    let dependentShapes: ChainShape[] = [];
    if (clean.forceChainDependents && !shape.iterable) {
      const found = await loadDependentShapes(this.project, shape.id).catch(() => []);
      dependentShapes = found.map(item => item.shape);
      dependents = found.map(item => ({ id: item.shape.id, dependsOn: item.dependsOn }));
    }

    const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
    await mkdir(this.runsDir, { recursive: true, mode: 0o700 });
    const runDir = path.join(this.runsDir, id);
    await mkdir(runDir, { mode: 0o700 });
    const record: RunRecord = {
      version: 1,
      id,
      chain: shape.id,
      owner: await this.#ownerInfo(),
      tree: [],
      socketDirs: [],
      createdAt: new Date().toISOString()
    };
    let derived;
    try {
      // The record first: a Studio that dies from here on leaves something a later sweep understands.
      await writeFile(path.join(runDir, 'run.json'), JSON.stringify(record, null, 2), { mode: 0o600 });
      const fields = [...new Set([shape, ...dependentShapes].flatMap(item => chainFields(item)))];
      derived = await writeDerivedConfig(this.project, runDir, fields);
      record.socketDirs = derived.socketDirs;
      await writeFile(path.join(runDir, 'run.json'), JSON.stringify(record, null, 2), { mode: 0o600 });
    } catch (error) {
      await rm(runDir, { recursive: true, force: true });
      for (const dir of derived?.socketDirs ?? []) await rm(dir, { recursive: true, force: true });
      throw error;
    }

    const run = new ActiveRun({
      id,
      project: this.project,
      request: clean,
      shape,
      runDir,
      derived,
      record,
      timings: this.#timings,
      dependents,
      hooks: {
        onChange: changed => this.#emitRun(changed.view(false)),
        onLog: (changed, lines) => this.#emitLog(changed.id, lines),
        onFinal: changed => this.history.record(this.#redact(changed.view(true)))
      }
    });
    this.#runs.set(id, run);
    await run.launch(clean);
    return run.view(false);
  }

  // ───────────── list / get / stop ─────────────

  list(): RunSnapshot[] {
    return [...this.#runs.values()]
      .map(run => run.view(false))
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
  }

  get(id: string): RunSnapshot | undefined {
    return this.#runs.get(id)?.view(true);
  }

  /** The runs of this session and of earlier ones (the history), without log, newest first. */
  async listAll(): Promise<RunSnapshot[]> {
    const session = this.list();
    const ids = new Set(session.map(run => run.id));
    const stored = (await this.history.list()).filter(run => !ids.has(run.id));
    return [...session, ...stored].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
  }

  /** A run of this session, or of the history, with its log. */
  async find(id: string): Promise<RunSnapshot | undefined> {
    return this.get(id) ?? (await this.history.get(id));
  }

  async stop(id: string, force = false): Promise<RunSnapshot> {
    const run = this.#runs.get(id);
    if (!run) throw new RunRequestError(`There is no run ${id}.`);
    await run.stop(force);
    return run.view(false);
  }

  /** Resolves with the last snapshot (with log) once the engine of the run has exited and its files are removed. */
  async settled(id: string): Promise<RunSnapshot | undefined> {
    const run = this.#runs.get(id);
    if (!run) return undefined;
    await run.done;
    return run.view(true);
  }

  /** The processes of a run that are still alive (diagnostics, tests). */
  async aliveProcesses(id: string): Promise<ProcessEntry[]> {
    return (await this.#runs.get(id)?.aliveProcesses()) ?? [];
  }

  // ───────────── events ─────────────

  onRun(listener: (run: RunSnapshot) => void): () => void {
    this.#runListeners.add(listener);
    return () => this.#runListeners.delete(listener);
  }

  onLog(listener: (id: string, lines: LogLine[]) => void): () => void {
    this.#logListeners.add(listener);
    return () => this.#logListeners.delete(listener);
  }

  #emitRun(snapshot: RunSnapshot): void {
    for (const listener of this.#runListeners) {
      try {
        listener(snapshot);
      } catch {
        // a listener never breaks a run
      }
    }
  }

  #emitLog(id: string, lines: LogLine[]): void {
    for (const listener of this.#logListeners) {
      try {
        listener(id, lines);
      } catch {
        // a listener never breaks a run
      }
    }
  }

  // ───────────── sweep / dispose ─────────────

  /**
   * Ends what a previous Studio left in this project: for each `runs/<id>/run.json` whose Studio is gone, the
   * processes of the run that are still the same processes (pid and start time) are ended, and its files removed.
   * Runs of a Studio that is alive (another one on the same project) are left alone.
   */
  async sweep(): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.runsDir);
    } catch {
      return;
    }
    for (const name of names) {
      if (this.#runs.has(name)) continue;
      const dir = path.join(this.runsDir, name);
      let record: RunRecord | undefined;
      try {
        record = JSON.parse(await readFile(path.join(dir, 'run.json'), 'utf8')) as RunRecord;
      } catch {
        record = undefined;
      }
      if (!record || typeof record !== 'object') {
        // Being created by a Studio right now, or a leftover.
        const age = await stat(dir).then(
          info => Date.now() - info.mtimeMs,
          () => 0
        );
        if (age > LEFTOVER_AGE_MS) await rm(dir, { recursive: true, force: true });
        continue;
      }
      if (await this.#ownerAlive(record)) continue;
      await endOrphan(record);
      await this.#recordOrphan(record);
      for (const socketDir of Array.isArray(record.socketDirs) ? record.socketDirs : []) {
        if (isOurSocketDir(socketDir)) await rm(socketDir, { recursive: true, force: true });
      }
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** A run whose Studio died before it ended: in the history as `unknown`, with why. */
  async #recordOrphan(record: RunRecord): Promise<void> {
    if (typeof record.id !== 'string' || typeof record.chain !== 'string') return;
    if (await this.history.has(record.id)) return;
    const now = new Date().toISOString();
    const startedAt = typeof record.createdAt === 'string' ? record.createdAt : now;
    await this.history
      .record({
        id: record.id,
        chain: record.chain,
        status: 'unknown',
        reason:
          'The Studio that started this run stopped (it crashed or was killed) before the run was over: a later Studio ended its engine. The result is not known.',
        observation: 'logs',
        startedAt,
        endedAt: now,
        processes: [],
        forEach: [],
        revision: 1,
        log: []
      })
      .catch(() => undefined);
  }

  async #ownerAlive(record: RunRecord): Promise<boolean> {
    const owner = record.owner;
    if (!owner || typeof owner.pid !== 'number') return false;
    const self = await this.#ownerInfo();
    // This process is its owner: a run of this process that is not one of this manager's is not swept by it.
    if (owner.pid === self.pid && owner.started === self.started) return true;
    if (!isAlive(owner.pid)) return false;
    const info = await processInfo(owner.pid);
    return Boolean(info && info.started === owner.started);
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.#runs.values()].filter(run => !run.finished).map(run => run.stop(false)));
  }
}

/** A socket folder a run made: `<tmp>/rs-XXXXXX`. Nothing else is ever removed by a sweep. */
function isOurSocketDir(dir: unknown): dir is string {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const parent = path.dirname(dir);
  const name = path.basename(dir);
  return (
    name.startsWith(SOCKET_DIR_PREFIX) &&
    name.length === SOCKET_DIR_PREFIX.length + 6 &&
    (parent === os.tmpdir() || parent === '/tmp')
  );
}

/** Ends the processes of an orphan run: SIGINT to its supervisor (twice: the second forces), then SIGKILL. */
async function endOrphan(record: RunRecord): Promise<void> {
  const known = new Map<number, ProcessEntry>();
  const add = (entry: { pid: number; started: string }) => {
    if (typeof entry?.pid === 'number' && typeof entry?.started === 'string') {
      known.set(entry.pid, { pid: entry.pid, ppid: 0, started: entry.started, command: '' });
    }
  };
  for (const entry of Array.isArray(record.tree) ? record.tree : []) add(entry);
  const root = typeof record.pid === 'number' && typeof record.started === 'string' ? record.pid : undefined;
  if (root !== undefined) {
    add({ pid: root, started: record.started as string });
    const entries = await listProcesses();
    const current = entries.find(entry => entry.pid === root);
    if (current && current.started === record.started)
      for (const entry of treeOf(entries, root)) known.set(entry.pid, entry);
  }
  if (!known.size) return;
  const rootEntry = root !== undefined ? known.get(root) : undefined;
  // (an orphan's chain is still running and nobody can see it: its supervisor waits for it on the first SIGINT,
  // and is forced by the second)
  if (rootEntry && (await signalVerified([rootEntry], 'SIGINT')).length) {
    if (!(await gone(rootEntry, 2000)) && (await signalVerified([rootEntry], 'SIGINT')).length) {
      await gone(rootEntry, 3000);
    }
  }
  await signalVerified(known.values(), 'SIGKILL');
  const until = Date.now() + 3000;
  while (Date.now() < until && (await stillRunning(known.values())).length) {
    await delay(100);
  }
}

async function gone(entry: ProcessEntry, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const info = await processInfo(entry.pid);
    if (!info || info.started !== entry.started) return true;
    await delay(100);
  }
  return false;
}
