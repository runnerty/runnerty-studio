import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ModuleAddJob, ModuleCatalog, ModuleInfo, ProjectInfo } from '../../src/shared/api.ts';
import { checkPackageName, ModuleAdder, type SpawnFn } from '../../src/server/module-add.ts';
import { envPrefixOf, isSecretKey, redactSample } from '../../src/server/modules.ts';
import { copyDemo, listenEvents, REPO, sleep, snapshotFiles, startStudio, waitFor, type Studio } from './helpers.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio | undefined;

beforeEach(() => {
  demo = copyDemo();
});

afterEach(async () => {
  await studio?.close();
  studio = undefined;
  demo?.remove();
});

/** A child that prints what it is told and exits when told: no process, no network. */
class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  pid = undefined;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  killed: NodeJS.Signals[] = [];
  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    this.killed.push(signal);
    setTimeout(() => this.exit(null, signal), 10);
    return true;
  }
  print(text: string, stream: 'stdout' | 'stderr' = 'stdout'): void {
    this[stream].write(text);
  }
  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) return;
    this.exitCode = code;
    this.signalCode = signal;
    this.stdout.end();
    this.stderr.end();
    setTimeout(() => this.emit('close', code, signal), 5);
  }
}

function fakeSpawn(): { spawn: SpawnFn; children: FakeChild[]; calls: string[][] } {
  const children: FakeChild[] = [];
  const calls: string[][] = [];
  const spawn: SpawnFn = (_project, args) => {
    calls.push(args);
    const child = new FakeChild();
    children.push(child);
    return child as unknown as ChildProcess;
  };
  return { spawn, children, calls };
}

describe('module samples', () => {
  it('turns values of secret keys into @ENV suggestions', () => {
    expect(
      ['password', 'PASSWORD', 'secretAccessKey', 'api_key', 'apikey', 'privateKey', 'passphrase', 'token'].every(
        isSecretKey
      )
    ).toBe(true);
    expect(['host', 'user', 'port', 'database', 'bucket', 'region'].some(isSecretKey)).toBe(false);
    expect(envPrefixOf('@runnerty/executor-mysql')).toBe('MYSQL');
    expect(
      redactSample(
        {
          id: 'x',
          password: 'mysqlpass',
          privateKey: './key.pem',
          token: '@ENV(ALREADY)',
          ssh: { host: 'h', password: 'p' },
          credentials: { accessKeyId: 'AK', other: 'v' }
        },
        'MYSQL'
      )
    ).toEqual({
      id: 'x',
      password: '@ENV(MYSQL_PASSWORD)',
      privateKey: '@ENV(MYSQL_PRIVATE_KEY)',
      token: '@ENV(ALREADY)',
      ssh: { host: 'h', password: '@ENV(MYSQL_SSH_PASSWORD)' },
      credentials: { accessKeyId: '@ENV(MYSQL_CREDENTIALS_ACCESS_KEY_ID)', other: '@ENV(MYSQL_CREDENTIALS_OTHER)' }
    });
  });

  it('GET /api/project gives the samples of the installed modules, without their secrets', async () => {
    studio = await startStudio(demo.project);
    const res = await studio.api('GET', '/api/project');
    const info = res.json as ProjectInfo;
    const byName = (name: string): ModuleInfo => info.modules.find(item => item.name === name)!;
    expect(byName('@runnerty/executor-mysql').sample).toEqual([
      {
        id: 'mysql_default',
        type: '@runnerty-executor-mysql',
        user: 'mysqlusr',
        password: '@ENV(MYSQL_PASSWORD)',
        database: 'mysql',
        host: 'localhost',
        port: '3306'
      }
    ]);
    const shell = byName('@runnerty/executor-shell').sample!;
    expect(shell.map(item => item.id)).toEqual(['shell_default', 'shell_ssh_privatekey', 'shell_ssh_password']);
    expect(shell[1].privateKey).toBe('@ENV(SHELL_PRIVATE_KEY)');
    expect(shell[2].password).toBe('@ENV(SHELL_PASSWORD)');
    expect(byName('@runnerty/notifier-console').sample).toEqual([
      { id: 'console_default', type: '@runnerty-notifier-console' }
    ]);
    expect(res.text).not.toContain('mysqlpass');
  });
});

describe('the catalog route', () => {
  it('answers the shipped list in tests, with support for Runnerty 4', async () => {
    studio = await startStudio(demo.project);
    const catalog = (await studio.api('GET', '/api/modules/catalog')).json as ModuleCatalog;
    expect(catalog.source).toBe('bundled');
    expect(catalog.major).toBe(4);
    expect(catalog.modules.find(item => item.name === '@runnerty/executor-mysql')).toMatchObject({
      installed: true,
      support: { tag: 'next' }
    });
    expect(catalog.modules.find(item => item.name === '@runnerty/executor-http')).toMatchObject({ installed: false });
  });
});

describe('runnerty add', () => {
  it('accepts only plain package names', () => {
    for (const name of ['@runnerty/executor-http', 'own-executor', 'a.b_c', '@scope/x'])
      expect(checkPackageName(name)).toBe(name);
    for (const name of [
      '../x',
      'https://example.com/x.tgz',
      './folder',
      'x@latest',
      '@runnerty/executor-http@next',
      '-g',
      '--prefix=/tmp',
      'a b',
      'x;rm -rf',
      '@scope',
      '@scope/',
      'X',
      'file:x',
      'x.tgz/../y',
      '',
      'a'.repeat(215),
      42,
      undefined
    ])
      expect(() => checkPackageName(name), String(name)).toThrow(/package name only/);
  });

  it('the route refuses bad names, modules outside the list, and modules without a version for Runnerty 4', async () => {
    const fake = fakeSpawn();
    studio = await startStudio(demo.project, { moduleAdd: { spawn: fake.spawn } });
    for (const name of ['../x', 'https://example.com/x.tgz', 'x@latest', '-g', '--prefix=/tmp', 'a b', '']) {
      const res = await studio.api('POST', '/api/modules/add', { name });
      expect(res.status, name).toBe(400);
    }
    const outside = await studio.api('POST', '/api/modules/add', { name: 'left-pad' });
    expect(outside.status).toBe(403);
    expect(outside.json.code).toBe('not-in-catalog');
    const v3 = await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-postgres' });
    expect(v3.status).toBe(409);
    expect(v3.json.error).toMatch(/no version for Runnerty 4/);
    expect(fake.calls).toEqual([]);
  });

  it('runs one job at a time, with its log, events and the end, then re-reads the modules', async () => {
    const fake = fakeSpawn();
    studio = await startStudio(demo.project, { moduleAdd: { spawn: fake.spawn } });
    const stream = await listenEvents(studio);
    const started = await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-http' });
    expect(started.status).toBe(200);
    const job = started.json as ModuleAddJob;
    expect(job).toMatchObject({
      name: '@runnerty/executor-http',
      command: 'runnerty add @runnerty/executor-http --without_scaffold',
      status: 'running'
    });
    expect(fake.calls[0]).toEqual([
      'add',
      `--config=${demo.project.configPath}`,
      '--without_scaffold',
      '--',
      '@runnerty/executor-http'
    ]);
    const busy = await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-wait', scaffold: true });
    expect(busy.status).toBe(409);
    expect(busy.json.code).toBe('module-add-running');

    const child = fake.children[0];
    child.print('Please wait, running npm install...\n\u001b[32m✔\u001b[0m Module installed');
    child.print('npm warn something with change-me-demo-key\n', 'stderr');
    await waitFor(() => stream.events.filter(event => event.type === 'module-add-log').length >= 2);
    child.exit(0);
    await waitFor(() => stream.events.find(event => event.type === 'module-add' && event.job.status === 'done'));
    await waitFor(() => stream.events.find(event => event.type === 'project'));

    const done = (await studio.api('GET', `/api/modules/add/${job.id}`)).json as ModuleAddJob;
    expect(done).toMatchObject({ status: 'done', exitCode: 0 });
    expect(done.endedAt).toBeTruthy();
    expect(done.log!.map(line => line.text)).toEqual([
      '$ runnerty add @runnerty/executor-http --without_scaffold',
      'Please wait, running npm install...',
      'npm warn something with ‹hidden›',
      '✔ Module installed'
    ]);
    expect(done.log!.find(line => line.stream === 'stderr')?.level).toBe('error');
    expect(stream.raw()).not.toContain('change-me-demo-key');
    expect((await studio.api('GET', '/api/modules/add/nope')).status).toBe(404);

    // The next one may start, with the scaffold.
    const second = await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-wait', scaffold: true });
    expect(second.json.command).toBe('runnerty add @runnerty/executor-wait');
    expect(fake.calls[1]).not.toContain('--without_scaffold');
    fake.children[1].exit(1);
    await waitFor(() => stream.events.find(event => event.type === 'module-add' && event.job.status === 'failed'));
    stream.close();
  });

  it('a job that runs too long is ended, and closing the Studio ends a running one', async () => {
    const fake = fakeSpawn();
    const adder = new ModuleAdder(demo.project, { spawn: fake.spawn, timeoutMs: 50 });
    const job = adder.start({ name: '@runnerty/executor-http' });
    await waitFor(() => adder.get(job.id)?.status === 'failed');
    expect(fake.children[0].killed).toContain('SIGTERM');
    expect(adder.get(job.id)!.log!.some(line => /did not end/.test(line.text))).toBe(true);

    const other = fakeSpawn();
    studio = await startStudio(demo.project, { moduleAdd: { spawn: other.spawn } });
    const running = (await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-http' })).json;
    expect(running.status).toBe('running');
    await studio.close();
    expect(other.children[0].killed).toContain('SIGTERM');
    studio = undefined;
  });

  it('the real CLI path, offline: npm is not reachable, so nothing is installed and the job fails with why', async () => {
    // `runnerty add` always runs npm (npm view + npm install, also for an installed module): it needs the
    // network. Here PATH has no npm: the project's runnerty starts, parses the arguments, and npm cannot run.
    const noTools = path.join(demo.dir, '..', 'no-tools');
    mkdirSync(noTools);
    const before = snapshotFiles(demo.dir);
    const modules = readdirSync(path.join(REPO, 'node_modules', '@runnerty')).sort();
    studio = await startStudio(demo.project, { moduleAdd: { env: { PATH: noTools } } });
    const job = (await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-shell' })).json;
    let ended = job as ModuleAddJob;
    for (let tries = 0; ended.status === 'running' && tries < 600; tries++) {
      await sleep(50);
      ended = (await studio.api('GET', `/api/modules/add/${job.id}`)).json as ModuleAddJob;
    }
    expect(ended).toMatchObject({ status: 'failed', exitCode: 1 });
    const text = ended.log!.map(line => line.text).join('\n');
    expect(text).toContain('Please wait, running npm install');
    expect(text).toMatch(/Error adding module.*ENOENT/);
    expect(snapshotFiles(demo.dir)).toEqual(before);
    expect(readdirSync(path.join(REPO, 'node_modules', '@runnerty')).sort()).toEqual(modules);
  });

  it('runnerty add --help has the flags the Studio gives', () => {
    const help = execFileSync(process.execPath, [demo.project.runnertyBin, 'add', '--help'], {
      cwd: demo.dir,
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1' },
      encoding: 'utf8'
    });
    expect(help).toMatch(/-c, --config <path>/);
    expect(help).toMatch(/--without_scaffold/);
    expect(readFileSync(path.join(demo.dir, 'package.json'), 'utf8')).not.toContain('dependencies');
  });
});
