// Copies of the other fixtures (run-project, scheduler-project), and the engine of a copy (`runnerty run`) started
// and stopped by pid: its whole process tree, checked with `ps`.
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { REPO } from './studio.ts';

export type FixtureName = 'demo' | 'run-project' | 'scheduler-project';

const RUNNERTY = path.join(REPO, 'node_modules', '.bin', 'runnerty');

/** A copy of `test/fixtures/<name>` without its `.runnerty` state, at `<repo>/.tmp/e2e-<random>/<name>`. */
export function copyFixture(name: Exclude<FixtureName, 'demo'>): string {
  const fixture = path.join(REPO, 'test', 'fixtures', name);
  const dir = path.join(REPO, '.tmp', `e2e-${randomBytes(5).toString('hex')}`, name);
  mkdirSync(dir, { recursive: true });
  cpSync(fixture, dir, {
    recursive: true,
    filter: source => !path.relative(fixture, source).split(path.sep).includes('.runnerty')
  });
  return dir;
}

interface PsEntry {
  pid: number;
  ppid: number;
  command: string;
}

function ps(): Promise<PsEntry[]> {
  return new Promise(resolve => {
    execFile('ps', ['-axo', 'pid=,ppid=,command='], { maxBuffer: 16 * 1024 * 1024 }, (_error, stdout) => {
      resolve(
        String(stdout)
          .split('\n')
          .map(line => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
          .filter((m): m is RegExpExecArray => Boolean(m))
          .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }))
      );
    });
  });
}

/** Processes seen, by pid, with their command (the engine renames itself to `runnerty` once started). */
type Seen = Map<number, string>;

/** The processes given (those alive) and every descendant of them that is alive now. */
async function treeOf(roots: Seen): Promise<Seen> {
  const list = await ps();
  const tree: Seen = new Map();
  for (const p of list) if (roots.has(p.pid)) tree.set(p.pid, p.command);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of list)
      if (tree.has(p.ppid) && !tree.has(p.pid)) {
        tree.set(p.pid, p.command);
        grew = true;
      }
  }
  return tree;
}

/** The processes of the list that are still alive. */
async function stillAlive(seen: Seen): Promise<number[]> {
  const list = await ps();
  return list.filter(p => seen.has(p.pid)).map(p => p.pid);
}

function kill(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone.
  }
}

async function until(check: () => Promise<boolean>, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return check();
}

export interface Engine {
  pid: number;
  dir: string;
  /** What the engine printed (stdout and stderr). */
  output(): string;
  /** SIGTERM to the engine (a normal stop), then SIGKILL to whatever of its tree is left after `ms`. */
  stop(ms?: number): Promise<void>;
  /** SIGKILL to the whole process tree at once (the engine dies mid-run). */
  kill(): Promise<void>;
}

/**
 * `runnerty run -c <copy>/config.json` with cwd = the copy (the repo's runnerty: the copy is under the repo, its
 * modules resolve there). In a process group of its own.
 */
export function startEngine(dir: string, args: string[] = []): Engine {
  let output = '';
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1', NO_UPDATE_NOTIFIER: '1' };
  delete env.FORCE_COLOR;
  const child: ChildProcess = spawn(RUNNERTY, ['run', '-c', path.join(dir, 'config.json'), ...args], {
    cwd: dir,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout?.on('data', chunk => (output += String(chunk)));
  child.stderr?.on('data', chunk => (output += String(chunk)));
  if (!child.pid) throw new Error('The engine did not start');
  const pid = child.pid;
  /** Every process seen in the tree, so that orphans (re-parented when the engine dies) are still killed. */
  const seen: Seen = new Map();
  const remember = async (): Promise<void> => {
    if (seen.size === 0) seen.set(pid, 'runnerty run');
    for (const [p, command] of await treeOf(seen)) seen.set(p, command);
  };
  const finish = async (): Promise<void> => {
    // Twice: what a dying process started meanwhile is killed in the second round.
    for (let round = 0; round < 2; round++) {
      await remember();
      for (const p of await stillAlive(seen)) kill(p, 'SIGKILL');
      await until(async () => (await stillAlive(seen)).length === 0, 10_000);
    }
    const left = await stillAlive(seen);
    if (left.length)
      throw new Error(`Processes of the engine still alive: ${left.map(p => `${p} ${seen.get(p)}`).join(', ')}`);
  };
  return {
    pid,
    dir,
    output: () => output,
    stop: async (ms = 30_000) => {
      await remember();
      kill(pid, 'SIGTERM');
      await until(async () => {
        await remember();
        return child.exitCode !== null || child.signalCode !== null;
      }, ms);
      await finish();
    },
    kill: finish
  };
}

/** Waits for `ms` while the engine runs (the only fixed wait of the suite: an engine needs time to fire). */
export function engineTime(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
