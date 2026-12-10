import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunSnapshot } from '../../src/shared/api.ts';
import { studioDirOf, type ProjectContext } from '../../src/server/context.ts';
import { listProcesses, stillRunning, treeOf, type ProcessEntry } from '../../src/server/runs/process-tree.ts';
import type { RunRecord } from '../../src/server/runs/run.ts';
import type { RunManager } from '../../src/server/runs/manager.ts';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURE = path.join(REPO, 'test/fixtures/run-project');
export const RUNNERTY_BIN = path.join(REPO, 'node_modules/runnerty/dist/index.js');

/** A copy of the fixture under `<repo>/.tmp/<random>/` (node_modules is found walking up). */
export function copyFixture(): { project: ProjectContext; remove: () => void } {
  mkdirSync(path.join(REPO, '.tmp'), { recursive: true });
  const root = realpathSync(mkdtempSync(path.join(REPO, '.tmp', 'run-')));
  cpSync(FIXTURE, root, { recursive: true });
  const project: ProjectContext = {
    root,
    configPath: path.join(root, 'config.json'),
    planPath: path.join(root, 'plan.json'),
    envFile: null,
    runnertyBin: RUNNERTY_BIN,
    engineVersion: '4.0.0-alpha.0',
    studioDir: studioDirOf(root)
  };
  return { project, remove: () => rmSync(root, { recursive: true, force: true }) };
}

export const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export async function waitFor<T>(
  what: string,
  probe: () => T | undefined | Promise<T | undefined>,
  timeoutMs = 30_000
): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await sleep(50);
  }
}

export function runDirOf(project: ProjectContext, id: string): string {
  return path.join(project.studioDir, 'runs', id);
}

export function readRecord(project: ProjectContext, id: string): RunRecord {
  return JSON.parse(readFileSync(path.join(runDirOf(project, id), 'run.json'), 'utf8')) as RunRecord;
}

/** The spawned process of a run and all its descendants, read with ps by the test itself. */
export async function treeOfRun(project: ProjectContext, id: string): Promise<ProcessEntry[]> {
  const record = await waitFor('the pid of the run', () => {
    try {
      const value = readRecord(project, id);
      return value.pid ? value : undefined;
    } catch {
      return undefined;
    }
  });
  return treeOf(await listProcesses(), record.pid as number);
}

export async function waitForProcess(
  manager: RunManager,
  id: string,
  processId: string,
  status: string
): Promise<RunSnapshot> {
  return waitFor(`${processId} ${status}`, () => {
    const run = manager.get(id);
    return run?.processes.find(process => process.id === processId)?.status === status ? run : undefined;
  });
}

/** Processes on the machine whose command line names this folder (engines of the test project). */
export async function processesUnder(root: string): Promise<ProcessEntry[]> {
  return (await listProcesses()).filter(entry => entry.command.includes(root) && entry.pid !== process.pid);
}

export { stillRunning };
