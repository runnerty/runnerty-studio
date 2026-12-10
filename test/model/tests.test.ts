import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/shared/jsonedit.ts';
import {
  addCase,
  buildProjectModel,
  createTestFile,
  deleteTestFile,
  duplicateCase,
  parseTestFile,
  removeCase,
  renameCase,
  scaffoldCase,
  setCaseField,
  setExpectation,
  setSimulation,
  testsOfChain,
  type OperationResult,
  type ProjectDocument,
  type ProjectOperationResult,
  type TestDocument
} from '../../src/shared/model/index.ts';
import {
  applyProjectResult,
  changedLines,
  DEMO,
  PLAN_REFERENCE,
  prettierFormat,
  projectDocuments,
  REPO,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

const FILES = path.join(REPO, 'test/fixtures/tests-files');
const RUN_PROJECT = path.join(REPO, 'test/fixtures/run-project');
const read = (file: string): string => fs.readFileSync(file, 'utf8');
const demoTest = (name: string): TestDocument => ({
  fileId: `tests/${name}`,
  text: read(path.join(DEMO, 'tests', name))
});
const fixture = (name: string): TestDocument => ({ fileId: `tests/${name}`, text: read(path.join(FILES, name)) });

interface TestRun {
  passed: number;
  failed: number;
  tests: { file: string; name: string; passed: boolean; failures: string[]; result?: Record<string, any> }[];
}

function ok(result: OperationResult): Extract<OperationResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result;
}
function okProject(result: ProjectOperationResult): Extract<ProjectOperationResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result;
}
const stable = { prettierStable: true, eol: '\n' as const };
const apply = (doc: TestDocument, result: OperationResult): string => applyEdits(doc.text, ok(result).edits, stable);
const valueOf = (text: string): any => JSON.parse(text);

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

describe('parseTestFile', () => {
  it('reads a tests file as the CLI: shared properties, simulate merged by process id, where each comes from', () => {
    const file = parseTestFile(demoTest('orders-pipeline.test.json').text, 'tests/orders-pipeline.test.json');
    expect(file.multi).toBe(true);
    expect(Object.keys(file.shared)).toEqual(['description', 'chain', 'at', 'simulate']);
    expect(file.problems).toEqual([]);
    expect(file.cases.map(item => [item.index, item.target, item.chain])).toEqual([
      [0, 'ORDERS_PIPELINE', 'ORDERS_PIPELINE'],
      [1, 'ORDERS_PIPELINE', 'ORDERS_PIPELINE'],
      [2, 'ORDERS_PIPELINE', 'ORDERS_PIPELINE'],
      [3, 'ORDERS_PIPELINE', 'ORDERS_PIPELINE']
    ]);
    const [first, second] = file.cases;
    expect(first.path).toEqual(['tests', 0]);
    expect(first.sources).toMatchObject({
      chain: 'shared',
      at: 'shared',
      simulate: 'shared',
      name: 'case',
      expect: 'case'
    });
    expect(second.sources.simulate).toBe('case');
    // GET_PENDING is the case's own; the other answers are shared
    expect(second.simulateSources).toMatchObject({ GET_PENDING: 'case', SCORE: 'shared', SAVE: 'shared' });
    expect((second.effective.simulate as any).GET_PENDING.data_output).toEqual([]);
    expect((second.effective.simulate as any).SCORE).toEqual((file.shared.simulate as any).SCORE);
    expect(second.effective.at).toBe('2026-12-10T10:00:00+01:00');
  });

  it('a single-case file is its case (index -1, path []); a case without name is "case N"', () => {
    const file = parseTestFile(fixture('single.test.json').text, 'tests/single.test.json');
    expect(file.multi).toBe(false);
    expect(file.shared).toEqual({});
    expect(file.cases).toHaveLength(1);
    expect(file.cases[0]).toMatchObject({
      index: -1,
      path: [],
      name: 'case 1',
      named: false,
      chain: 'RETRIES_AND_TIMEOUTS'
    });
    expect(file.cases[0].sources.simulate).toBe('case');
    // `x-owner` is a property no one reads: the case fails with it
    expect(file.problems.map(problem => [problem.code, problem.path])).toEqual([['unknown-property', ['x-owner']]]);
    const tabs = parseTestFile(fixture('tabs.test.json').text, 'tests/tabs.test.json');
    expect(tabs.cases.map(item => item.name)).toEqual(['tabs', 'tabs again']);
    const unnamed = parseTestFile('{ "chain": "A", "tests": [{}, { "name": "" }] }', 'tests/a.test.json');
    expect(unnamed.cases.map(item => [item.name, item.named])).toEqual([
      ['case 1', false],
      ['case 2', false]
    ]);
  });

  it('reports what the CLI refuses: the same words, with a path to each place', () => {
    const file = parseTestFile(fixture('typos.test.json').text, 'tests/typos.test.json');
    const byCase = (index: number) =>
      file.cases[index].problems.map(problem => ({ message: problem.message, path: problem.path }));
    // shared `custom_value`: every case fails with it, written outside `tests`
    expect(byCase(0)).toContainEqual({
      message: '"custom_value" is not a property of a test: nothing reads it. Did you mean "custom_values"?',
      path: ['custom_value']
    });
    expect(byCase(0)).toContainEqual({
      message: '"expected" is not a property of a test: nothing reads it. Did you mean "expect"?',
      path: ['tests', 0, 'expected']
    });
    expect(byCase(1)).toContainEqual({
      message:
        'expect.proceses: "proceses" is not a property of what a test expects: nothing reads it. Did you mean "processes"?',
      path: ['tests', 1, 'expect', 'proceses']
    });
    expect(file.cases[2].problems.map(problem => problem.path)).toEqual(
      expect.arrayContaining([
        ['custom_value'],
        ['tests', 2, 'expect', 'status'],
        ['tests', 2, 'expect', 'processes', 'CLOSE'],
        ['tests', 2, 'expect', 'processes', 'SLOW', 'recieved']
      ])
    );
    expect(file.cases[2].problems.find(problem => problem.path.at(-1) === 'recieved')?.suggestion).toBe('received');
    // ("ended" is too far from "end" for the engine's rule of a typo: no suggestion, the list of statuses)
    expect(file.cases[2].problems.find(problem => problem.path.at(-1) === 'CLOSE')?.message).toContain(
      '(end, error, ignored, not run)'
    );
  });

  it('the CLI fails the same cases with the messages of unknown properties word for word', () => {
    const folder = temp(DEMO);
    fs.copyFileSync(path.join(FILES, 'typos.test.json'), path.join(folder, 'tests', 'typos.test.json'));
    const run = runnerty<TestRun>(folder, ['test', 'tests/typos.test.json', '--json']);
    const file = parseTestFile(fixture('typos.test.json').text, 'tests/typos.test.json');
    expect(run.tests.map(test => test.name)).toEqual(file.cases.map(item => item.name));
    for (const [index, test] of run.tests.entries()) {
      expect(test.passed).toBe(false);
      const ours = file.cases[index].problems.filter(
        problem => problem.code === 'unknown-property' && problem.level === 'error'
      );
      // (the CLI also reports what the run did not match: only the unknown properties are compared)
      for (const problem of ours.filter(item => !item.message.includes('of a process')))
        expect(test.failures).toContain(problem.message);
    }
    // what a typo in a process expectation does: it is compared with nothing and fails
    expect(run.tests[2].failures.some(line => line.startsWith('processes.SLOW.recieved'))).toBe(true);
  });

  it('files the CLI cannot read, and other problems of a case', () => {
    expect(parseTestFile('{ "chain": ', 'tests/x.test.json').problems[0].code).toBe('unreadable-file');
    expect(parseTestFile('[]', 'tests/x.test.json').problems[0].code).toBe('not-an-object');
    expect(parseTestFile('{ "tests": {} }', 'tests/x.test.json').problems[0]).toMatchObject({
      code: 'tests-not-a-list',
      message: 'Test file tests/x.test.json: "tests" must be a list of cases.'
    });
    const codes = (text: string) => parseTestFile(text, 'tests/x.test.json').problems.map(problem => problem.code);
    expect(codes('{ "simulate": {} }')).toEqual(['no-chain']);
    expect(codes('{ "chain": "A", "at": "yesterday" }')).toEqual(['invalid-at']);
    expect(codes('{ "chain": "A/ROWS" }')).toEqual(['rows-needed']);
    expect(codes('{ "chain": "A", "item": {} }')).toEqual(['rows-not-read']);
    expect(codes('{ "chain": "A/ROWS", "item": {}, "expect": { "processes": {} } }')).toEqual(['invalid-expect']);
    expect(codes('{ "chain": "A", "expect": "end" }')).toEqual(['invalid-expect']);
    expect(codes('{ "chain": "A", "simulate": { "X": { "msg_ouput": "1" } } }')).toEqual(['unknown-property']);
    expect(codes('{ "chain": "A", "tests": [3] }')).toContain('case-not-an-object');
  });

  it('testsOfChain: the files and cases of a chain, CHAIN/PROCESS cases included', () => {
    const documents = projectDocuments(DEMO);
    documents.push({
      id: 'tests/rows.test.json',
      kind: 'test',
      text: '{ "chain": "ORDERS_PIPELINE/PER_ORDER", "item": {} }'
    });
    const found = testsOfChain(buildProjectModel(documents), 'ORDERS_PIPELINE');
    expect(found.map(item => [item.fileId, item.cases.length])).toEqual([
      ['tests/orders-pipeline.test.json', 4],
      ['tests/rows.test.json', 1]
    ]);
    expect(found[1].cases[0]).toMatchObject({ forEach: 'PER_ORDER', target: 'ORDERS_PIPELINE/PER_ORDER' });
    expect(testsOfChain(buildProjectModel(documents), 'STOCK_ALERTS')).toEqual([]);
  });
});

describe('editing cases', () => {
  it('setCaseField at the case level copies a shared value it changes inside; at the shared level, for all', () => {
    const doc: TestDocument = {
      fileId: 'tests/a.test.json',
      text: '{ "chain": "A", "custom_values": { "X": "1", "Y": "2" }, "tests": [{ "name": "one" }, { "name": "two" }] }'
    };
    const own = valueOf(apply(doc, setCaseField(doc, 1, ['custom_values', 'Y'], '3')));
    expect(own.custom_values).toEqual({ X: '1', Y: '2' });
    expect(own.tests[1].custom_values).toEqual({ X: '1', Y: '3' });
    const shared = valueOf(apply(doc, setCaseField(doc, 1, ['custom_values', 'Y'], '3', { level: 'shared' })));
    expect(shared.custom_values).toEqual({ X: '1', Y: '3' });
    expect(shared.tests[1]).toEqual({ name: 'two' });
    // a new key goes to its canonical place in the case
    expect(apply(doc, setCaseField(doc, 0, ['at'], '2026-12-24T06:00:00Z'))).toContain(
      '{ "name": "one", "at": "2026-12-24T06:00:00Z" }'
    );
    expect(setCaseField(doc, 0, ['tests'], []).ok).toBe(false);
    expect(setCaseField(doc, 5, ['at'], 'x')).toMatchObject({ ok: false, reason: 'not-found' });
  });

  it('setSimulation: per case or shared, a list, null (no simulation), undefined; unknown answer keys refused', () => {
    const doc = demoTest('orders-pipeline.test.json');
    const list = valueOf(apply(doc, setSimulation(doc, 0, 'SAVE', [{ error: 'deadlock' }, {}])));
    expect(list.tests[0].simulate).toEqual({ SAVE: [{ error: 'deadlock' }, {}] });
    expect(list.simulate.SAVE).toEqual({ extra_output: { db_affectedrows: 1 } });
    const none = valueOf(apply(doc, setSimulation(doc, 1, 'ALERT', null)));
    expect(none.tests[1].simulate).toEqual({
      GET_PENDING: { data_output: [], extra_output: { db_countrows: 0 } },
      ALERT: null
    });
    const removed = setSimulation(doc, 1, 'GET_PENDING', undefined);
    expect(valueOf(apply(doc, removed)).tests[1].simulate).toBeUndefined();
    const sharedOnly = ok(setSimulation(doc, 0, 'ALERT', undefined));
    expect(sharedOnly.edits).toEqual([]);
    expect(sharedOnly.summary).toContain('shared answer of ALERT still applies');
    // inside a shared answer at the case level: the case gets a copy of it, changed
    const inside = valueOf(apply(doc, setCaseField(doc, 0, ['simulate', 'REPORT', 'msg_output'], 'done')));
    expect(inside.tests[0].simulate.REPORT).toEqual({ extra_output: { db_countrows: 2 }, msg_output: 'done' });
    expect(setSimulation(doc, 0, 'SAVE', { msg_ouput: 'x' })).toMatchObject({
      ok: false,
      reason: 'invalid-value',
      message: 'simulate.SAVE: "msg_ouput" is not read in an answer: did you mean "msg_output"?.'
    });
    expect(setSimulation(doc, 0, 'SAVE', 3).ok).toBe(false);
  });

  it('setExpectation: a status becomes an object when a key is set inside it; statuses are checked', () => {
    const doc = demoTest('retries-and-timeouts.test.json');
    const text = apply(doc, setExpectation(doc, 0, ['processes', 'SLOW', 'attempts'], 1));
    expect(valueOf(text).tests[0].expect.processes.SLOW).toEqual({ status: 'error', attempts: 1 });
    // only that line changes
    expect(changedLines(doc.text, text).removed).toEqual(['          "SLOW": "error",']);
    expect(setExpectation(doc, 0, ['processes', 'SLOW'], 'ended')).toMatchObject({
      ok: false,
      reason: 'invalid-value'
    });
    expect(setExpectation(doc, 0, ['status'], 'ignored')).toMatchObject({ ok: false, reason: 'invalid-value' });
    expect(setExpectation(doc, 0, ['rows', 'X', 0], 'not run').ok).toBe(false);
    expect(setExpectation(doc, 0, ['rows', 'X', 0, 'processes', 'A'], 'not run').ok).toBe(true);
    const whole = valueOf(apply(doc, setExpectation(doc, 1, [], { status: 'end' })));
    expect(whole.tests[1].expect).toEqual({ status: 'end' });
    // a shared expect is copied into the case before a key inside it changes
    const shared: TestDocument = {
      fileId: 'tests/s.test.json',
      text: '{ "chain": "A", "expect": { "status": "end" }, "tests": [{}, {}] }'
    };
    const copied = valueOf(apply(shared, setExpectation(shared, 1, ['processes', 'B'], 'end')));
    expect(copied.expect).toEqual({ status: 'end' });
    expect(copied.tests[1].expect).toEqual({ status: 'end', processes: { B: 'end' } });
  });

  it('addCase: what the case shares is left out; a single-case file becomes a list, keeping what it had', async () => {
    const doc = demoTest('orders-pipeline.test.json');
    const shared = valueOf(doc.text);
    const result = ok(
      addCase(doc, {
        chain: 'ORDERS_PIPELINE',
        name: 'a new case',
        at: shared.at,
        simulate: { ...shared.simulate, SAVE: { error: 'deadlock' } },
        expect: { status: 'error' }
      })
    );
    expect(result.key).toBe('4');
    const added = valueOf(applyEdits(doc.text, result.edits, stable)).tests[4];
    expect(added).toEqual({
      name: 'a new case',
      simulate: { SAVE: { error: 'deadlock' } },
      expect: { status: 'error' }
    });
    expect(addCase(doc, { name: 'no pending orders: only NOTHING_TO_DO runs' })).toMatchObject({
      reason: 'duplicate-id'
    });

    const single = fixture('single.test.json');
    const converted = ok(
      addCase(single, { name: 'FLAKY fails', simulate: { FLAKY: { error: 'down' } }, expect: { status: 'error' } })
    );
    const text = await prettierFormat(applyEdits(single.text, converted.edits, stable), 'tests/single.test.json');
    const value = valueOf(text);
    expect(Object.keys(value)).toEqual(['$schema', 'description', 'chain', 'tests']);
    expect(value.tests[0]).toEqual({
      'x-owner': 'kept as it is',
      simulate: { FLAKY: {}, SLOW: {}, CLOSE: {} },
      expect: { status: 'end', processes: { FALLBACK: 'ignored' } }
    });
    expect(value.tests[1].name).toBe('FLAKY fails');
    // the first case is the same case for the CLI
    const before = parseTestFile(single.text, single.fileId).cases[0];
    const after = parseTestFile(text, single.fileId).cases[0];
    expect(after.effective).toEqual({ ...before.effective, simulate: before.effective.simulate });
    expect(after.problems.map(problem => problem.message)).toEqual(before.problems.map(problem => problem.message));
  });

  it('removeCase, renameCase, duplicateCase', () => {
    const doc = demoTest('retries-and-timeouts.test.json');
    const removed = valueOf(apply(doc, removeCase(doc, 1)));
    expect(removed.tests.map((item: any) => item.name)).toEqual([
      'FLAKY works in its first retry; SLOW times out and FALLBACK runs instead',
      'FLAKY fails its three attempts: the chain fails'
    ]);
    expect(removeCase(fixture('single.test.json'), -1)).toMatchObject({ ok: false, reason: 'rule' });
    expect(removeCase(doc, 7)).toMatchObject({ ok: false, reason: 'not-found' });

    const renamed = apply(doc, renameCase(doc, 2, 'FLAKY is down'));
    expect(changedLines(doc.text, renamed)).toEqual({
      removed: ['      "name": "FLAKY fails its three attempts: the chain fails",'],
      added: ['      "name": "FLAKY is down",']
    });
    expect(renameCase(doc, 2, 'SLOW ends in time: FALLBACK is left out and CLOSE still runs')).toMatchObject({
      reason: 'duplicate-id'
    });
    expect(valueOf(apply(doc, renameCase(doc, 2, ''))).tests[2].name).toBeUndefined();

    const copy = ok(duplicateCase(doc, 1));
    expect(copy.key).toBe('2');
    const copied = valueOf(applyEdits(doc.text, copy.edits, stable)).tests;
    expect(copied).toHaveLength(4);
    expect(copied[2]).toEqual({ ...copied[1], name: `${copied[1].name} (copy)` });
    const again = { ...doc, text: applyEdits(doc.text, copy.edits, stable) };
    expect(valueOf(apply(again, duplicateCase(again, 1))).tests[2].name).toBe(`${copied[1].name} (copy 2)`);
    const single = fixture('single.test.json');
    const fromSingle = valueOf(apply(single, duplicateCase(single, -1)));
    expect(fromSingle.tests.map((item: any) => item.name)).toEqual([undefined, 'case 1 (copy)']);
  });

  it('edits keep the format of a file that Prettier does not format, and the keys no one reads', () => {
    const doc = fixture('tabs.test.json');
    const options = { prettierStable: false, eol: '\n' as const };
    const text = applyEdits(doc.text, ok(setExpectation(doc, 1, ['processes', 'CLOSE'], 'end')).edits, options);
    // (jsonc-parser writes the new key with the file's tabs: that line is laid out again, nothing else changes)
    const { removed, added } = changedLines(doc.text, text);
    expect(removed).toEqual(['\t\t\t"expect": {"status": "end", "processes": {"FALLBACK": "ignored"}}']);
    expect(added.every(line => line.startsWith('\t\t\t'))).toBe(true);
    expect(valueOf(text).tests[1].expect).toEqual({ status: 'end', processes: { FALLBACK: 'ignored', CLOSE: 'end' } });
    expect(text).toContain('"x-team": {"owner": "ops",   "since": 2026}');
    const renamed = applyEdits(doc.text, ok(renameCase(doc, 0, 'with tabs')).edits, options);
    expect(changedLines(doc.text, renamed).added).toEqual(['\t\t\t"name": "with tabs",']);
  });
});

describe('test files', () => {
  it('createTestFile: next to the other tests, or next to the chain file; the path rules', async () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const created = okProject(createTestFile(project, { chain: 'STOCK_ALERTS', name: 'low stock is saved' }));
    expect(created.create).toHaveLength(1);
    const file = created.create![0];
    expect(file).toMatchObject({ fileId: 'tests/stock-alerts.test.json', kind: 'test' });
    expect(await prettierFormat(file.text, file.fileId)).toBe(file.text);
    const value = valueOf(file.text);
    expect(value.chain).toBe('STOCK_ALERTS');
    expect(value.tests[0].name).toBe('low stock is saved');
    expect(value.tests[0].expect).toEqual({ status: 'end' });
    expect(Object.keys(value.tests[0].simulate)).toEqual(['GET_LOW_STOCK', 'SAVE_ALERT', 'SUMMARY']);
    // a name taken: -2
    expect(okProject(createTestFile(project, { chain: 'ORDERS_PIPELINE' })).create![0].fileId).toBe(
      'tests/orders-pipeline-2.test.json'
    );
    expect(okProject(createTestFile(project, { chain: 'ORDERS_PIPELINE/PER_ORDER' })).create![0].fileId).toBe(
      'tests/orders-pipeline-per-order.test.json'
    );
    // no test files yet: next to the chain file
    const run = buildProjectModel(projectDocuments(RUN_PROJECT));
    expect(okProject(createTestFile(run, { chain: 'ROWS' })).create![0].fileId).toBe('chains/rows.test.json');
    expect(okProject(createTestFile(run, { chain: 'ROWS', path: 'checks/rows.test.json' })).create![0].fileId).toBe(
      'checks/rows.test.json'
    );
    for (const bad of [
      '../x.test.json',
      '/tmp/x.test.json',
      'tests/x.json',
      'chains/x.txt',
      'node_modules/x.test.json',
      '.hidden/x.test.json',
      'tests/.x.test.json',
      'tests/orders-pipeline.test.json'
    ]) {
      expect(createTestFile(project, { chain: 'STOCK_ALERTS', path: bad }), bad).toMatchObject({
        ok: false,
        reason: 'invalid-value'
      });
    }
    expect(createTestFile(project, { chain: 'NOPE' })).toMatchObject({ ok: false, reason: 'not-found' });
    expect(createTestFile(project, { chain: 'ORDERS_PIPELINE/GET_PENDING' })).toMatchObject({ reason: 'not-found' });
  });

  it('deleteTestFile: only test files, only writable ones', () => {
    const documents = projectDocuments(DEMO);
    const project = buildProjectModel(documents);
    expect(okProject(deleteTestFile(project, 'tests/orders-pipeline.test.json')).remove).toEqual([
      'tests/orders-pipeline.test.json'
    ]);
    expect(deleteTestFile(project, 'chains/orders-pipeline.json')).toMatchObject({ reason: 'not-found' });
    const locked = buildProjectModel(
      documents.map(item => (item.kind === 'test' ? { ...item, writable: false } : item))
    );
    expect(deleteTestFile(locked, 'tests/orders-pipeline.test.json')).toMatchObject({ reason: 'read-only' });
  });
});

describe('scaffoldCase', () => {
  it('placeholders where the chain reads the answer; rows for a from; items for CHAIN/PROCESS', () => {
    const project = buildProjectModel(projectDocuments(PLAN_REFERENCE));
    const invoices = scaffoldCase(project, 'INVOICE_RUN');
    if (!invoices.ok) throw new Error(invoices.message);
    expect(invoices.testCase).toEqual({
      chain: 'INVOICE_RUN',
      simulate: {
        LOGIN: { msg_output: '' },
        GET_ORDERS: { data_output: [{ orderId: '', amount: '' }] },
        SUMMARY: {},
        // (its outputs are read, but they do not come from what its executor answers)
        CREATE_INVOICE: {},
        MAIL_INVOICE: {}
      },
      expect: { status: 'end' }
    });
    const rows = scaffoldCase(project, 'INVOICE_RUN/PER_ORDER', { name: 'one order' });
    if (!rows.ok) throw new Error(rows.message);
    expect(rows.testCase).toEqual({
      chain: 'INVOICE_RUN/PER_ORDER',
      name: 'one order',
      items: [{ orderId: '', amount: '' }],
      simulate: { CREATE_INVOICE: {}, MAIL_INVOICE: {} },
      expect: { status: 'end' }
    });
    const perRow = scaffoldCase(project, 'PLAN_FRAGMENTS');
    expect(perRow.ok && perRow.testCase.simulate).toEqual({
      GET_ORDERS: { data_output: [{ orderId: '' }] },
      CAPTURE: {}
    });
    expect(scaffoldCase(project, 'NOPE')).toMatchObject({ ok: false, reason: 'not-found' });
    const run = buildProjectModel(projectDocuments(RUN_PROJECT));
    const iter = scaffoldCase(run, 'ITER');
    expect(iter.ok && iter.testCase.input).toEqual([{}]);
  });

  it('every process that starts has an answer, and every answer is for a process (the CLI says so), on every fixture chain', async () => {
    for (const source of [DEMO, PLAN_REFERENCE, RUN_PROJECT]) {
      const folder = temp(source);
      const documents: ProjectDocument[] = projectDocuments(folder);
      const project = buildProjectModel(documents);
      const files: string[] = [];
      for (const chain of project.chains) {
        const targets = [chain.id!];
        for (const process of (chain.value?.processes as any[]) ?? [])
          if (process.for_each) targets.push(`${chain.id}/${process.id}`);
        for (const target of targets) {
          const result = okProject(
            createTestFile(project, { chain: target, path: `scaffold/${target.replace('/', '-')}.test.json` })
          );
          await applyProjectResult(documents, result, folder);
          files.push(result.create![0].fileId);
        }
      }
      const run = runnerty<TestRun>(folder, ['test', ...files, '--json']);
      expect(run.tests.length, source).toBe(files.length);
      for (const test of run.tests) {
        expect(test.result, `${test.name}: ${test.failures.join(' | ')}`).toBeDefined();
        expect(test.result!.not_simulated, test.file).toEqual([]);
        expect(test.result!.unknown_simulations, test.file).toEqual([]);
      }
    }
  });
});
