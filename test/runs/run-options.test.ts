import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ProjectContext } from '../../src/server/context.ts';
import { RunHistory } from '../../src/server/runs/history.ts';
import { RunManager, RunRequestError } from '../../src/server/runs/manager.ts';
import type { RunSnapshot } from '../../src/shared/api.ts';
import { copyFixture, processesUnder, REPO, waitFor } from './helpers.ts';

/**
 * The options of phase 3 (input values, a forced process, dependent chains) and the history of runs, against the
 * real engine on a copy of test/fixtures/run-project.
 */

let project: ProjectContext;
let remove: () => void;
const managers: RunManager[] = [];

function manager(options: ConstructorParameters<typeof RunManager>[1] = {}): RunManager {
  const created = new RunManager(project, options);
  managers.push(created);
  return created;
}

const processOf = (run: RunSnapshot, id: string) => run.processes.find(process => process.id === id);
const logText = (run: RunSnapshot) => (run.log ?? []).map(line => line.text).join('\n');

beforeAll(() => {
  ({ project, remove } = copyFixture());
});

afterEach(async () => {
  await Promise.all(managers.splice(0).map(created => created.dispose()));
});

afterAll(async () => {
  const left = await waitFor(
    'no engine left',
    async () => ((await processesUnder(project.root)).length === 0 ? [] : undefined),
    10_000
  ).catch(async () => processesUnder(project.root));
  remove();
  expect(left).toEqual([]);
});

describe('a forced process', () => {
  it('forceProcess: only that process runs; the engine leaves the others ended without a start: skipped', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'FEATURES', forceProcess: 'FLAKY', customValues: { greeting: 'x' } });
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('end');
    // The options of the request are echoed in every snapshot, the first one too.
    for (const snapshot of [started, run]) {
      expect(snapshot).toMatchObject({ forceProcess: 'FLAKY', customValues: { greeting: 'x' } });
      expect(snapshot.forceProcessDependents).toBeUndefined();
      expect(snapshot.forceChainDependents).toBeUndefined();
      expect(snapshot.inputValues).toBeUndefined();
      expect(snapshot.dependents).toBeUndefined();
    }
    expect(processOf(run, 'FLAKY')?.status).toBe('end');
    for (const id of ['PRODUCE', 'NEVER', 'LAST'])
      expect(processOf(run, id)).toMatchObject({ status: 'skipped', reason: 'force_process' });
    expect(logText(run)).toContain('--force_process=FLAKY');
    await waitFor('the history file', async () => (await runs.history.has(started.id)) || undefined);
    expect(await runs.history.get(started.id)).toMatchObject({
      forceProcess: 'FLAKY',
      customValues: { greeting: 'x' }
    });
  });

  it('forceProcessDependents: and what depends on it', async () => {
    const runs = manager();
    const started = await runs.start({
      chain: 'FEATURES',
      forceProcess: 'FLAKY',
      forceProcessDependents: true,
      customValues: { greeting: 'x' }
    });
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('end');
    for (const snapshot of [started, run])
      expect(snapshot).toMatchObject({ forceProcess: 'FLAKY', forceProcessDependents: true });
    expect(processOf(run, 'FLAKY')?.status).toBe('end');
    expect(processOf(run, 'LAST')?.status).toBe('end');
    expect(processOf(run, 'PRODUCE')).toMatchObject({ status: 'skipped', reason: 'force_process' });
    expect(processOf(run, 'NEVER')).toMatchObject({ status: 'skipped', reason: 'force_process' });
  });

  it('the preview takes them too', async () => {
    const runs = manager();
    const preview = await runs.preview({ chain: 'FEATURES', forceProcess: 'FLAKY' });
    expect(preview.error).toBeUndefined();
    expect(preview.runs).toEqual(['FLAKY']);
    expect(preview.skipped).toEqual(['PRODUCE', 'NEVER', 'LAST']);
    const withDependents = await runs.preview({
      chain: 'FEATURES',
      forceProcess: 'FLAKY',
      forceProcessDependents: true
    });
    expect(withDependents.runs).toEqual(['FLAKY', 'LAST']);
    expect((await runs.preview({ chain: 'FEATURES', forceProcess: 'FLAKY', until: 'LAST' })).error).toMatch(/together/);
  });

  it('refuses what the engine would refuse, before starting anything', async () => {
    const runs = manager();
    await expect(runs.start({ chain: 'FEATURES', forceProcess: 'FLAKY', until: 'LAST' })).rejects.toThrow(/together/);
    await expect(runs.start({ chain: 'FEATURES', forceProcess: 'NOPE' })).rejects.toThrow(/not in the chain/);
    await expect(runs.start({ chain: 'ROWS', forceProcess: 'PER_ROW' })).rejects.toThrow(/for_each/);
    await expect(runs.start({ chain: 'ROWS', forceProcess: 'STEP' })).rejects.toThrow(/rows/);
    await expect(runs.start({ chain: 'FEATURES', forceProcessDependents: true })).rejects.toThrow(/needs forceProcess/);
    await expect(runs.start({ chain: 'QUICK', inputValues: {} as never })).rejects.toThrow(/list of objects/);
    await expect(runs.start({ chain: 'QUICK', inputValues: [] })).rejects.toThrow(/list of objects/);
    await expect(runs.start({ chain: 'QUICK', inputValues: ['a'] as never })).rejects.toThrow(/list of objects/);
    await expect(runs.start({ chain: 'ITER' })).rejects.toThrow(/iterable/);
    await expect(runs.start({ chain: 'QUICK', forceChainDependents: 'yes' as never })).rejects.toBeInstanceOf(
      RunRequestError
    );
    expect(runs.list()).toEqual([]);
  });
});

describe('input values and dependent chains', () => {
  it('an iterable chain runs once per element; only the log and the exit code of the engine say how', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'ITER', inputValues: [{ code: 'P' }, { code: 'Q' }] });
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.observation).toBe('logs');
    expect(run.status).toBe('end');
    expect(run.reason).toMatch(/exit code/);
    expect(run.reasonCode).toBe('iterations-ended');
    expect(run.exitCode).toBe(0);
    for (const snapshot of [started, run]) expect(snapshot.inputValues).toEqual([{ code: 'P' }, { code: 'Q' }]);
    expect(logText(run)).toContain('ITER item P ended');
    expect(logText(run)).toContain('ITER item Q ended');
    // No state is claimed for what the API does not show.
    expect(processOf(run, 'STEP')).toMatchObject({ status: 'unknown' });
    expect(processOf(run, 'STEP')?.reason).toMatch(/iterable/);
    expect(processOf(run, 'STEP')?.reasonCode).toBe('iterations-hidden');
  });

  it('forceChainDependents: the chains that depend on it run, and are followed to their end', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'LIST', forceChainDependents: true });
    // Before the engine shows it: the dependent chain is listed, not started yet.
    expect(started.forceChainDependents).toBe(true);
    expect(started.dependents).toEqual([{ chain: 'NEXT', status: 'starting' }]);
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('end');
    expect(run.forceChainDependents).toBe(true);
    expect(run.dependents).toEqual([{ chain: 'NEXT', status: 'end' }]);
    expect(run.processes.map(process => [process.id, process.status])).toEqual([['GET_LIST', 'end']]);
    const log = logText(run);
    expect(log).toContain('--force_chain_dependents');
    expect(log).toContain('Following the chains that depend on it: NEXT.');
    expect(log).toContain('NEXT ended (reported by the engine).');
    // ITER depends on a process of LIST: it runs as its child, once per element of its output.
    expect(log).toContain('ITER item X ended');
    expect(log).toContain('ITER item Y ended');
    // The history keeps them too.
    await waitFor('the history file', async () => (await runs.history.has(started.id)) || undefined);
    expect(await runs.history.get(started.id)).toMatchObject({
      forceChainDependents: true,
      dependents: [{ chain: 'NEXT', status: 'end' }]
    });
  });

  it('without it, they do not', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'LIST' });
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('end');
    expect(run.forceChainDependents).toBeUndefined();
    expect(run.dependents).toBeUndefined();
    expect(logText(run)).not.toContain('ITER item');
    expect(logText(run)).not.toContain('NEXT');
  });
});

describe('history', () => {
  it('every run that ends is kept, redacted, with its log capped; a later session lists and serves it', async () => {
    const runs = manager({ history: { logLines: 3 } });
    runs.setRedactor(value => JSON.parse(JSON.stringify(value).split('hi there').join('‹hidden›')));
    const started = await runs.start({ chain: 'FEATURES', customValues: { greeting: 'hi there' } });
    await runs.settled(started.id);
    await waitFor('the history file', async () => (await runs.history.has(started.id)) || undefined);

    const dir = path.join(project.studioDir, 'history');
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    const file = readdirSync(dir).find(name => name.endsWith(`_${started.id}.json`)) as string;
    expect(file).toBeDefined();
    expect(statSync(path.join(dir, file)).mode & 0o777).toBe(0o600);
    const text = readFileSync(path.join(dir, file), 'utf8');
    expect(text).not.toContain('hi there');
    const stored = JSON.parse(text) as RunSnapshot;
    expect(stored.status).toBe('end');
    expect(stored.customValues).toEqual({ greeting: '‹hidden›' });
    expect(stored.log).toHaveLength(3);

    // A new session: the run is in the history, newest first, without log; with its log by id.
    const later = manager();
    const all = await later.listAll();
    const listed = all.find(run => run.id === started.id);
    expect(listed?.status).toBe('end');
    expect(listed?.log).toBeUndefined();
    const sorted = [...all].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
    expect(all.map(run => run.id)).toEqual(sorted.map(run => run.id));
    expect((await later.find(started.id))?.log).toHaveLength(3);
    expect(await later.find('nope')).toBeUndefined();
    expect(await later.find('../../etc')).toBeUndefined();

    // The same session lists its own run once.
    const same = await runs.listAll();
    expect(same.filter(run => run.id === started.id)).toHaveLength(1);
  });
});

describe('the history keeps the newest and drops the old', () => {
  it('at most maxRuns, none older than maxAgeMs', async () => {
    const dir = mkdtempSync(path.join(REPO, '.tmp', 'history-'));
    try {
      const history = new RunHistory(dir, { maxRuns: 3, maxAgeMs: 24 * 3600_000, logLines: 2 });
      const run = (id: string, startedAt: string): RunSnapshot => ({
        id,
        chain: 'C',
        status: 'end',
        observation: 'api',
        startedAt,
        endedAt: startedAt,
        processes: [],
        forEach: [],
        revision: 1,
        log: [1, 2, 3].map(seq => ({ seq, at: startedAt, stream: 'stdout' as const, text: `line ${seq}` }))
      });
      const now = Date.now();
      // One of two days ago: too old.
      await history.record(run('old-1', new Date(now - 48 * 3600_000).toISOString()));
      expect(await history.has('old-1')).toBe(false);
      for (let index = 1; index <= 4; index++)
        await history.record(run(`run-${index}`, new Date(now - (10 - index) * 60_000).toISOString()));
      const listed = await history.list();
      expect(listed.map(item => item.id)).toEqual(['run-4', 'run-3', 'run-2']);
      expect(listed.every(item => item.log === undefined)).toBe(true);
      expect((await history.get('run-4'))?.log?.map(line => line.text)).toEqual(['line 2', 'line 3']);
      // A file changed from outside is read again.
      const file = path.join(dir, RunHistory.fileName(listed[0]));
      const later = new Date(now + 10_000);
      utimesSync(file, later, later);
      expect((await history.list()).length).toBe(3);
      writeFileSync(file, '{');
      utimesSync(file, new Date(now + 20_000), new Date(now + 20_000));
      expect((await history.list()).map(item => item.id)).toEqual(['run-3', 'run-2']);

      const withoutLogs = new RunHistory(dir, { logLines: 0 });
      await withoutLogs.record(run('no-log', new Date(now).toISOString()));
      expect((await withoutLogs.get('no-log'))?.log).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
