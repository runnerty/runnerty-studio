import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocument } from '../../src/shared/jsonedit.ts';
import { buildProjectModel, deriveDataFlow, deriveProjectGraph, producersOf } from '../../src/shared/model/index.ts';
import { allFixtureChains, DEMO, PLAN_REFERENCE, projectDocuments } from './helpers.ts';

const chainOf = (id: string): unknown => parseDocument(allFixtureChains().find(chain => chain.id === id)!.text).value;

describe('deriveDataFlow', () => {
  it('ORDERS_PIPELINE: every reader waits for what it reads; @ITEM fields per row process', () => {
    const flow = deriveDataFlow(chainOf('ORDERS_PIPELINE'));
    expect(flow.problems).toEqual([]);
    const edges = flow.edges.map(edge => `${edge.producer} → ${edge.reader} ${edge.name} ${edge.via}`);
    expect([...new Set(edges)]).toEqual([
      'GET_PENDING → NOTHING_TO_DO count depends_process',
      'PER_ORDER/SCORE → PER_ORDER/SAVE decision depends_process',
      'PER_ORDER/SCORE → PER_ORDER/SAVE score depends_process',
      'PER_ORDER/SCORE → PER_ORDER/ALERT decision depends_process',
      'PER_ORDER/SCORE → PER_ORDER/ALERT reasons depends_process',
      'GET_PENDING → REPORT count depends_process',
      'GET_PENDING → RECORD_RUN count depends_process'
    ]);
    expect(flow.edges.find(edge => edge.reader === 'NOTHING_TO_DO')).toMatchObject({
      inKey: true,
      path: ['processes', 1, 'when', '@OUT(GET_PENDING, count)']
    });
    expect(flow.items).toEqual([
      {
        process: 'PER_ORDER/SCORE',
        fields: ['id', 'amount', 'quantity', 'shipping_country', 'customer_country', 'customer_since'],
        paths: expect.any(Array),
        perRow: true
      },
      { process: 'PER_ORDER/SAVE', fields: ['id'], paths: expect.any(Array), perRow: true },
      { process: 'PER_ORDER/ALERT', fields: ['id', 'customer'], paths: expect.any(Array), perRow: true }
    ]);
    expect(producersOf(flow, 'PER_ORDER/ALERT')).toEqual(['PER_ORDER/SCORE']);
  });

  it('sequence, a per-row process, files and the chain’s own notifications', () => {
    const segments = deriveDataFlow(chainOf('CUSTOMER_SEGMENTS'));
    expect(segments.edges.map(edge => [edge.kind, edge.producer, edge.reader, edge.via])).toEqual([
      ['output', 'GET_CUSTOMERS', 'SEGMENT', 'sequence'],
      ['output', 'SEGMENT', 'TO_CSV', 'sequence'],
      ['file', 'TO_CSV', 'SHOW', 'sequence'],
      ['file', 'TO_CSV', 'SHOW', 'sequence']
    ]);
    const stock = deriveDataFlow(chainOf('STOCK_ALERTS'));
    expect(stock.edges.map(edge => [edge.producer, edge.reader, edge.via])).toEqual([
      ['GET_LOW_STOCK', 'SUMMARY', 'depends_process']
    ]);
    expect(stock.items).toEqual([
      {
        process: 'SAVE_ALERT',
        fields: ['sku', 'stock', 'min_stock', 'name', 'missing'],
        paths: expect.any(Array),
        perRow: true
      }
    ]);
    const exported = deriveDataFlow(chainOf('STOCK_EXPORT'));
    expect(exported.edges.map(edge => [edge.kind, edge.producer, edge.reader, edge.via])).toEqual([
      ['file', 'EXPORT', '@start', 'chain end'],
      ['filesize', 'EXPORT', '@start', 'chain end'],
      ['file', 'EXPORT', 'UPLOAD', 'depends_process']
    ]);
  });

  it('flags a reader that does not wait, an unknown producer and @ITEM outside rows', () => {
    const flow = deriveDataFlow({
      id: 'C',
      notifications: { on_start: [{ id: 'n', message: '@OUT(A, x)' }] },
      processes: [
        { id: 'A', exec: { id: 'e' }, outputs: { x: '1' } },
        { id: 'B', exec: { id: 'e', command: '@OUT(A, x) @OUT(NOPE, y) @ITEM(f)' } },
        { id: 'R', depends_process: { $running: 'A' }, exec: { id: 'e', command: '@OUT(A, x)' } },
        {
          id: 'E',
          for_each: {
            from: 'A',
            processes: [{ id: 'ROW', exec: { id: 'e', command: '@OUT(A, x) @OUT(B, z) @ITEM(f)' } }]
          }
        }
      ]
    });
    expect(flow.problems.map(problem => [problem.kind, problem.node])).toEqual([
      ['not-waiting', '@start'],
      ['not-waiting', 'B'],
      ['unknown-producer', 'B'],
      ['not-waiting', 'R'],
      ['not-waiting', 'E/ROW'],
      ['item-outside-rows', 'B']
    ]);
    expect(flow.edges.find(edge => edge.reader === 'E/ROW' && edge.producerId === 'A')).toMatchObject({
      waits: true,
      via: 'rows'
    });
  });
});

describe('deriveProjectGraph', () => {
  it('the demo: how each chain starts, queues, processes and tests', () => {
    const graph = deriveProjectGraph(buildProjectModel(projectDocuments(DEMO)));
    expect(graph.nodes.map(node => [node.id, node.starts, node.queue ?? '', node.processes, node.tests])).toEqual([
      ['ORDERS_PIPELINE', ['schedule */10 * * * * (Europe/Madrid)'], 'shop_db', 7, ['tests/orders-pipeline.test.json']],
      ['CUSTOMER_SEGMENTS', ['schedule 0 7 * * 1-5 (Europe/Madrid)'], '', 4, ['tests/customer-segments.test.json']],
      ['STOCK_ALERTS', ['schedule 30 8 * * 1-5 (Europe/Madrid)'], 'shop_db', 3, []],
      ['RETRIES_AND_TIMEOUTS', ['on demand'], '', 4, ['tests/retries-and-timeouts.test.json']],
      ['WEBHOOK_NEW_ORDER', ['POST /hooks/orders'], '', 1, []],
      ['DEMO_RESET', ['on demand'], 'shop_db', 4, []]
    ]);
    expect(graph.edges).toEqual([]);
    expect(graph.queues).toEqual([
      { name: 'shop_db', concurrency: 1, chains: ['ORDERS_PIPELINE', 'STOCK_ALERTS', 'DEMO_RESET'], processes: [] }
    ]);
  });

  it('depends_chains: chain → chain, and process → chain', () => {
    const graph = deriveProjectGraph(buildProjectModel(projectDocuments(path.join(PLAN_REFERENCE, 'phase2'))));
    expect(graph.edges).toEqual([
      {
        from: 'SHADOWED',
        to: 'AFTER_REPORT',
        process: 'REPORT',
        fileId: 'chains/after.json',
        path: ['depends_chains', 0],
        known: true
      },
      { from: 'SHADOWED', to: 'AFTER_ANY', fileId: 'chains/after-any.json', path: ['depends_chains', 0], known: true }
    ]);
    expect(graph.nodes.find(node => node.id === 'AFTER_REPORT')?.starts).toEqual(['after SHADOWED › REPORT']);
    expect(graph.queues.find(queue => queue.name === 'fixes')).toEqual({
      name: 'fixes',
      chains: ['FIXES'],
      processes: ['FIXES › LIST']
    });
  });
});
