import { spawn, type ChildProcess } from 'node:child_process';
import type { ProjectContext } from './context.ts';

/**
 * The only way the Studio runs the project's runnerty.
 *
 * - No shell: `spawn(process.execPath, [bin, ...args])`.
 * - Callers give the subcommand first, options as `--name=value` and `--` before positionals,
 *   so a value that starts with `--` can never be read as a flag. Use `opt()` and `positional()`.
 * - cwd is the project root (runnerty reads `.env` and relative paths from there).
 */

export interface CliResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export interface CliOptions {
  /** Kill it after this many ms (default 60 s). */
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
}

/** `--name=value`: the value can never be taken as another option. */
export function opt(name: string, value: string | number): string {
  if (!/^--[a-z][a-z_-]*$/i.test(name)) throw new Error(`Invalid option name: ${name}`);
  return `${name}=${value}`;
}

/** Positional arguments, after `--`. */
export function positional(...values: string[]): string[] {
  return ['--', ...values];
}

/** Environment of every runnerty call: no update check against npm, no colors. */
export function cliEnv(extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return { ...process.env, NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', FORCE_COLOR: '0', ...extra };
}

/** The `-c`, `-p` and `--env-file` options that point runnerty at the project (or at shadow files). */
export function projectArgs(
  project: ProjectContext,
  overrides: { configPath?: string; planPath?: string | null } = {}
): string[] {
  const args = [opt('--config', overrides.configPath ?? project.configPath)];
  const plan = overrides.planPath === undefined ? project.planPath : overrides.planPath;
  if (plan) args.push(opt('--plan', plan));
  if (project.envFile) args.push(opt('--env-file', project.envFile));
  return args;
}

/** Starts runnerty and returns the child: for long runs that the caller follows and stops itself. */
export function spawnRunnerty(project: ProjectContext, args: string[], options: CliOptions = {}): ChildProcess {
  return spawn(process.execPath, [project.runnertyBin, ...args], {
    cwd: project.root,
    env: cliEnv(options.env),
    stdio: ['ignore', 'pipe', 'pipe'],
    signal: options.signal
  });
}

/** Runs runnerty to its end and collects what it printed. It never rejects for a non-zero exit code. */
export function runRunnerty(project: ProjectContext, args: string[], options: CliOptions = {}): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawnRunnerty(project, args, options);
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', chunk => (stdout += chunk));
    child.stderr?.setEncoding('utf8').on('data', chunk => (stderr += chunk));
    const timer = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs ?? 60_000);
    child.on('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

/**
 * Runs a command that prints JSON (`--json`) and parses it. The commands print `{ "error": "..." }`
 * when they cannot run: that comes back as `{ error }` too, never as an exception.
 */
export async function runRunnertyJson<T>(
  project: ProjectContext,
  args: string[],
  options: CliOptions = {}
): Promise<{ data?: T; error?: string; code: number | null }> {
  // `--json` goes before the `--` separator: after it, it would be one more positional.
  const separator = args.indexOf('--');
  const optionArgs = (separator === -1 ? args : args.slice(0, separator)).filter(arg => arg !== '--json');
  const positionalArgs = separator === -1 ? [] : args.slice(separator);
  const result = await runRunnerty(project, [...optionArgs, '--json', ...positionalArgs], options);
  const text = result.stdout.trim();
  if (!text) {
    return {
      error: result.stderr.trim() || `runnerty exited with code ${result.code} and no output`,
      code: result.code
    };
  }
  try {
    const data = JSON.parse(text) as T & { error?: string };
    if (
      data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      typeof data.error === 'string' &&
      Object.keys(data).length === 1
    ) {
      return { error: data.error, code: result.code };
    }
    return { data, code: result.code };
  } catch {
    return { error: `runnerty did not print JSON: ${text.slice(0, 300)}`, code: result.code };
  }
}
