import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestCaseOutcome, TestCaseResult } from '../../src/shared/api.ts';
import {
  buildProjectModel,
  deriveChainGraph,
  expectFromOutcome,
  findChain,
  outcomeOverlay,
  testCoverage,
  type ProjectModel
} from '../../src/shared/model/index.ts';
import { DEMO, PLAN_REFERENCE, projectDocuments, REPO, removeTemp, runnerty, tempProject } from './helpers.ts';

const RUN_PROJECT = path.join(REPO, 'test/fixtures/run-project');

interface TestRun {
  tests: { file: string; name: string; passed: boolean; failures: string[]; result?: TestCaseOutcome }[];
}

const folders: string[] = [];
let demo: { project: ProjectModel; results: TestCaseResult[] };
let rowsRun: Map<string, TestCaseOutcome>;

/** The results of `runnerty test --json` as the server gives them (fileId relative to the project). */
function results(folder: string, files: string[] = []): TestCaseResult[] {
  return runnerty<TestRun>(folder, ['test', ...files, '--json']).tests.map(test => ({
    file: test.file,
    fileId: path.relative(folder, test.file),
    name: test.name,
    passed: test.passed,
    failures: test.failures,
    ...(test.result ? { result: test.result } : {})
  }));
}

beforeAll(() => {
  const folder = tempProject(DEMO);
  folders.push(folder);
  demo = { project: buildProjectModel(projectDocuments(folder)), results: results(folder) };

  // run-project and plan-reference: CHAIN/PROCESS, an iterable chain, a per-row for_each, zero rows
  const run = tempProject(RUN_PROJECT);
  folders.push(run);
  fs.mkdirSync(path.join(run, 'tests'));
  fs.writeFileSync(
    path.join(run, 'tests', 'shapes.test.json'),
    JSON.stringify({
      tests: [
        {
          name: 'one row',
          chain: 'ROWS/PER_ROW',
          items: [{ code: 'A' }, { code: 'B' }],
          simulate: { STEP: [{}, { error: 'bad' }] }
        },
        { name: 'iterations', chain: 'ITER', input: [{ code: 'X' }, { code: 'Y' }], simulate: { STEP: {} } },
        {
          name: 'rows',
          chain: 'ROWS',
          simulate: {
            GET_ROWS: { data_output: [{ code: 'A' }, { code: 'B' }] },
            STEP: [{}, { error: 'bad' }],
            SUMMARY: {}
          }
        },
        { name: 'no rows', chain: 'ROWS', simulate: { GET_ROWS: { data_output: [] }, SUMMARY: {} } },
        { name: 'no from', chain: 'ROWS', simulate: { GET_ROWS: { error: 'down' }, SUMMARY: {} } }
      ]
    })
  );
  rowsRun = new Map(results(run, ['tests/shapes.test.json']).map(test => [test.name, test.result!]));
  const reference = tempProject(PLAN_REFERENCE);
  folders.push(reference);
  fs.mkdirSync(path.join(reference, 'tests'));
  fs.writeFileSync(
    path.join(reference, 'tests', 'fragments.test.json'),
    JSON.stringify({
      name: 'per row',
      chain: 'PLAN_FRAGMENTS',
      simulate: {
        GET_ORDERS: { data_output: [{ orderId: 'O1' }, { orderId: 'O2' }] },
        CAPTURE: [{ item: { orderId: 'O2' }, error: 'no' }, {}]
      }
    })
  );
  for (const [name, result] of results(reference, ['tests/fragments.test.json']).map(
    test => [test.name, test.result!] as const
  ))
    rowsRun.set(name, result);
}, 120_000);

afterAll(() => {
  for (const folder of folders) removeTemp(folder);
});

const graphOf = (project: ProjectModel, id: string) => {
  const chain = findChain(project, id)!;
  return deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config });
};

describe('testCoverage', () => {
  it('per chain its cases; per process simulated / asserted, and with the results what ran', () => {
    const plain = testCoverage(demo.project);
    expect(plain.untested).toEqual(['STOCK_ALERTS', 'WEBHOOK_NEW_ORDER', 'DEMO_RESET']);
    const orders = plain.chains.find(chain => chain.chain === 'ORDERS_PIPELINE')!;
    expect(orders.cases).toHaveLength(4);
    expect(orders.neverRun).toBeUndefined();
    expect(orders.processes.map(item => item.key)).toEqual([
      'GET_PENDING',
      'NOTHING_TO_DO',
      'REPORT',
      'RECORD_RUN',
      'PER_ORDER/SCORE',
      'PER_ORDER/SAVE',
      'PER_ORDER/ALERT'
    ]);
    // every case simulates every process (shared simulate); SAVE is asserted in the rows of cases 1 and 3
    expect(orders.processes.find(item => item.key === 'PER_ORDER/SAVE')).toEqual({
      key: 'PER_ORDER/SAVE',
      id: 'SAVE',
      simulated: 4,
      asserted: 2
    });
    expect(orders.processes.find(item => item.key === 'GET_PENDING')).toMatchObject({ simulated: 4, asserted: 1 });

    const covered = testCoverage(demo.project, demo.results);
    expect(covered.unmatched).toBe(0);
    const withRuns = covered.chains.find(chain => chain.chain === 'ORDERS_PIPELINE')!;
    expect(withRuns.neverRun).toEqual([]);
    // SCORE ran in 3 cases (no rows in "no pending orders"), failed in 2 of them
    expect(withRuns.processes.find(item => item.key === 'PER_ORDER/SCORE')).toMatchObject({
      ran: 3,
      ended: 2,
      failed: 2,
      notRun: 1
    });
    expect(withRuns.processes.find(item => item.key === 'NOTHING_TO_DO')).toMatchObject({ ran: 1, ignored: 3 });
    const segments = covered.chains.find(chain => chain.chain === 'CUSTOMER_SEGMENTS')!;
    expect(segments.processes.find(item => item.key === 'SEGMENT')).toMatchObject({ simulated: 1, ran: 1, notRun: 1 });
    expect(covered.chains.find(chain => chain.chain === 'STOCK_ALERTS')!.neverRun).toEqual([
      'GET_LOW_STOCK',
      'SAVE_ALERT',
      'SUMMARY'
    ]);
    // a result of a case that is not there any more
    expect(testCoverage(demo.project, [{ ...demo.results[0], name: 'gone' }]).unmatched).toBe(1);
  });
});

describe('outcomeOverlay', () => {
  it('main processes, rows aggregated per row process, a container with its rows, ignored by when', () => {
    const graph = graphOf(demo.project, 'ORDERS_PIPELINE');
    const failing = demo.results.find(test => test.name.startsWith('the score of one order fails'))!.result!;
    const overlay = outcomeOverlay(graph, failing);
    expect(overlay.status).toBe('error');
    expect(overlay.nodes).toEqual({
      GET_PENDING: { status: 'error', attempts: 1 },
      NOTHING_TO_DO: { status: 'ignored' },
      PER_ORDER: { status: 'error', counts: { end: 1, error: 1 } },
      'PER_ORDER/SCORE': {
        status: 'error',
        counts: { end: 1, error: 1 },
        reason: 'row 2: order 1003: amount and quantity must be numbers',
        attempts: 2
      },
      'PER_ORDER/SAVE': { status: 'ignored', counts: { end: 1, ignored: 1 }, attempts: 1 },
      'PER_ORDER/ALERT': { status: 'ignored', counts: { ignored: 2 }, reason: 'row 1: when' },
      REPORT: { status: 'end', attempts: 1 },
      RECORD_RUN: { status: 'end', attempts: 1 }
    });
    const empty = demo.results.find(test => test.name.startsWith('no pending orders'))!.result!;
    const none = outcomeOverlay(graph, empty).nodes;
    expect(none.PER_ORDER).toEqual({ status: 'end', reason: 'no rows', counts: {} });
    expect(none['PER_ORDER/SCORE']).toBeUndefined();
    expect(none.REPORT).toEqual({ status: 'ignored', reason: 'when' });
    // every node key is a key of the graph
    const keys = new Set(graph.nodes.map(node => node.key));
    for (const key of Object.keys(overlay.nodes)) expect(keys.has(key)).toBe(true);
  });

  it('not run is skipped; rows that never ran are skipped', () => {
    const graph = graphOf(demo.project, 'CUSTOMER_SEGMENTS');
    const failing = demo.results.find(test => test.name.startsWith('no customers'))!.result!;
    expect(outcomeOverlay(graph, failing).nodes).toMatchObject({
      GET_CUSTOMERS: { status: 'error', reason: expect.stringContaining('Expectation not met') },
      SEGMENT: { status: 'skipped' },
      SHOW: { status: 'skipped' }
    });
    const run = buildProjectModel(projectDocuments(RUN_PROJECT));
    const nodes = outcomeOverlay(graphOf(run, 'ROWS'), rowsRun.get('no from')!).nodes;
    expect(nodes.PER_ROW).toEqual({ status: 'skipped' });
    expect(nodes['PER_ROW/STEP']).toEqual({ status: 'skipped' });
    expect(nodes.GET_ROWS.status).toBe('error');
  });

  it('CHAIN/PROCESS paints only that for_each; an iterable chain aggregates its iterations; a per-row for_each', () => {
    const run = buildProjectModel(projectDocuments(RUN_PROJECT));
    const rows = outcomeOverlay(graphOf(run, 'ROWS'), rowsRun.get('one row')!);
    expect(rows.nodes).toEqual({
      PER_ROW: { status: 'error', counts: { end: 1, error: 1 } },
      'PER_ROW/STEP': { status: 'error', counts: { end: 1, error: 1 }, reason: 'row 2: bad', attempts: 1 }
    });
    const iterations = outcomeOverlay(graphOf(run, 'ITER'), rowsRun.get('iterations')!);
    expect(iterations.nodes).toEqual({ STEP: { status: 'end', counts: { end: 2 }, attempts: 1 } });
    const reference = buildProjectModel(projectDocuments(PLAN_REFERENCE));
    const perRow = outcomeOverlay(graphOf(reference, 'PLAN_FRAGMENTS'), rowsRun.get('per row')!);
    expect(perRow.nodes).toEqual({
      GET_ORDERS: { status: 'error', attempts: 1 },
      CAPTURE: { status: 'error', counts: { error: 1, end: 1 }, reason: 'row 2: no', attempts: 1 }
    });
  });
});

describe('expectFromOutcome', () => {
  it('levels: status only, then received, outputs, notifications; a status text when nothing else is said', () => {
    const outcome = demo.results.find(test => test.name.startsWith('FLAKY works'))!.result!;
    expect(expectFromOutcome(outcome)).toEqual({
      status: 'end',
      processes: { FLAKY: 'end', SLOW: 'error', FALLBACK: 'end', CLOSE: 'end' }
    });
    const received = expectFromOutcome(outcome, { include: 'received', processes: ['FLAKY'] });
    expect(received.processes).toEqual({
      FLAKY: { status: 'end', attempts: 2, received: (outcome.processes.FLAKY.received as unknown[])[1] }
    });
    const outputs = expectFromOutcome(outcome, { include: 'outputs', processes: ['FLAKY'] });
    expect((outputs.processes as any).FLAKY.msg_output).toBe('worked in retry 1');
    const notified = expectFromOutcome(outcome, {
      include: 'notifications',
      notifications: [0],
      notificationParams: ['message']
    });
    expect(notified.notifications).toEqual([
      {
        event: outcome.notifications[0].event,
        chain: 'RETRIES_AND_TIMEOUTS',
        notifier: 'console_default',
        message: outcome.notifications[0].message
      }
    ]);
  });

  it('rows by for_each, the list of rows of CHAIN/PROCESS, and what holds only on this machine left out', () => {
    const outcome = demo.results.find(test => test.name.startsWith('two orders'))!.result!;
    const expected = expectFromOutcome(outcome, { include: 'received' });
    expect((expected.rows as any).PER_ORDER[0]).toMatchObject({
      status: 'end',
      processes: { ALERT: { status: 'ignored', ignored_by: 'when' } }
    });
    // REPORT receives an absolute path of the copy (its csvFileExport): left out with omitContaining
    const root = path.dirname(path.dirname(demo.results[0].file));
    expect(JSON.stringify(expected)).toContain(root);
    const portable = expectFromOutcome(outcome, { include: 'notifications', omitContaining: [root] });
    expect(JSON.stringify(portable)).not.toContain(root);
    expect((portable.processes as any).REPORT.received.command).toContain('SELECT');
    const list = expectFromOutcome(rowsRun.get('one row')!, { include: 'outputs' });
    // (a failing row fails the run of CHAIN/PROCESS)
    expect(list).toEqual({
      status: 'error',
      rows: [
        {
          status: 'end',
          processes: {
            STEP: { status: 'end', attempts: 1, received: { command: 'test "$CODE" != B', env: { CODE: 'A' } } }
          }
        },
        {
          status: 'error',
          processes: {
            STEP: {
              status: 'error',
              attempts: 1,
              received: { command: 'test "$CODE" != B', env: { CODE: 'B' } },
              err_output: 'bad'
            }
          }
        }
      ]
    });
    expect(Object.hasOwn(list, 'processes')).toBe(false);
  });
});
