import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ProjectContext } from '../../src/server/context.ts';
import { RunManager, RunRequestError } from '../../src/server/runs/manager.ts';
import type { ProcessEntry } from '../../src/server/runs/process-tree.ts';
import type { RunSnapshot } from '../../src/shared/api.ts';
import {
  REPO,
  copyFixture,
  processesUnder,
  readRecord,
  runDirOf,
  sleep,
  stillRunning,
  treeOfRun,
  waitFor,
  waitForProcess
} from './helpers.ts';

/**
 * The acceptance test of the run adapter, against the real engine (runnerty 4.0.0-alpha.0) on a copy of
 * test/fixtures/run-project. Every case checks that the engine the Studio launched is closed.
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

/** Nothing of the run is left: no process of its tree, no run folder, no socket folder. */
async function expectClosed(id: string, tree: ProcessEntry[], socketDirs: string[]): Promise<void> {
  expect(await stillRunning(tree)).toEqual([]);
  expect(existsSync(runDirOf(project, id))).toBe(false);
  for (const dir of socketDirs) expect(existsSync(dir)).toBe(false);
}

beforeAll(() => {
  ({ project, remove } = copyFixture());
});

afterEach(async () => {
  await Promise.all(managers.splice(0).map(created => created.dispose()));
});

afterAll(async () => {
  // No engine of the test project survives the suite.
  const left = await waitFor(
    'no engine left',
    async () => ((await processesUnder(project.root)).length === 0 ? [] : undefined),
    10_000
  ).catch(async () => processesUnder(project.root));
  remove();
  expect(left).toEqual([]);
});

describe('acceptance', () => {
  it('1. a process that ends between two polls is reported end, with its times', async () => {
    const runs = manager({ pollIntervalMs: 3000 });
    const seen: RunSnapshot[] = [];
    runs.onRun(run => seen.push(run));
    const started = await runs.start({ chain: 'QUICK' });
    const socketDirs = readRecord(project, started.id).socketDirs;
    const tree = await treeOfRun(project, started.id);
    const run = (await runs.settled(started.id)) as RunSnapshot;

    expect(run.status).toBe('end');
    expect(run.observation).toBe('api');
    const echo = processOf(run, 'ECHO');
    expect(echo?.status).toBe('end');
    expect(echo?.startedAt).toMatch(/^\d{4}-/);
    expect(echo?.endedAt).toMatch(/^\d{4}-/);
    expect(echo?.msgOutput).toBe('hello\n');
    // It was never seen running: the engine's end is what was reported.
    expect(seen.flatMap(snapshot => snapshot.processes).some(process => process.status === 'running')).toBe(false);
    expect(run.exitCode).toBe(0);
    expect(run.exitSignal).toBeNull();
    expect(run.log?.some(line => line.text.includes('ECHO said hello'))).toBe(true);
    await expectClosed(run.id, tree, socketDirs);
  });

  it('2. a failing for_each row is marked on that row, the container counts it, the chain fails', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'ROWS' });
    const socketDirs = readRecord(project, started.id).socketDirs;
    const tree = await treeOfRun(project, started.id);
    const run = (await runs.settled(started.id)) as RunSnapshot;

    expect(run.status).toBe('error');
    expect(run.forEach).toHaveLength(1);
    const container = run.forEach[0];
    expect(container.id).toBe('PER_ROW');
    expect(container.from).toBe('GET_ROWS');
    expect(container.status).toBe('error');
    expect(container.total).toBe(3);
    expect(container.failed).toBe(1);
    expect(container.rows.map(row => [row.index, row.key, row.status])).toEqual([
      [0, 'A', 'end'],
      [1, 'B', 'error'],
      [2, 'C', 'end']
    ]);
    expect(container.rows[1].processes).toMatchObject([{ id: 'STEP', status: 'error' }]);
    expect(container.rows[0].processes).toMatchObject([{ id: 'STEP', status: 'end' }]);
    // What waits for the for_each to be finalized still runs.
    expect(processOf(run, 'SUMMARY')?.status).toBe('end');
    expect(run.processes.map(process => process.id)).toEqual(['GET_ROWS', 'SUMMARY']);
    await expectClosed(run.id, tree, socketDirs);
  });

  it('3. cancellation: the run is stopped and no process the Studio started is alive', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'SLOW' });
    const socketDirs = readRecord(project, started.id).socketDirs;
    await waitForProcess(runs, started.id, 'NAP', 'running');
    // The whole tree, read by the test: supervisor, engine, workers and the sleep itself.
    const tree = await waitFor('the sleep in the tree', async () => {
      const entries = await treeOfRun(project, started.id);
      return entries.some(entry => /(^|\/)sleep 60$/.test(entry.command)) ? entries : undefined;
    });
    expect(tree.length).toBeGreaterThanOrEqual(4);

    const stopped = await runs.stop(started.id);
    expect(stopped.status).toBe('stopped');
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('stopped');
    // (`stopped`, or `stopped-and` with what else is known when the engine exited before its last read)
    expect(run.reason).toMatch(/^Stopped from the Studio\./);
    expect(run.reasonCode).toMatch(/^stopped(-and)?$/);
    expect(processOf(run, 'NAP')?.status).toBe('stopped');
    expect(processOf(run, 'AFTER')?.status).toBe('stopped');
    await expectClosed(run.id, tree, socketDirs);
  });

  it('4. the engine dies midway: states become unknown, never end', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'SLOW' });
    const socketDirs = readRecord(project, started.id).socketDirs;
    await waitForProcess(runs, started.id, 'NAP', 'running');
    const tree = await treeOfRun(project, started.id);
    const supervisor = readRecord(project, started.id).pid;
    const engine = tree.find(entry => entry.ppid === supervisor);
    expect(engine).toBeDefined();
    process.kill((engine as ProcessEntry).pid, 'SIGKILL');

    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('unknown');
    expect(run.reason).toMatch(/exited/);
    // The same reason, translatable: a code, and how the engine exited as a part of its own.
    expect(run).toMatchObject({
      reason: 'The engine exited (code 1) before the Studio read the final state.',
      reasonCode: 'exited-before-final',
      reasonParams: { how: { code: 'exit-code', params: { code: '1' } } }
    });
    // The supervisor the Studio spawned reports the engine's death with code 1, not with a signal.
    expect(run.exitCode).toBe(1);
    expect(run.exitSignal).toBeNull();
    for (const id of ['NAP', 'AFTER']) {
      expect(processOf(run, id)?.status).toBe('unknown');
      expect(processOf(run, id)?.reason).toBeTruthy();
    }
    expect(run.processes.some(process => process.status === 'end')).toBe(false);
    await expectClosed(run.id, tree, socketDirs);
  });
});

describe('features', () => {
  it('outputs, a declared file, when, retries and custom values through env', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'FEATURES', customValues: { greeting: 'hi there' } });
    const run = (await runs.settled(started.id)) as RunSnapshot;

    expect(run.status).toBe('end');
    expect(run.customValues).toEqual({ greeting: 'hi there' });
    const produce = processOf(run, 'PRODUCE');
    expect(produce?.status).toBe('end');
    expect(produce?.outputs).toEqual({ said: 'hi there', size: '42' });
    expect(produce?.files).toHaveLength(1);
    const file = produce?.files?.[0];
    expect(file?.name).toBe('report');
    expect(path.isAbsolute(file?.path ?? '')).toBe(true);
    // The derived config made files.path absolute: the file is in the project, not in the run folder.
    expect(file?.path.startsWith(path.join(project.root, '.runnerty', 'files'))).toBe(true);
    expect(readFileSync(file?.path as string, 'utf8')).toBe('hi there');
    expect(processOf(run, 'NEVER')).toMatchObject({ status: 'ignored', reason: 'when' });
    expect(processOf(run, 'FLAKY')).toMatchObject({ status: 'end', retries: 2, retriesCount: 1 });
    expect(processOf(run, 'LAST')?.status).toBe('end');
  });

  it('until: what comes after is skipped', async () => {
    const runs = manager();
    const started = await runs.start({ chain: 'FEATURES', until: 'FLAKY', customValues: { greeting: 'x' } });
    const run = (await runs.settled(started.id)) as RunSnapshot;
    expect(run.status).toBe('end');
    expect(run.until).toBe('FLAKY');
    expect(processOf(run, 'PRODUCE')?.status).toBe('end');
    expect(processOf(run, 'FLAKY')?.status).toBe('end');
    expect(processOf(run, 'NEVER')).toMatchObject({ status: 'skipped', reason: 'until' });
    expect(processOf(run, 'LAST')).toMatchObject({ status: 'skipped', reason: 'until' });
  });

  it('preview parses the CLI text, rows included', async () => {
    const runs = manager();
    const rows = await runs.preview({ chain: 'ROWS' });
    expect(rows.error).toBeUndefined();
    expect(rows.runs).toEqual(['GET_ROWS', 'PER_ROW › STEP', 'SUMMARY']);
    expect(rows.skipped).toEqual([]);
    expect(rows.text).toContain('Runs (3)');

    const until = await runs.preview({ chain: 'FEATURES', until: 'FLAKY' });
    expect(until.runs).toEqual(['PRODUCE', 'FLAKY']);
    expect(until.skipped).toEqual(['NEVER', 'LAST']);

    const unknown = await runs.preview({ chain: 'NOPE' });
    expect(unknown.error).toMatch(/NOPE/);
    expect(unknown.runs).toEqual([]);
    const forEach = await runs.preview({ chain: 'ROWS', until: 'PER_ROW' });
    expect(forEach.error).toMatch(/for_each/);
  });

  it('refuses a request it cannot run, and leaves nothing behind', async () => {
    const runs = manager();
    const before = existsSync(path.join(project.studioDir, 'runs'))
      ? readdirSync(path.join(project.studioDir, 'runs'))
      : [];
    await expect(runs.start({ chain: 'NOPE' })).rejects.toBeInstanceOf(RunRequestError);
    await expect(runs.start({ chain: 'ROWS', until: 'PER_ROW' })).rejects.toThrow(/for_each/);
    await expect(runs.start({ chain: 'ROWS', until: 'STEP' })).rejects.toThrow(/rows/);
    await expect(runs.start({ chain: 'QUICK', until: 'NOPE' })).rejects.toThrow(/not in the chain/);
    await expect(
      runs.start({ chain: 'QUICK', customValues: ['a'] as unknown as Record<string, unknown> })
    ).rejects.toThrow(/customValues/);
    await expect(runs.start({ chain: 'QUICK,SLOW' })).rejects.toBeInstanceOf(RunRequestError);
    const after = existsSync(path.join(project.studioDir, 'runs'))
      ? readdirSync(path.join(project.studioDir, 'runs'))
      : [];
    expect(after).toEqual(before);
    expect(runs.list()).toEqual([]);
  });

  it('two runs at the same time do not collide', async () => {
    const runs = manager();
    const [a, b] = await Promise.all([runs.start({ chain: 'QUICK' }), runs.start({ chain: 'ROWS' })]);
    expect(a.id).not.toBe(b.id);
    const [runA, runB] = (await Promise.all([runs.settled(a.id), runs.settled(b.id)])) as RunSnapshot[];
    expect(runA.status).toBe('end');
    expect(runB.status).toBe('error');
    expect(
      runs
        .list()
        .map(run => run.id)
        .sort()
    ).toEqual([a.id, b.id].sort());
    expect(runs.list()[0].log).toBeUndefined();
    expect(runs.get(a.id)?.log?.length).toBeGreaterThan(0);
  });

  it('sweep ends an orphan engine left by a Studio that was killed', async () => {
    const helper = spawn(process.execPath, [path.join(REPO, 'test/runs/orphan-helper.ts'), JSON.stringify(project)], {
      cwd: REPO,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1' }
    });
    let output = '';
    helper.stdout.setEncoding('utf8').on('data', chunk => (output += chunk));
    const { id } = await waitFor('the orphan run', () => {
      const line = output.split('\n').find(item => item.startsWith('{'));
      return line ? (JSON.parse(line) as { id: string }) : undefined;
    });
    const record = readRecord(project, id);
    const tree = await waitFor('the sleep in the orphan tree', async () => {
      const entries = await treeOfRun(project, id);
      return entries.some(entry => /(^|\/)sleep 60$/.test(entry.command)) ? entries : undefined;
    });
    helper.kill('SIGKILL');
    await new Promise(resolve => helper.once('exit', resolve));
    await sleep(300);
    // The engine is orphaned: it is still there until a Studio sweeps it.
    expect((await stillRunning(tree)).length).toBeGreaterThan(0);

    const sweeper = manager();
    await sweeper.sweep();
    expect(await stillRunning(tree)).toEqual([]);
    // In the history as unknown, with why.
    const recorded = await sweeper.find(id);
    expect(recorded).toMatchObject({ id, chain: 'SLOW', status: 'unknown', observation: 'logs' });
    expect(recorded?.reason).toMatch(/Studio that started this run stopped/);
    expect(recorded?.reasonCode).toBe('orphan');
    expect(existsSync(runDirOf(project, id))).toBe(false);
    for (const dir of record.socketDirs) expect(existsSync(dir)).toBe(false);
  });
});
