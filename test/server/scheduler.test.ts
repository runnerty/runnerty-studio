import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Firing, SchedulerList, SchedulerStatusResult } from '../../src/shared/api.ts';
import { locateProject } from '../../src/server/project.ts';
import type { ProjectContext } from '../../src/server/context.ts';
import { listProcesses, stillRunning, treeOf, type ProcessEntry } from '../../src/server/runs/process-tree.ts';
import { SchedulerService } from '../../src/server/scheduler.ts';
import { listenEvents, REPO, sleep, startStudio, type Studio } from './helpers.ts';

/**
 * The registry of the durable scheduler, read through the routes, on a real registry: a copy of
 * test/fixtures/scheduler-project whose engine runs for a few seconds, stops, misses occurrences, starts again and is
 * killed (SIGKILL) while a chain runs.
 */

const FIXTURE = path.join(REPO, 'test', 'fixtures', 'scheduler-project');

function copy(name: string, edit?: (config: Record<string, any>) => void): { project: ProjectContext; base: string } {
  const base = path.join(REPO, '.tmp', `sched-${randomBytes(6).toString('hex')}`);
  const dir = path.join(base, name);
  mkdirSync(base, { recursive: true });
  cpSync(FIXTURE, dir, { recursive: true });
  if (edit) {
    const file = path.join(dir, 'config.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    edit(config);
    writeFileSync(file, JSON.stringify(config, null, 2));
  }
  return { project: locateProject({ dir }).project, base };
}

let project: ProjectContext;
let base: string;
let studio: Studio;
const engines: ChildProcess[] = [];
const seen = new Map<number, ProcessEntry>();

function startEngine(): ChildProcess {
  const child = spawn(process.execPath, [project.runnertyBin, 'run', '-c', project.configPath], {
    cwd: project.root,
    env: { ...process.env, NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
    // (the log of each start, in the copy: kept while the test runs, for a failure to be understood)
    stdio: ['ignore', openSync(path.join(base, `engine-${engines.length}.log`), 'w'), 'inherit']
  });
  engines.push(child);
  return child;
}

async function treeOfEngine(child: ChildProcess): Promise<ProcessEntry[]> {
  const tree = treeOf(await listProcesses(), child.pid as number);
  for (const entry of tree) seen.set(entry.pid, entry);
  return tree;
}

function exited(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

async function firings(query = ''): Promise<Firing[]> {
  const res = await studio.api('GET', `/api/scheduler/firings${query}`);
  expect(res.status).toBe(200);
  const list = res.json as SchedulerList<Firing>;
  expect(list.error).toBeUndefined();
  return list.items;
}

async function waitForFirings(check: (items: Firing[]) => boolean, timeoutMs = 15_000): Promise<Firing[]> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    // (the registry may not exist yet: the engine creates it when it starts)
    const items = ((await studio.api('GET', '/api/scheduler/firings?limit=1000')).json as SchedulerList<Firing>).items;
    if (check(items)) return items;
    if (Date.now() > until)
      throw new Error(
        `Timed out: ${JSON.stringify(items.map(item => [item.id, item.chain_id, item.state, item.reason, item.origin, item.scheduled_at]))}`
      );
    await sleep(500);
  }
}

beforeAll(async () => {
  ({ project, base } = copy('durable'));
  studio = await startStudio(project, { scheduler: { debounceMs: 200, pollMs: 200 } });
});

afterAll(async () => {
  await studio?.close();
  for (const child of engines) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      for (const entry of await treeOfEngine(child)) seen.set(entry.pid, entry);
      child.kill('SIGKILL');
    }
  }
  // Every process any engine of the test started (the sleeps too) is ended.
  for (const entry of await stillRunning(seen.values())) {
    try {
      process.kill(entry.pid, 'SIGKILL');
    } catch {
      // gone
    }
  }
  await sleep(300);
  const left = await stillRunning(seen.values());
  if (!process.env.KEEP_TMP) rmSync(base, { recursive: true, force: true });
  expect(left).toEqual([]);
});

describe('without a registry', () => {
  it('a durable project before its engine ever ran: no-registry, without the CLI', async () => {
    const status = (await studio.api('GET', '/api/scheduler/status')).json as SchedulerStatusResult;
    expect(status).toMatchObject({ durable: true, exists: false, code: 'no-registry' });
    expect(status.registry).toBe(path.join(project.root, '.runnerty', 'scheduler.sqlite'));
    const list = (await studio.api('GET', '/api/scheduler/firings')).json as SchedulerList<Firing>;
    expect(list).toMatchObject({ items: [], code: 'no-registry' });
  });

  it('not durable, a PostgreSQL store, a path elsewhere', async () => {
    const off = copy('off', config => (config.general.scheduler.durable = false));
    const offStudio = await startStudio(off.project);
    try {
      const status = (await offStudio.api('GET', '/api/scheduler/status')).json as SchedulerStatusResult;
      expect(status).toMatchObject({ durable: false, code: 'not-durable' });
      expect((await offStudio.api('GET', '/api/scheduler/deadlines')).json).toMatchObject({ code: 'not-durable' });
      const recover = await offStudio.api('POST', '/api/scheduler/recover', { firing: 1, preview: true });
      expect(recover.json.ok).toBe(false);
      expect(recover.json.error).toMatch(/not enabled/);
    } finally {
      await offStudio.close();
      rmSync(off.base, { recursive: true, force: true });
    }

    const pg = copy('pg', config => (config.general.scheduler.store = { type: 'postgres' }));
    const pgStudio = await startStudio(pg.project);
    try {
      expect((await pgStudio.api('GET', '/api/scheduler/status')).json).toMatchObject({ code: 'postgres' });
      expect((await pgStudio.api('GET', '/api/scheduler/firings')).json).toMatchObject({ items: [], code: 'postgres' });
    } finally {
      await pgStudio.close();
      rmSync(pg.base, { recursive: true, force: true });
    }

    const moved = copy('moved', config => (config.general.scheduler.path = 'state/registry.db'));
    const movedStudio = await startStudio(moved.project);
    try {
      const status = (await movedStudio.api('GET', '/api/scheduler/status')).json as SchedulerStatusResult;
      // Relative to the config's folder, as the engine resolves it.
      expect(status.registry).toBe(path.join(moved.project.root, 'state', 'registry.db'));
      expect(status.code).toBe('no-registry');
    } finally {
      await movedStudio.close();
      rmSync(moved.base, { recursive: true, force: true });
    }
  });

  it('refuses bad parameters', async () => {
    expect((await studio.api('GET', '/api/scheduler/firings?state=nope')).status).toBe(400);
    expect((await studio.api('GET', '/api/scheduler/firings?limit=0')).status).toBe(400);
    expect((await studio.api('GET', '/api/scheduler/firings/abc/steps')).status).toBe(400);
    expect((await studio.api('GET', '/api/scheduler/firings/-1/files')).status).toBe(400);
    // `preview` must be said: a recover without it is refused, not run.
    expect((await studio.api('POST', '/api/scheduler/recover', { firing: 1 })).status).toBe(400);
    expect((await studio.api('POST', '/api/scheduler/recover', { firing: 1, preview: 'no' })).status).toBe(400);
    expect(
      (await studio.api('POST', '/api/scheduler/backfill', { chain: 'TICKER', from: 'x', to: 'y', preview: true }))
        .status
    ).toBe(400);
    // Mutations need the Studio header, as every other.
    const res = await studio.api(
      'POST',
      '/api/scheduler/recover',
      { firing: 1, preview: true },
      { 'x-runnerty-studio': '0' }
    );
    expect(res.status).toBe(403);
  });
});

describe('a failure of the CLI that is none of the known causes', () => {
  it('cli-error: an error of the CLI, an answer that is not JSON, an answer of the wrong shape', async () => {
    const failing = copy('cli-error');
    try {
      // A registry that exists and can be read: the CLI is called.
      mkdirSync(path.join(failing.project.root, '.runnerty'), { recursive: true });
      writeFileSync(path.join(failing.project.root, '.runnerty', 'scheduler.sqlite'), '');
      // A stand-in for runnerty that answers what `mode` says.
      const mode = path.join(failing.base, 'mode');
      const bin = path.join(failing.base, 'fake-runnerty.mjs');
      writeFileSync(
        bin,
        [
          "import { readFileSync } from 'node:fs';",
          `const mode = readFileSync(${JSON.stringify(mode)}, 'utf8');`,
          "if (mode === 'stderr') { process.stderr.write('✖ Something unexpected happened.\\n'); process.exit(1); }",
          "if (mode === 'text') { process.stdout.write('not json'); process.exit(0); }",
          'if (mode === \'object\') { process.stdout.write(\'{"some":1,"thing":2}\'); process.exit(0); }',
          "process.stderr.write('Registry not found.'); process.exit(1);"
        ].join('\n')
      );
      const service = new SchedulerService({ ...failing.project, runnertyBin: bin });

      writeFileSync(mode, 'stderr');
      expect(await service.firings({})).toEqual({
        items: [],
        error: 'Something unexpected happened.',
        code: 'cli-error'
      });
      expect(await service.status()).toMatchObject({ error: 'Something unexpected happened.', code: 'cli-error' });

      writeFileSync(mode, 'text');
      expect(await service.deadlines({})).toMatchObject({ items: [], code: 'cli-error' });
      expect((await service.deadlines({})).error).toMatch(/did not print JSON/);

      writeFileSync(mode, 'object');
      expect(await service.firings({})).toMatchObject({ items: [], code: 'cli-error' });

      // A known cause keeps its own code.
      writeFileSync(mode, 'known');
      expect(await service.firings({})).toMatchObject({ items: [], code: 'no-registry' });
    } finally {
      rmSync(failing.base, { recursive: true, force: true });
    }
  });
});

describe('a real registry', () => {
  it('while the engine runs: status, firings, steps, deadlines, and live events', async () => {
    const events = await listenEvents(studio);
    const engine = startEngine();
    const items = await waitForFirings(
      list =>
        list.some(item => item.chain_id === 'FAILING' && item.state === 'error') &&
        list.some(item => item.chain_id === 'TICKER' && item.state === 'end') &&
        list.some(item => item.chain_id === 'SLEEPER' && item.state === 'skipped')
    );
    await treeOfEngine(engine);
    expect(events.events.some(event => event.type === 'scheduler')).toBe(true);
    events.close();

    const status = (await studio.api('GET', '/api/scheduler/status')).json as SchedulerStatusResult;
    expect(status).toMatchObject({ durable: true, exists: true });
    expect(status.error).toBeUndefined();
    expect((status.status as any).engine).toBeTruthy();
    expect((status.status as any).schedules.map((item: any) => item.chain_id).sort()).toEqual([
      'FAILING',
      'HOLIDAY',
      'SLEEPER',
      'TICKER'
    ]);

    expect(items.find(item => item.chain_id === 'SLEEPER' && item.state === 'skipped')?.reason).toBe('concurrence');
    const failed = await firings('?chain=FAILING&state=error');
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every(item => item.chain_id === 'FAILING' && item.state === 'error')).toBe(true);
    expect((await firings('?limit=2')).length).toBe(2);

    const steps = (await studio.api('GET', `/api/scheduler/firings/${failed[0].id}/steps`)).json;
    expect(steps.error).toBeUndefined();
    expect(steps.items.map((step: any) => [step.process_id, step.state])).toEqual([
      ['PREPARE', 'end'],
      ['BREAK', 'error']
    ]);
    expect(steps.items[1].error).toContain('broken');
    const files = (await studio.api('GET', `/api/scheduler/firings/${failed[0].id}/files`)).json;
    expect(files).toEqual({ items: [] });

    const deadlines = await (async () => {
      const until = Date.now() + 12_000;
      for (;;) {
        const list = (await studio.api('GET', '/api/scheduler/deadlines?chain=TICKER')).json;
        if (list.items.some((item: any) => item.deadline_key.endsWith('#deadline')) || Date.now() > until) return list;
        await sleep(500);
      }
    })();
    expect(deadlines.error).toBeUndefined();
    expect(deadlines.items.some((item: any) => item.deadline_key === 'TICKER#schedule_default#0#deadline')).toBe(true);
    const missed = (await studio.api('GET', '/api/scheduler/deadlines?missed=1')).json;
    expect(missed.items.every((item: any) => item.missed === 1)).toBe(true);

    // SIGINT: the running SLEEPER is waited for up to shutdown_timeout (5 s), then interrupted.
    engine.kill('SIGINT');
    expect(await exited(engine, 15_000)).toBe(true);
    const after = await firings('?chain=SLEEPER&state=interrupted');
    expect(after.some(item => item.reason === 'shutdown_timeout')).toBe(true);
  });

  it('missed occurrences while stopped are handled by the policy (last)', async () => {
    // TICKER (every 2 s) misses more than one occurrence, older than missed_threshold (2 s).
    await sleep(5000);
    const engine = startEngine();
    const items = await waitForFirings(list =>
      list.some(item => item.chain_id === 'TICKER' && item.origin === 'recovered')
    );
    await treeOfEngine(engine);
    // Only the newest missed occurrence runs: the older ones are skipped (superseded).
    const recovered = items.filter(item => item.chain_id === 'TICKER' && item.origin === 'recovered');
    expect(recovered.some(item => item.state === 'skipped' && item.reason === 'superseded')).toBe(true);
    expect(recovered.filter(item => item.state !== 'skipped')).toHaveLength(1);

    // SIGKILL of the whole tree while SLEEPER runs: its firing is left running in the registry.
    await waitForFirings(list => list.some(item => item.chain_id === 'SLEEPER' && item.state === 'running'));
    const tree = await (async () => {
      const until = Date.now() + 10_000;
      for (;;) {
        const entries = await treeOfEngine(engine);
        if (entries.some(entry => /(^|\/)sleep 30$/.test(entry.command)) || Date.now() > until) return entries;
        await sleep(200);
      }
    })();
    for (const entry of tree) {
      try {
        process.kill(entry.pid, 'SIGKILL');
      } catch {
        // gone
      }
    }
    expect(await exited(engine, 5000)).toBe(true);
    await sleep(300);
    expect(await stillRunning(tree)).toEqual([]);
  });

  it('the next start marks it interrupted (engine_stopped); recover and backfill, preview first', async () => {
    const engine = startEngine();
    const items = await waitForFirings(list =>
      list.some(item => item.chain_id === 'SLEEPER' && item.state === 'interrupted' && item.reason === 'engine_stopped')
    );
    await treeOfEngine(engine);
    // A second SIGINT exits at once.
    engine.kill('SIGINT');
    await sleep(300);
    engine.kill('SIGINT');
    expect(await exited(engine, 10_000)).toBe(true);
    await treeOfEngine(engine);

    const interrupted = items.find(item => item.chain_id === 'SLEEPER' && item.reason === 'engine_stopped') as Firing;
    const preview = (await studio.api('POST', '/api/scheduler/recover', { firing: interrupted.id, preview: true }))
      .json;
    expect(preview.command).toBe(`runnerty scheduler recover --firing=${interrupted.id} --preview`);
    expect(preview.result.firing.id).toBe(interrupted.id);
    // NAP was running when the engine was killed: its result is unknown, and a person has to decide.
    expect(preview.ok).toBe(false);
    expect(preview.error).toMatch(/NAP/);

    const decided = (
      await studio.api('POST', '/api/scheduler/recover', { firing: interrupted.id, preview: true, run: ['NAP'] })
    ).json;
    expect(decided.ok).toBe(true);
    expect(decided.result.summary.run).toBe(1);
    expect(decided.result.recovered).toBe(false);
    expect(decided.command).toContain('--run=NAP');

    const done = (
      await studio.api('POST', '/api/scheduler/recover', { firing: interrupted.id, preview: false, run: ['NAP'] })
    ).json;
    expect(done.ok).toBe(true);
    expect(done.result.recovered).toBe(true);
    expect(done.command).not.toContain('--preview');

    const from = '2026-12-01T10:00:00Z';
    const to = '2026-12-01T10:00:05Z';
    const backfill = (await studio.api('POST', '/api/scheduler/backfill', { chain: 'TICKER', from, to, preview: true }))
      .json;
    expect(backfill.ok).toBe(true);
    expect(backfill.command).toBe(`runnerty scheduler backfill --chain=TICKER --from=${from} --to=${to} --preview`);
    expect(backfill.result.items.map((item: any) => [item.at, item.action])).toEqual([
      ['2026-12-01T10:00:00.000Z', 'create'],
      ['2026-12-01T10:00:02.000Z', 'create'],
      ['2026-12-01T10:00:04.000Z', 'create']
    ]);
    // Nothing was registered by the preview.
    expect((await firings('?chain=TICKER&limit=1000')).some(item => item.origin === 'backfill')).toBe(false);
  });
});
