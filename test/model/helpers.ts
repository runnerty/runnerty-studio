import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import type { FileKind } from '../../src/shared/api.ts';
import type { ProjectDocument } from '../../src/shared/model/index.ts';

export const REPO = path.resolve(import.meta.dirname, '../..');
export const DEMO = path.join(REPO, 'test/fixtures/demo');
export const PLAN_REFERENCE = path.join(REPO, 'test/fixtures/plan-reference');
const RUNNERTY = path.join(REPO, 'node_modules/.bin/runnerty');
const PRETTIER_CONFIG = JSON.parse(fs.readFileSync(path.join(DEMO, '.prettierrc.json'), 'utf8')) as prettier.Options;

export interface FixtureChain {
  /** Project folder. */
  project: string;
  /** Relative to the project. */
  fileId: string;
  text: string;
  id: string;
}

export function fixtureChains(project: string): FixtureChain[] {
  const folder = path.join(project, 'chains');
  return fs
    .readdirSync(folder)
    .filter(name => name.endsWith('.json'))
    .sort()
    .map(name => {
      const text = fs.readFileSync(path.join(folder, name), 'utf8');
      return { project, fileId: `chains/${name}`, text, id: (JSON.parse(text) as { id: string }).id };
    });
}

export const allFixtureChains = (): FixtureChain[] => [...fixtureChains(DEMO), ...fixtureChains(PLAN_REFERENCE)];

/** The documents of a fixture project, as the server would give them. */
export function projectDocuments(project: string): ProjectDocument[] {
  const documents: ProjectDocument[] = [];
  const add = (id: string, kind: FileKind): void => {
    documents.push({ id, kind, text: fs.readFileSync(path.join(project, id), 'utf8'), path: path.join(project, id) });
  };
  add('config.json', 'config');
  add('plan.json', 'plan');
  for (const chain of fixtureChains(project)) add(chain.fileId, 'chain');
  const tests = path.join(project, 'tests');
  if (fs.existsSync(tests)) {
    for (const name of fs
      .readdirSync(tests)
      .filter(file => file.endsWith('.test.json'))
      .sort())
      add(`tests/${name}`, 'test');
  }
  return documents;
}

export async function prettierFormat(text: string, fileId: string): Promise<string> {
  return prettier.format(text, { ...PRETTIER_CONFIG, filepath: path.join(DEMO, fileId) });
}

/** A copy of a fixture project in `<repo>/.tmp/<random>/`, with its `.env`. */
export function tempProject(project: string): string {
  const folder = path.join(REPO, '.tmp', `model-${randomBytes(6).toString('hex')}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.cpSync(project, folder, { recursive: true });
  const example = path.join(folder, '.env.example');
  if (fs.existsSync(example)) fs.copyFileSync(example, path.join(folder, '.env'));
  return folder;
}

export function removeTemp(folder: string): void {
  if (folder.startsWith(path.join(REPO, '.tmp'))) fs.rmSync(folder, { recursive: true, force: true });
}

export function runnerty<T>(folder: string, args: string[]): T {
  const result = spawnSync(RUNNERTY, args, {
    cwd: folder,
    encoding: 'utf8',
    env: { ...process.env, NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
    timeout: 60_000
  });
  if (!result.stdout) throw new Error(`runnerty ${args.join(' ')} gave nothing: ${result.stderr}`);
  return JSON.parse(result.stdout) as T;
}

/** The lines of `after` that are not in `before` and the reverse (a plain line diff, by LCS). */
export function changedLines(before: string, after: string): { removed: string[]; added: string[] } {
  const a = before.split('\n');
  const b = after.split('\n');
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  while (i < a.length) removed.push(a[i++]);
  while (j < b.length) added.push(b[j++]);
  return { removed, added };
}

/** A deterministic random generator (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
