import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectContext } from '../../src/server/context.ts';
import { ConnectionTester, SHADOW_CHAIN, SHADOW_COMMAND, shadowPlan } from '../../src/server/runs/connection-test.ts';
import { copyDemo, REPO, sleep, startStudio } from './helpers.ts';

const FAKE = path.join(REPO, 'test', 'fixtures', 'fake-check-engine.mjs');
const SECRET = 'Zq7-secret-pw-81';

interface Spawned {
  child: ChildProcess;
  args: string[];
  plan: unknown;
  socketDirs: string[];
  grandchild?: number;
}

/** A spawn that starts the fake engine instead of runnerty, and keeps what it was given. */
function fakeSpawn(env: Record<string, string>, seen: Spawned[]) {
  return (_project: ProjectContext, args: string[]): ChildProcess => {
    const configPath = args.find(arg => arg.startsWith('--config='))!.slice('--config='.length);
    const planPath = args.find(arg => arg.startsWith('--plan='))!.slice('--plan='.length);
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    const general = (config.config ?? config).general;
    const sockets = [general.api.unix_socket, ...(general.servers ?? []).map((item: any) => item.unix_socket)];
    const child = spawn(process.execPath, [FAKE, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const item: Spawned = {
      child,
      args,
      plan: JSON.parse(readFileSync(planPath, 'utf8')),
      socketDirs: sockets.filter(Boolean).map((socket: string) => path.dirname(socket))
    };
    child.stdout!.setEncoding('utf8').on('data', (text: string) => {
      const match = /child (\d+)/.exec(text);
      if (match) item.grandchild = Number(match[1]);
    });
    seen.push(item);
    return child;
  };
}

function alive(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

let demo: ReturnType<typeof copyDemo>;

beforeEach(() => {
  demo = copyDemo();
});

afterEach(() => {
  demo.remove();
});

function expectNothingLeft(tester: ConnectionTester, spawned: Spawned[]): void {
  expect(existsSync(tester.runsDir) ? readdirSync(tester.runsDir) : []).toEqual([]);
  for (const item of spawned) {
    for (const dir of item.socketDirs) expect(existsSync(dir)).toBe(false);
    expect(alive(item.child.pid)).toBe(false);
    expect(alive(item.grandchild)).toBe(false);
  }
}

describe('ConnectionTester with a fake engine', () => {
  it('runs one process with the fixed command, answers ok with how long it took, and leaves nothing', async () => {
    const spawned: Spawned[] = [];
    const tester = new ConnectionTester(demo.project, {
      pollIntervalMs: 25,
      spawn: fakeSpawn({ FAKE_MODE: 'ok' }, spawned)
    });
    const result = await tester.test('mysql_shop');
    expect(result).toEqual({ ok: true, executor: 'mysql_shop', ms: 42 });
    expect(spawned).toHaveLength(1);
    expect(spawned[0].plan).toEqual(shadowPlan('mysql_shop'));
    expect(JSON.stringify(spawned[0].plan)).toContain(`"command":"${SHADOW_COMMAND}"`);
    expect(spawned[0].args[0]).toBe('run');
    expect(spawned[0].args).toContain(`--force_chain_exec=${SHADOW_CHAIN}`);
    expectNothingLeft(tester, spawned);
  });

  it('gives the error text of the module', async () => {
    const spawned: Spawned[] = [];
    const tester = new ConnectionTester(demo.project, {
      pollIntervalMs: 25,
      spawn: fakeSpawn({ FAKE_MODE: 'error', FAKE_ERROR: "executeMysql: Access denied for user 'demo'" }, spawned)
    });
    const result = await tester.test('mysql_shop');
    expect(result).toMatchObject({
      ok: false,
      reason: 'module',
      errorCode: 'connection-module',
      detail: "executeMysql: Access denied for user 'demo'"
    });
    expectNothingLeft(tester, spawned);
  });

  it('stops on the deadline and ends the engine and what it started', async () => {
    const spawned: Spawned[] = [];
    const tester = new ConnectionTester(demo.project, {
      timeoutMs: 2500,
      pollIntervalMs: 25,
      exitTimeoutMs: 500,
      spawn: fakeSpawn({ FAKE_MODE: 'hang', FAKE_CHILD: '1', FAKE_STUBBORN: '1' }, spawned)
    });
    const started = Date.now();
    const result = await tester.test('mysql_shop');
    expect(result).toMatchObject({
      ok: false,
      reason: 'timeout',
      errorCode: 'connection-timeout',
      errorParams: { seconds: 3 }
    });
    expect(Date.now() - started).toBeLessThan(8000);
    expect(spawned[0].grandchild).toBeTypeOf('number');
    expectNothingLeft(tester, spawned);
  });

  it('reports an engine that ends before the test, with the last lines it wrote', async () => {
    const spawned: Spawned[] = [];
    const tester = new ConnectionTester(demo.project, {
      pollIntervalMs: 25,
      spawn: fakeSpawn({ FAKE_MODE: 'exit', FAKE_ERROR: 'Config not valid' }, spawned)
    });
    const result = await tester.test('mysql_shop');
    expect(result).toMatchObject({
      ok: false,
      reason: 'engine',
      errorCode: 'connection-exited',
      errorParams: { code: 'exit code 3' },
      detail: 'starting\nConfig not valid'
    });
    expectNothingLeft(tester, spawned);
  });

  it('refuses a second test of the same executor while one is going on, and close() ends it', async () => {
    const spawned: Spawned[] = [];
    const tester = new ConnectionTester(demo.project, {
      pollIntervalMs: 25,
      exitTimeoutMs: 500,
      spawn: fakeSpawn({ FAKE_MODE: 'hang' }, spawned)
    });
    const first = tester.test('mysql_shop');
    await sleep(50);
    expect(tester.busy('mysql_shop')).toBe(true);
    await expect(tester.test('mysql_shop')).rejects.toMatchObject({ status: 409, code: 'test-busy' });
    await tester.close();
    expect(await first).toMatchObject({ ok: false, errorCode: 'connection-stopped' });
    await expect(tester.test('mysql_shop')).rejects.toMatchObject({ status: 503 });
    expect(spawned).toHaveLength(1);
    expectNothingLeft(tester, spawned);
  });

  it('refuses what is not a declared executor of a supported type before starting anything', async () => {
    const spawned: Spawned[] = [];
    const tester = new ConnectionTester(demo.project, { spawn: fakeSpawn({}, spawned) });
    await expect(tester.test('nope')).rejects.toMatchObject({ status: 404, code: 'unknown-executor' });
    await expect(tester.test('shell_default')).rejects.toMatchObject({ status: 409, code: 'unsupported-executor' });
    await expect(tester.test('')).rejects.toMatchObject({ status: 400 });
    await expect(tester.test(42)).rejects.toMatchObject({ status: 400 });
    expect(spawned).toHaveLength(0);
  });
});

describe('POST /api/connections/test', () => {
  it('hides the values of .env in the error of the module, and needs the header of the Studio', async () => {
    const envPath = path.join(demo.dir, '.env');
    writeFileSync(envPath, readFileSync(envPath, 'utf8').replace(/^MYSQL_PASSWORD=.*$/m, `MYSQL_PASSWORD=${SECRET}`));
    const spawned: Spawned[] = [];
    const studio = await startStudio(demo.project, {
      connectionTest: {
        pollIntervalMs: 25,
        spawn: fakeSpawn({ FAKE_MODE: 'error', FAKE_ERROR: `Access denied (using password: ${SECRET})` }, spawned)
      }
    });
    try {
      const refused = await studio.api(
        'POST',
        '/api/connections/test',
        { executor: 'mysql_shop' },
        { 'x-runnerty-studio': '' }
      );
      expect(refused.status).toBe(403);
      expect(spawned).toHaveLength(0);

      const res = await studio.api('POST', '/api/connections/test', { executor: 'mysql_shop' });
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ ok: false, reason: 'module', executor: 'mysql_shop' });
      expect(res.json.detail).toContain('Access denied');
      expect(res.text).not.toContain(SECRET);

      const unknown = await studio.api('POST', '/api/connections/test', { executor: 'nope' });
      expect(unknown.status).toBe(404);
      expect(unknown.json.code).toBe('unknown-executor');
      const shell = await studio.api('POST', '/api/connections/test', { executor: 'shell_default' });
      expect(shell.status).toBe(409);
      expect(shell.json.code).toBe('unsupported-executor');
    } finally {
      await studio.close();
    }
  });

  it('is refused when the project uses the PostgreSQL scheduler store', async () => {
    const configPath = path.join(demo.dir, 'config.json');
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    config.general.scheduler.store = { type: 'postgres', connection: { host: 'localhost' } };
    writeFileSync(configPath, JSON.stringify(config, null, 2));
    const spawned: Spawned[] = [];
    const studio = await startStudio(demo.project, { connectionTest: { spawn: fakeSpawn({}, spawned) } });
    try {
      const res = await studio.api('POST', '/api/connections/test', { executor: 'mysql_shop' });
      expect(res.status).toBe(409);
      expect(res.json.code).toBe('run-unsupported');
      expect(spawned).toHaveLength(0);
    } finally {
      await studio.close();
    }
  });
});
