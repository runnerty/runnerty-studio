import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http, { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineWatch } from '../../src/shared/api.ts';
import type { ProjectContext } from '../../src/server/context.ts';
import { listProcesses, stillRunning, treeOf, type ProcessEntry } from '../../src/server/runs/process-tree.ts';
import { copyFixture } from '../runs/helpers.ts';
import { listenEvents, sleep, startStudio, type Studio } from './helpers.ts';

/**
 * POST /api/engine/connect: a read-only watch of an engine that runs on its own, here real engines of a copy of
 * test/fixtures/run-project with their API on a unix socket, on a 127.0.0.1 port and over https. The credentials
 * are made by the test and written only into the copy's configs.
 */

let project: ProjectContext;
let remove: () => void;
let studio: Studio;
let socketDir: string;
const user = `watcher-${randomBytes(3).toString('hex')}`;
const password = randomBytes(18).toString('base64url');
const engines: ChildProcess[] = [];
const seen = new Map<number, ProcessEntry>();

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

/** `scrypt:<salt>:<key>`, the format of the engine (lib/password.ts). */
function hashed(secret: string): string {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString('base64')}:${scryptSync(secret, salt, 64).toString('base64')}`;
}

/** Writes `config-<name>.json` with this API, and starts the engine with it (no chain is forced). */
function startEngine(name: string, api: Record<string, unknown>): ChildProcess {
  const config = JSON.parse(readFileSync(project.configPath, 'utf8'));
  config.general.api = { secret: randomBytes(32).toString('hex'), log_display_level: 'silent', ...api };
  // The server of the fixture listens on a socket of the test: no fixed port.
  config.general.servers = [
    { id: 'hooks', unix_socket: path.join(socketDir, `${name}-hooks.sock`), endpoint: '/hooks' }
  ];
  const file = path.join(project.root, `config-${name}.json`);
  writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
  const log = openSync(path.join(project.root, `engine-${name}.log`), 'w');
  const child = spawn(process.execPath, [project.runnertyBin, 'run', '-c', file], {
    cwd: project.root,
    env: { ...process.env, NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
    stdio: ['ignore', log, log]
  });
  engines.push(child);
  return child;
}

async function remember(child: ChildProcess): Promise<void> {
  for (const entry of treeOf(await listProcesses(), child.pid as number)) seen.set(entry.pid, entry);
}

async function stopEngine(child: ChildProcess): Promise<void> {
  const tree = treeOf(await listProcesses(), child.pid as number);
  for (const entry of tree) seen.set(entry.pid, entry);
  for (const entry of tree) {
    try {
      process.kill(entry.pid, 'SIGKILL');
    } catch {
      // gone
    }
  }
}

/** Asks the engine itself (not through the Studio) to run a chain. */
async function forceStart(base: { socketPath?: string; url?: string }, chain: string): Promise<void> {
  const call = (method: string, route: string, body?: unknown, token?: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const payload = body === undefined ? '' : JSON.stringify(body);
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (token) headers.authorization = `Bearer ${token}`;
      const options = base.socketPath
        ? { socketPath: base.socketPath, path: route, method, headers }
        : { host: '127.0.0.1', port: Number(new URL(base.url as string).port), path: route, method, headers };
      const req = http.request(options, res => {
        let text = '';
        res.setEncoding('utf8').on('data', chunk => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
      });
      req.on('error', reject);
      req.end(payload);
    });
  const login = JSON.parse((await call('POST', '/auth', { user, password })).body);
  const answer = await call('POST', `/chain/forceStart/${chain}`, {}, login.token);
  expect(answer.status).toBe(200);
}

async function waitForWatch(check: (watch: EngineWatch) => boolean, timeoutMs = 15_000): Promise<EngineWatch> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const watch = (await studio.api('GET', '/api/engine')).json as EngineWatch;
    if (check(watch)) return watch;
    if (Date.now() > until) throw new Error(`Timed out: ${JSON.stringify(watch)}`);
    await sleep(200);
  }
}

async function waitForApi(target: { socketPath?: string; url?: string }): Promise<void> {
  const until = Date.now() + 20_000;
  for (;;) {
    const watch = (await studio.api('POST', '/api/engine/connect', { ...target, user, password })).json as EngineWatch;
    if (watch.connected) return;
    if (Date.now() > until) throw new Error(`The engine did not answer: ${JSON.stringify(watch)}`);
    await sleep(300);
  }
}

beforeAll(async () => {
  ({ project, remove } = copyFixture());
  // A short folder: a unix socket path has at most 104 bytes on macOS.
  socketDir = mkdtempSync(path.join(os.tmpdir().length < 60 ? os.tmpdir() : '/tmp', 'rsw-'));
  studio = await startStudio(project, { engineWatch: { pollMs: 300 } });
});

afterAll(async () => {
  await studio?.close();
  for (const child of engines) if (child.pid) await remember(child).catch(() => undefined);
  for (const child of engines) child.kill('SIGKILL');
  for (const entry of await stillRunning(seen.values())) {
    try {
      process.kill(entry.pid, 'SIGKILL');
    } catch {
      // gone
    }
  }
  await sleep(300);
  const left = await stillRunning(seen.values());
  remove();
  rmSync(socketDir, { recursive: true, force: true });
  expect(left).toEqual([]);
});

describe('only local targets', () => {
  it('refuses anything else with 400, and makes no request', async () => {
    let requests = 0;
    const trap = createHttpServer((_req, res) => {
      requests++;
      res.end('{}');
    });
    await new Promise<void>(resolve => trap.listen(0, '127.0.0.1', () => resolve()));
    const port = (trap.address() as { port: number }).port;
    try {
      for (const url of [
        'http://example.com',
        'http://10.0.0.1:3456',
        'http://127.0.0.1.example.com',
        `http://127.0.0.1:${port}@example.com`,
        `http://user:secret@127.0.0.1:${port}`,
        `http://127.0.0.1.:${port}`,
        `http://0x7f.0.0.1:${port}`,
        `http://2130706433:${port}`,
        `http://[::ffff:127.0.0.1]:${port}`,
        `ftp://127.0.0.1:${port}`,
        `http://127.0.0.1:${port}/?x=1`,
        `http://127.0.0.1:${port}/a/../b`,
        'file:///etc/passwd',
        '127.0.0.1:3456'
      ]) {
        const res = await studio.api('POST', '/api/engine/connect', { url, user, password });
        expect(res.status, url).toBe(400);
      }
      const socket = path.join(socketDir, 'not-a-socket');
      writeFileSync(socket, '');
      for (const body of [
        { socketPath: 'relative.sock' },
        { socketPath: path.join(socketDir, 'missing.sock') },
        { socketPath: socket },
        { url: `http://127.0.0.1:${port}`, socketPath: socket },
        {}
      ]) {
        expect((await studio.api('POST', '/api/engine/connect', { ...body, user, password })).status).toBe(400);
      }
      expect((await studio.api('POST', '/api/engine/connect', { url: `http://127.0.0.1:${port}`, user })).status).toBe(
        400
      );
      expect(requests).toBe(0);
      // A local one is asked.
      const local = (
        await studio.api('POST', '/api/engine/connect', { url: `http://127.0.0.1:${port}/base/`, user, password })
      ).json as EngineWatch;
      expect(local.connected).toBe(false);
      expect(local.target).toBe(`http://127.0.0.1:${port}/base`);
      expect(local.error).toMatch(/refused the login/);
      expect(requests).toBe(1);
    } finally {
      trap.close();
    }
  });
});

describe('a real engine', () => {
  it('on a unix socket: wrong password, then the states change while a chain runs; nothing secret leaves', async () => {
    const socketPath = path.join(socketDir, 'api.sock');
    const engine = startEngine('socket', { unix_socket: socketPath, users: [{ user, password: hashed(password) }] });
    const events = await listenEvents(studio);
    const answers: string[] = [];

    // (the API may not listen yet: until it answers)
    await waitForApi({ socketPath });
    await remember(engine);
    const wrong = await studio.api('POST', '/api/engine/connect', { socketPath, user, password: `${password}x` });
    answers.push(wrong.text);
    expect(wrong.status).toBe(200);
    expect(wrong.json).toMatchObject({ connected: false, target: `unix:${socketPath}` });
    expect(wrong.json.error).toMatch(/refused the login/);

    const right = await studio.api('POST', '/api/engine/connect', { socketPath, user, password });
    answers.push(right.text);
    const watch = right.json as EngineWatch;
    expect(watch.connected).toBe(true);
    expect(watch.readAt).toBeTruthy();
    expect(watch.chains.map(chain => chain.id)).toEqual(expect.arrayContaining(['QUICK', 'SLOW', 'FEATURES']));
    const slow = watch.chains.find(chain => chain.id === 'SLOW')!;
    expect(slow.status).toBe('stop');
    expect(slow.name).toBe('A process that sleeps for a minute');
    expect(slow.processes.map(process => process.id).sort()).toEqual(['AFTER', 'NAP']);

    await forceStart({ socketPath }, 'SLOW');
    const running = await waitForWatch(
      current =>
        current.chains.find(chain => chain.id === 'SLOW')?.processes.find(process => process.id === 'NAP')?.status ===
        'running'
    );
    const nap = running.chains.find(chain => chain.id === 'SLOW')!;
    expect(nap.status).toBe('running');
    expect(nap.started_at).toBeTruthy();
    await remember(engine);
    expect(events.events.some(event => event.type === 'engine' && event.watch.connected === true)).toBe(true);
    expect(
      events.events.some(
        event =>
          event.type === 'engine' &&
          event.watch.chains.some((chain: any) => chain.id === 'SLOW' && chain.status === 'running')
      )
    ).toBe(true);

    const forget = await studio.api('DELETE', '/api/engine/connect');
    expect(forget.status).toBe(204);
    const after = (await studio.api('GET', '/api/engine')).json as EngineWatch;
    expect(after).toEqual({ connected: false, chains: [] });
    answers.push(JSON.stringify(after));
    events.close();

    // The password never comes back, nor a token.
    const everything = answers.join('\n') + events.raw();
    expect(everything).not.toContain(password);
    expect(everything).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
    expect(everything).not.toMatch(/"token"/);
    await stopEngine(engine);
  });

  it('on a 127.0.0.1 port, with the fields its config allows; an expired token disconnects', async () => {
    const port = await freePort();
    const engine = startEngine('port', {
      port,
      host: '127.0.0.1',
      users: [{ user, password }],
      token_expiration_time: '3s',
      chainsFieldsResponse: ['id', 'status', 'processes.id', 'processes.status']
    });
    const url = `http://127.0.0.1:${port}`;
    await waitForApi({ url });
    await remember(engine);
    const watch = (await studio.api('GET', '/api/engine')).json as EngineWatch;
    expect(watch.connected).toBe(true);
    expect(watch.target).toBe(url);
    const slow = watch.chains.find(chain => chain.id === 'SLOW')!;
    // What the engine does not give (no name, no dates) is not invented.
    expect(Object.keys(slow).sort()).toEqual(['id', 'processes', 'status']);
    expect(slow.status).toBe('stop');
    expect(slow.processes).toHaveLength(2);
    expect(slow.processes).toEqual(
      expect.arrayContaining([
        { id: 'NAP', status: 'stop' },
        { id: 'AFTER', status: 'stop' }
      ])
    );
    const lost = await waitForWatch(current => !current.connected, 10_000);
    expect(lost.error).toMatch(/connect again/);
    expect(lost.target).toBe(url);
    await stopEngine(engine);
  });

  it('over https with a self-signed certificate on localhost', async () => {
    const dir = mkdtempSync(path.join(socketDir, 'tls-'));
    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          path.join(dir, 'key.pem'),
          '-out',
          path.join(dir, 'cert.pem'),
          '-days',
          '1',
          '-subj',
          '/CN=localhost'
        ],
        { stdio: 'ignore' }
      );
    } catch {
      // (no openssl on this machine)
      return;
    }
    const port = await freePort();
    const engine = startEngine('tls', {
      port,
      host: '127.0.0.1',
      ssl: true,
      key: path.join(dir, 'key.pem'),
      cert: path.join(dir, 'cert.pem'),
      users: [{ user, password: hashed(password) }]
    });
    await waitForApi({ url: `https://127.0.0.1:${port}` });
    await remember(engine);
    const watch = (await studio.api('GET', '/api/engine')).json as EngineWatch;
    expect(watch.connected).toBe(true);
    expect(watch.target).toBe(`https://127.0.0.1:${port}`);
    expect(watch.chains.some(chain => chain.id === 'SLOW')).toBe(true);
    await studio.api('DELETE', '/api/engine/connect');
    await stopEngine(engine);
  });
});
