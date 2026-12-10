import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ValidateResult } from '../../src/shared/api.ts';
import {
  buildProjectModel,
  renameChainEverywhere,
  renameProcessEverywhere,
  type ProjectOperationResult
} from '../../src/shared/model/index.ts';
import {
  applyProjectResult,
  changedLines,
  DEMO,
  PLAN_REFERENCE,
  projectDocuments,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

const PHASE2 = path.join(PLAN_REFERENCE, 'phase2');

interface TestRun {
  passed: number;
  failed: number;
  tests: { name: string; passed: boolean; failures: string[] }[];
}

const errors = (folder: string): unknown[] =>
  runnerty<ValidateResult>(folder, ['validate', '--json']).diagnostics.filter(item => item.level === 'error');

function ok(result: ProjectOperationResult): Extract<ProjectOperationResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result;
}

let folders: string[] = [];
const temp = (project: string): string => {
  const folder = tempProject(project);
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of folders) removeTemp(folder);
  folders = [];
});

describe('renameProcessEverywhere', () => {
  it('SAVE → SAVE_ORDER: its chain and its test, validate clean and the tests still pass', async () => {
    const folder = temp(DEMO);
    const documents = projectDocuments(folder);
    const project = buildProjectModel(documents);
    const result = ok(renameProcessEverywhere(project, 'ORDERS_PIPELINE', 'PER_ORDER/SAVE', 'SAVE_ORDER'));
    expect(result.key).toBe('PER_ORDER/SAVE_ORDER');
    expect(result.changes.map(change => change.fileId).sort()).toEqual([
      'chains/orders-pipeline.json',
      'tests/orders-pipeline.test.json'
    ]);
    // the notification expectation of line 87
    expect(result.preview).toContainEqual({
      fileId: 'tests/orders-pipeline.test.json',
      line: 87,
      what: 'notification process',
      before: 'SAVE',
      after: 'SAVE_ORDER'
    });
    const texts = await applyProjectResult(documents, result, folder);
    // Only the lines of the references change:
    const chain = changedLines(
      documents.find(item => item.id === 'chains/orders-pipeline.json')!.text,
      texts.get('chains/orders-pipeline.json')!
    );
    expect(chain.removed).toEqual(['            "id": "SAVE",', '            "depends_process": ["SAVE"],']);
    expect(chain.added).toEqual(['            "id": "SAVE_ORDER",', '            "depends_process": ["SAVE_ORDER"],']);
    const test = changedLines(
      documents.find(item => item.id === 'tests/orders-pipeline.test.json')!.text,
      texts.get('tests/orders-pipeline.test.json')!
    );
    expect(test.removed.length).toBe(5);
    expect(test.added.every(line => line.includes('SAVE_ORDER'))).toBe(true);
    expect(errors(folder)).toEqual([]);
    const run = runnerty<TestRun>(folder, ['test', '--json']);
    expect([run.passed, run.failed]).toEqual([9, 0]);
  });

  it('GET_PENDING: a for_each from, @OUT readers in values and condition keys, test keys', async () => {
    const folder = temp(DEMO);
    const documents = projectDocuments(folder);
    const project = buildProjectModel(documents);
    const result = ok(renameProcessEverywhere(project, 'ORDERS_PIPELINE', 'GET_PENDING', 'PENDING_ORDERS'));
    const whats = result.preview.map(item => item.what);
    expect(whats).toContain('for_each.from');
    expect(whats).toContain('depends_process');
    expect(whats).toContain('@OUT(…)');
    expect(whats).toContain('simulate key');
    expect(whats).toContain('expect.processes key');
    // GET_PENDING is not written in free text of the chain or the tests
    expect(result.remaining).toBeUndefined();
    const texts = await applyProjectResult(documents, result, folder);
    expect(texts.get('chains/orders-pipeline.json')).not.toMatch(/GET_PENDING/);
    expect(texts.get('tests/orders-pipeline.test.json')).not.toMatch(/GET_PENDING/);
    // only the lines of the references change, one for one
    for (const fileId of ['chains/orders-pipeline.json', 'tests/orders-pipeline.test.json']) {
      const before = documents.find(item => item.id === fileId)!.text;
      const diff = changedLines(before, texts.get(fileId)!);
      expect(diff.removed.length).toBe(diff.added.length);
      expect(diff.removed.every(line => line.includes('GET_PENDING'))).toBe(true);
      expect(diff.added.map(line => line.replaceAll('PENDING_ORDERS', 'GET_PENDING'))).toEqual(diff.removed);
    }
    expect(errors(folder)).toEqual([]);
    const run = runnerty<TestRun>(folder, ['test', '--json']);
    expect([run.passed, run.failed]).toEqual([9, 0]);
  });

  it('lists the free text that names it (an expected message of a test), without rewriting it', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const result = ok(renameProcessEverywhere(project, 'RETRIES_AND_TIMEOUTS', 'FLAKY', 'UNSTABLE'));
    expect(result.remaining?.map(item => [item.fileId, item.text])).toEqual([
      [
        'tests/retries-and-timeouts.test.json',
        'FLAKY works in its first retry; SLOW times out and FALLBACK runs instead'
      ],
      ['tests/retries-and-timeouts.test.json', '  ↻ FLAKY: retry 1'],
      ['tests/retries-and-timeouts.test.json', 'FLAKY fails its three attempts: the chain fails']
    ]);
  });

  it('a row process that shares its id with a process of the chain (shadowed): only its own references', async () => {
    const folder = temp(PHASE2);
    const documents = projectDocuments(folder);
    const project = buildProjectModel(documents);
    const result = ok(renameProcessEverywhere(project, 'SHADOWED', 'PER_ITEM/CHECK', 'CHECK_ROW'));
    const texts = await applyProjectResult(documents, result, folder);
    const chain = JSON.parse(texts.get('chains/shadowed.json')!);
    // main CHECK and its reader untouched; the row CHECK and its readers renamed
    expect(chain.processes[0].id).toBe('CHECK');
    expect(chain.processes[2].depends_process).toEqual(['CHECK']);
    expect(chain.processes[1].for_each.processes[0].id).toBe('CHECK_ROW');
    expect(chain.processes[1].for_each.processes[1].depends_process).toEqual(['CHECK_ROW']);
    expect(chain.processes[1].for_each.processes[1].exec.env.RESULT).toBe('@OUT(CHECK_ROW, result)');
    expect(chain.processes[2].exec.env.TOTAL).toBe('@OUT(CHECK, total)');
    const test = JSON.parse(texts.get('tests/shadowed.test.json')!);
    // the simulate key names both: copied
    expect(Object.keys(test.simulate)).toEqual(['CHECK', 'USE', 'REPORT', 'CHECK_ROW']);
    expect(test.simulate.CHECK_ROW).toEqual(test.simulate.CHECK);
    expect(Object.keys(test.expect.processes)).toEqual(['CHECK', 'REPORT']);
    expect(Object.keys(test.expect.rows.PER_ITEM[0].processes)).toEqual(['CHECK_ROW', 'USE']);
    expect(result.remaining?.map(item => item.kind)).toEqual(['test-notification']);
    expect(errors(folder)).toEqual([]);
    const run = runnerty<TestRun>(folder, ['test', 'tests/shadowed.test.json', '--json']);
    expect(run.tests.flatMap(item => item.failures)).toEqual([]);
    expect(run.passed).toBeGreaterThan(0);
  });

  it('refuses ids in use, invalid ids, and files it cannot write', () => {
    const documents = projectDocuments(DEMO);
    const project = buildProjectModel(documents);
    expect(renameProcessEverywhere(project, 'ORDERS_PIPELINE', 'PER_ORDER/SAVE', 'REPORT')).toMatchObject({
      ok: false,
      reason: 'duplicate-id'
    });
    expect(renameProcessEverywhere(project, 'ORDERS_PIPELINE', 'PER_ORDER/SAVE', 'A B')).toMatchObject({
      ok: false,
      reason: 'invalid-id'
    });
    expect(renameProcessEverywhere(project, 'NOPE', 'X', 'Y')).toMatchObject({ ok: false, reason: 'not-found' });
    const readOnly = buildProjectModel(
      documents.map(item => (item.id.startsWith('tests/') ? { ...item, writable: false } : item))
    );
    const refused = renameProcessEverywhere(readOnly, 'ORDERS_PIPELINE', 'PER_ORDER/SAVE', 'SAVE_ORDER');
    expect(refused).toMatchObject({ ok: false, reason: 'read-only' });
    expect(!refused.ok && refused.references?.every(item => item.fileId === 'tests/orders-pipeline.test.json')).toBe(
      true
    );
  });
});

describe('renameChainEverywhere', () => {
  it('CUSTOMER_SEGMENTS: its id and its test; the file keeps its name; validate and test pass', async () => {
    const folder = temp(DEMO);
    const documents = projectDocuments(folder);
    const result = ok(renameChainEverywhere(buildProjectModel(documents), 'CUSTOMER_SEGMENTS', 'SEGMENTS'));
    expect(result.preview.map(item => [item.fileId, item.what])).toEqual([
      ['chains/customer-segments.json', 'id'],
      ['tests/customer-segments.test.json', 'chain of the test']
    ]);
    await applyProjectResult(documents, result, folder);
    expect(errors(folder)).toEqual([]);
    const run = runnerty<TestRun>(folder, ['test', '--json']);
    expect([run.passed, run.failed]).toEqual([9, 0]);
  });

  it('depends_chains of other chains (ids and objects) and CHAIN/PROCESS of tests', async () => {
    const folder = temp(PHASE2);
    const documents = projectDocuments(folder);
    const result = ok(renameChainEverywhere(buildProjectModel(documents), 'SHADOWED', 'SHADOWED_2'));
    const texts = await applyProjectResult(documents, result, folder);
    const after = JSON.parse(texts.get('chains/after.json')!);
    expect(after.depends_chains).toEqual([{ chain_id: 'SHADOWED_2', process_id: 'REPORT' }]);
    expect(JSON.parse(texts.get('chains/after-any.json')!).depends_chains).toEqual(['SHADOWED_2']);
    expect(JSON.parse(texts.get('tests/shadowed-rows.test.json')!).chain).toBe('SHADOWED_2/PER_ITEM');
    expect(result.remaining?.map(item => item.text)).toEqual(['echo after SHADOWED']);
    expect(errors(folder)).toEqual([]);
    const run = runnerty<TestRun>(folder, ['test', '--json']);
    expect(run.failed).toBe(0);
  });

  it('ORDERS_PIPELINE: what is written as text (expected values, a message) is listed, not rewritten', () => {
    const result = ok(renameChainEverywhere(buildProjectModel(projectDocuments(DEMO)), 'ORDERS_PIPELINE', 'ORDERS'));
    expect(result.preview.map(item => item.what)).toEqual([
      'id',
      'chain of the test',
      'notification chain',
      'notification chain'
    ]);
    expect(result.remaining?.map(item => [item.fileId, item.line])).toEqual([
      ['chains/webhook-new-order.json', 36],
      ['tests/orders-pipeline.test.json', 2],
      ['tests/orders-pipeline.test.json', 54],
      ['tests/orders-pipeline.test.json', 93]
    ]);
  });

  it('refuses an id in use (also the name of the rows of a for_each) and invalid ids', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    expect(renameChainEverywhere(project, 'DEMO_RESET', 'STOCK_ALERTS')).toMatchObject({ reason: 'duplicate-id' });
    expect(renameChainEverywhere(project, 'DEMO_RESET', 'ORDERS_PIPELINE__PER_ORDER')).toMatchObject({
      reason: 'duplicate-id'
    });
    expect(renameChainEverywhere(project, 'DEMO_RESET', 'A/B')).toMatchObject({ reason: 'invalid-id' });
  });
});
