import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileDoc, SaveResult } from '../../src/shared/api.ts';
import { hashText } from '../../src/server/documents.ts';
import { TxDeath } from '../../src/server/txsave.ts';
import { copyDemo, listenEvents, sleep, snapshotFiles, startStudio, waitFor, type Studio } from './helpers.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;

beforeEach(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
});

afterEach(async () => {
  await studio?.close();
  demo?.remove();
});

async function docs(): Promise<FileDoc[]> {
  return (await studio.api('GET', '/api/documents')).json.files;
}

function cli(args: string[]): { code: number; json: any } {
  try {
    const out = execFileSync(process.execPath, [demo.project.runnertyBin, ...args, '--json'], {
      cwd: demo.dir,
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
      encoding: 'utf8'
    });
    return { code: 0, json: JSON.parse(out) };
  } catch (error) {
    return {
      code: (error as { status: number }).status,
      json: JSON.parse(String((error as { stdout: string }).stdout))
    };
  }
}

const NEW_ID = 'chains/nightly/cleanup.json';
const NEW_CHAIN = JSON.stringify({
  id: 'NIGHTLY_CLEANUP',
  name: 'Nightly cleanup',
  processes: [{ id: 'CLEAN', exec: { id: 'shell_default', command: 'echo clean' } }]
});

function planText(plan: FileDoc, change: (chains: { chain_path: string }[]) => { chain_path: string }[]): string {
  const json = JSON.parse(plan.text);
  json.chains = change(json.chains);
  return JSON.stringify(json);
}

describe('save: create and remove chain files', () => {
  it('creates a chain with the plan entry: files on disk, validate clean, inspect lists it, one event', async () => {
    const stream = await listenEvents(studio);
    const plan = (await docs()).find(doc => doc.kind === 'plan')!;
    const res = await studio.api('POST', '/api/save', {
      files: [
        { id: plan.id, text: planText(plan, chains => [...chains, { chain_path: NEW_ID }]), baseHash: plan.hash },
        { id: NEW_ID, text: NEW_CHAIN, baseHash: null }
      ]
    });
    expect(res.status).toBe(200);
    const result = res.json as Extract<SaveResult, { ok: true }>;
    expect(result.ok).toBe(true);
    const file = path.join(demo.dir, NEW_ID);
    const text = readFileSync(file, 'utf8');
    // Formatted like the other chain files (Prettier-stable), with their mode.
    expect(await prettier.format(text, { ...(await prettier.resolveConfig(file)), filepath: file })).toBe(text);
    expect(statSync(file).mode & 0o777).toBe(statSync(path.join(demo.dir, 'chains', 'demo-reset.json')).mode & 0o777);
    expect(result.files.map(doc => doc.id)).toEqual([plan.id, NEW_ID]);
    expect(result.files[1]).toMatchObject({ kind: 'chain', hash: hashText(text), writable: true });
    expect(cli(['validate']).code).toBe(0);
    expect(cli(['inspect']).json.chains.map((chain: { id: string }) => chain.id)).toContain('NIGHTLY_CLEANUP');

    // The watcher does not announce it again, and then sees an edit of the created file from outside.
    await sleep(800);
    const files = () => stream.events.filter(event => event.type === 'files');
    expect(files()).toHaveLength(1);
    expect(
      files()[0]
        .changed.map((doc: FileDoc) => doc.id)
        .sort()
    ).toEqual([NEW_ID, plan.id].sort());
    writeFileSync(file, text.replace('Nightly cleanup', 'Edited outside'));
    const edit = await waitFor(() => files()[1]);
    expect(edit.changed.map((doc: FileDoc) => doc.id)).toEqual([NEW_ID]);
    stream.close();
  });

  it('removes a chain with the plan edit, and the watcher stops announcing it', async () => {
    const stream = await listenEvents(studio);
    const all = await docs();
    const plan = all.find(doc => doc.kind === 'plan')!;
    const reset = all.find(doc => doc.id === 'chains/demo-reset.json')!;
    const res = await studio.api('POST', '/api/save', {
      files: [
        {
          id: plan.id,
          text: planText(plan, chains => chains.filter(entry => !entry.chain_path.includes('demo-reset'))),
          baseHash: plan.hash
        }
      ],
      remove: [{ id: reset.id, baseHash: reset.hash }]
    });
    expect(res.json.ok).toBe(true);
    expect(res.json.removed).toEqual([reset.id]);
    expect(existsSync(reset.path)).toBe(false);
    expect(readdirSync(path.join(demo.dir, 'chains')).filter(name => name.startsWith('.'))).toEqual([]);
    expect(cli(['validate']).code).toBe(0);
    expect((await docs()).some(doc => doc.id === reset.id)).toBe(false);
    await sleep(800);
    const files = stream.events.filter(event => event.type === 'files');
    expect(files).toHaveLength(1);
    expect(files[0].removed).toEqual([reset.id]);
    stream.close();
  });

  it('refuses, writing nothing: a creation the plan does not name, a removal it still names, stale members', async () => {
    const before = snapshotFiles(demo.dir);
    const all = await docs();
    const plan = all.find(doc => doc.kind === 'plan')!;
    const reset = all.find(doc => doc.id === 'chains/demo-reset.json')!;

    const unnamed = await studio.api('POST', '/api/save', { files: [{ id: NEW_ID, text: NEW_CHAIN, baseHash: null }] });
    expect(unnamed.status).toBe(400);
    expect(unnamed.json.code).toBe('not-in-plan');

    const named = await studio.api('POST', '/api/save', {
      files: [],
      remove: [{ id: reset.id, baseHash: reset.hash }]
    });
    expect(named.status).toBe(400);
    expect(named.json.code).toBe('still-in-plan');

    for (const id of ['config.json', 'plan.json']) {
      const doc = all.find(item => item.id === id)!;
      const res = await studio.api('POST', '/api/save', { files: [], remove: [{ id, baseHash: doc.hash }] });
      expect(res.status, id).toBe(403);
    }

    // A conflict on any member: nothing is written.
    const stale = await studio.api('POST', '/api/save', {
      files: [
        { id: plan.id, text: planText(plan, chains => [...chains, { chain_path: NEW_ID }]), baseHash: plan.hash },
        { id: NEW_ID, text: NEW_CHAIN, baseHash: null }
      ],
      remove: [{ id: reset.id, baseHash: hashText('what the user saw before') }]
    });
    expect(stale.json).toEqual({ ok: false, reason: 'conflict', conflicts: [{ id: reset.id, diskHash: reset.hash }] });

    // Creating a chain that exists by now is a conflict.
    const exists = await studio.api('POST', '/api/save', {
      files: [{ id: reset.id, text: NEW_CHAIN, baseHash: null }]
    });
    expect(exists.json).toMatchObject({ ok: false, reason: 'conflict', conflicts: [{ id: reset.id }] });

    // A new error of validate in the new file: refused with its future id.
    const broken = await studio.api('POST', '/api/save', {
      files: [
        { id: plan.id, text: planText(plan, chains => [...chains, { chain_path: NEW_ID }]), baseHash: plan.hash },
        { id: NEW_ID, text: NEW_CHAIN.replace('shell_default', 'shell_unknown'), baseHash: null }
      ]
    });
    expect(broken.json.reason).toBe('validation');
    expect(broken.json.newErrors[0]).toMatchObject({ code: 'unknown-executor', fileId: NEW_ID });

    // Hostile ids for a creation.
    for (const id of ['../outside.json', path.join(demo.dir, 'x.json'), 'node_modules/x.json', '.git/x.json']) {
      const res = await studio.api('POST', '/api/save', { files: [{ id, text: '{}', baseHash: null }] });
      expect([400, 403], id).toContain(res.status);
    }
    expect(snapshotFiles(demo.dir)).toEqual(before);
    expect(existsSync(path.join(demo.dir, 'chains', 'nightly'))).toBe(false);
  });
});

describe('save failures with a creation and a removal', () => {
  const steps: [string, (fail: (index: number) => boolean) => object][] = [
    ['making the folders', () => ({ beforeFolders: () => Promise.reject(new Error('injected')) })],
    [
      'writing temp 0',
      fail => ({ beforeWrite: (i: number) => (fail(i) ? Promise.reject(new Error('injected')) : undefined) })
    ],
    [
      'rename 0 (plan)',
      () => ({ beforeRename: (i: number) => (i === 0 ? Promise.reject(new Error('injected')) : undefined) })
    ],
    [
      'link 1 (create)',
      () => ({ beforeRename: (i: number) => (i === 1 ? Promise.reject(new Error('injected')) : undefined) })
    ],
    [
      'trash 2 (remove)',
      () => ({ beforeRename: (i: number) => (i === 2 ? Promise.reject(new Error('injected')) : undefined) })
    ]
  ];

  async function saveAll(): Promise<any> {
    const all = await docs();
    const plan = all.find(doc => doc.kind === 'plan')!;
    const reset = all.find(doc => doc.id === 'chains/demo-reset.json')!;
    return (
      await studio.api('POST', '/api/save', {
        files: [
          {
            id: plan.id,
            text: planText(plan, chains => [
              ...chains.filter(entry => !entry.chain_path.includes('demo-reset')),
              { chain_path: NEW_ID }
            ]),
            baseHash: plan.hash
          },
          { id: NEW_ID, text: NEW_CHAIN, baseHash: null }
        ],
        remove: [{ id: reset.id, baseHash: reset.hash }]
      })
    ).json;
  }

  for (const [name, hooks] of steps) {
    it(`a failure at ${name} leaves the project exactly as it was`, async () => {
      await studio.close();
      studio = await startStudio(demo.project, { txHooks: hooks(index => index === 0) as never });
      const before = snapshotFiles(demo.dir);
      const result = await saveAll();
      expect(result).toEqual({ ok: false, reason: 'failed', error: 'injected', restored: true });
      expect(snapshotFiles(demo.dir)).toEqual(before);
      expect(existsSync(path.join(demo.dir, 'chains', 'nightly'))).toBe(false);
      expect(readdirSync(path.join(demo.dir, 'chains')).filter(file => file.startsWith('.'))).toEqual([]);
      expect(readdirSync(path.join(demo.dir, '.runnerty', 'studio', 'journal'))).toEqual([]);
    });
  }

  for (const k of [1, 2, 3]) {
    it(`death after ${k} of 3 steps: recovery at the next start undoes everything`, async () => {
      await studio.close();
      const before = snapshotFiles(demo.dir);
      studio = await startStudio(demo.project, {
        txHooks: {
          beforeRename: index => {
            if (index === k) throw new TxDeath('killed');
          }
        }
      });
      // k = 3: every step done, the journal not yet deleted.
      if (k === 3) {
        await studio.close();
        studio = await startStudio(demo.project, {
          txHooks: {
            beforeRename: async (index, file) => {
              if (index !== 2) return;
              // Do the last step by hand (move the file to its trash name) and die before the end.
              const dir = path.join(demo.dir, '.runnerty', 'studio', 'journal');
              const journal = JSON.parse(readFileSync(path.join(dir, readdirSync(dir)[0]), 'utf8'));
              const { renameSync } = await import('node:fs');
              renameSync(file, journal.files[2].temp);
              throw new TxDeath('killed');
            }
          }
        });
      }
      await expect(saveAll()).resolves.toMatchObject({ error: expect.any(String) });
      await studio.close();
      studio = await startStudio(demo.project);
      expect(snapshotFiles(demo.dir)).toEqual(before);
      expect(existsSync(path.join(demo.dir, 'chains', 'nightly'))).toBe(false);
      expect(readdirSync(path.join(demo.dir, 'chains')).filter(file => file.startsWith('.'))).toEqual([]);
      const info = (await studio.api('GET', '/api/project')).json;
      expect(info.recovered.untouched).toEqual([]);
      expect(info.recovered.restored.length).toBe(k);
    });
  }
});
