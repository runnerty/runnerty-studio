import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExplainResult, FileDoc, InspectResult, TestRunResult, ValidateResult } from '../../src/shared/api.ts';
import { copyDemo, envValues, snapshotFiles, startStudio, type Studio } from './helpers.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;
let docs: FileDoc[];

beforeAll(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
  docs = (await studio.api('GET', '/api/documents')).json.files;
});

afterAll(async () => {
  await studio?.close();
  demo?.remove();
});

const doc = (id: string): FileDoc => docs.find(item => item.id === id)!;

/** The plan with one more chain_path. */
function planWith(...references: string[]): string {
  const json = JSON.parse(doc('plan.json').text);
  for (const reference of references) json.chains.push({ chain_path: reference });
  return JSON.stringify(json, null, 2) + '\n';
}

function planWithout(reference: string): string {
  const json = JSON.parse(doc('plan.json').text);
  json.chains = json.chains.filter((entry: { chain_path: string }) => entry.chain_path !== reference);
  return JSON.stringify(json, null, 2) + '\n';
}

const NEW_CHAIN = JSON.stringify(
  {
    id: 'NIGHTLY_CLEANUP',
    name: 'Nightly cleanup',
    processes: [{ id: 'CLEAN', exec: { id: 'shell_unknown', command: 'echo clean' } }]
  },
  null,
  2
);

function noShadowLeft(): void {
  const drafts = path.join(demo.dir, '.runnerty', 'studio', 'draft');
  expect(existsSync(drafts) ? readdirSync(drafts) : []).toEqual([]);
}

/** Every string of a JSON answer, as text. */
function expectNoEnvValues(text: string): void {
  // (a value written in the project's files or paths cannot be told apart from them: the redactor leaves it)
  const shown = docs.map(item => `${item.text}${item.path}`).join('\n') + demo.dir;
  const secrets = envValues(demo.dir).filter(value => value.length >= 3 && !shown.includes(value));
  expect(secrets).toContain('change-me-demo-key');
  expect(secrets.filter(value => text.includes(value))).toEqual([]);
}

describe('draft sets with new and removed chain files', () => {
  it('a new chain validates, and its diagnostic comes back with the id it will have', async () => {
    const before = snapshotFiles(demo.dir);
    const res = await studio.api('POST', '/api/validate', {
      drafts: [
        { id: 'plan.json', text: planWith('chains/nightly/cleanup.json') },
        { id: 'chains/nightly/cleanup.json', text: NEW_CHAIN }
      ]
    });
    expect(res.status).toBe(200);
    const result = res.json as ValidateResult;
    expect(result.error).toBeUndefined();
    const unknown = result.diagnostics.find(item => item.code === 'unknown-executor')!;
    expect(unknown).toMatchObject({ level: 'error', fileId: 'chains/nightly/cleanup.json', chain: 'NIGHTLY_CLEANUP' });
    expect(unknown.file).toBe(path.join(demo.dir, 'chains', 'nightly', 'cleanup.json'));
    expect(res.text).not.toContain('.runnerty/studio');
    const disk = (await studio.api('POST', '/api/validate', { drafts: [] })).json as ValidateResult;
    expect(result.chains).toBe(disk.chains + 1);
    expect(snapshotFiles(demo.dir)).toEqual(before);
    expect(existsSync(path.join(demo.dir, 'chains', 'nightly'))).toBe(false);
    noShadowLeft();
  });

  it('a new chain is inspected through the shadow, with its future file id', async () => {
    const result = (
      await studio.api('POST', '/api/inspect', {
        drafts: [
          { id: 'plan.json', text: planWith('chains/cleanup.json') },
          { id: 'chains/cleanup.json', text: NEW_CHAIN.replace('shell_unknown', 'shell_default') }
        ]
      })
    ).json as InspectResult;
    const chain = result.chains.find(item => item.id === 'NIGHTLY_CLEANUP')!;
    expect(chain.fileId).toBe('chains/cleanup.json');
    expect(chain.file).toBe(path.join(demo.dir, 'chains', 'cleanup.json'));
    noShadowLeft();
  });

  it('a removed chain disappears from inspect', async () => {
    const result = (
      await studio.api('POST', '/api/inspect', {
        drafts: [{ id: 'plan.json', text: planWithout('chains/demo-reset.json') }],
        removed: ['chains/demo-reset.json']
      })
    ).json as InspectResult;
    expect(result.error).toBeUndefined();
    expect(result.chains.map(chain => chain.id)).not.toContain('DEMO_RESET');
    expect(result.chains.map(chain => chain.id)).toContain('ORDERS_PIPELINE');
  });

  it('a removed chain that the drafted plan still names is reported as missing, at its real path', async () => {
    const result = (await studio.api('POST', '/api/validate', { drafts: [], removed: ['chains/demo-reset.json'] }))
      .json as ValidateResult;
    const missing = result.diagnostics.find(item => item.level === 'error')!;
    expect(missing).toBeTruthy();
    expect(JSON.stringify(result)).toContain(path.join(demo.dir, 'chains', 'demo-reset.json'));
    expect(JSON.stringify(result)).not.toContain('.runnerty/studio');
  });

  it('refuses hostile ids for a new file, and removing what is not a chain or test file', async () => {
    writeFileSync(path.join(demo.dir, '..', 'outside.json'), '{}');
    mkdirSync(path.join(demo.dir, '..', 'elsewhere'), { recursive: true });
    symlinkSync(path.join(demo.dir, '..', 'elsewhere'), path.join(demo.dir, 'linked'));
    const hostile = [
      '../outside.json',
      path.join(demo.dir, 'chains', 'abs.json'),
      'linked/new.json',
      'linked/deeper/new.json',
      'chains/../../outside.json',
      'chains/./x.json',
      'node_modules/x.json',
      '.runnerty/x.json',
      'chains/.hidden.json',
      'tests/.hidden.test.json',
      'node_modules/x.test.json',
      '.test.json',
      'chains/x.txt',
      'package.json',
      ''
    ];
    for (const id of hostile) {
      const res = await studio.api('POST', '/api/validate', { drafts: [{ id, text: '{}' }] });
      expect([400, 403, 404], id).toContain(res.status);
    }
    for (const id of ['config.json', 'plan.json', 'chains/none.json', 'tests/none.test.json']) {
      const res = await studio.api('POST', '/api/validate', { drafts: [], removed: [id] });
      expect([403, 404], id).toContain(res.status);
    }
    expect(readdirSync(path.join(demo.dir, '..', 'elsewhere'))).toEqual([]);
  });
});

describe('explain on a draft', () => {
  it('explains a drafted schedule, clamps next and keeps GET for the disk', async () => {
    const chain = doc('chains/customer-segments.json');
    const draft = chain.text.replace('"0 7 * * 1-5"', '"30 9 * * *"');
    const res = await studio.api('POST', '/api/explain', {
      chain: 'CUSTOMER_SEGMENTS',
      next: 500,
      drafts: [{ id: chain.id, text: draft }]
    });
    const result = res.json as ExplainResult;
    expect(result.error).toBeUndefined();
    expect(result.requested).toBe(100);
    expect(result.limit).toBe(100);
    expect(result.triggers[0].description).toContain('30 9 * * *');
    expect(result.triggers[0].occurrences).toHaveLength(100);
    expect(result.file).toBe(chain.path);
    expect(res.text).not.toContain('.runnerty/studio');
    const disk = (await studio.api('POST', '/api/explain', { chain: 'CUSTOMER_SEGMENTS', next: 0 }))
      .json as ExplainResult;
    expect(disk.requested).toBe(1);
    expect(disk.triggers[0].occurrences).toHaveLength(1);
    expect(disk.triggers[0].description).toContain('0 7 * * 1-5');
    expect((await studio.api('POST', '/api/explain', {})).status).toBe(400);
    noShadowLeft();
  });
});

describe('runnerty test on the disk and on drafts', () => {
  it('the fixture as on disk: 9 cases pass, each with its file id', async () => {
    const res = await studio.api('POST', '/api/tests/run', {});
    const result = res.json as TestRunResult;
    expect(result.error).toBeUndefined();
    expect(result.failed).toBe(0);
    expect(result.passed).toBe(result.tests.length);
    expect(result.passed).toBe(9);
    for (const test of result.tests) {
      expect(test.fileId).toMatch(/^tests\/.+\.test\.json$/);
      expect(test.file).toBe(path.join(demo.dir, test.fileId!));
    }
    expect(res.text).not.toContain('"output"');
    expectNoEnvValues(res.text);
  });

  it('a chain draft that renames a process fails its tests; the matching test draft passes again', async () => {
    const chain = doc('chains/customer-segments.json');
    const test = doc('tests/customer-segments.test.json');
    const renamed = chain.text.split('"SEGMENT"').join('"SEGMENTX"').split('@OUT(SEGMENT,').join('@OUT(SEGMENTX,');
    const files = ['tests/customer-segments.test.json'];
    const broken = (await studio.api('POST', '/api/tests/run', { files, drafts: [{ id: chain.id, text: renamed }] }))
      .json as TestRunResult;
    expect(broken.error).toBeUndefined();
    expect(broken.failed).toBeGreaterThan(0);
    expect(broken.tests.every(item => item.fileId === test.id)).toBe(true);
    expect(JSON.stringify(broken)).not.toContain('.runnerty/studio');

    const fixed = (
      await studio.api('POST', '/api/tests/run', {
        files,
        drafts: [
          { id: chain.id, text: renamed },
          { id: test.id, text: test.text.split('"SEGMENT"').join('"SEGMENTX"') }
        ]
      })
    ).json as TestRunResult;
    expect(fixed.error).toBeUndefined();
    expect(fixed.failed).toBe(0);
    expect(fixed.passed).toBe(fixed.tests.length);
    // The drafted test file is named by its real path.
    expect(fixed.tests.every(item => item.file === test.path && item.fileId === test.id)).toBe(true);
    noShadowLeft();
  });

  it('--name filters cases; a bad request is refused; a fatal error is an answer', async () => {
    const named = (
      await studio.api('POST', '/api/tests/run', { files: ['tests/customer-segments.test.json'], name: 'no customers' })
    ).json as TestRunResult;
    expect(named.tests).toHaveLength(1);
    expect(named.skipped).toBeGreaterThan(0);
    expect((await studio.api('POST', '/api/tests/run', { files: ['chains/demo-reset.json'] })).status).toBe(400);
    expect((await studio.api('POST', '/api/tests/run', { files: ['tests/none.test.json'] })).status).toBe(404);
    const plan = doc('plan.json');
    const fatal = (
      await studio.api('POST', '/api/tests/run', {
        files: ['tests/customer-segments.test.json'],
        drafts: [{ id: plan.id, text: '{ "chains": [' }]
      })
    ).json as TestRunResult;
    expect(fatal.passed).toBe(0);
    expect(fatal.failed + (fatal.error ? 1 : 0)).toBeGreaterThan(0);
    expect(JSON.stringify(fatal)).not.toContain('.runnerty/studio');
  });
});
