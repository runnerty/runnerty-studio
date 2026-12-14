import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { TestCaseOutcome } from '../../src/shared/api.ts';
import { applyEdits } from '../../src/shared/jsonedit.ts';
import {
  addCase,
  buildProjectModel,
  createTestFile,
  expectFromOutcome,
  parseTestFile,
  setCaseField,
  setExpectation,
  setSimulation,
  type ExpectOptions,
  type OperationResult,
  type ProjectOperationResult
} from '../../src/shared/model/index.ts';
import {
  applyProjectResult,
  DEMO,
  PLAN_REFERENCE,
  prettierFormat,
  projectDocuments,
  REPO,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

/**
 * The round trip: run the cases, write `expectFromOutcome(result)` into each case, run them again on the same
 * copy: every case passes. For each level of detail, on the demo's cases and on cases built here with the model's
 * operations on the chains of run-project and plan-reference (rows of a for_each, a row that fails, zero rows,
 * ignored by `when`, retries, a failing process, a sequence, CHAIN/PROCESS, an iterable chain, a per-row for_each).
 */

const RUN_PROJECT = path.join(REPO, 'test/fixtures/run-project');

interface TestRun {
  passed: number;
  failed: number;
  tests: { file: string; name: string; passed: boolean; failures: string[]; result?: TestCaseOutcome }[];
}

const stable = { prettierStable: true, eol: '\n' as const };
const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) removeTemp(folder);
});

function ok<T extends OperationResult | ProjectOperationResult>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result as Extract<T, { ok: true }>;
}

const readText = (folder: string, fileId: string): string => fs.readFileSync(path.join(folder, fileId), 'utf8');

/** Applies one-file operations in order to a test file of the copy, and writes it formatted. */
async function edit(
  folder: string,
  fileId: string,
  ...operations: ((doc: { fileId: string; text: string }) => OperationResult)[]
) {
  let text = readText(folder, fileId);
  for (const operation of operations) text = applyEdits(text, ok(operation({ fileId, text })).edits, stable);
  fs.writeFileSync(path.join(folder, fileId), await prettierFormat(text, fileId));
}

/** The cases of the files, run: each case with its result (file order, case order). */
function run(folder: string, files: string[]): TestRun {
  return runnerty<TestRun>(folder, ['test', ...files, '--json']);
}

/** Writes into every case the expectation of its result; returns the expectations written. */
async function writeExpectations(folder: string, files: string[], before: TestRun, options: ExpectOptions) {
  const written: Record<string, unknown>[] = [];
  for (const fileId of files) {
    const results = before.tests.filter(test => test.file === path.join(folder, fileId));
    let text = readText(folder, fileId);
    const cases = parseTestFile(text, fileId).cases;
    expect(results.map(test => test.name)).toEqual(cases.map(item => item.name));
    for (const [position, item] of cases.entries()) {
      const outcome = results[position].result;
      expect(outcome, `${fileId} / ${item.name}: ${results[position].failures.join(' | ')}`).toBeDefined();
      const expected = expectFromOutcome(outcome!, { ...options, omitContaining: [folder] });
      written.push(expected);
      text = applyEdits(text, ok(setExpectation({ fileId, text }, item.index, [], expected)).edits, stable);
    }
    fs.writeFileSync(path.join(folder, fileId), await prettierFormat(text, fileId));
  }
  return written;
}

const LEVELS: ExpectOptions[] = [
  { include: 'status' },
  { include: 'received' },
  { include: 'outputs' },
  { include: 'notifications' },
  { include: 'notifications', notificationParams: false },
  { include: { received: true, rows: false } }
];

async function roundTrips(folder: string, files: string[], label: string): Promise<void> {
  const first = run(folder, files);
  expect(first.tests.length, label).toBeGreaterThan(0);
  for (const test of first.tests) {
    expect(test.result?.not_simulated, `${label}: ${test.name}`).toEqual([]);
    expect(test.result?.unknown_simulations, `${label}: ${test.name}`).toEqual([]);
  }
  for (const options of LEVELS) {
    const written = await writeExpectations(folder, files, first, options);
    const again = run(folder, files);
    const failing = again.tests.filter(test => !test.passed).map(test => `${test.name}: ${test.failures.join(' | ')}`);
    expect(failing, `${label} ${JSON.stringify(options)}`).toEqual([]);
    expect(again.passed).toBe(first.tests.length);
    if (options.include === 'notifications')
      expect(written.some(item => Array.isArray(item.notifications) && item.notifications.length > 0)).toBe(true);
  }
}

describe('expectFromOutcome: the expectation of a run is met by the same run (runnerty test)', () => {
  it('every case of the demo, at every level of detail', async () => {
    const folder = tempProject(DEMO);
    folders.push(folder);
    const files = projectDocuments(folder)
      .filter(item => item.kind === 'test')
      .map(item => item.id);
    expect(files).toHaveLength(3);
    await roundTrips(folder, files, 'demo');
  }, 180_000); // runnerty test of every case at four levels: ~40 s here, nearly 80 s on a CI runner

  it('cases built with the model on run-project: rows, a failing row, zero rows, when, retries, CHAIN/PROCESS, iterable', async () => {
    const folder = tempProject(RUN_PROJECT);
    folders.push(folder);
    const documents = () => projectDocuments(folder);
    const project = () => buildProjectModel(documents());
    // A file per chain, created by the model.
    const rows = ok(
      createTestFile(project(), {
        chain: 'ROWS',
        path: 'tests/rows.test.json',
        name: 'a row fails, the others go on',
        simulate: {
          GET_ROWS: { data_output: [{ code: 'A' }, { code: 'B' }, { code: 'C' }] },
          STEP: [{ item: { code: 'B' }, error: 'bad B' }, {}],
          SUMMARY: {}
        }
      })
    );
    await applyProjectResult(documents(), rows, folder);
    await edit(folder, 'tests/rows.test.json', doc =>
      addCase(doc, { name: 'zero rows', simulate: { GET_ROWS: { data_output: [] } } })
    );
    await edit(folder, 'tests/rows.test.json', doc =>
      setCaseField(
        doc,
        0,
        ['simulate'],
        { GET_ROWS: { data_output: [{ code: 'A' }, { code: 'B' }, { code: 'C' }] }, SUMMARY: {} },
        { level: 'shared' }
      )
    );
    // (the case keeps only its own STEP answers; the zero-rows case needs none)
    await edit(folder, 'tests/rows.test.json', doc =>
      setCaseField(doc, 0, ['simulate'], { STEP: [{ item: { code: 'B' }, error: 'bad B' }, {}] })
    );

    const features = ok(
      createTestFile(project(), {
        chain: 'FEATURES',
        path: 'tests/features.test.json',
        name: 'NEVER is left out by its when, FLAKY works at its second attempt',
        simulate: { PRODUCE: { msg_output: 'hi' }, FLAKY: [{ error: 'not yet' }, {}], LAST: {} }
      })
    );
    await applyProjectResult(documents(), features, folder);
    await edit(
      folder,
      'tests/features.test.json',
      doc => setCaseField(doc, 0, ['custom_values'], { greeting: 'hi' }),
      doc => addCase(doc, { name: 'FLAKY fails its three attempts', custom_values: { greeting: 'hi' } }),
      doc => setSimulation(doc, 1, 'PRODUCE', { msg_output: 'hi' }),
      doc => setSimulation(doc, 1, 'FLAKY', { error: 'down' }),
      doc => setSimulation(doc, 1, 'LAST', {})
    );

    const oneRow = ok(
      createTestFile(project(), { chain: 'ROWS/PER_ROW', path: 'tests/per-row.test.json', simulate: { STEP: {} } })
    );
    await applyProjectResult(documents(), oneRow, folder);
    await edit(folder, 'tests/per-row.test.json', doc =>
      setCaseField(doc, 0, ['items'], [{ code: 'A' }, { code: 'B' }])
    );

    const iter = ok(createTestFile(project(), { chain: 'ITER', path: 'tests/iter.test.json', simulate: { STEP: {} } }));
    await applyProjectResult(documents(), iter, folder);
    await edit(folder, 'tests/iter.test.json', doc => setCaseField(doc, 0, ['input'], [{ code: 'X' }, { code: 'Y' }]));

    const files = [
      'tests/rows.test.json',
      'tests/features.test.json',
      'tests/per-row.test.json',
      'tests/iter.test.json'
    ];
    const first = run(folder, files);
    // what the cases do, so the round trip below covers it
    const byName = new Map(first.tests.map(test => [test.name, test.result!]));
    const failingRow = byName.get('a row fails, the others go on')!;
    expect((failingRow.rows as any).PER_ROW.map((row: any) => row.status)).toEqual(['end', 'error', 'end']);
    expect((byName.get('zero rows')!.rows as any).PER_ROW).toEqual([]);
    const flaky = byName.get('NEVER is left out by its when, FLAKY works at its second attempt')!;
    expect(flaky.processes.NEVER).toEqual({ status: 'ignored', ignored_by: 'when' });
    expect(flaky.processes.FLAKY.attempts).toBe(2);
    const down = byName.get('FLAKY fails its three attempts')!;
    expect(down.status).toBe('error');
    expect(down.processes.FLAKY).toMatchObject({ status: 'error', attempts: 3 });
    expect(down.processes.LAST.status).toBe('not run');
    expect(Array.isArray(byName.get('case 1')!.rows)).toBe(true);
    await roundTrips(folder, files, 'run-project');
  });

  it('cases built with the model on plan-reference: a failing process with continue, when, a sequence, rows and outputs, per-row', async () => {
    const folder = tempProject(PLAN_REFERENCE);
    folders.push(folder);
    const documents = () => projectDocuments(folder);
    const project = () => buildProjectModel(documents());
    const create = async (chain: string, fileId: string, simulate: Record<string, unknown>, name?: string) =>
      applyProjectResult(documents(), ok(createTestFile(project(), { chain, path: fileId, simulate, name })), folder);

    await create(
      'ORDER_EXPORT',
      'tests/order-export.test.json',
      { EXPORT: { error: 'disk full' }, RESTORE: {}, CLOSE: {} },
      'EXPORT fails'
    );
    await edit(
      folder,
      'tests/order-export.test.json',
      doc => addCase(doc, { name: 'the CRM is not enabled', custom_values: { CRM_ENABLED: '0' } }),
      doc => setSimulation(doc, 1, 'EXPORT', { msg_output: ' 120 ' }),
      doc => setSimulation(doc, 1, 'CLOSE', {}),
      doc =>
        addCase(doc, {
          name: 'the CRM gets what was exported',
          simulate: { EXPORT: { msg_output: '120' }, SEND_TO_CRM: { msg_output: '120' }, CLOSE: {} }
        })
    );
    await create('INVOICE_RUN', 'tests/invoice-run.test.json', {
      LOGIN: { msg_output: 'tok' },
      GET_ORDERS: {
        data_output: [
          { orderId: 'O1', amount: 10 },
          { orderId: 'O2', amount: 20 }
        ]
      },
      CREATE_INVOICE: [{ item: { orderId: 'O2' }, error: 'rejected' }, {}],
      MAIL_INVOICE: {},
      SUMMARY: {}
    });
    await create('PLAN_FRAGMENTS', 'tests/fragments.test.json', {
      GET_ORDERS: { data_output: [{ orderId: 'O1' }, { orderId: 'O2' }] },
      CAPTURE: {}
    });
    await create('NIGHTLY_CLOSE', 'tests/nightly-close.test.json', {
      CLOSE_DAY: {},
      REBUILD: { error: 'no space' },
      AUDIT: {},
      REPORT: {}
    });
    const files = [
      'tests/order-export.test.json',
      'tests/invoice-run.test.json',
      'tests/fragments.test.json',
      'tests/nightly-close.test.json'
    ];
    const first = run(folder, files);
    const byName = new Map(first.tests.map(test => [`${path.basename(test.file)} ${test.name}`, test.result!]));
    expect(byName.get('order-export.test.json EXPORT fails')!.processes.RESTORE.status).toBe('end');
    expect(byName.get('order-export.test.json the CRM is not enabled')!.processes.SEND_TO_CRM).toEqual({
      status: 'ignored',
      ignored_by: 'when'
    });
    expect((byName.get('invoice-run.test.json case 1')!.rows as any).PER_ORDER.map((row: any) => row.status)).toEqual([
      'end',
      'error'
    ]);
    expect((byName.get('fragments.test.json case 1')!.rows as any).CAPTURE).toHaveLength(2);
    expect(byName.get('nightly-close.test.json case 1')!.processes.REBUILD).toMatchObject({
      status: 'error',
      attempts: 3
    });
    await roundTrips(folder, files, 'plan-reference');
  });

  it('an expectation is not met by another run: a changed answer fails the case', async () => {
    const folder = tempProject(RUN_PROJECT);
    folders.push(folder);
    const documents = projectDocuments(folder);
    const result = ok(
      createTestFile(buildProjectModel(documents), {
        chain: 'FEATURES',
        path: 'tests/features.test.json',
        simulate: { PRODUCE: { msg_output: 'hi' }, FLAKY: {}, LAST: {} }
      })
    );
    await applyProjectResult(documents, result, folder);
    const fileId = 'tests/features.test.json';
    await edit(folder, fileId, doc => setCaseField(doc, 0, ['custom_values'], { greeting: 'hi' }));
    const first = run(folder, [fileId]);
    await writeExpectations(folder, [fileId], first, { include: 'outputs' });
    expect(run(folder, [fileId]).passed).toBe(1);
    await edit(folder, fileId, doc => setCaseField(doc, 0, ['custom_values', 'greeting'], 'bye'));
    const changed = run(folder, [fileId]);
    expect(changed.passed).toBe(0);
    expect(changed.tests[0].failures).toContain(
      'processes.PRODUCE.received.env.GREETING: expected "hi", but it is "bye"'
    );
  });
});
