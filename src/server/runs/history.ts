import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RunSnapshot } from '../../shared/api.ts';

/**
 * The runs of earlier sessions: when a run ends, its final snapshot with the last lines of its log is written to
 * `<root>/.runnerty/studio/history/<startedAt>_<id>.json` (file 0600, folder 0700). The newest `maxRuns` are kept,
 * and none older than `maxAgeMs`. Snapshots are stored as the browser gets them: env values redacted.
 */

export const HISTORY_MAX_RUNS = 200;
export const HISTORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const HISTORY_LOG_LINES = 2000;

const RUN_ID = /^[A-Za-z0-9-]{1,64}$/;
const FILE = /^(.+)_([A-Za-z0-9-]{1,64})\.json$/;

export interface RunHistoryOptions {
  maxRuns?: number;
  maxAgeMs?: number;
  logLines?: number;
}

const byStartDesc = (a: RunSnapshot, b: RunSnapshot): number =>
  a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0;

export class RunHistory {
  readonly dir: string;
  readonly maxRuns: number;
  readonly maxAgeMs: number;
  readonly logLines: number;
  /** Snapshots without log, by file name, with the mtime they were read at. */
  #index = new Map<string, { mtimeMs: number; run: RunSnapshot }>();
  #writing: Promise<unknown> = Promise.resolve();

  constructor(dir: string, options: RunHistoryOptions = {}) {
    this.dir = dir;
    this.maxRuns = options.maxRuns ?? HISTORY_MAX_RUNS;
    this.maxAgeMs = options.maxAgeMs ?? HISTORY_MAX_AGE_MS;
    this.logLines = options.logLines ?? HISTORY_LOG_LINES;
  }

  static fileName(run: Pick<RunSnapshot, 'id' | 'startedAt'>): string {
    // (no `:` in a file name)
    return `${run.startedAt.replace(/[^0-9A-Za-z.-]/g, '-')}_${run.id}.json`;
  }

  /** Writes the final snapshot of a run (with its log, capped), then drops what is too old or too many. */
  record(run: RunSnapshot): Promise<void> {
    const task = this.#writing.then(async () => {
      if (!RUN_ID.test(run.id)) return;
      await mkdir(this.dir, { recursive: true, mode: 0o700 });
      await chmod(this.dir, 0o700).catch(() => undefined);
      const stored: RunSnapshot = { ...run, log: this.logLines > 0 ? (run.log ?? []).slice(-this.logLines) : [] };
      const file = path.join(this.dir, RunHistory.fileName(run));
      await writeFile(file, JSON.stringify(stored), { mode: 0o600 });
      await chmod(file, 0o600).catch(() => undefined);
      await this.prune();
    });
    this.#writing = task.catch(() => undefined);
    return task;
  }

  async #names(): Promise<string[]> {
    try {
      return (await readdir(this.dir)).filter(name => FILE.test(name));
    } catch {
      return [];
    }
  }

  /** Drops the runs older than maxAgeMs and the ones past the newest maxRuns. */
  async prune(): Promise<void> {
    const runs = await this.list();
    const now = Date.now();
    const drop = runs.filter(
      (run, index) => index >= this.maxRuns || now - (Date.parse(run.endedAt ?? run.startedAt) || 0) > this.maxAgeMs
    );
    for (const run of drop) {
      const name = RunHistory.fileName(run);
      await rm(path.join(this.dir, name), { force: true });
      this.#index.delete(name);
    }
  }

  /** Every stored run, without its log, newest first. */
  async list(): Promise<RunSnapshot[]> {
    const names = new Set(await this.#names());
    for (const name of this.#index.keys()) if (!names.has(name)) this.#index.delete(name);
    for (const name of names) {
      const file = path.join(this.dir, name);
      let mtimeMs: number;
      try {
        mtimeMs = (await stat(file)).mtimeMs;
      } catch {
        this.#index.delete(name);
        continue;
      }
      if (this.#index.get(name)?.mtimeMs === mtimeMs) continue;
      const run = await this.#read(file);
      if (!run) {
        this.#index.delete(name);
        continue;
      }
      delete run.log;
      this.#index.set(name, { mtimeMs, run });
    }
    return [...this.#index.values()].map(item => structuredClone(item.run)).sort(byStartDesc);
  }

  async #read(file: string): Promise<RunSnapshot | undefined> {
    try {
      const run = JSON.parse(await readFile(file, 'utf8')) as RunSnapshot;
      if (!run || typeof run !== 'object' || typeof run.id !== 'string' || typeof run.startedAt !== 'string')
        return undefined;
      return run;
    } catch {
      return undefined;
    }
  }

  /** One stored run with its log. */
  async get(id: string): Promise<RunSnapshot | undefined> {
    if (!RUN_ID.test(id)) return undefined;
    const name = (await this.#names()).find(item => item.endsWith(`_${id}.json`));
    return name ? this.#read(path.join(this.dir, name)) : undefined;
  }

  async has(id: string): Promise<boolean> {
    if (!RUN_ID.test(id)) return false;
    return (await this.#names()).some(item => item.endsWith(`_${id}.json`));
  }
}
