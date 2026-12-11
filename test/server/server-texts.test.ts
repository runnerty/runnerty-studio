import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { DISABLED_OCCURRENCE_REASON, type ServerText } from '../../src/shared/api.ts';
import type { ProjectContext } from '../../src/server/context.ts';
import { EngineWatcher, WatchError } from '../../src/server/engine-watch.ts';
import { runSupport } from '../../src/server/project.ts';
import { RegistryError, SchedulerService } from '../../src/server/scheduler.ts';
import { OccurrencesError } from '../../src/server/schedules.ts';
import type { Said } from '../../src/server/text.ts';
import enClient from '../../src/web/i18n/messages/en/client.ts';
import enRun from '../../src/web/i18n/messages/en/run.ts';
import enScheduler from '../../src/web/i18n/messages/en/scheduler.ts';
import enSchedules from '../../src/web/i18n/messages/en/schedules.ts';
import enWatch from '../../src/web/i18n/messages/en/watch.ts';
import { serverError, setActiveLanguage } from '../../src/web/i18n/index.ts';
import { REPO } from './helpers.ts';

/**
 * The Studio server's own sentences outside runs (the watch of an engine, the registry of the scheduler, the
 * occurrences of schedules, whether a project can run) carry a code and parameters beside their unchanged English;
 * every code of an error answer has a message in the web's `client` catalog.
 */

afterEach(() => setActiveLanguage('en'));

function fromCatalog(catalog: Record<string, unknown>, kind: string, text: ServerText): string {
  const message = catalog[`${kind}.${text.code}`];
  if (typeof message !== 'string') throw new Error(`No message ${kind}.${text.code}`);
  return message.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = text.params?.[name];
    if (value === undefined) return whole;
    return typeof value === 'object' ? fromCatalog(catalog, kind, value) : String(value);
  });
}

function expectInCatalog(catalog: Record<string, unknown>, kind: string, all: Said[], factories: object): void {
  for (const said of all) expect(fromCatalog(catalog, kind, said)).toBe(said.text);
  expect(new Set(all.map(said => said.code)).size).toBe(Object.keys(factories).length);
}

describe('the English of the web catalogs is the server’s', () => {
  it('watch, scheduler, schedules and run support', () => {
    expectInCatalog(
      enWatch,
      'error',
      [
        WatchError.unreachable('http://127.0.0.1:1', 'connect ECONNREFUSED'),
        WatchError.loginRefused('bad credentials'),
        WatchError.sessionExpired(),
        WatchError.notAnswering('GET /chains answered 500')
      ],
      WatchError
    );
    expectInCatalog(
      enScheduler,
      'error',
      [
        RegistryError.configUnreadable('Unexpected token'),
        RegistryError.pathNotAPath(),
        RegistryError.pathExpression('@ENV(REGISTRY)'),
        RegistryError.inMemory(),
        RegistryError.postgres(),
        RegistryError.notDurable(),
        RegistryError.unreachable('/x/registry.db'),
        RegistryError.missing('/x/registry.db'),
        RegistryError.unreadable('/x/registry.db')
      ],
      RegistryError
    );
    expectInCatalog(
      enSchedules,
      'error',
      [
        OccurrencesError.unsupportedEngine(),
        OccurrencesError.noInterval(),
        OccurrencesError.intervalExpression('@ENV(X)'),
        OccurrencesError.recurrenceObject(),
        OccurrencesError.ruleExpression('@ENV(RULE)'),
        OccurrencesError.notASchedule('42'),
        OccurrencesError.deadlineNoAt(),
        OccurrencesError.deadlineExpression('@ENV(AT)'),
        OccurrencesError.childTimeout('SIGKILL'),
        OccurrencesError.childFailed(1, 'boom'),
        OccurrencesError.tooManyChecks(400),
        OccurrencesError.calendarsFailed('no verdict'),
        OccurrencesError.calendarsIncomplete(),
        OccurrencesError.calendarsUnchecked('holidays, closures')
      ],
      OccurrencesError
    );
    const run = runSupport(JSON.stringify({ general: { scheduler: { store: { type: 'postgres' } } } }));
    expect(run).toEqual({
      supported: false,
      reason:
        'The project uses the PostgreSQL scheduler store (general.scheduler.store.type: "postgres"), and runnerty refuses a forced run (-f) with it.',
      reasonCode: 'postgres-store'
    });
    expect(fromCatalog(enRun, 'reason', { code: run.reasonCode! })).toBe(run.reason);
    expect(runSupport('{}')).toEqual({ supported: true });
  });

  it('every code of an error answer of the server has a message in client', () => {
    // (`bad()` of save.ts: `bad-request`; the two codes index.ts gives to errors that are not an HttpError)
    const codes = new Set(['bad-request', 'invalid-run-request', 'internal']);
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
        entry.isDirectory() ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)]
      );
    for (const file of files(path.join(REPO, 'src', 'server')).filter(name => name.endsWith('.ts'))) {
      for (const chunk of readFileSync(file, 'utf8').split('new HttpError(').slice(1)) {
        if (/^\d+, message, code\)/.test(chunk)) continue;
        const code = /^[\s\S]*?'([a-z][a-z-]*)'\s*\)/.exec(chunk)?.[1];
        expect(code, `a code for new HttpError( in ${file}`).toBeDefined();
        codes.add(code!);
      }
    }
    expect(codes.size).toBeGreaterThan(30);
    const missing = [...codes].filter(code => !(`code.${code}` in enClient));
    expect(missing).toEqual([]);
  });
});

// ───────────── the watch of an engine ─────────────

const servers: Server[] = [];
const watchers: EngineWatcher[] = [];

afterAll(async () => {
  for (const watcher of watchers) watcher.close();
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
});

/** A fake API of an engine on 127.0.0.1: `/auth` and `/chains` answer what the test says. */
function fakeEngine(auth: [number, unknown], chains: [number, unknown]): Promise<number> {
  const server = createServer((req, res) => {
    req.resume();
    const [status, body] = req.url?.endsWith('/auth') ? auth : chains;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  servers.push(server);
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port))
  );
}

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

function watcher(): EngineWatcher {
  const created = new EngineWatcher({ pollMs: 60_000, timeoutMs: 2000 });
  watchers.push(created);
  return created;
}

describe('the errors of a watch', () => {
  it('an engine that cannot be reached', async () => {
    const port = await freePort();
    const watch = await watcher().connect({ url: `http://127.0.0.1:${port}`, user: 'u', password: 'p' });
    const target = `http://127.0.0.1:${port}`;
    expect(watch).toMatchObject({ connected: false, target, errorCode: 'engine-unreachable' });
    expect(watch.error).toBe(`The engine at ${target} cannot be reached: ${watch.errorParams?.detail}`);
    expect(watch.errorParams).toEqual({ target, detail: expect.stringMatching(/ECONNREFUSED/) });
    setActiveLanguage('es');
    expect(serverError('watch', watch)).toBe(
      `No se puede conectar con el motor en ${target}: ${watch.errorParams?.detail}`
    );
  });

  it('a refused login, an expired session, an engine that does not answer', async () => {
    const refused = await fakeEngine([401, { message: 'bad credentials' }], [200, []]);
    expect(await watcher().connect({ url: `http://127.0.0.1:${refused}`, user: 'u', password: 'p' })).toMatchObject({
      error: 'The engine refused the login: bad credentials',
      errorCode: 'login-refused',
      errorParams: { detail: 'bad credentials' }
    });
    const token: [number, unknown] = [200, { success: true, token: 't' }];
    const expired = await fakeEngine(token, [401, {}]);
    const lost = await watcher().connect({ url: `http://127.0.0.1:${expired}`, user: 'u', password: 'p' });
    expect(lost).toMatchObject({ connected: false, errorCode: 'session-expired' });
    expect(lost.errorParams).toBeUndefined();
    expect(lost.error).toMatch(/connect again\.$/);
    const failing = await fakeEngine(token, [500, {}]);
    expect(await watcher().connect({ url: `http://127.0.0.1:${failing}`, user: 'u', password: 'p' })).toMatchObject({
      error: 'The engine does not answer: GET /chains answered 500',
      errorCode: 'engine-not-answering',
      errorParams: { detail: 'GET /chains answered 500' }
    });
  });
});

// ───────────── the registry of the scheduler ─────────────

describe('why the registry cannot be read', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'studio-texts-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function service(scheduler: Record<string, unknown>): SchedulerService {
    const configPath = path.join(dir, `config-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(configPath, JSON.stringify({ general: { scheduler } }));
    return new SchedulerService({ root: dir, configPath, planPath: null } as unknown as ProjectContext);
  }

  it('gives the code of the cause and the code of the sentence', async () => {
    expect(await service({}).status()).toMatchObject({
      durable: false,
      code: 'not-durable',
      errorCode: 'scheduler-off',
      error: expect.stringMatching(/^The durable scheduler is not enabled/)
    });
    expect(await service({ durable: true, store: { type: 'postgres' } }).firings({})).toMatchObject({
      items: [],
      code: 'postgres',
      errorCode: 'registry-postgres'
    });
    expect(await service({ durable: true, path: ':memory:' }).status()).toMatchObject({
      code: 'unreadable',
      error: 'The registry is in memory: there is no file to read.',
      errorCode: 'registry-in-memory'
    });
    const registry = path.join(dir, 'none', 'registry.db');
    const missing = await service({ durable: true, path: registry }).status();
    expect(missing).toMatchObject({
      code: 'no-registry',
      error: `There is no registry yet (${registry}): runnerty creates it when it starts with the durable scheduler.`,
      errorCode: 'registry-missing',
      errorParams: { registry }
    });
    setActiveLanguage('es');
    expect(serverError('scheduler', missing)).toBe(
      `Aún no hay registro (${registry}): runnerty lo crea cuando arranca con el planificador durable.`
    );
  });

  it('a recover refused before the CLI runs says why with its code', async () => {
    const result = await service({}).recover({ firing: 1, preview: true });
    expect(result).toMatchObject({ ok: false, errorCode: 'scheduler-off' });
    expect(result.error).toMatch(/^The durable scheduler is not enabled/);
  });
});

describe('the reason of an occurrence of a disabled chain', () => {
  it('is the shared value, in English as the server always wrote it, with its message in schedules', () => {
    expect(DISABLED_OCCURRENCE_REASON).toBe('the chain is disabled');
    expect(enSchedules['reason.chainDisabled']).toBe(DISABLED_OCCURRENCE_REASON);
  });
});
