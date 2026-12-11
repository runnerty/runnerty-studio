/**
 * `POST /api/tests/run` of the mock (installed by mock.ts): realistic results of `runnerty test`.
 *
 * A case that runs as in the demo fixture (same chain, same simulate, at, custom values, rows) gets what a real
 * `runnerty test --json` of test/fixtures/demo did (data/tests-run.json, paths rewritten to /projects/demo). Any
 * other case (new, or with other simulations) gets an outcome made up from its simulations: each process ends or
 * fails as its answer says (retries count), in the order of the chain once its `depends_process` is met (else
 * ignored), rows come from the `data_output` of the for_each's `from`; `when`, queues and expressions are not
 * evaluated. Either way the case's `expect` is then compared as the CLI does (lib/test/expect.ts:
 * only what is written; objects key by key, lists whole, scalars with their type; `received` as an object against
 * the last execution; notifications by partial match), so editing an expectation fails and passes for real.
 */
import type {
  DraftSet,
  TestCaseOutcome,
  TestCaseResult,
  TestNotification,
  TestProcessOutcome,
  TestRowOutcome,
  TestRunRequest,
  TestRunResult
} from '../../shared/api.ts';
import { isObject } from '../../shared/jsonedit.ts';
import { closestName, indexChain, parseTestFile, type TestCaseInfo } from '../../shared/model/index.ts';
import snapshot from './data/tests-run.json';

const ROOT = '/projects/demo';

type View = (set?: DraftSet) => Map<string, string>;

const fixtures = import.meta.glob('../../../test/fixtures/demo/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

/** The demo as it is in the fixture: id → text. */
const original = new Map(
  Object.entries(fixtures).map(([path, text]) => [path.replace(/^.*test\/fixtures\/demo\//, ''), text])
);

const snapshotTests = (snapshot as unknown as { tests: (TestCaseResult & { file: string })[] }).tests;

// ───────────────────────────── The chains of a view ─────────────────────────────

function chainsOf(texts: Map<string, string>): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  let plan: { chains?: { chain_path?: string }[] } = {};
  try {
    plan = JSON.parse(texts.get('plan.json') ?? '{}') as typeof plan;
  } catch {
    return out;
  }
  for (const entry of plan.chains ?? []) {
    const text = entry.chain_path ? texts.get(entry.chain_path) : undefined;
    if (!text) continue;
    try {
      const chain = JSON.parse(text) as Record<string, unknown>;
      if (typeof chain.id === 'string') out.set(chain.id, chain);
    } catch {
      // (an unreadable chain file: its cases fail below)
    }
  }
  return out;
}

const originalChains = chainsOf(original);

/** What makes a run of a case: everything but its name, expect and description. */
function runKey(info: TestCaseInfo, chain: unknown): string {
  const { name: _name, expect: _expect, description: _description, $schema: _schema, ...rest } = info.effective;
  return JSON.stringify([rest, chain]);
}

const originalRuns = new Map<string, string>();
for (const [id, text] of original) {
  if (!id.endsWith('.test.json')) continue;
  for (const info of parseTestFile(text, id).cases)
    originalRuns.set(`${id}\n${info.name}`, runKey(info, originalChains.get(info.chain ?? '') ?? null));
}

// ───────────────────────────── Comparing (lib/test/expect.ts) ─────────────────────────────

const show = (value: unknown): string => (value === undefined ? 'nothing' : JSON.stringify(value));

function differences(expected: unknown, actual: unknown, where: string, found: string[] = []): string[] {
  if (isObject(expected)) {
    if (!isObject(actual)) {
      found.push(`${where}: expected ${show(expected)}, but it is ${show(actual)}`);
      return found;
    }
    for (const key of Object.keys(expected)) differences(expected[key], actual[key], `${where}.${key}`, found);
    return found;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      found.push(`${where}: expected ${show(expected)}, but it is ${show(actual)}`);
      return found;
    }
    expected.forEach((item, index) => differences(item, actual[index], `${where}[${index}]`, found));
    return found;
  }
  if (expected !== actual) found.push(`${where}: expected ${show(expected)}, but it is ${show(actual)}`);
  return found;
}

function expectationOf(expected: unknown, at: string, found: string[]): Record<string, unknown> | null {
  if (typeof expected === 'string') return { status: expected };
  if (isObject(expected)) return expected;
  found.push(
    `${at}: what is expected is a status (a text, as "end") or an object ({ "status": "end", ... }), but it is ${show(expected)}`
  );
  return null;
}

function compareProcess(
  id: string,
  expected: unknown,
  actual: TestProcessOutcome | undefined,
  where: string,
  found: string[]
) {
  const at = `${where}${id}`;
  const wanted = expectationOf(expected, at, found);
  if (!wanted) return;
  if (!actual) {
    found.push(`${at}: the chain has no process with that id`);
    return;
  }
  for (const [key, value] of Object.entries(wanted)) {
    if (key === 'received' && !Array.isArray(value)) {
      const calls = actual.received ?? [];
      if (!calls.length) found.push(`${at}.received: expected ${show(value)}, but its executor was not called`);
      else differences(value, calls[calls.length - 1], `${at}.received`, found);
    } else differences(value, actual[key], `${at}.${key}`, found);
  }
}

function compareRows(expected: unknown, actual: unknown, where: string, found: string[]) {
  if (!Array.isArray(expected)) {
    found.push(`${where}: what is expected of the rows must be a list, one element per row`);
    return;
  }
  if (!Array.isArray(actual)) {
    found.push(`${where}: expected ${expected.length} row(s), but nothing ran there`);
    return;
  }
  if (actual.length !== expected.length) {
    found.push(`${where}: expected ${expected.length} row(s), but ${actual.length} ran`);
    return;
  }
  expected.forEach((row, index) => {
    const wanted = expectationOf(row, `${where}[${index}]`, found);
    if (wanted) compareExecution(wanted, actual[index] as TestRowOutcome, `${where}[${index}].`, found);
  });
}

function compareExecution(
  expected: Record<string, unknown>,
  actual: { status: string; processes?: Record<string, TestProcessOutcome>; rows?: unknown },
  where: string,
  found: string[]
) {
  if (expected.status !== undefined) differences(expected.status, actual.status, `${where}status`, found);
  for (const [id, wanted] of Object.entries(isObject(expected.processes) ? expected.processes : {}))
    compareProcess(id, wanted, actual.processes?.[id], `${where}processes.`, found);
  for (const [id, wanted] of Object.entries(isObject(expected.rows) ? expected.rows : {}))
    compareRows(wanted, isObject(actual.rows) ? actual.rows[id] : undefined, `${where}rows.${id}`, found);
}

function compare(info: TestCaseInfo, result: TestCaseOutcome): string[] {
  const found: string[] = [];
  for (const id of result.not_simulated)
    found.push(`The process ${id} started, and the test has no simulation for it ("simulate").`);
  for (const { id, suggestion } of result.unknown_simulations)
    found.push(
      `simulate.${id}: the chain ${info.chain} has no process with that id: it simulates nothing.${suggestion ? ` Did you mean "${suggestion}"?` : ''}`
    );
  for (const problem of info.problems) if (problem.level === 'error') found.push(problem.message);
  const expected = info.effective.expect;
  if (!isObject(expected)) return found;
  if (Array.isArray(result.rows) && !('processes' in result)) {
    if (expected.status !== undefined) differences(expected.status, result.status, 'status', found);
    if (expected.rows !== undefined) compareRows(expected.rows, result.rows, 'rows', found);
  } else compareExecution(expected, result as Parameters<typeof compareExecution>[1], '', found);
  const sent = result.notifications ?? [];
  (Array.isArray(expected.notifications) ? expected.notifications : []).forEach((wanted, index) => {
    if (!sent.some(notification => !differences(wanted, notification, '').length))
      found.push(`notifications[${index}]: nothing like ${show(wanted)} was notified`);
  });
  return found;
}

// ───────────────────────────── A made-up run ─────────────────────────────

const failed = (answer: unknown): boolean =>
  isObject(answer) && answer.error !== undefined && answer.error !== false && answer.error !== null;

/** Whether `depends_process` is met by the processes run so far: ids (all ended), `$end`, `$fail`, `$finalized`, `$and`, `$or`. */
function dependenciesMet(condition: unknown, done: Record<string, TestProcessOutcome>): boolean {
  const status = (id: unknown) => (typeof id === 'string' ? done[id]?.status : undefined);
  if (condition === undefined || condition === null) return true;
  if (typeof condition === 'string') return status(condition) === 'end';
  if (Array.isArray(condition)) return condition.every(item => dependenciesMet(item, done));
  if (!isObject(condition)) return true;
  return Object.entries(condition).every(([key, value]) => {
    if (key === '$end') return status(value) === 'end';
    if (key === '$fail') return status(value) === 'error';
    if (key === '$finalized') return ['end', 'error', 'ignored'].includes(String(status(value)));
    if (key === '$and') return Array.isArray(value) && value.every(item => dependenciesMet(item, done));
    if (key === '$or') return Array.isArray(value) && value.some(item => dependenciesMet(item, done));
    return true;
  });
}

function synthesize(info: TestCaseInfo, chain: Record<string, unknown>): TestCaseOutcome {
  const index = indexChain(chain);
  const simulate = isObject(info.effective.simulate) ? info.effective.simulate : {};
  const notSimulated: string[] = [];
  const answerOf = (id: string): unknown => (Object.hasOwn(simulate, id) ? simulate[id] : simulate['*']);
  let rowCounter = new Map<string, number>();
  const run = (entry: { id: string; value: Record<string, unknown> }, item?: unknown): TestProcessOutcome => {
    const exec = isObject(entry.value.exec) ? entry.value.exec : {};
    const { id: _id, ...params } = exec;
    let answer = answerOf(entry.id);
    if (answer === undefined || answer === null) {
      if (!notSimulated.includes(entry.id)) notSimulated.push(entry.id);
      return { status: 'error', attempts: 1, received: [params], err_output: 'no simulation' };
    }
    let list = Array.isArray(answer) ? answer : [answer];
    if (item !== undefined) {
      const matching = list.filter(
        a =>
          isObject(a) && isObject(a.item) && isObject(item) && Object.entries(a.item).every(([k, v]) => item[k] === v)
      );
      if (matching.length) list = matching;
      else {
        const plain = list.filter(a => !(isObject(a) && a.item !== undefined));
        const n = rowCounter.get(entry.id) ?? 0;
        rowCounter.set(entry.id, n + 1);
        list = plain.length ? [plain[Math.min(n, plain.length - 1)]] : list;
      }
    }
    const retries = Number(entry.value.retries) || 0;
    let attempts = 0;
    for (let i = 0; i <= retries; i++) {
      answer = list[Math.min(i, list.length - 1)];
      attempts++;
      if (!failed(answer)) break;
    }
    const last = isObject(answer) ? answer : {};
    const process: TestProcessOutcome = {
      status: failed(last) ? 'error' : 'end',
      attempts,
      received: Array.from({ length: attempts }, () => params)
    };
    if (typeof last.msg_output === 'string' && last.msg_output !== '') process.msg_output = last.msg_output;
    if (failed(last)) process.err_output = last.error === true ? 'simulated error' : String(last.error);
    return process;
  };
  /** Runs a process when its dependencies allow it (in the order of the chain); else it is left out. */
  const runAfter = (
    entry: { id: string; value: Record<string, unknown> },
    done: Record<string, TestProcessOutcome>,
    item?: unknown
  ): TestProcessOutcome =>
    dependenciesMet(entry.value.depends_process, done) ? run(entry, item) : { status: 'ignored' };
  const rowsFor = (forEach: (typeof index.main)[number], items: unknown[]): TestRowOutcome[] => {
    const entries = forEach.forEach === 'container' ? (index.rows.get(forEach.key) ?? []) : [forEach];
    return items.map(item => {
      const processes: Record<string, TestProcessOutcome> = {};
      for (const entry of entries) if (entry.id) processes[entry.id] = runAfter(entry, processes, item);
      const status = Object.values(processes).some(p => p.status === 'error') ? 'error' : 'end';
      const input = isObject(item)
        ? Object.fromEntries(Object.entries(item).map(([k, v]) => [`ITEM_${k}`, v]))
        : { ITEM: item };
      return { status, processes, input };
    });
  };
  const outcome: TestCaseOutcome = {
    chain: info.target ?? '',
    status: 'end',
    notifications: [] as TestNotification[],
    not_simulated: notSimulated,
    unknown_simulations: []
  };
  if (info.forEach) {
    const forEach = index.main.find(e => e.id === info.forEach);
    const items = Array.isArray(info.effective.items) ? info.effective.items : [info.effective.item];
    outcome.rows = forEach ? rowsFor(forEach, items) : [];
  } else {
    const processes: Record<string, TestProcessOutcome> = {};
    const rows: Record<string, TestRowOutcome[]> = {};
    for (const entry of index.main) {
      if (!entry.id) continue;
      if (entry.forEach === null) processes[entry.id] = runAfter(entry, processes);
    }
    for (const entry of index.main) {
      if (!entry.id || entry.forEach === null) continue;
      const from = isObject(entry.value.for_each) ? entry.value.for_each.from : undefined;
      const source = typeof from === 'string' ? answerOf(from) : undefined;
      const last = Array.isArray(source) ? source[source.length - 1] : source;
      const data = isObject(last) && Array.isArray(last.data_output) ? last.data_output : [];
      rowCounter = new Map();
      rows[entry.id] = rowsFor(entry, data);
    }
    outcome.processes = processes;
    if (Object.keys(rows).length) outcome.rows = rows;
  }
  const ids = new Set([...index.byKey.values()].map(e => e.id).filter(Boolean));
  outcome.unknown_simulations = Object.keys(simulate)
    .filter(id => id !== '*' && !ids.has(id))
    .map(id => {
      const suggestion = closestName(id, ids);
      return suggestion ? { id, suggestion } : { id };
    });
  const continues = new Set(index.main.filter(e => e.value.chain_action_on_fail === 'continue').map(e => e.id));
  const anyError =
    Object.entries(outcome.processes ?? {}).some(([id, p]) => p.status === 'error' && !continues.has(id)) ||
    (Array.isArray(outcome.rows)
      ? outcome.rows.some(r => r.status === 'error')
      : Object.values(outcome.rows ?? {}).some(list => list.some(r => r.status === 'error')));
  outcome.status = anyError ? 'error' : 'end';
  return outcome;
}

// ───────────────────────────── The route ─────────────────────────────

function runTests(view: View, body: TestRunRequest): TestRunResult {
  const texts = view(body);
  const chains = chainsOf(texts);
  const files = [...texts.keys()].filter(id => id.endsWith('.test.json') && (!body.files || body.files.includes(id)));
  const tests: TestCaseResult[] = [];
  let total = 0;
  for (const fileId of files) {
    const file = parseTestFile(texts.get(fileId) ?? '', fileId);
    if (file.cases.length === 0) {
      const problem = file.problems[0]?.message ?? `${fileId}: no cases`;
      tests.push({
        file: `${ROOT}/${fileId}`,
        fileId,
        name: fileId,
        passed: false,
        failures: [problem],
        error: problem
      });
      continue;
    }
    for (const info of file.cases) {
      total++;
      if (body.name && !info.name.toLowerCase().includes(body.name.toLowerCase())) continue;
      const chain = info.chain ? chains.get(info.chain) : undefined;
      if (!chain) {
        tests.push({
          file: `${ROOT}/${fileId}`,
          fileId,
          name: info.name,
          passed: false,
          failures: [],
          error: info.chain
            ? `There is no chain "${info.chain}" in the plan.`
            : 'The test needs "chain": the chain to run.'
        });
        continue;
      }
      const key = `${fileId}\n${info.name}`;
      const same = originalRuns.get(key) === runKey(info, chain);
      const recorded = same
        ? snapshotTests.find(t => t.file === `${ROOT}/${fileId}` && t.name === info.name)
        : undefined;
      const outcome = recorded?.result ? structuredClone(recorded.result) : synthesize(info, chain);
      const failures = compare(info, outcome);
      tests.push({
        file: `${ROOT}/${fileId}`,
        fileId,
        name: info.name,
        passed: failures.length === 0,
        failures,
        result: outcome
      });
    }
  }
  if (body.name && tests.length === 0)
    return {
      tests: [],
      passed: 0,
      failed: 0,
      skipped: 0,
      error: `No case matches --name "${body.name}" (${total} cases in the test files).`
    };
  const passed = tests.filter(t => t.passed).length;
  return { tests, passed, failed: tests.length - passed, skipped: 0 };
}

export function installMockTests(view: View, ready: Promise<void>): void {
  const inner = window.fetch;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      window.location.href
    );
    if (url.origin !== window.location.origin || url.pathname !== '/api/tests/run') return inner(input, init);
    await ready;
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as TestRunRequest;
    // A run takes a moment: each case is a process of its own.
    await new Promise(resolve => setTimeout(resolve, 600 + 120 * (body.name ? 1 : 6)));
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return new Response(JSON.stringify(runTests(view, body)), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };
}
