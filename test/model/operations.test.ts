import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ValidateResult } from '../../src/shared/api.ts';
import { applyEdits, isObject, parseDocument, valueAt, type JsonPath } from '../../src/shared/jsonedit.ts';
import {
  addProcess,
  appendSequenceStep,
  buildProjectModel,
  connect,
  deleteProcess,
  deriveChainGraph,
  disconnect,
  editForEach,
  renameProcess,
  setChainField,
  setEdgeStatus,
  setField,
  type ChainDocument,
  type OperationResult,
  type ProcessNode
} from '../../src/shared/model/index.ts';
import {
  allFixtureChains,
  changedLines,
  DEMO,
  PLAN_REFERENCE,
  prettierFormat,
  projectDocuments,
  removeTemp,
  runnerty,
  seeded,
  tempProject,
  type FixtureChain
} from './helpers.ts';

const chains = allFixtureChains();
const fixture = (id: string): FixtureChain => chains.find(chain => chain.id === id)!;
const docOf = (chain: FixtureChain): ChainDocument => ({ fileId: chain.fileId, text: chain.text, path: [] });
const STABLE = { prettierStable: true, eol: '\n' as const };

function ok(result: OperationResult): Extract<OperationResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result;
}

/** Applies an operation to a fixture and formats the result as the server does on save. */
async function run(
  id: string,
  operation: (doc: ChainDocument) => OperationResult
): Promise<{ text: string; value: Record<string, unknown>; before: string; result: OperationResult }> {
  const chain = fixture(id);
  const result = ok(operation(docOf(chain)));
  const text = await prettierFormat(applyEdits(chain.text, result.edits, STABLE), chain.fileId);
  return { text, value: JSON.parse(text) as Record<string, unknown>, before: chain.text, result };
}

describe('(b) operations give the expected JSON, and after Prettier only the edited lines change', () => {
  it('adding a dependency to a process that had none', async () => {
    const { text, before, value } = await run('RETRIES_AND_TIMEOUTS', doc =>
      connect(doc, { source: 'FLAKY', target: 'SLOW' })
    );
    expect(valueAt(value, ['processes', 1, 'depends_process'])).toEqual(['FLAKY']);
    expect(Object.keys(valueAt(value, ['processes', 1]) as object)).toEqual([
      'id',
      'depends_process',
      'chain_action_on_fail',
      'timeout',
      'exec',
      'notifications'
    ]);
    expect(changedLines(before, text)).toEqual({ removed: [], added: ['      "depends_process": ["FLAKY"],'] });
  });

  it('changing ["A"] to a $fail', async () => {
    const { text, before } = await run('ORDERS_PIPELINE', doc =>
      setEdgeStatus(doc, { source: 'GET_PENDING', target: 'NOTHING_TO_DO' }, 'fail')
    );
    expect(changedLines(before, text)).toEqual({
      removed: ['      "depends_process": ["GET_PENDING"],'],
      added: ['      "depends_process": { "$fail": "GET_PENDING" },']
    });
  });

  it('adding one key to a one-line object keeps it on one line', async () => {
    const { text, before } = await run('ORDERS_PIPELINE', doc =>
      setField(doc, ['notifications', 'on_start', 0, 'mode'], 'warn')
    );
    expect(changedLines(before, text)).toEqual({
      removed: ['    "on_start": [{ "id": "console_default", "message": "▶ @GV(CHAIN_ID) started" }],'],
      added: ['    "on_start": [{ "id": "console_default", "message": "▶ @GV(CHAIN_ID) started", "mode": "warn" }],']
    });
  });

  it('a new field of a process goes in its canonical place', async () => {
    const { text, before } = await run('ORDERS_PIPELINE', doc =>
      setField(doc, ['processes', 4, 'timeout', 'delay'], '5m')
    );
    expect(changedLines(before, text)).toEqual({ removed: [], added: ['      "timeout": { "delay": "5m" },'] });
    const lines = text.split('\n');
    expect(lines[lines.indexOf('      "timeout": { "delay": "5m" },') - 2]).toBe('      "id": "RECORD_RUN",');
  });

  it('removing the last edge removes the key', async () => {
    const { text, before, value } = await run('ORDERS_PIPELINE', doc =>
      disconnect(doc, { source: 'REPORT', target: 'RECORD_RUN' })
    );
    expect(valueAt(value, ['processes', 4, 'depends_process'])).toBeUndefined();
    expect(changedLines(before, text)).toEqual({ removed: ['      "depends_process": ["REPORT"],'], added: [] });
  });

  it('adding an edge to a $and of statuses inserts one item', async () => {
    const { value, text, before } = await run('RETRIES_AND_TIMEOUTS', doc =>
      connect(doc, { source: 'SLOW', target: 'CLOSE' })
    );
    expect(valueAt(value, ['processes', 3, 'depends_process'])).toEqual({
      $and: [{ $end: 'FLAKY' }, { $finalized: 'FALLBACK' }, { $end: 'SLOW' }]
    });
    expect(changedLines(before, text)).toEqual({
      removed: ['        "$and": [{ "$end": "FLAKY" }, { "$finalized": "FALLBACK" }]'],
      added: ['        "$and": [{ "$end": "FLAKY" }, { "$finalized": "FALLBACK" }, { "$end": "SLOW" }]']
    });
  });

  it('adding an edge to a complex condition wraps it in $and', async () => {
    const { value } = await run('ORDER_EXPORT', doc => connect(doc, { source: 'EXPORT', target: 'CLOSE' }));
    expect(valueAt(value, ['processes', 3, 'depends_process'])).toEqual({
      $and: [{ $or: [{ $finalized: 'SEND_TO_CRM' }, { $true: '@GV(FORCE_CLOSE)' }] }, { $end: 'EXPORT' }]
    });
  });

  it('a mix of statuses is written as $and; back to all $end as a list', async () => {
    const mixed = await run('NIGHTLY_CLOSE', doc =>
      setEdgeStatus(doc, { source: 'AUDIT', target: 'REPORT' }, 'finalized')
    );
    expect(valueAt(mixed.value, ['processes', 1, 'depends_process'])).toEqual({
      $and: [{ $end: 'REBUILD' }, { $finalized: 'AUDIT' }]
    });
    const back = ok(
      setEdgeStatus({ fileId: 'x', text: mixed.text, path: [] }, { source: 'AUDIT', target: 'REPORT' }, 'end')
    );
    expect(
      valueAt(parseDocument(applyEdits(mixed.text, back.edits, STABLE)).value, ['processes', 1, 'depends_process'])
    ).toEqual(['REBUILD', 'AUDIT']);
  });

  it('setting the status of a term inside a complex condition renames its key in place', async () => {
    const { value } = await run('ORDER_EXPORT', doc =>
      setEdgeStatus(doc, { source: 'SEND_TO_CRM', target: 'CLOSE' }, 'end')
    );
    expect(valueAt(value, ['processes', 3, 'depends_process'])).toEqual({
      $or: [{ $end: 'SEND_TO_CRM' }, { $true: '@GV(FORCE_CLOSE)' }]
    });
  });

  it('removing a term of a complex condition', async () => {
    const { value } = await run('ORDER_EXPORT', doc => disconnect(doc, { source: 'SEND_TO_CRM', target: 'CLOSE' }));
    expect(valueAt(value, ['processes', 3, 'depends_process'])).toEqual({ $or: [{ $true: '@GV(FORCE_CLOSE)' }] });
  });

  it('adds a process at the end of processes, and to a container', async () => {
    const process = {
      id: 'NOTIFY',
      depends_process: ['RECORD_RUN'],
      exec: { id: 'shell_default', command: 'echo done' }
    };
    const { value, text, before, result } = await run('ORDERS_PIPELINE', doc => addProcess(doc, { process }));
    expect(result.ok && result.key).toBe('NOTIFY');
    expect(valueAt(value, ['processes', 5])).toEqual(process);
    expect(changedLines(before, text).removed).toEqual(['    }']);
    const row = await run('ORDERS_PIPELINE', doc =>
      addProcess(doc, {
        process: { id: 'LOG', depends_process: ['ALERT'], exec: { id: 'shell_default', command: 'echo' } },
        container: 'PER_ORDER'
      })
    );
    expect(valueAt(row.value, ['processes', 2, 'for_each', 'processes', 3, 'id'])).toBe('LOG');
    expect(row.result.ok && row.result.key).toBe('PER_ORDER/LOG');
  });

  it('creates processes when the chain only has a sequence', async () => {
    const { value } = await run('CUSTOMER_SEGMENTS', doc =>
      addProcess(doc, {
        process: { id: 'AUDIT', depends_process: ['SHOW'], exec: { id: 'shell_default', command: 'echo' } }
      })
    );
    expect(Object.keys(value).slice(-2)).toEqual(['sequence', 'processes']);
  });

  it('appends a step to a sequence', async () => {
    const { value, text, before } = await run('DEMO_RESET', doc =>
      appendSequenceStep(doc, { id: 'DONE', exec: { id: 'shell_default', command: 'echo done' } })
    );
    expect(valueAt(value, ['sequence', 4])).toEqual({
      id: 'DONE',
      exec: { id: 'shell_default', command: 'echo done' }
    });
    expect(changedLines(before, text).added).toEqual([
      '    },',
      '    { "id": "DONE", "exec": { "id": "shell_default", "command": "echo done" } }'
    ]);
  });

  it('deletes a process and the dependencies on it', async () => {
    const { value } = await run('RETRIES_AND_TIMEOUTS', doc => deleteProcess(doc, 'FALLBACK'));
    expect((value.processes as { id: string }[]).map(process => process.id)).toEqual(['FLAKY', 'SLOW', 'CLOSE']);
    expect(valueAt(value, ['processes', 2, 'depends_process'])).toEqual(['FLAKY']);
  });

  it('deleting reports what else references it', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const result = ok(deleteProcess(docOf(fixture('ORDERS_PIPELINE')), 'NOTHING_TO_DO', project));
    expect(result.remaining?.map(reference => `${reference.kind} ${reference.fileId}:${reference.line}`)).toEqual([
      'test-simulate tests/orders-pipeline.test.json:40',
      'test-expect-process tests/orders-pipeline.test.json:49',
      'test-expect-process tests/orders-pipeline.test.json:109'
    ]);
    const withExpressions = ok(deleteProcess(docOf(fixture('STOCK_EXPORT')), 'UPLOAD'));
    expect(withExpressions.remaining).toEqual([]);
    const report = deleteProcess(docOf(fixture('ORDER_EXPORT')), 'EXPORT');
    expect(report.ok).toBe(true);
    expect(report.ok && report.remaining?.map(reference => reference.text)).toEqual(['@OUT(EXPORT, rows)']);
  });

  it('edits a for_each header', async () => {
    const { value, text, before } = await run('ORDERS_PIPELINE', doc =>
      editForEach(doc, 'PER_ORDER', { max_parallel: 5, item_key: null })
    );
    expect(valueAt(value, ['processes', 2, 'for_each', 'max_parallel'])).toBe(5);
    expect(valueAt(value, ['processes', 2, 'for_each', 'item_key'])).toBeUndefined();
    expect(changedLines(before, text)).toEqual({
      removed: ['        "item_key": "id",', '        "max_parallel": 3,'],
      added: ['        "max_parallel": 5,']
    });
    const alias = await run('STOCK_ALERTS', doc =>
      editForEach(doc, 'SAVE_ALERT', { alias: { SKU: 'sku' }, on_error: 'continue' })
    );
    expect(valueAt(alias.value, ['processes', 1, 'for_each'])).toEqual({
      from: 'GET_LOW_STOCK',
      item_key: 'sku',
      alias: { SKU: 'sku' },
      on_error: 'continue'
    });
  });

  it('sets chain fields in their canonical place', async () => {
    const { text, before } = await run('DEMO_RESET', doc => setChainField(doc, 'namespace', 'demo'));
    expect(changedLines(before, text)).toEqual({ removed: [], added: ['  "namespace": "demo",'] });
    expect(text.split('\n').slice(1, 4)).toEqual([
      '  "id": "DEMO_RESET",',
      '  "name": "Leave the shop as it was created (to run the demo again)",',
      '  "namespace": "demo",'
    ]);
    const removed = await run('DEMO_RESET', doc => setChainField(doc, 'queue', undefined));
    expect(changedLines(before, removed.text)).toEqual({ removed: ['  "queue": "shop_db",'], added: [] });
  });

  it('works on an inline chain of a plan', () => {
    const text =
      '{\n  "chains": [\n    { "chain_path": "chains/orders.json" },\n    { "id": "HELLO", "processes": [{ "id": "SAY", "exec": { "id": "shell_default", "command": "echo hello" } }] }\n  ]\n}\n';
    const doc = { fileId: 'plan.json', text, path: ['chains', 1] };
    const result = ok(
      addProcess(doc, {
        process: { id: 'BYE', depends_process: ['SAY'], exec: { id: 'shell_default', command: 'echo bye' } }
      })
    );
    const after = applyEdits(text, result.edits, STABLE);
    expect(valueAt(parseDocument(after).value, ['chains', 1, 'processes', 1, 'id'])).toBe('BYE');
    expect(after.split('\n')[2]).toBe('    { "chain_path": "chains/orders.json" },');
  });
});

describe('refusals, explained', () => {
  const refusal = (result: OperationResult): string => (result.ok ? 'accepted' : result.reason);
  const orders = docOf(fixture('ORDERS_PIPELINE'));
  const segments = docOf(fixture('CUSTOMER_SEGMENTS'));

  it('no dependency into a sequence step', () => {
    const doc = docOf(fixture('NIGHTLY_CLOSE'));
    const result = connect(doc, { source: 'AUDIT', target: 'REBUILD' });
    expect(refusal(result)).toBe('rule');
    expect(!result.ok && result.message).toContain('step 2 of the sequence');
  });

  it('none across a for_each border', () => {
    expect(refusal(connect(orders, { source: 'GET_PENDING', target: 'PER_ORDER/SCORE' }))).toBe('rule');
    expect(refusal(connect(orders, { source: 'PER_ORDER/SAVE', target: 'REPORT' }))).toBe('rule');
  });

  it('a for_each has no depends_process, and does not go in a sequence', () => {
    expect(refusal(connect(orders, { source: 'NOTHING_TO_DO', target: 'PER_ORDER' }))).toBe('rule');
    expect(refusal(appendSequenceStep(segments, { id: 'X', for_each: { from: 'GET_CUSTOMERS' }, exec: {} }))).toBe(
      'rule'
    );
    expect(refusal(appendSequenceStep(segments, { id: 'X', depends_process: ['SHOW'], exec: {} }))).toBe('rule');
    expect(refusal(setField(orders, ['processes', 2, 'depends_process'], ['NOTHING_TO_DO']))).toBe('rule');
  });

  it('no nested for_each', () => {
    expect(
      refusal(
        addProcess(orders, { container: 'PER_ORDER', process: { id: 'X', for_each: { from: 'SCORE' }, exec: {} } })
      )
    ).toBe('rule');
  });

  it('no cycles', () => {
    const result = connect(orders, { source: 'RECORD_RUN', target: 'NOTHING_TO_DO' });
    expect(refusal(connect(orders, { source: 'RECORD_RUN', target: 'GET_PENDING' }))).toBe('rule');
    expect(refusal(result)).toBe('accepted');
    const steps = docOf(fixture('NIGHTLY_CLOSE'));
    expect(refusal(connect(steps, { source: 'REBUILD', target: 'AUDIT' }))).toBe('accepted');
    expect(refusal(connect(steps, { source: 'REPORT', target: 'AUDIT' }))).toBe('rule');
    const cycle = connect(docOf(fixture('RETRIES_AND_TIMEOUTS')), { source: 'CLOSE', target: 'FLAKY' });
    expect(refusal(cycle)).toBe('rule');
    expect(!cycle.ok && cycle.message).toContain('Circular dependency');
  });

  it('no duplicate ids, and ids that work in @OUT', () => {
    expect(refusal(addProcess(orders, { process: { id: 'SAVE', exec: {} } }))).toBe('duplicate-id');
    expect(refusal(addProcess(orders, { process: { id: 'A B', exec: {} } }))).toBe('invalid-id');
    expect(refusal(renameProcess(orders, 'REPORT', 'GET_PENDING'))).toBe('duplicate-id');
  });

  it('`from` must be a plain process of the chain', () => {
    expect(refusal(editForEach(orders, 'PER_ORDER', { from: 'PER_ORDER' }))).toBe('rule');
    expect(refusal(editForEach(orders, 'PER_ORDER', { from: 'NOPE' }))).toBe('rule');
    expect(refusal(editForEach(orders, 'PER_ORDER', { from: 'NOTHING_TO_DO' }))).toBe('accepted');
    expect(refusal(editForEach(orders, 'PER_ORDER', { max_parallel: 0 }))).toBe('invalid-value');
    expect(refusal(deleteProcess(orders, 'GET_PENDING'))).toBe('is-for-each-source');
  });

  it('structural and opaque edges are not edited as dependencies', () => {
    expect(refusal(disconnect(segments, { source: 'GET_CUSTOMERS', target: 'SEGMENT' }))).toBe('structural-edge');
    expect(refusal(disconnect(orders, { source: 'GET_PENDING', target: 'PER_ORDER' }))).toBe('structural-edge');
    expect(refusal(disconnect(orders, { source: '@start', target: 'GET_PENDING' }))).toBe('structural-edge');
    expect(refusal(connect(orders, { source: 'GET_PENDING', target: 'NOTHING_TO_DO' }))).toBe('edge-exists');
    const legacy = {
      fileId: 'c.json',
      path: [],
      text: JSON.stringify({
        id: 'L',
        processes: [
          { id: 'A', exec: {} },
          { id: 'B', depends_process: { id: 'A', ignore_fail: true }, exec: {} }
        ]
      })
    };
    expect(refusal(disconnect(legacy, { source: 'A', target: 'B' }))).toBe('opaque-dependency');
    expect(refusal(connect(legacy, { source: 'A', target: 'B' }))).toBe('edge-exists');
  });

  it('a key the engine ignores is removed alone; the first key of such an object is not', () => {
    const text = JSON.stringify(
      { id: 'X', processes: [{ id: 'A' }, { id: 'B' }, { id: 'C', depends_process: { $end: 'A', $fail: 'B' } }] },
      null,
      2
    );
    const doc = { fileId: 'c.json', path: [], text };
    expect(refusal(disconnect(doc, { source: 'A', target: 'C' }))).toBe('ignored-key-first');
    const result = ok(disconnect(doc, { source: 'B', target: 'C' }));
    expect(
      valueAt(parseDocument(applyEdits(text, result.edits, STABLE)).value, ['processes', 2, 'depends_process'])
    ).toEqual({ $end: 'A' });
    expect(refusal(setEdgeStatus(doc, { source: 'B', target: 'C' }, 'end'))).toBe('ignored-term');
  });

  it('ids are changed with rename', () => {
    expect(refusal(setField(orders, ['processes', 0, 'id'], 'X'))).toBe('protected-field');
    expect(refusal(setField(orders, ['processes', 0], { id: 'X' }))).toBe('protected-field');
    expect(refusal(setChainField(orders, 'id', 'X'))).toBe('protected-field');
    expect(
      refusal(setField(orders, ['processes', 0], { ...(JSON.parse(orders.text).processes[0] as object), retries: 3 }))
    ).toBe('accepted');
  });

  it('an invalid file is not edited', () => {
    expect(refusal(connect({ fileId: 'x', path: [], text: '{ "id": "A", }' }, { source: 'A', target: 'B' }))).toBe(
      'invalid-document'
    );
  });
});

// ───────────────────────────── (c) unknown keys survive ─────────────────────────────

interface Injected {
  path: JsonPath;
  value: unknown;
}

/** The chain with unknown keys at random places of random objects (deterministic). */
function inject(value: unknown, random: () => number, found: Injected[], path: JsonPath = []): unknown {
  if (Array.isArray(value)) return value.map((item, index) => inject(item, random, found, [...path, index]));
  if (!isObject(value)) return value;
  const entries: [string, unknown][] = Object.entries(value).map(([key, inner]) => [
    key,
    inject(inner, random, found, [...path, key])
  ]);
  if (random() < 0.6) {
    const key = `x_studio_${found.length}`;
    const injected = { n: found.length, note: 'unknown' };
    entries.splice(Math.floor(random() * (entries.length + 1)), 0, [key, injected]);
    found.push({ path: [...path, key], value: injected });
  }
  return Object.fromEntries(entries);
}

/** One operation of each kind that fits the chain. */
function operationsFor(doc: ChainDocument): [string, OperationResult][] {
  const graph = deriveChainGraph(parseDocument(doc.text).value);
  const processes = graph.nodes.filter((node): node is ProcessNode => node.kind === 'process');
  const main = processes.filter(node => !node.parent && node.placement.kind === 'processes' && !node.perRow);
  const result: [string, OperationResult][] = [
    ['add', addProcess(doc, { process: { id: 'ADDED', exec: { id: 'shell_default', command: 'echo' } } })],
    ['chain field', setChainField(doc, 'name', 'Renamed chain')],
    ['field', setField(doc, [...processes[0].path, 'retries'], 4)]
  ];
  const roots = main.filter(node => node.root);
  if (roots.length >= 2)
    result.push(['connect', connect(doc, { source: roots[0].key, target: roots[1].key }, 'finalized')]);
  const edge = graph.edges.find(item => item.kind === 'dependency' && item.editable && !item.inCondition);
  if (edge) {
    result.push(['status', setEdgeStatus(doc, edge, 'finalized')]);
    result.push(['disconnect', disconnect(doc, edge)]);
  }
  if (processes.some(node => node.step))
    result.push(['step', appendSequenceStep(doc, { id: 'STEP', exec: { id: 'shell_default', command: 'echo' } })]);
  const forEach = graph.nodes.find(node => node.kind === 'container' || (node.kind === 'process' && node.perRow));
  if (forEach) result.push(['for_each', editForEach(doc, forEach.key, { max_parallel: 2 })]);
  const renamed = processes.find(node => !node.parent);
  if (renamed) result.push(['rename', renameProcess(doc, renamed.key, 'RENAMED')]);
  const last = main[main.length - 1];
  if (last) result.push(['delete', deleteProcess(doc, last.key)]);
  return result;
}

describe('(c) unknown keys injected at random levels survive every operation, in place', () => {
  const random = seeded(20261210);
  for (const chain of chains) {
    it(chain.fileId, async () => {
      const injected: Injected[] = [];
      const value = inject(parseDocument(chain.text).value, random, injected);
      const text = await prettierFormat(JSON.stringify(value, null, 2), chain.fileId);
      const doc = { fileId: chain.fileId, text, path: [] };
      const done: string[] = [];
      for (const [name, result] of operationsFor(doc)) {
        if (!result.ok) continue;
        done.push(name);
        const after = parseDocument(applyEdits(text, result.edits, STABLE)).value;
        const renamedFrom =
          name === 'rename'
            ? (valueAt(
                value,
                deriveChainGraph(value)
                  .nodes.find(node => node.kind === 'process' && !node.parent)!
                  .path.concat('id')
              ) as string)
            : '';
        const deleted = name === 'delete' ? (JSON.parse(JSON.stringify(deletedPath(value))) as JsonPath) : null;
        for (const { path: original, value: expected } of injected) {
          if (deleted && deleted.every((segment, index) => original[index] === segment)) continue;
          const mapped = original.map(segment =>
            typeof segment === 'string' && renamedFrom ? segment.replace(`(${renamedFrom},`, '(RENAMED,') : segment
          );
          expect(valueAt(after, mapped), `${name}: ${mapped.join('.')}`).toEqual(expected);
          // Same place among the keys it had around it:
          const parentBefore = Object.keys(valueAt(value, original.slice(0, -1)) as object).map(key =>
            renamedFrom ? key.replace(`(${renamedFrom},`, '(RENAMED,') : key
          );
          const parentAfter = Object.keys(valueAt(after, mapped.slice(0, -1)) as object);
          const common = parentAfter.filter(key => parentBefore.includes(key));
          expect(common, `${name}: order of ${mapped.slice(0, -1).join('.')}`).toEqual(
            parentBefore.filter(key => common.includes(key))
          );
        }
      }
      expect(done.length).toBeGreaterThanOrEqual(4);
    });
  }
});

/** The path of the process `operationsFor` deletes (the last plain process of `processes`). */
function deletedPath(value: unknown): JsonPath {
  const graph = deriveChainGraph(value);
  const main = graph.nodes.filter(
    (node): node is ProcessNode =>
      node.kind === 'process' && !node.parent && node.placement.kind === 'processes' && !node.perRow
  );
  return main[main.length - 1]?.path ?? ['none'];
}

// ───────────────────────────── (e) runnerty validate ─────────────────────────────

describe('(e) after each kind of operation (and Prettier) runnerty validate reports no error', () => {
  let folder = '';
  beforeAll(() => {
    folder = tempProject(DEMO);
  });
  afterAll(() => removeTemp(folder));

  const cases: [string, string, (doc: ChainDocument) => OperationResult][] = [
    [
      'add process',
      'ORDERS_PIPELINE',
      doc =>
        addProcess(doc, {
          process: {
            id: 'NOTIFY',
            depends_process: ['RECORD_RUN'],
            exec: { id: 'shell_default', command: 'echo done' }
          }
        })
    ],
    [
      'add row process',
      'ORDERS_PIPELINE',
      doc =>
        addProcess(doc, {
          container: 'PER_ORDER',
          process: {
            id: 'LOG',
            depends_process: { $finalized: 'ALERT' },
            exec: { id: 'shell_default', command: 'echo "$ID"', env: { ID: '@ITEM(id)' } }
          }
        })
    ],
    ['delete process', 'RETRIES_AND_TIMEOUTS', doc => deleteProcess(doc, 'FALLBACK')],
    ['delete row process', 'ORDERS_PIPELINE', doc => deleteProcess(doc, 'PER_ORDER/ALERT')],
    ['rename process', 'STOCK_ALERTS', doc => renameProcess(doc, 'GET_LOW_STOCK', 'LOW_STOCK')],
    ['connect', 'RETRIES_AND_TIMEOUTS', doc => connect(doc, { source: 'FLAKY', target: 'SLOW' })],
    [
      'connect into $and',
      'RETRIES_AND_TIMEOUTS',
      doc => connect(doc, { source: 'SLOW', target: 'CLOSE' }, 'finalized')
    ],
    ['disconnect', 'ORDERS_PIPELINE', doc => disconnect(doc, { source: 'REPORT', target: 'RECORD_RUN' })],
    [
      'set edge status',
      'ORDERS_PIPELINE',
      doc => setEdgeStatus(doc, { source: 'GET_PENDING', target: 'NOTHING_TO_DO' }, 'finalized')
    ],
    [
      'set field',
      'WEBHOOK_NEW_ORDER',
      doc => setField(doc, ['processes', 0, 'timeout'], { delay: '30s', action: 'error' })
    ],
    ['remove field', 'ORDERS_PIPELINE', doc => setField(doc, ['processes', 1, 'when'], undefined)],
    [
      'edit for_each',
      'ORDERS_PIPELINE',
      doc => editForEach(doc, 'PER_ORDER', { max_parallel: 2, on_error: 'ignore', alias: { ORDER: 'id' } })
    ],
    [
      'append step',
      'DEMO_RESET',
      doc => appendSequenceStep(doc, { id: 'DONE', exec: { id: 'shell_default', command: 'echo done' } })
    ],
    ['set chain field', 'DEMO_RESET', doc => setChainField(doc, 'custom_values', { WHO: 'studio' })]
  ];
  for (const [name, id, operation] of cases) {
    it(name, async () => {
      const chain = fixture(id);
      const file = path.join(folder, chain.fileId);
      const result = ok(operation(docOf(chain)));
      fs.writeFileSync(file, await prettierFormat(applyEdits(chain.text, result.edits, STABLE), chain.fileId));
      try {
        const validation = runnerty<ValidateResult>(folder, ['validate', '--json']);
        expect(validation.diagnostics.filter(diagnostic => diagnostic.level === 'error')).toEqual([]);
      } finally {
        fs.writeFileSync(file, chain.text);
      }
    });
  }

  it('the plan-reference project validates too (sanity)', () => {
    const other = tempProject(PLAN_REFERENCE);
    try {
      expect(runnerty<ValidateResult>(other, ['validate', '--json']).diagnostics).toEqual([]);
    } finally {
      removeTemp(other);
    }
  });
});

describe('files that are not Prettier-stable: the same result, in their own indentation', () => {
  for (const chain of chains) {
    it(chain.fileId, () => {
      const text = JSON.stringify(parseDocument(chain.text).value, null, 4).replaceAll('\n', '\r\n') + '\r\n';
      const doc = { fileId: chain.fileId, text, path: [] };
      for (const [name, result] of operationsFor(doc)) {
        if (!result.ok) continue;
        const plain = applyEdits(text, result.edits, { prettierStable: false, eol: '\r\n' });
        const stable = applyEdits(text, result.edits, { prettierStable: true, eol: '\r\n' });
        expect(parseDocument(plain).value, name).toEqual(parseDocument(stable).value);
        expect(
          plain.split('\r\n').every(line => /^( {4})*(?! )/.test(line)),
          name
        ).toBe(true);
        expect(plain.replaceAll('\r\n', '').includes('\n'), name).toBe(false);
      }
    });
  }
});
