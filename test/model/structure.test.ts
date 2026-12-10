import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ValidateResult } from '../../src/shared/api.ts';
import { applyEdits, parseDocument } from '../../src/shared/jsonedit.ts';
import {
  buildProjectModel,
  insertSequenceStep,
  makeForEach,
  moveIntoForEach,
  moveOutOfForEach,
  moveOutOfSequence,
  moveSequenceStep,
  moveToSequence,
  reorderProcess,
  unwrapForEach,
  wrapInForEach,
  type ChainDocument,
  type OperationResult
} from '../../src/shared/model/index.ts';
import {
  changedLines,
  DEMO,
  PLAN_REFERENCE,
  prettierFormat,
  projectDocuments,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

const PHASE2 = path.join(PLAN_REFERENCE, 'phase2');
const STABLE = { prettierStable: true, eol: '\n' as const };

interface Inspected {
  chains: { id: string; processes: { id: string; depends_on: string }[] }[];
  diagnostics: { level: string; code: string; message: string }[];
}

function ok(result: OperationResult): Extract<OperationResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result;
}

const folders = new Map<string, string>();
beforeAll(() => {
  for (const project of [DEMO, PLAN_REFERENCE, PHASE2]) folders.set(project, tempProject(project));
});
afterAll(() => {
  for (const folder of folders.values()) removeTemp(folder);
});

const docOf = (project: string, fileId: string): ChainDocument => ({
  fileId,
  text: fs.readFileSync(path.join(project, fileId), 'utf8'),
  path: []
});

/**
 * Applies an operation to a chain file of a temp copy (with Prettier), runs validate and inspect, and puts the
 * file back. Returns the new value, the line diff, validate's errors and the dependencies inspect shows.
 */
async function check(
  project: string,
  fileId: string,
  operation: (doc: ChainDocument) => OperationResult
): Promise<{
  value: Record<string, unknown>;
  diff: { removed: string[]; added: string[] };
  errors: unknown[];
  depends: (chain: string) => Record<string, string>;
  result: Extract<OperationResult, { ok: true }>;
}> {
  const folder = folders.get(project)!;
  const doc = docOf(project, fileId);
  const result = ok(operation(doc));
  const text = await prettierFormat(applyEdits(doc.text, result.edits, STABLE), fileId);
  const file = path.join(folder, fileId);
  fs.writeFileSync(file, text);
  try {
    const errors = runnerty<ValidateResult>(folder, ['validate', '--json']).diagnostics.filter(
      item => item.level === 'error'
    );
    const inspected = runnerty<Inspected>(folder, ['inspect', '--json']);
    const depends = (chain: string): Record<string, string> =>
      Object.fromEntries(
        (inspected.chains.find(item => item.id === chain)?.processes ?? []).map(process => [
          process.id,
          process.depends_on
        ])
      );
    return { value: JSON.parse(text), diff: changedLines(doc.text, text), errors, depends, result };
  } finally {
    fs.writeFileSync(file, doc.text);
  }
}

const reason = (result: OperationResult): string => (result.ok ? 'ok' : result.reason);

describe('for_each: make, wrap, unwrap, move in and out', () => {
  it('makeForEach: a plain process runs once per row; its depends_process goes away', async () => {
    const { value, errors, depends, result } = await check(PLAN_REFERENCE, 'chains/invoice-run.json', doc =>
      makeForEach(doc, 'SUMMARY', { from: 'GET_ORDERS', item_key: 'orderId' })
    );
    expect((value.processes as Record<string, unknown>[])[3]).toEqual({
      id: 'SUMMARY',
      for_each: { from: 'GET_ORDERS', item_key: 'orderId' },
      exec: { id: 'shell_default', command: 'echo done' }
    });
    expect(result.summary).toMatch(/no longer waits for PER_ORDER/);
    expect(errors).toEqual([]);
    expect(depends('INVOICE_RUN__SUMMARY')).toEqual({ SUMMARY: '' });
  });

  it('makeForEach refuses what the engine refuses', () => {
    const doc = docOf(DEMO, 'chains/orders-pipeline.json');
    expect(reason(makeForEach(doc, 'GET_PENDING', { from: 'REPORT' }))).toBe('is-for-each-source');
    expect(reason(makeForEach(doc, 'PER_ORDER/SAVE', { from: 'GET_PENDING' }))).toBe('rule');
    expect(reason(makeForEach(doc, 'REPORT', { from: 'PER_ORDER' }))).toBe('rule');
    expect(reason(makeForEach(doc, 'REPORT', { from: 'REPORT' }))).toBe('rule');
    expect(reason(makeForEach(doc, 'REPORT', { from: 'NOPE' }))).toBe('not-found');
    expect(reason(makeForEach(doc, 'REPORT', { from: 'GET_PENDING', max_parallel: 0 }))).toBe('invalid-value');
    // RECORD_RUN reads nothing of REPORT, but REPORT's file is read in its own notification only: allowed
    expect(reason(makeForEach(doc, 'RECORD_RUN', { from: 'GET_PENDING' }))).toBe('ok');
    // NOTHING_TO_DO is a plain process whose outputs nobody reads
    const steps = docOf(DEMO, 'chains/demo-reset.json');
    expect(reason(makeForEach(steps, 'EMPTY_RUNS', { from: 'ORDERS_PENDING' }))).toBe('rule');
    // outputs read by others would be per row
    const stock = docOf(DEMO, 'chains/stock-alerts.json');
    const refused = makeForEach(docOf(PHASE2, 'chains/structure.json'), 'PREPARE', { from: 'LIST' });
    expect(refused).toMatchObject({ ok: false, reason: 'rule' });
    expect(!refused.ok && refused.message).toMatch(/SEND reads @OUT\(PREPARE, ready\)/);
    expect(reason(makeForEach(stock, 'SUMMARY', { from: 'GET_LOW_STOCK' }))).toBe('ok');
  });

  it('wrapInForEach: dependencies inside kept, on from dropped, dependents re-pointed to the container', async () => {
    const { value, errors, depends, result } = await check(PHASE2, 'chains/structure.json', doc =>
      wrapInForEach(doc, ['PREPARE', 'SEND'], { id: 'ROWS', from: 'LIST', max_parallel: 2 })
    );
    const processes = value.processes as Record<string, unknown>[];
    expect(processes.map(process => process.id)).toEqual(['LIST', 'ROWS', 'LOG', 'AFTER', 'EACH', 'FREE']);
    expect(processes[1]).toEqual({
      id: 'ROWS',
      for_each: {
        from: 'LIST',
        max_parallel: 2,
        processes: [
          { id: 'PREPARE', exec: { id: 'shell_default', command: 'echo prepare' }, outputs: { ready: 'yes' } },
          {
            id: 'SEND',
            depends_process: ['PREPARE'],
            exec: { id: 'shell_default', command: 'echo "$READY"', env: { READY: '@OUT(PREPARE, ready)' } }
          }
        ]
      }
    });
    expect(processes[2].depends_process).toEqual(['ROWS']);
    expect(processes[3].depends_process).toEqual({ $finalized: 'ROWS' });
    expect(result.summary).toBe(
      'Wrapped PREPARE, SEND in the for_each ROWS (each row of LIST). They no longer wait for LIST: the rows start after LIST. LOG, AFTER now wait for ROWS (all its rows).'
    );
    expect(errors).toEqual([]);
    expect(depends('STRUCTURE__ROWS')).toEqual({ PREPARE: '', SEND: 'PREPARE' });
    expect(depends('STRUCTURE')).toMatchObject({ LOG: 'LIST', AFTER: 'LIST finished' });
  });

  it('wrapInForEach refuses a dependency across the border and outputs read from outside', () => {
    const doc = docOf(PLAN_REFERENCE, 'chains/nightly-close.json');
    const across = wrapInForEach(doc, ['REPORT'], { id: 'ROWS', from: 'AUDIT' });
    expect(across).toMatchObject({ ok: false, reason: 'rule' });
    expect(!across.ok && across.message).toMatch(/REPORT waits for REBUILD, which stays outside/);
    // AUDIT waits for CLOSE_DAY, which REBUILD waits to end well (previous step): dropped
    expect(reason(wrapInForEach(doc, ['AUDIT', 'REPORT'], { id: 'ROWS', from: 'REBUILD' }))).toBe('ok');
    expect(reason(wrapInForEach(doc, ['CLOSE_DAY'], { id: 'ROWS', from: 'REBUILD' }))).toBe('rule');
    expect(reason(wrapInForEach(doc, ['AUDIT'], { id: 'REPORT', from: 'REBUILD' }))).toBe('duplicate-id');
    const structure = docOf(PHASE2, 'chains/structure.json');
    const reads = wrapInForEach(structure, ['PREPARE'], { id: 'ROWS', from: 'LIST' });
    expect(!reads.ok && reads.message).toMatch(/SEND reads @OUT\(PREPARE, ready\)/);
    expect(reason(wrapInForEach(structure, ['LIST'], { id: 'ROWS', from: 'FREE' }))).toBe('is-for-each-source');
  });

  it('unwrapForEach: the rows back after from, dependents on the last rows, @ITEM and tests listed', async () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const { value, errors, depends, result } = await check(DEMO, 'chains/orders-pipeline.json', doc =>
      unwrapForEach(doc, 'PER_ORDER', project)
    );
    const processes = value.processes as Record<string, unknown>[];
    expect(processes.map(process => process.id)).toEqual([
      'GET_PENDING',
      'NOTHING_TO_DO',
      'SCORE',
      'SAVE',
      'ALERT',
      'REPORT',
      'RECORD_RUN'
    ]);
    expect(processes[2].depends_process).toEqual(['GET_PENDING']);
    expect(processes[5].depends_process).toEqual({ $finalized: 'ALERT' });
    expect(result.summary).toMatch(/Removed with it: for_each.item_key, for_each.max_parallel, for_each.on_error/);
    const kinds = result.remaining!.map(item => item.kind);
    expect(kinds.filter(kind => kind === 'expression').length).toBe(10);
    expect(kinds).toContain('test-expect-rows');
    expect(kinds).toContain('test-row-process');
    expect(errors).toEqual([]);
    expect(depends('ORDERS_PIPELINE')).toMatchObject({ SCORE: 'GET_PENDING', SAVE: 'SCORE', REPORT: 'ALERT finished' });
  });

  it('unwrap after wrap gives the dependencies back', async () => {
    const doc = docOf(PHASE2, 'chains/structure.json');
    const wrapped = applyEdits(
      doc.text,
      ok(wrapInForEach(doc, ['PREPARE', 'SEND'], { id: 'ROWS', from: 'LIST' })).edits,
      STABLE
    );
    const back = applyEdits(wrapped, ok(unwrapForEach({ ...doc, text: wrapped }, 'ROWS')).edits, STABLE);
    const value = parseDocument(back).value as { processes: Record<string, unknown>[] };
    const original = parseDocument(doc.text).value as { processes: Record<string, unknown>[] };
    expect(value.processes.map(process => [process.id, process.depends_process])).toEqual([
      ['LIST', undefined],
      ['PREPARE', ['LIST']],
      ['SEND', ['PREPARE']],
      ['LOG', ['SEND']],
      ['AFTER', { $finalized: 'SEND' }],
      ['EACH', undefined],
      ['FREE', undefined]
    ]);
    expect(value.processes).toEqual(original.processes);
  });

  it('moveIntoForEach: the dependency on from goes; validate and inspect agree', async () => {
    const { value, errors, depends } = await check(DEMO, 'chains/orders-pipeline.json', doc =>
      moveIntoForEach(doc, 'NOTHING_TO_DO', 'PER_ORDER')
    );
    const rows = ((value.processes as Record<string, unknown>[])[1].for_each as { processes: { id: string }[] })
      .processes;
    expect(rows.map(row => row.id)).toEqual(['SCORE', 'SAVE', 'ALERT', 'NOTHING_TO_DO']);
    expect((rows[3] as Record<string, unknown>).depends_process).toBeUndefined();
    expect(errors).toEqual([]);
    expect(depends('ORDERS_PIPELINE__PER_ORDER')).toMatchObject({ NOTHING_TO_DO: '' });
  });

  it('moveIntoForEach refuses across the border', () => {
    const doc = docOf(DEMO, 'chains/orders-pipeline.json');
    expect(reason(moveIntoForEach(doc, 'RECORD_RUN', 'PER_ORDER'))).toBe('rule');
    expect(reason(moveIntoForEach(doc, 'GET_PENDING', 'PER_ORDER'))).toBe('is-for-each-source');
    expect(reason(moveIntoForEach(doc, 'REPORT', 'GET_PENDING'))).toBe('invalid-value');
  });

  it('moveOutOfForEach: runs once after from; its @ITEM listed', async () => {
    const { value, errors, depends, result } = await check(PHASE2, 'chains/structure.json', doc =>
      moveOutOfForEach(doc, 'EACH/A')
    );
    const processes = value.processes as Record<string, unknown>[];
    expect(processes.map(process => process.id)).toEqual([
      'LIST',
      'PREPARE',
      'SEND',
      'LOG',
      'AFTER',
      'EACH',
      'A',
      'FREE'
    ]);
    expect(processes[6]).toEqual({
      id: 'A',
      depends_process: ['LIST'],
      exec: { id: 'shell_default', command: 'echo "$X"', env: { X: '@ITEM(x)' } }
    });
    expect(result.remaining?.map(item => item.text)).toEqual(['@ITEM(x)']);
    expect(errors).toEqual([]);
    expect(depends('STRUCTURE')).toMatchObject({ A: 'LIST' });
    expect(depends('STRUCTURE__EACH')).toEqual({ B: '' });
  });

  it('moveOutOfForEach refuses dependencies across the border and an empty container', () => {
    const doc = docOf(DEMO, 'chains/orders-pipeline.json');
    expect(reason(moveOutOfForEach(doc, 'PER_ORDER/ALERT'))).toBe('rule'); // waits for SAVE
    expect(reason(moveOutOfForEach(doc, 'PER_ORDER/SCORE'))).toBe('rule'); // SAVE waits for it
    const shadowed = docOf(PHASE2, 'chains/shadowed.json');
    expect(reason(moveOutOfForEach(shadowed, 'PER_ITEM/USE'))).toBe('rule');
    const one = {
      ...shadowed,
      text: '{"id":"C","processes":[{"id":"L","exec":{"id":"x"}},{"id":"E","for_each":{"from":"L","processes":[{"id":"R","exec":{"id":"x"}}]}}]}'
    };
    expect(reason(moveOutOfForEach(one, 'E/R'))).toBe('rule');
  });
});

describe('sequence', () => {
  it('moveSequenceStep reorders the steps', async () => {
    const { diff, errors, depends } = await check(DEMO, 'chains/demo-reset.json', doc =>
      moveSequenceStep(doc, 'EMPTY_RUNS', 0)
    );
    expect(errors).toEqual([]);
    expect(diff.removed.length).toBe(diff.added.length);
    expect(depends('DEMO_RESET')).toEqual({
      EMPTY_RUNS: '',
      ORDERS_PENDING: 'EMPTY_RUNS',
      REMOVE_WEBHOOK_ORDERS: 'ORDERS_PENDING',
      EMPTY_ALERTS: 'REMOVE_WEBHOOK_ORDERS'
    });
  });

  it('insertSequenceStep at a position', async () => {
    const { errors, depends } = await check(DEMO, 'chains/demo-reset.json', doc =>
      insertSequenceStep(doc, { id: 'BACKUP', exec: { id: 'shell_default', command: 'echo backup' } }, 1)
    );
    expect(errors).toEqual([]);
    expect(depends('DEMO_RESET')).toMatchObject({ BACKUP: 'ORDERS_PENDING', REMOVE_WEBHOOK_ORDERS: 'BACKUP' });
    const doc = docOf(DEMO, 'chains/demo-reset.json');
    expect(reason(insertSequenceStep(doc, { id: 'X', depends_process: ['EMPTY_RUNS'] }, 0))).toBe('rule');
    expect(reason(insertSequenceStep(doc, { id: 'EMPTY_RUNS' }, 0))).toBe('duplicate-id');
  });

  it('moveOutOfSequence: the last step waits for the previous one; an earlier step is refused', async () => {
    const { value, errors, depends } = await check(DEMO, 'chains/demo-reset.json', doc =>
      moveOutOfSequence(doc, 'EMPTY_ALERTS')
    );
    expect((value.processes as Record<string, unknown>[])[0]).toMatchObject({
      id: 'EMPTY_ALERTS',
      depends_process: ['EMPTY_RUNS']
    });
    expect(Object.keys((value.processes as Record<string, unknown>[])[0])).toEqual([
      'id',
      'depends_process',
      'exec',
      'notifications'
    ]);
    expect(errors).toEqual([]);
    expect(depends('DEMO_RESET')).toMatchObject({ EMPTY_ALERTS: 'EMPTY_RUNS' });
    const refused = moveOutOfSequence(docOf(DEMO, 'chains/demo-reset.json'), 'REMOVE_WEBHOOK_ORDERS');
    expect(refused).toMatchObject({ ok: false, reason: 'rule' });
    expect(!refused.ok && refused.message).toMatch(/EMPTY_RUNS \(step 3\) runs after REMOVE_WEBHOOK_ORDERS/);
  });

  it('moveToSequence: a process without dependencies becomes a step; with dependencies it is refused', async () => {
    const { value, errors, depends } = await check(DEMO, 'chains/stock-alerts.json', doc =>
      moveToSequence(doc, 'GET_LOW_STOCK', 0)
    );
    expect((value.sequence as { id: string }[]).map(step => step.id)).toEqual(['GET_LOW_STOCK']);
    expect(Object.keys(value)).toEqual(['id', 'name', 'queue', 'triggers', 'notifications', 'sequence', 'processes']);
    expect(errors).toEqual([]);
    expect(depends('STOCK_ALERTS')).toMatchObject({ GET_LOW_STOCK: '', SUMMARY: 'GET_LOW_STOCK' });
    const doc = docOf(PLAN_REFERENCE, 'chains/nightly-close.json');
    expect(reason(moveToSequence(doc, 'AUDIT', 2))).toBe('rule');
    expect(reason(moveToSequence(docOf(DEMO, 'chains/stock-alerts.json'), 'SAVE_ALERT', 0))).toBe('rule');
  });

  it('reorderProcess changes only the order of the file', async () => {
    const { diff, errors, depends } = await check(DEMO, 'chains/retries-and-timeouts.json', doc =>
      reorderProcess(doc, 'CLOSE', 0)
    );
    expect(errors).toEqual([]);
    expect(diff.removed.sort()).toEqual(diff.added.sort());
    expect(depends('RETRIES_AND_TIMEOUTS')).toMatchObject({ CLOSE: 'FLAKY and FALLBACK finished' });
    expect(reason(reorderProcess(docOf(DEMO, 'chains/demo-reset.json'), 'EMPTY_RUNS', 0))).toBe('invalid-value');
    expect(reason(reorderProcess(docOf(DEMO, 'chains/orders-pipeline.json'), 'PER_ORDER/ALERT', 0))).toBe('ok');
  });
});
