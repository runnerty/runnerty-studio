import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { InspectResult } from '../../src/shared/api.ts';
import { parseDocument } from '../../src/shared/jsonedit.ts';
import {
  buildProjectModel,
  deriveChainGraph,
  findChain,
  START_KEY,
  type ChainGraph,
  type ContainerNode,
  type GraphEdge,
  type ProcessNode
} from '../../src/shared/model/index.ts';
import {
  allFixtureChains,
  DEMO,
  PLAN_REFERENCE,
  projectDocuments,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

const graphOf = (project: string, id: string): ChainGraph => {
  const model = buildProjectModel(projectDocuments(project));
  const chain = findChain(model, id)!;
  return deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: model.config });
};
const node = (graph: ChainGraph, key: string) => graph.nodes.find(item => item.key === key);
const edges = (graph: ChainGraph, filter: Partial<GraphEdge>): GraphEdge[] =>
  graph.edges.filter(edge => Object.entries(filter).every(([key, value]) => edge[key as keyof GraphEdge] === value));

describe('(a) parse → derive never throws', () => {
  for (const chain of allFixtureChains()) {
    it(chain.fileId, () => {
      const graph = deriveChainGraph(parseDocument(chain.text).value);
      expect(graph.chainId).toBe(chain.id);
      expect(graph.problems).toEqual([]);
    });
  }
  it('odd shapes', () => {
    for (const value of [
      null,
      1,
      'x',
      [],
      {},
      { processes: 'x' },
      { processes: [null, 1, { for_each: 3 }, { id: 'A', depends_process: 7 }] },
      { sequence: [{}] }
    ]) {
      expect(() => deriveChainGraph(value)).not.toThrow();
    }
  });
});

describe('ORDERS_PIPELINE', () => {
  const graph = graphOf(DEMO, 'ORDERS_PIPELINE');

  it('has a Start node with its schedule', () => {
    const start = node(graph, START_KEY);
    expect(start?.kind).toBe('start');
    if (start?.kind !== 'start') return;
    expect(start.rows).toEqual([
      {
        kind: 'trigger',
        index: 0,
        triggerId: 'schedule_default',
        type: '@runnerty-trigger-schedule',
        text: 'schedule */10 * * * * (Europe/Madrid)',
        details: ['deadline 5m'],
        path: ['triggers', 0]
      }
    ]);
    expect(start.header).toMatchObject({
      id: 'ORDERS_PIPELINE',
      queue: 'shop_db',
      notifications: { on_start: 1, on_end: 1, on_deadline: 1 }
    });
    expect(start.header.defaultsProcesses).toEqual(['retries', 'retry_delay', 'timeout']);
  });

  it('draws PER_ORDER as a container with its rows', () => {
    const container = node(graph, 'PER_ORDER') as ContainerNode;
    expect(container.kind).toBe('container');
    expect(container.forEach.text).toBe('each row of GET_PENDING · ×3 · on_error continue · key id');
    expect(container.children).toEqual(['PER_ORDER/SCORE', 'PER_ORDER/SAVE', 'PER_ORDER/ALERT']);
    expect(container.path).toEqual(['processes', 2]);
    const save = node(graph, 'PER_ORDER/SAVE') as ProcessNode;
    expect(save).toMatchObject({
      id: 'SAVE',
      parent: 'PER_ORDER',
      placement: { kind: 'row', container: 'PER_ORDER', index: 1 }
    });
    expect(save.path).toEqual(['processes', 2, 'for_each', 'processes', 1]);
    expect(save.badges.expect?.short).toBe('DB_AFFECTEDROWS = 1');
    expect(save.badges.notifications).toEqual({ on_end: 1 });
    expect((node(graph, 'PER_ORDER/SCORE') as ProcessNode).root).toBe(true);
  });

  it('has the rows, dependency and start edges', () => {
    expect(edges(graph, { kind: 'rows' }).map(edge => [edge.source, edge.target])).toEqual([
      ['GET_PENDING', 'PER_ORDER']
    ]);
    expect(edges(graph, { kind: 'start' }).map(edge => edge.target)).toEqual(['GET_PENDING']);
    const nothing = edges(graph, { target: 'NOTHING_TO_DO' })[0];
    expect(nothing).toMatchObject({
      source: 'GET_PENDING',
      status: 'end',
      afterRows: true,
      rowsOf: ['PER_ORDER'],
      editable: true
    });
    expect(edges(graph, { target: 'REPORT' })[0]).toMatchObject({
      source: 'PER_ORDER',
      status: 'finalized',
      path: ['processes', 3, 'depends_process']
    });
    expect(edges(graph, { scope: 'PER_ORDER' }).map(edge => [edge.source, edge.target])).toEqual([
      ['PER_ORDER/SCORE', 'PER_ORDER/SAVE'],
      ['PER_ORDER/SAVE', 'PER_ORDER/ALERT']
    ]);
  });

  it('summarises when and expect', () => {
    const nothing = node(graph, 'NOTHING_TO_DO') as ProcessNode;
    expect(nothing.badges.when).toMatchObject({
      text: '@OUT(GET_PENDING, count) = 0',
      short: 'count = 0',
      path: ['processes', 1, 'when']
    });
    const record = node(graph, 'RECORD_RUN') as ProcessNode;
    expect(record.badges.expect?.text).toBe('@GV(PROCESS_EXEC_DB_AFFECTEDROWS) = 1');
    const report = node(graph, 'REPORT') as ProcessNode;
    expect(report.badges.files).toEqual(['report']);
    expect(report.dependency).toMatchObject({ form: 'simple', text: 'PER_ORDER finished' });
  });
});

describe('other constructs', () => {
  it('sequence: numbered steps and sequence edges', () => {
    const graph = graphOf(DEMO, 'CUSTOMER_SEGMENTS');
    const steps = graph.nodes
      .filter((item): item is ProcessNode => item.kind === 'process')
      .map(item => [item.key, item.step]);
    expect(steps).toEqual([
      ['GET_CUSTOMERS', 1],
      ['SEGMENT', 2],
      ['TO_CSV', 3],
      ['SHOW', 4]
    ]);
    expect(edges(graph, { kind: 'sequence' }).every(edge => !edge.editable)).toBe(true);
    expect(edges(graph, { kind: 'sequence' })).toHaveLength(3);
  });

  it('sequence and processes together (NIGHTLY_CLOSE)', () => {
    const graph = graphOf(PLAN_REFERENCE, 'NIGHTLY_CLOSE');
    expect(edges(graph, { kind: 'sequence' }).map(edge => [edge.source, edge.target])).toEqual([
      ['CLOSE_DAY', 'REBUILD']
    ]);
    expect(edges(graph, { target: 'REPORT' }).map(edge => edge.source)).toEqual(['REBUILD', 'AUDIT']);
    expect(edges(graph, { kind: 'start' }).map(edge => edge.target)).toEqual(['CLOSE_DAY']);
  });

  it('a for_each with its own exec is a per-row process node', () => {
    const graph = graphOf(DEMO, 'STOCK_ALERTS');
    const save = node(graph, 'SAVE_ALERT') as ProcessNode;
    expect(save.kind).toBe('process');
    expect(save.perRow).toMatchObject({
      from: 'GET_LOW_STOCK',
      itemKey: 'sku',
      text: 'each row of GET_LOW_STOCK · key sku'
    });
    expect(save.root).toBe(false);
    expect(edges(graph, { kind: 'rows' })[0]).toMatchObject({ source: 'GET_LOW_STOCK', target: 'SAVE_ALERT' });
  });

  it('$and of statuses: one edge per term', () => {
    const graph = graphOf(DEMO, 'RETRIES_AND_TIMEOUTS');
    expect(edges(graph, { target: 'CLOSE' }).map(edge => [edge.source, edge.status, edge.inCondition])).toEqual([
      ['FLAKY', 'end', undefined],
      ['FALLBACK', 'finalized', undefined]
    ]);
    expect((node(graph, 'CLOSE') as ProcessNode).join).toBeUndefined();
    expect(node(graph, 'START_NODE_DOES_NOT_EXIST') as unknown).toBeUndefined();
  });

  it('$or with a value: edges from what it names and a condition join', () => {
    const graph = graphOf(PLAN_REFERENCE, 'ORDER_EXPORT');
    const close = node(graph, 'CLOSE') as ProcessNode;
    expect(close.dependency?.form).toBe('complex');
    expect(close.join).toMatchObject({ mode: 'condition', text: 'SEND_TO_CRM finished or @GV(FORCE_CLOSE) is true' });
    expect(edges(graph, { target: 'CLOSE' })).toMatchObject([
      { source: 'SEND_TO_CRM', status: 'finalized', inCondition: true, editable: true }
    ]);
    const send = node(graph, 'SEND_TO_CRM') as ProcessNode;
    expect(send.badges.when?.text).toBe('@GV(CRM_ENABLED) = "1" and @GV(MODE) in ["full","partial"]');
    expect(send.badges.notifications).toEqual({ on_ignore: 1 });
  });

  it('server trigger, deadlines, depends_chains and on demand', () => {
    const fragments = graphOf(PLAN_REFERENCE, 'PLAN_FRAGMENTS');
    const start = fragments.nodes[0];
    if (start.kind !== 'start') throw new Error('no start');
    expect(start.rows[0]).toMatchObject({ kind: 'trigger', text: 'POST /hooks/orders', triggerId: 'server_default' });
    expect(start.header.deadlines).toEqual([
      { text: 'at 30 7 * * 1-5 (Europe/Madrid) within 8h', path: ['deadlines', 0] }
    ]);
    const reset = graphOf(DEMO, 'DEMO_RESET').nodes[0];
    expect(reset.kind === 'start' && reset.rows).toEqual([{ kind: 'on-demand', text: 'on demand' }]);
    const after = deriveChainGraph({
      id: 'B',
      depends_chains: [{ chain_id: 'A', process_id: 'P' }, 'C'],
      processes: []
    });
    expect(after.nodes[0].kind === 'start' && after.nodes[0].rows).toEqual([
      { kind: 'after-chain', chain: 'A', process: 'P', text: 'after A › P', path: ['depends_chains', 0] },
      { kind: 'after-chain', chain: 'C', text: 'after C', path: ['depends_chains', 1] }
    ]);
  });

  it('a second key of a condition is an ignored edge; legacy shapes are opaque', () => {
    const graph = deriveChainGraph({
      id: 'X',
      processes: [
        { id: 'A' },
        { id: 'B' },
        { id: 'C', depends_process: { $end: 'A', $fail: 'B' } },
        { id: 'D', depends_process: { id: 'A', ignore_fail: true } },
        { id: 'E', depends_process: { $end: ['A', 'B'] } }
      ]
    });
    expect(edges(graph, { target: 'C' }).map(edge => [edge.source, edge.status, !!edge.ignored])).toEqual([
      ['A', 'end', false],
      ['B', 'fail', true]
    ]);
    expect((node(graph, 'C') as ProcessNode).join?.text).toBe('A (ignored: $fail)');
    expect(edges(graph, { target: 'D' })).toMatchObject([{ source: 'A', opaque: true, editable: false }]);
    expect((node(graph, 'D') as ProcessNode).dependency?.form).toBe('opaque');
    expect(edges(graph, { target: 'E' }).map(edge => [edge.source, edge.opaque])).toEqual([
      ['A', true],
      ['B', true]
    ]);
  });

  it('keeps unknown ids and dependencies across a container as problems', () => {
    const graph = deriveChainGraph({
      id: 'X',
      processes: [
        { id: 'A', exec: {} },
        { id: 'B', depends_process: ['NOPE'], exec: {} },
        { id: 'F', for_each: { from: 'A', processes: [{ id: 'R', depends_process: ['A'], exec: {} }] } },
        { id: 'G', depends_process: ['R'], exec: {} }
      ]
    });
    expect(graph.problems.map(problem => [problem.code, problem.node, problem.path.join('.')]).sort()).toEqual([
      ['unknown-process', 'B', 'processes.1.depends_process.0'],
      ['unknown-process', 'F/R', 'processes.2.for_each.processes.0.depends_process.0'],
      ['unknown-process', 'G', 'processes.3.depends_process.0']
    ]);
    expect(graph.problems.find(problem => problem.node === 'F/R')?.message).toContain('for_each border');
    expect(graph.problems.find(problem => problem.node === 'G')?.message).toContain('for_each border');
    expect((node(graph, 'B') as ProcessNode).root).toBe(false);
    expect((node(graph, 'B') as ProcessNode).problems).toHaveLength(1);
  });

  it('marks what the engine refuses', () => {
    const graph = deriveChainGraph({
      id: 'X',
      sequence: [{ id: 'S1' }, { id: 'S2', depends_process: ['S1'] }, { id: 'S3', for_each: { from: 'S1' }, exec: {} }],
      processes: [
        { id: 'P', depends_process: ['Q'] },
        { id: 'Q', depends_process: ['P'] },
        {
          id: 'F',
          for_each: { from: 'P', processes: [{ id: 'N', for_each: { from: 'x' }, exec: {} }] },
          depends_process: ['P']
        }
      ]
    });
    expect(graph.problems.map(problem => problem.code).sort()).toEqual(
      [
        'dependency-cycle',
        'for-each-dependency',
        'for-each-in-sequence',
        'nested-for-each',
        'sequence-step-dependency'
      ].sort()
    );
  });

  it('every element carries its path in the file (inline chain of a plan)', () => {
    const graph = deriveChainGraph(
      { id: 'HELLO', processes: [{ id: 'SAY', exec: { id: 'shell_default', command: 'echo hello' } }] },
      { path: ['chains', 1] }
    );
    expect(graph.nodes.map(item => item.path)).toEqual([
      ['chains', 1],
      ['chains', 1, 'processes', 0]
    ]);
    expect((graph.nodes[1] as ProcessNode).executor).toEqual({ id: 'shell_default', summary: 'echo hello' });
  });
});

describe('(d) the graph agrees with runnerty inspect', () => {
  for (const project of [DEMO, PLAN_REFERENCE]) {
    let folder = '';
    let inspected: InspectResult;
    beforeAll(() => {
      folder = tempProject(project);
      inspected = runnerty<InspectResult>(folder, ['inspect', '--json']);
    });
    afterAll(() => removeTemp(folder));

    const model = buildProjectModel(projectDocuments(project));
    for (const chain of model.chains) {
      it(`${project === DEMO ? 'demo' : 'plan-reference'} ${chain.id}`, () => {
        const graph = deriveChainGraph(chain.value, { config: model.config });
        const processes = graph.nodes.filter((item): item is ProcessNode => item.kind === 'process');
        const containers = graph.nodes.filter((item): item is ContainerNode => item.kind === 'container');
        const main = processes.filter(item => !item.parent && !item.perRow);
        const byId = new Map(inspected.chains.map(item => [item.id, item]));
        const engine = byId.get(chain.id!)!;
        expect(engine.processes.map(item => item.id)).toEqual(main.map(item => item.id));

        // for_each: the engine lists CHAIN__PROCESS with the row processes
        const forEach = [
          ...containers.map(item => [item.id, item.children.map(key => key.split('/')[1])]),
          ...processes.filter(item => item.perRow).map(item => [item.id, [item.id]])
        ];
        for (const [id, rows] of forEach)
          expect(byId.get(`${chain.id}__${id as string}`)?.processes.map(item => item.id)).toEqual(rows);
        expect(inspected.chains.filter(item => item.id.startsWith(`${chain.id}__`)).length).toBe(forEach.length);

        // depends_on names the same processes (a dependency on a for_each is one on its `from`)
        const fromOf = new Map<string, string>();
        for (const item of [
          ...containers.map(c => [c.key, c.forEach.from]),
          ...processes.filter(p => p.perRow).map(p => [p.key, p.perRow!.from])
        ]) {
          fromOf.set(item[0] as string, item[1] as string);
        }
        const check = (engineChain: (typeof inspected.chains)[number], scope: string | null): void => {
          const ids = new Set(engineChain.processes.map(item => item.id));
          for (const process of engineChain.processes) {
            const key = scope ? `${scope}/${process.id}` : process.id;
            const named = new Set((process.depends_on.match(/[^\s()]+/g) ?? []).filter(word => ids.has(word)));
            const ours = new Set(
              graph.edges
                .filter(
                  edge =>
                    edge.target === key && (edge.kind === 'dependency' || edge.kind === 'sequence') && !edge.ignored
                )
                .map(edge => {
                  const id = edge.source.includes('/') ? edge.source.split('/')[1] : edge.source;
                  return scope ? id : (fromOf.get(edge.source) ?? id);
                })
            );
            expect([...ours].sort(), `${engineChain.id} › ${process.id}`).toEqual([...named].sort());
          }
        };
        check(engine, null);
        for (const container of containers) check(byId.get(`${chain.id}__${container.id}`)!, container.key);
      });
    }
  }
});
