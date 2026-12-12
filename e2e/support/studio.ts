// A Studio server on a fresh copy of the demo fixture, and the project's own runnerty CLI in that copy.
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { isBadPort } from '../../src/shared/bad-ports.ts';

export const REPO = path.resolve(import.meta.dirname, '..', '..');
export const FIXTURE = path.join(REPO, 'test', 'fixtures', 'demo');
const CLI = path.join(REPO, 'dist', 'cli.js');
const RUNNERTY = path.join(REPO, 'node_modules', '.bin', 'runnerty');

export interface Studio {
  /** Folder of the project copy (`<repo>/.tmp/e2e-<random>/demo`). */
  dir: string;
  port: number;
  token: string;
  /** `http://127.0.0.1:<port>`. */
  base: string;
  pid: number;
  /** What the server printed (stdout and stderr). */
  output(): string;
  stop(options?: { keepDir?: boolean }): Promise<void>;
}

/** A copy of the demo fixture (without its `.runnerty` state) with `.env` made from `.env.example`. */
export function createProjectCopy(): string {
  const dir = path.join(REPO, '.tmp', `e2e-${randomBytes(5).toString('hex')}`, 'demo');
  mkdirSync(dir, { recursive: true });
  cpSync(FIXTURE, dir, {
    recursive: true,
    filter: source => !path.relative(FIXTURE, source).split(path.sep).includes('.runnerty')
  });
  copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'));
  // The fixture's scripts (js/*.js) are CommonJS, but a copy under the repo would find the repo's package.json
  // ("type": "module") walking up, and Node would load them as ES modules (SCORE fails with "module is not
  // defined in ES module scope"). A project of its own has its own package.json: give the copy one.
  writeFileSync(path.join(dir, 'package.json'), '{ "private": true, "type": "commonjs" }\n');
  return dir;
}

function portIsFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

/** A range `FIRST-LAST` of an environment variable, or undefined. */
export function portRange(variable: string): [number, number] | undefined {
  const match = /^(\d+)-(\d+)$/.exec(process.env[variable] ?? '');
  return match ? [Number(match[1]), Number(match[2])] : undefined;
}

/**
 * A free port in 4600–5599 (the ones below are for other Studios of the machine; never a port browsers block), or in the range of
 * `STUDIO_E2E_PORTS` / `E2E_PORT_RANGE` (`4710-4719`) when suites run side by side and each keeps to its own.
 */
export async function freePort(): Promise<number> {
  // STUDIO_E2E_PORTS or E2E_PORT_RANGE (`low-high`) or E2E_PORT_BASE (`base`, a range of 1000) keep a suite to its own ports when
  // several run at the same time on one machine.
  const base = Number(process.env.E2E_PORT_BASE) || 0;
  const [low, high] =
    portRange('STUDIO_E2E_PORTS') ?? portRange('E2E_PORT_RANGE') ?? (base ? [base, base + 999] : [4600, 5599]);
  for (let i = 0; i < 200; i++) {
    const port = low + Math.floor(Math.random() * (high - low + 1));
    // (never one that the browser refuses to open: 5060 and 5061 are in the default range)
    if (isBadPort(port)) continue;
    if (await portIsFree(port)) return port;
  }
  throw new Error(`No free port in ${low}-${high}`);
}

export function portIsOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ port, host });
    socket.setTimeout(1500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

function exited(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), ms);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/** The environment of the processes started here, without the colors the test runner asks for. */
function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  return env;
}

/**
 * Starts `node dist/cli.js <copy> --port=N --no-open [args]` with a random token and waits until it answers.
 * `stop()` removes the copy (the folder above it); `stop({ keepDir: true })` leaves it for another Studio.
 */
export async function startStudio(dir = createProjectCopy(), args: string[] = []): Promise<Studio> {
  const token = randomBytes(16).toString('hex');
  const port = await freePort();
  let output = '';
  const env: NodeJS.ProcessEnv = { ...childEnv(), STUDIO_TOKEN: token };
  // Offline, a cache folder of its own: the list of modules is then the one shipped with the Studio.
  if (args.includes('--offline')) env.XDG_CACHE_HOME = path.join(path.dirname(dir), 'cache');
  const child = spawn(process.execPath, [CLI, dir, `--port=${port}`, '--no-open', ...args], {
    cwd: REPO,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout?.on('data', chunk => (output += String(chunk)));
  child.stderr?.on('data', chunk => (output += String(chunk)));
  if (!child.pid) throw new Error('The Studio server did not start');
  const pid = child.pid;

  const stop = async (options: { keepDir?: boolean } = {}): Promise<void> => {
    if (child.exitCode === null && child.signalCode === null) {
      process.kill(pid, 'SIGTERM');
      if (!(await exited(child, 30_000))) {
        process.kill(pid, 'SIGKILL');
        await exited(child, 5000);
      }
    }
    if (!options.keepDir) rmSync(path.dirname(dir), { recursive: true, force: true });
  };

  // The CLI takes the next free port if the one asked is busy: read the one it prints.
  const deadline = Date.now() + 30_000;
  let base = '';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    const printed = /Server\s+http:\/\/127\.0\.0\.1:(\d+)/.exec(output);
    if (printed) {
      base = `http://127.0.0.1:${printed[1]}`;
      try {
        const res = await fetch(`${base}/`);
        if (res.ok) break;
      } catch {
        // Not listening yet.
      }
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!base || child.exitCode !== null) {
    await stop();
    throw new Error(`The Studio server did not answer:\n${output}`);
  }
  return { dir, port: Number(new URL(base).port), token, base, pid, output: () => output, stop };
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** The project's own `runnerty` (the repo's devDependency) run in the copy. */
export function runnerty(dir: string, args: string[], timeout = 120_000): Promise<CliResult> {
  return new Promise(resolve => {
    execFile(
      RUNNERTY,
      args,
      { cwd: dir, timeout, maxBuffer: 64 * 1024 * 1024, env: childEnv() },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

export async function runnertyJson<T>(dir: string, args: string[]): Promise<T> {
  const result = await runnerty(dir, [...args, '--json']);
  try {
    return JSON.parse(result.stdout) as T;
  } catch {
    throw new Error(
      `runnerty ${args.join(' ')} --json did not print JSON (exit ${result.code}):\n${result.stdout}\n${result.stderr}`
    );
  }
}

export interface Diagnostic {
  level: string;
  code: string;
  message: string;
  chain?: string;
  process?: string;
  path?: string;
}

export function validate(dir: string): Promise<{ diagnostics: Diagnostic[]; chains: number; processes: number }> {
  return runnertyJson(dir, ['validate']);
}

export function runTests(
  dir: string
): Promise<{ tests: { name: string; file: string }[]; passed: number; failed: number; skipped: number }> {
  return runnertyJson(dir, ['test']);
}

export interface InspectChain {
  id: string;
  processes: { id: string; depends_on: string }[];
}

export function inspect(dir: string): Promise<{ diagnostics: Diagnostic[]; chains: InspectChain[] }> {
  return runnertyJson(dir, ['inspect']);
}

export function readProjectFile(dir: string, file: string): string {
  return readFileSync(path.join(dir, file), 'utf8');
}

export function writeProjectFile(dir: string, file: string, text: string): void {
  writeFileSync(path.join(dir, file), text);
}

export function fixtureFile(file: string): string {
  return readFileSync(path.join(FIXTURE, file), 'utf8');
}

/** Entries of a folder of the copy (none when it does not exist). */
export function listDir(dir: string, folder: string): string[] {
  const full = path.join(dir, folder);
  return existsSync(full) ? readdirSync(full) : [];
}

/** `git diff --no-index` of two files (exit 1 just means they differ). */
export function gitDiffNoIndex(a: string, b: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['diff', '--no-index', '--no-color', '-U0', a, b], { cwd: REPO }, (error, stdout, stderr) => {
      if (error && error.code !== 1) reject(new Error(`git diff failed: ${stderr}`));
      else resolve(String(stdout));
    });
  });
}

/** Processes (pid and command) whose command line mentions `text`. */
export function processesMentioning(text: string): Promise<{ pid: number; command: string }[]> {
  return new Promise(resolve => {
    execFile('ps', ['-axo', 'pid=,command='], { maxBuffer: 16 * 1024 * 1024 }, (_error, stdout) => {
      const list = String(stdout)
        .split('\n')
        .map(line => /^\s*(\d+)\s+(.*)$/.exec(line))
        .filter((m): m is RegExpExecArray => Boolean(m))
        .map(m => ({ pid: Number(m[1]), command: m[2] }))
        .filter(p => p.pid !== process.pid && p.command.includes(text) && !p.command.startsWith('ps '));
      resolve(list);
    });
  });
}
