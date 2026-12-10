import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileDoc, InspectResult, SaveResult, TestRunResult, ValidateResult } from '../../src/shared/api.ts';
import { hashText } from '../../src/server/documents.ts';
import { TxDeath } from '../../src/server/txsave.ts';
import { copyDemo, listenEvents, sleep, snapshotFiles, startStudio, waitFor, type Studio } from './helpers.ts';

/**
 * Phase 4: test files are created and removed by a save (anywhere inside the project but node_modules and
 * dot-folders; no plan names them), with the journal and rollback of every save, and a new test file of the draft
 * set can be run before it is saved.
 *
 * Most saves here pass `force: true`, which skips only the validation step: the rules of prepareSave apply as
 * always. The validation step resolves the whole set as drafts (validate.ts `resolveDrafts`), new and removed test
 * files included: the last test of the first block and the `/api/validate` block show a save without `force`.
 */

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

const NEW_TEST = 'tests/reset.test.json';
const RESET_TEST = JSON.stringify({
  chain: 'DEMO_RESET',
  tests: [
    {
      name: 'every step ends',
      simulate: { '*': {} },
      expect: { status: 'end' }
    }
  ]
});

const NEW_CHAIN_ID = 'chains/nightly/cleanup.json';
const NEW_CHAIN = JSON.stringify({
  id: 'NIGHTLY_CLEANUP',
  processes: [{ id: 'CLEAN', exec: { id: 'shell_default', command: 'echo clean' } }]
});
const NEW_TEST_IN_FOLDER = 'tests/nightly/cleanup.test.json';

function noShadowLeft(): void {
  const drafts = path.join(demo.dir, '.runnerty', 'studio', 'draft');
  expect(existsSync(drafts) ? readdirSync(drafts) : []).toEqual([]);
}

describe('save: create and remove test files', () => {
  it('creates a test file: on disk formatted like the other tests, a writable test document, one event; it runs', async () => {
    const stream = await listenEvents(studio);
    const res = await studio.api('POST', '/api/save', {
      files: [{ id: NEW_TEST, text: RESET_TEST, baseHash: null }],
      force: true
    });
    expect(res.status).toBe(200);
    const result = res.json as Extract<SaveResult, { ok: true }>;
    expect(result.ok).toBe(true);
    const file = path.join(demo.dir, NEW_TEST);
    const text = readFileSync(file, 'utf8');
    expect(await prettier.format(text, { ...(await prettier.resolveConfig(file)), filepath: file })).toBe(text);
    expect(statSync(file).mode & 0o777).toBe(
      statSync(path.join(demo.dir, 'tests', 'orders-pipeline.test.json')).mode & 0o777
    );
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({ id: NEW_TEST, kind: 'test', writable: true, hash: hashText(text) });
    expect((await docs()).find(doc => doc.id === NEW_TEST)).toMatchObject({ kind: 'test', writable: true });
    const run = (await studio.api('POST', '/api/tests/run', { files: [NEW_TEST] })).json as TestRunResult;
    expect(run).toMatchObject({ passed: 1, failed: 0 });
    expect(run.tests[0]).toMatchObject({ fileId: NEW_TEST, file, name: 'every step ends' });

    await sleep(800);
    const files = () => stream.events.filter(event => event.type === 'files');
    expect(files()).toHaveLength(1);
    expect(files()[0].changed.map((doc: FileDoc) => doc.id)).toEqual([NEW_TEST]);
    // the watcher sees it changed from outside afterwards
    writeFileSync(file, text.replace('every step ends', 'edited outside'));
    const edit = await waitFor(() => files()[1]);
    expect(edit.changed.map((doc: FileDoc) => doc.id)).toEqual([NEW_TEST]);
    stream.close();
  });

  it('creates test files anywhere inside the project, folders included', async () => {
    const ids = ['reset.test.json', 'chains/reset.test.json', 'checks/nightly/reset.test.json'];
    const res = await studio.api('POST', '/api/save', {
      files: ids.map(id => ({ id, text: RESET_TEST, baseHash: null })),
      force: true
    });
    expect(res.json.ok).toBe(true);
    expect(res.json.files.map((doc: FileDoc) => doc.id)).toEqual(ids);
    for (const id of ids) expect(existsSync(path.join(demo.dir, id)), id).toBe(true);
    const run = (await studio.api('POST', '/api/tests/run', { files: ids })).json as TestRunResult;
    expect(run.passed).toBe(3);
  });

  it('removes a test file: gone from disk and from the documents, one event', async () => {
    const stream = await listenEvents(studio);
    const test = (await docs()).find(doc => doc.id === 'tests/retries-and-timeouts.test.json')!;
    const res = await studio.api('POST', '/api/save', {
      files: [],
      remove: [{ id: test.id, baseHash: test.hash }],
      force: true
    });
    expect(res.json).toMatchObject({ ok: true, removed: [test.id] });
    expect(existsSync(test.path)).toBe(false);
    expect(readdirSync(path.join(demo.dir, 'tests')).filter(name => name.startsWith('.'))).toEqual([]);
    expect((await docs()).some(doc => doc.id === test.id)).toBe(false);
    await sleep(800);
    const files = stream.events.filter(event => event.type === 'files');
    expect(files).toHaveLength(1);
    expect(files[0].removed).toEqual([test.id]);
    stream.close();
  });

  it('refuses, writing nothing: paths outside, node_modules, dot-folders, not *.test.json, stale or existing files', async () => {
    const before = snapshotFiles(demo.dir);
    const all = await docs();
    const test = all.find(doc => doc.id === 'tests/orders-pipeline.test.json')!;
    const hostile: [string, number[], string?][] = [
      ['../x.test.json', [403]],
      [path.join(demo.dir, 'tests', 'abs.test.json'), [400]],
      ['node_modules/x.test.json', [403], 'forbidden-path'],
      ['.hidden/x.test.json', [403], 'forbidden-path'],
      ['tests/.x.test.json', [403], 'forbidden-path'],
      ['tests/../x.test.json', [403], 'bad-id'],
      ['.test.json', [400, 403]],
      // not a test name: a chain file, which the plan must name
      ['tests/x.json', [400], 'not-in-plan'],
      ['chains/x.json', [400], 'not-in-plan'],
      ['tests/x.test.txt', [400]]
    ];
    for (const [id, statuses, code] of hostile) {
      const res = await studio.api('POST', '/api/save', {
        files: [{ id, text: RESET_TEST, baseHash: null }],
        force: true
      });
      expect(statuses, `${id}: ${res.status} ${res.text}`).toContain(res.status);
      if (code) expect(res.json.code, id).toBe(code);
    }
    // a test file that exists: a conflict
    const exists = await studio.api('POST', '/api/save', {
      files: [{ id: test.id, text: RESET_TEST, baseHash: null }],
      force: true
    });
    expect(exists.json).toEqual({ ok: false, reason: 'conflict', conflicts: [{ id: test.id, diskHash: test.hash }] });
    // removing with a stale hash, or a test that is not there
    const stale = await studio.api('POST', '/api/save', {
      files: [],
      remove: [{ id: test.id, baseHash: hashText('what the user saw before') }],
      force: true
    });
    expect(stale.json).toEqual({ ok: false, reason: 'conflict', conflicts: [{ id: test.id, diskHash: test.hash }] });
    const gone = await studio.api('POST', '/api/save', {
      files: [],
      remove: [{ id: 'tests/none.test.json', baseHash: hashText('x') }],
      force: true
    });
    expect(gone.json).toMatchObject({ ok: false, reason: 'conflict' });
    for (const id of ['config.json', 'plan.json']) {
      const doc = all.find(item => item.id === id)!;
      const res = await studio.api('POST', '/api/save', {
        files: [],
        remove: [{ id, baseHash: doc.hash }],
        force: true
      });
      expect(res.status, id).toBe(403);
      expect(res.json.code).toBe('not-removable');
    }
    // a file on disk that is no document (under a dot-folder): not the Studio's to remove
    const res = await studio.api('POST', '/api/save', {
      files: [],
      remove: [
        { id: '.prettierrc.json', baseHash: hashText(readFileSync(path.join(demo.dir, '.prettierrc.json'), 'utf8')) }
      ],
      force: true
    });
    expect(res.status).toBe(403);
    expect(snapshotFiles(demo.dir)).toEqual(before);
  });

  it('without force: a new and a removed test file are saved, validated with the whole set', async () => {
    const created = await studio.api('POST', '/api/save', {
      files: [{ id: NEW_TEST, text: RESET_TEST, baseHash: null }]
    });
    expect(created.status, created.text).toBe(200);
    expect(created.json).toMatchObject({ ok: true, files: [{ id: NEW_TEST, kind: 'test' }] });
    expect(existsSync(path.join(demo.dir, NEW_TEST))).toBe(true);

    const test = (await docs()).find(doc => doc.id === 'tests/orders-pipeline.test.json')!;
    const removed = await studio.api('POST', '/api/save', {
      files: [],
      remove: [{ id: test.id, baseHash: test.hash }]
    });
    expect(removed.status, removed.text).toBe(200);
    expect(removed.json).toMatchObject({ ok: true, removed: [test.id] });
    expect(existsSync(test.path)).toBe(false);

    // The validation runs on the whole set: a new error of a chain in the same save refuses it, writing nothing.
    const before = snapshotFiles(demo.dir);
    const all = await docs();
    const plan = all.find(doc => doc.kind === 'plan')!;
    const other = all.find(doc => doc.id === 'tests/retries-and-timeouts.test.json')!;
    const json = JSON.parse(plan.text);
    json.chains.push({ chain_path: NEW_CHAIN_ID });
    const broken = await studio.api('POST', '/api/save', {
      files: [
        { id: plan.id, text: JSON.stringify(json), baseHash: plan.hash },
        { id: NEW_CHAIN_ID, text: NEW_CHAIN.replace('shell_default', 'shell_unknown'), baseHash: null },
        { id: NEW_TEST_IN_FOLDER, text: RESET_TEST, baseHash: null }
      ],
      remove: [{ id: other.id, baseHash: other.hash }]
    });
    expect(broken.json.reason).toBe('validation');
    expect(broken.json.newErrors[0]).toMatchObject({ code: 'unknown-executor', fileId: NEW_CHAIN_ID });
    expect(snapshotFiles(demo.dir)).toEqual(before);
    noShadowLeft();
  });
});

/**
 * A mixed set: the plan (0: write), a new chain (1: create, in a new folder), a new test (2: create, in a new
 * folder), a test removed (3), a chain removed (4).
 */
async function saveMixed(force = true): Promise<any> {
  const all = await docs();
  const plan = all.find(doc => doc.kind === 'plan')!;
  const reset = all.find(doc => doc.id === 'chains/demo-reset.json')!;
  const test = all.find(doc => doc.id === 'tests/retries-and-timeouts.test.json')!;
  const json = JSON.parse(plan.text);
  json.chains = [
    ...json.chains.filter((entry: any) => !entry.chain_path.includes('demo-reset')),
    { chain_path: NEW_CHAIN_ID }
  ];
  return (
    await studio.api('POST', '/api/save', {
      files: [
        { id: plan.id, text: JSON.stringify(json), baseHash: plan.hash },
        { id: NEW_CHAIN_ID, text: NEW_CHAIN, baseHash: null },
        {
          id: NEW_TEST_IN_FOLDER,
          text: JSON.stringify({ chain: 'NIGHTLY_CLEANUP', simulate: { CLEAN: {} } }),
          baseHash: null
        }
      ],
      remove: [
        { id: test.id, baseHash: test.hash },
        { id: reset.id, baseHash: reset.hash }
      ],
      force
    })
  ).json;
}

function nothingLeft(): void {
  for (const folder of ['chains', 'tests']) {
    expect(
      readdirSync(path.join(demo.dir, folder)).filter(file => file.startsWith('.')),
      folder
    ).toEqual([]);
  }
  expect(existsSync(path.join(demo.dir, 'chains', 'nightly'))).toBe(false);
  expect(existsSync(path.join(demo.dir, 'tests', 'nightly'))).toBe(false);
}

describe('a save with test files is one transaction', () => {
  it('the mixed set is written whole, and runnerty test runs the new test', async () => {
    const result = await saveMixed();
    expect(result.ok).toBe(true);
    // (in the order of the documents)
    expect(result.removed).toEqual(['chains/demo-reset.json', 'tests/retries-and-timeouts.test.json']);
    expect(existsSync(path.join(demo.dir, NEW_TEST_IN_FOLDER))).toBe(true);
    const run = (await studio.api('POST', '/api/tests/run', { files: [NEW_TEST_IN_FOLDER] })).json as TestRunResult;
    expect(run).toMatchObject({ passed: 1, failed: 0 });
  });

  it('the mixed set is written whole without force too (validated first)', async () => {
    const result = await saveMixed(false);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.removed).toEqual(['chains/demo-reset.json', 'tests/retries-and-timeouts.test.json']);
    expect(existsSync(path.join(demo.dir, NEW_TEST_IN_FOLDER))).toBe(true);
  });

  const steps: [string, () => object][] = [
    ['making the folders', () => ({ beforeFolders: () => Promise.reject(new Error('injected')) })],
    [
      'writing the temp file of the test (2)',
      () => ({ beforeWrite: (i: number) => (i === 2 ? Promise.reject(new Error('injected')) : undefined) })
    ],
    [
      'linking the new test (2)',
      () => ({ beforeRename: (i: number) => (i === 2 ? Promise.reject(new Error('injected')) : undefined) })
    ],
    [
      'the trash of the removed test (3)',
      () => ({ beforeRename: (i: number) => (i === 3 ? Promise.reject(new Error('injected')) : undefined) })
    ],
    [
      'the trash of the removed chain (4)',
      () => ({ beforeRename: (i: number) => (i === 4 ? Promise.reject(new Error('injected')) : undefined) })
    ]
  ];
  for (const [name, hooks] of steps) {
    it(`a failure at ${name} leaves the project exactly as it was`, async () => {
      await studio.close();
      studio = await startStudio(demo.project, { txHooks: hooks() as never });
      const before = snapshotFiles(demo.dir);
      expect(await saveMixed()).toEqual({ ok: false, reason: 'failed', error: 'injected', restored: true });
      expect(snapshotFiles(demo.dir)).toEqual(before);
      nothingLeft();
      expect(readdirSync(path.join(demo.dir, '.runnerty', 'studio', 'journal'))).toEqual([]);
    });
  }

  for (const k of [3, 4, 5]) {
    it(`death after ${k} of 5 steps: recovery at the next start undoes everything`, async () => {
      await studio.close();
      const before = snapshotFiles(demo.dir);
      studio = await startStudio(demo.project, {
        txHooks: {
          beforeRename: async (index, file) => {
            if (k === 5 && index === 4) {
              // the last step by hand (the chain to its trash name), then die before the end
              const dir = path.join(demo.dir, '.runnerty', 'studio', 'journal');
              const journal = JSON.parse(readFileSync(path.join(dir, readdirSync(dir)[0]), 'utf8'));
              renameSync(file, journal.files[4].temp);
              throw new TxDeath('killed');
            }
            if (index === k) throw new TxDeath('killed');
          }
        }
      });
      await expect(saveMixed()).resolves.toMatchObject({ error: expect.any(String) });
      await studio.close();
      studio = await startStudio(demo.project);
      expect(snapshotFiles(demo.dir)).toEqual(before);
      nothingLeft();
      const info = (await studio.api('GET', '/api/project')).json;
      expect(info.recovered.untouched).toEqual([]);
      expect(info.recovered.restored.length).toBe(k);
    });
  }
});

describe('running a new test file from the draft set', () => {
  it('runs it from a shadow copy, named by where it will be; nothing is written', async () => {
    const before = snapshotFiles(demo.dir);
    const draft = { id: NEW_TEST, text: RESET_TEST };
    const one = (await studio.api('POST', '/api/tests/run', { files: [NEW_TEST], drafts: [draft] }))
      .json as TestRunResult;
    expect(one).toMatchObject({ passed: 1, failed: 0 });
    expect(one.tests[0]).toMatchObject({
      fileId: NEW_TEST,
      file: path.join(demo.dir, NEW_TEST),
      name: 'every step ends'
    });
    expect(one.tests[0].result).toMatchObject({ chain: 'DEMO_RESET', status: 'end', not_simulated: [] });
    expect(JSON.stringify(one)).not.toContain('.runnerty/studio');
    // without `files`: every test file, the new one included
    const all = (await studio.api('POST', '/api/tests/run', { drafts: [draft] })).json as TestRunResult;
    expect(all.tests.filter(test => test.fileId === NEW_TEST)).toHaveLength(1);
    expect(all.tests.length).toBe(10);
    expect(snapshotFiles(demo.dir)).toEqual(before);
    noShadowLeft();
  });

  it('a new test of a new chain of the same draft set; a removed test is not run', async () => {
    const all = await docs();
    const plan = all.find(doc => doc.kind === 'plan')!;
    const json = JSON.parse(plan.text);
    json.chains.push({ chain_path: NEW_CHAIN_ID });
    const drafts = [
      { id: plan.id, text: JSON.stringify(json) },
      { id: NEW_CHAIN_ID, text: NEW_CHAIN },
      {
        id: NEW_TEST_IN_FOLDER,
        text: JSON.stringify({
          chain: 'NIGHTLY_CLEANUP',
          simulate: { CLEAN: { msg_output: 'ok' } },
          expect: { processes: { CLEAN: { msg_output: 'ok' } } }
        })
      }
    ];
    const run = (
      await studio.api('POST', '/api/tests/run', {
        drafts,
        removed: ['tests/retries-and-timeouts.test.json', 'tests/customer-segments.test.json']
      })
    ).json as TestRunResult;
    expect(run.error).toBeUndefined();
    expect([...new Set(run.tests.map(test => test.fileId))].sort()).toEqual([
      NEW_TEST_IN_FOLDER,
      'tests/orders-pipeline.test.json'
    ]);
    expect(run.tests.find(test => test.fileId === NEW_TEST_IN_FOLDER)).toMatchObject({
      passed: true,
      file: path.join(demo.dir, NEW_TEST_IN_FOLDER)
    });
    const removed = await studio.api('POST', '/api/tests/run', {
      files: ['tests/customer-segments.test.json'],
      removed: ['tests/customer-segments.test.json']
    });
    expect(removed.status).toBe(404);
    noShadowLeft();
  });

  it('refuses hostile ids of a new test draft', async () => {
    for (const id of ['../x.test.json', 'node_modules/x.test.json', '.hidden/x.test.json', 'tests/../../x.test.json']) {
      const res = await studio.api('POST', '/api/tests/run', { drafts: [{ id, text: RESET_TEST }] });
      expect([400, 403], `${id}: ${res.text}`).toContain(res.status);
    }
    const twice = await studio.api('POST', '/api/tests/run', {
      drafts: [
        { id: NEW_TEST, text: RESET_TEST },
        { id: NEW_TEST, text: RESET_TEST }
      ]
    });
    expect(twice.status).toBe(400);
    noShadowLeft();
  });
});

describe('validating a draft set with test files', () => {
  it('a new test file is no refusal: the result is the disk one, nothing is written', async () => {
    const before = snapshotFiles(demo.dir);
    const disk = (await studio.api('POST', '/api/validate', { drafts: [] })).json as ValidateResult;
    const res = await studio.api('POST', '/api/validate', { drafts: [{ id: NEW_TEST, text: RESET_TEST }] });
    expect(res.status, res.text).toBe(200);
    expect(res.json as ValidateResult).toEqual(disk);
    const inspect = await studio.api('POST', '/api/inspect', { drafts: [{ id: NEW_TEST, text: RESET_TEST }] });
    expect(inspect.status, inspect.text).toBe(200);
    expect((inspect.json as InspectResult).error).toBeUndefined();
    expect(snapshotFiles(demo.dir)).toEqual(before);
    noShadowLeft();
  });

  it('a removed test file is no refusal: the result is the disk one, nothing is removed', async () => {
    const before = snapshotFiles(demo.dir);
    const disk = (await studio.api('POST', '/api/validate', { drafts: [] })).json as ValidateResult;
    const res = await studio.api('POST', '/api/validate', {
      drafts: [],
      removed: ['tests/orders-pipeline.test.json']
    });
    expect(res.status, res.text).toBe(200);
    expect(res.json as ValidateResult).toEqual(disk);
    // drafted and removed at once is still a bad request
    const both = await studio.api('POST', '/api/validate', {
      drafts: [{ id: 'tests/orders-pipeline.test.json', text: RESET_TEST }],
      removed: ['tests/orders-pipeline.test.json']
    });
    expect(both.status).toBe(400);
    expect(snapshotFiles(demo.dir)).toEqual(before);
    noShadowLeft();
  });
});
