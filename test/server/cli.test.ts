import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { locateProject, runSupport, StartError } from '../../src/server/project.ts';
import { moduleKind, moduleType } from '../../src/server/modules.ts';
import { copyDemo, rawRequest, REPO } from './helpers.ts';

const CLI = path.join(REPO, 'src', 'cli.ts');
let outside: string;

beforeAll(() => {
  outside = mkdtempSync(path.join(tmpdir(), 'studio-cli-'));
});

afterAll(() => {
  rmSync(outside, { recursive: true, force: true });
});

function cli(
  args: string[],
  cwd = REPO,
  node = process.execPath
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(node, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    // No PATH: a project without runnerty must not find the global runnerty of the machine (it would start).
    // The global prefix of this Node is still searched; the timeout turns a start there into a failure, not a hang.
    env: { ...process.env, NO_COLOR: '1', PATH: '' },
    timeout: 30_000
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('runnerty-studio CLI', () => {
  it('-h and -v', () => {
    const help = cli(['-h']);
    expect(help.status).toBe(0);
    for (const option of ['--config', '--port', '--no-open', '--env-file', '--offline', '--catalog'])
      expect(help.stdout).toContain(option);
    const http = cli(['--catalog', 'http://example.com/modules.json']);
    expect(http.status).toBe(2);
    expect(http.stderr).toContain('only an https URL or a local file');
    // A port that browsers refuse to open: the Studio would start where no browser can reach it.
    const blocked = cli(['--port=5060']);
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain('browsers refuse to open');
    const version = cli(['-v']);
    expect(version.status).toBe(0);
    expect(version.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('--env-file is read from the current folder, as Node checks it, not from the project', () => {
    const demo = copyDemo();
    try {
      const file = path.join(outside, 'studio.env');
      writeFileSync(file, 'A=1\n');
      // A path relative to the folder the Studio starts in: the Studio and Node agree.
      expect(locateProject({ dir: demo.dir, envFile: path.relative(process.cwd(), file) }).project.envFile).toBe(
        realpathSync(file)
      );
      // The name of a file of the project, from a folder where it is not: refused (Node refuses it too).
      writeFileSync(path.join(demo.dir, 'only-here.env'), 'A=1\n');
      expect(() => locateProject({ dir: demo.dir, envFile: 'only-here.env' })).toThrow(StartError);
    } finally {
      demo.remove();
    }
  });

  it('a folder without config says how to give one', () => {
    const result = cli([outside, '--no-open']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('No Runnerty config');
  });

  it('a project without runnerty, and none global, says npm i runnerty@next', () => {
    const dir = path.join(outside, 'no-runnerty');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'config.json'), '{}');
    // This Node under a prefix of its own, with nothing installed: the Studio also searches the global prefix of
    // the Node that runs it, and the machine's may have a Runnerty 4 (with which the Studio would start).
    const node = path.join(outside, 'bare-prefix', 'bin', 'node');
    mkdirSync(path.dirname(node), { recursive: true });
    try {
      linkSync(process.execPath, node);
    } catch {
      copyFileSync(process.execPath, node); // another volume
      chmodSync(node, 0o755);
    }
    const result = cli([dir, '--no-open'], REPO, node);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/not installed in this project .*nor globally/);
    expect(result.stderr).toContain('npm i runnerty@next');
  });

  it('refuses runnerty 3.x with an explanation', () => {
    const dir = path.join(outside, 'old-runnerty');
    mkdirSync(path.join(dir, 'node_modules', 'runnerty', 'dist'), { recursive: true });
    writeFileSync(path.join(dir, 'config.json'), '{}');
    writeFileSync(
      path.join(dir, 'node_modules', 'runnerty', 'package.json'),
      JSON.stringify({ name: 'runnerty', version: '3.4.0', bin: 'dist/index.js' })
    );
    writeFileSync(path.join(dir, 'node_modules', 'runnerty', 'dist', 'index.js'), '');
    expect(() => locateProject({ dir })).toThrow(StartError);
    const result = cli([dir, '--no-open']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('3.4.0');
    expect(result.stderr).toContain('npm i runnerty@next');
  });

  it('starts on 127.0.0.1 with a fixed token, prints the URL and stops on SIGTERM', async () => {
    const demo = copyDemo();
    const child = spawn(process.execPath, [CLI, demo.dir, '--no-open', '--port=4471'], {
      cwd: REPO,
      env: { ...process.env, STUDIO_TOKEN: 'cli-test-token', NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    try {
      let out = '';
      child.stdout.setEncoding('utf8').on('data', chunk => (out += chunk));
      child.stderr.setEncoding('utf8').on('data', chunk => (out += chunk));
      const url = await new Promise<URL>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no URL: ${out}`)), 20_000);
        child.stdout.on('data', () => {
          const match = /Open (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/.exec(out);
          if (match) {
            clearTimeout(timer);
            resolve(new URL(match[1]));
          }
        });
      });
      expect(url.searchParams.get('token')).toBe('cli-test-token');
      const port = Number(url.port);
      const session = await rawRequest(port, 'POST', '/api/session', {
        headers: { 'content-type': 'application/json', 'x-runnerty-studio': '1' },
        body: JSON.stringify({ token: 'cli-test-token' })
      });
      expect(session.status).toBe(204);
      const exit = new Promise<number | null>(resolve => child.on('exit', code => resolve(code)));
      child.kill('SIGTERM');
      expect(await exit).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
      demo.remove();
    }
  });
});

describe('project info helpers', () => {
  it('a forced run is not supported with the PostgreSQL scheduler store', () => {
    expect(runSupport('{"general": {}}')).toEqual({ supported: true });
    const postgres = runSupport('{"general": {"scheduler": {"store": {"type": "postgres"}}}}');
    expect(postgres.supported).toBe(false);
    expect(postgres.reason).toMatch(/postgres/i);
    expect(runSupport('{"config": {"general": {"scheduler": {"store": {"type": "postgres"}}}}}').supported).toBe(false);
  });

  it('module kind and type', () => {
    expect(moduleKind('@runnerty-executor-shell', '@runnerty/executor-shell', [])).toBe('executor');
    expect(moduleKind(undefined, '@acme/notifier-mail', [])).toBe('notifier');
    expect(moduleKind(undefined, 'something', ['runnerty', 'trigger'])).toBe('trigger');
    expect(moduleKind(undefined, 'something', [])).toBe('unknown');
    expect(moduleType('@runnerty-executor-shell', '@runnerty/executor-shell')).toBe('@runnerty-executor-shell');
    expect(moduleType(undefined, '@acme/executor-x')).toBe('@acme-executor-x');
  });
});
