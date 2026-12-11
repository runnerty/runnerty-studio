import { describe, expect, it } from 'vitest';
import { START_KEY, deriveChainGraph } from '../../src/shared/model/index.ts';
import type { ChainGraph } from '../../src/shared/model/index.ts';
import {
  CASCADE_TOTAL_MS,
  CASCADE_TRAVEL_MS,
  cascadeDelay,
  computeCascade
} from '../../src/web/features/canvas/cascade.ts';
import type { Cascade } from '../../src/web/features/canvas/cascade.ts';

const exec = { id: 'shell_default', command: 'echo' };

/** The orders chain of the demo: a for_each from GET_PENDING, a process that also waits for its rows. */
const orders = deriveChainGraph({
  id: 'ORDERS',
  processes: [
    { id: 'GET_PENDING', exec },
    { id: 'NOTHING_TO_DO', exec, depends_process: ['GET_PENDING'] },
    {
      id: 'PER_ORDER',
      for_each: {
        from: 'GET_PENDING',
        processes: [
          { id: 'SCORE', exec },
          { id: 'SAVE', exec, depends_process: ['SCORE'] },
          { id: 'ALERT', exec, depends_process: ['SAVE'] }
        ]
      }
    },
    { id: 'REPORT', exec, depends_process: { $finalized: 'PER_ORDER' } },
    { id: 'RECORD_RUN', exec, depends_process: ['REPORT'] }
  ]
});

const depths = (cascade: Cascade, direction: 'down' | 'up') =>
  Object.fromEntries(
    [...cascade.nodes.values()].filter(n => n.direction === direction).map(n => [n.key, n.depth] as const)
  );
const edgeKeys = (cascade: Cascade, direction: 'down' | 'up') =>
  [...cascade.edges.values()]
    .filter(e => e.direction === direction)
    .map(e => e.key)
    .sort();
const edgeKey = (graph: ChainGraph, source: string, target: string) =>
  graph.edges.find(e => e.source === source && e.target === target)!.key;

describe('the cascade of a block', () => {
  it('goes down the links, into a for_each by its rows, and on from its end, in the order they run', () => {
    const cascade = computeCascade(orders, 'GET_PENDING');
    expect(depths(cascade, 'down')).toEqual({
      PER_ORDER: 1,
      'PER_ORDER/SCORE': 2,
      'PER_ORDER/SAVE': 3,
      'PER_ORDER/ALERT': 4,
      // (after the rows: the container ends with its last row)
      REPORT: 5,
      // (it waits for GET_PENDING and, after rows, for every row of PER_ORDER)
      NOTHING_TO_DO: 5,
      RECORD_RUN: 6
    });
    expect(depths(cascade, 'up')).toEqual({ [START_KEY]: 1 });
    expect(cascade.depth).toEqual({ down: 6, up: 1 });
    expect(cascade.counts).toEqual({ down: 7, onlyOnFail: 0, up: 0 });
  });

  it('marks the links it travels, each with the depth it leaves from and the tone of its kind', () => {
    const cascade = computeCascade(orders, 'GET_PENDING');
    const rows = cascade.edges.get(edgeKey(orders, 'GET_PENDING', 'PER_ORDER'))!;
    expect(rows).toMatchObject({ direction: 'down', depth: 0, tone: 'rows' });
    const afterRows = cascade.edges.get(edgeKey(orders, 'GET_PENDING', 'NOTHING_TO_DO'))!;
    expect(afterRows).toMatchObject({ direction: 'down', depth: 0, tone: 'accent' });
    // From the container: it leaves when its rows are done.
    expect(cascade.edges.get(edgeKey(orders, 'PER_ORDER', 'REPORT'))).toMatchObject({ depth: 4, tone: 'accent' });
    expect(cascade.edges.get(edgeKey(orders, 'PER_ORDER/SCORE', 'PER_ORDER/SAVE'))).toMatchObject({ depth: 2 });
    expect(cascade.edges.get(edgeKey(orders, START_KEY, 'GET_PENDING'))).toMatchObject({ direction: 'up', depth: 0 });
  });

  it('of a row: its rows after it, then what waits for its for_each; upstream, the for_each and its from', () => {
    const cascade = computeCascade(orders, 'PER_ORDER/SAVE');
    // (the link drawn for NOTHING_TO_DO's wait for the rows: it lights when the rows are done)
    expect(cascade.edges.get(edgeKey(orders, 'GET_PENDING', 'NOTHING_TO_DO'))).toMatchObject({
      direction: 'down',
      depth: 1
    });
    expect(depths(cascade, 'down')).toEqual({
      'PER_ORDER/ALERT': 1,
      REPORT: 2,
      NOTHING_TO_DO: 2,
      RECORD_RUN: 3
    });
    expect(depths(cascade, 'up')).toEqual({
      'PER_ORDER/SCORE': 1,
      PER_ORDER: 2,
      GET_PENDING: 3,
      [START_KEY]: 4
    });
    expect(edgeKeys(cascade, 'up')).toEqual(
      [
        edgeKey(orders, 'PER_ORDER/SCORE', 'PER_ORDER/SAVE'),
        edgeKey(orders, 'GET_PENDING', 'PER_ORDER'),
        edgeKey(orders, START_KEY, 'GET_PENDING')
      ].sort()
    );
  });

  it('of a for_each: its rows first, what waits for it after them', () => {
    const cascade = computeCascade(orders, 'PER_ORDER');
    expect(depths(cascade, 'down')).toEqual({
      'PER_ORDER/SCORE': 1,
      'PER_ORDER/SAVE': 2,
      'PER_ORDER/ALERT': 3,
      REPORT: 4,
      NOTHING_TO_DO: 4,
      RECORD_RUN: 5
    });
    // Upstream: what starts it, not its rows.
    expect(depths(cascade, 'up')).toEqual({ GET_PENDING: 1, [START_KEY]: 2 });
  });

  it('of a process after rows: upstream, the rows of the for_each it waits for', () => {
    const cascade = computeCascade(orders, 'NOTHING_TO_DO');
    expect(depths(cascade, 'up')).toEqual({
      'PER_ORDER/ALERT': 1,
      'PER_ORDER/SAVE': 2,
      'PER_ORDER/SCORE': 3,
      PER_ORDER: 4,
      // (the longest way back: through the rows, before which it ran)
      GET_PENDING: 5,
      [START_KEY]: 6
    });
    expect(cascade.edges.get(edgeKey(orders, 'GET_PENDING', 'NOTHING_TO_DO'))).toMatchObject({
      direction: 'up',
      tone: 'accent'
    });
    expect(depths(cascade, 'down')).toEqual({});
  });

  it('of Start: the whole chain; Start has nothing upstream', () => {
    const cascade = computeCascade(orders, START_KEY);
    expect(cascade.counts.down).toBe(orders.nodes.length - 1);
    expect(cascade.counts.up).toBe(0);
    expect(cascade.nodes.get('GET_PENDING')).toMatchObject({ direction: 'down', depth: 1, outcome: 'end' });
  });

  it('tells which blocks run only if the selected block fails', () => {
    const graph = deriveChainGraph({
      id: 'RETRIES',
      processes: [
        { id: 'FLAKY', exec },
        { id: 'SLOW', exec },
        { id: 'FALLBACK', exec, depends_process: { $fail: 'SLOW' } },
        { id: 'NOTIFY', exec, depends_process: ['FALLBACK'] },
        { id: 'CLEAN', exec, depends_process: { $finalized: 'SLOW' } },
        { id: 'CLOSE', exec, depends_process: { $and: [{ $end: 'FLAKY' }, { $finalized: 'FALLBACK' }] } }
      ]
    });
    const cascade = computeCascade(graph, 'SLOW');
    const outcome = (key: string) => cascade.nodes.get(key)?.outcome;
    expect(outcome('FALLBACK')).toBe('fail');
    // (downstream of a fail-only block: it runs only if SLOW fails too)
    expect(outcome('NOTIFY')).toBe('fail');
    expect(outcome('CLOSE')).toBe('fail');
    expect(outcome('CLEAN')).toBe('any');
    expect(cascade.counts).toMatchObject({ down: 4, onlyOnFail: 3 });
    expect(cascade.edges.get(edgeKey(graph, 'SLOW', 'FALLBACK'))?.tone).toBe('fail');
    expect(cascade.edges.get(edgeKey(graph, 'SLOW', 'CLEAN'))?.tone).toBe('accent');
    // FLAKY is not in SLOW's cascade: CLOSE waits for both, but FLAKY does not wait for SLOW.
    expect(cascade.nodes.has('FLAKY')).toBe(false);

    const both = computeCascade(graph, 'FALLBACK');
    expect(both.nodes.get('CLOSE')?.outcome).toBe('any');
    expect(both.nodes.get('NOTIFY')?.outcome).toBe('end');
  });

  it('follows the steps of a sequence', () => {
    const graph = deriveChainGraph({
      id: 'SEGMENTS',
      sequence: [
        { id: 'GET', exec },
        { id: 'SEGMENT', exec },
        { id: 'TO_CSV', exec },
        { id: 'SHOW', exec }
      ]
    });
    const cascade = computeCascade(graph, 'SEGMENT');
    expect(depths(cascade, 'down')).toEqual({ TO_CSV: 1, SHOW: 2 });
    expect(depths(cascade, 'up')).toEqual({ GET: 1, [START_KEY]: 2 });
    expect(cascade.edges.get(edgeKey(graph, 'SEGMENT', 'TO_CSV'))).toMatchObject({ direction: 'down', depth: 0 });
  });

  it('follows a for_each with its own exec (per row) as a block', () => {
    const graph = deriveChainGraph({
      id: 'STOCK',
      processes: [
        { id: 'GET_LOW_STOCK', exec },
        { id: 'SAVE_ALERT', exec, for_each: { from: 'GET_LOW_STOCK' } },
        { id: 'SUMMARY', exec, depends_process: ['SAVE_ALERT'] }
      ]
    });
    const cascade = computeCascade(graph, 'GET_LOW_STOCK');
    expect(depths(cascade, 'down')).toEqual({ SAVE_ALERT: 1, SUMMARY: 2 });
    expect(cascade.edges.get(edgeKey(graph, 'GET_LOW_STOCK', 'SAVE_ALERT'))?.tone).toBe('rows');
  });

  it('does not follow a link that the engine does not read', () => {
    const graph = deriveChainGraph({
      id: 'IGNORED',
      processes: [
        { id: 'A', exec },
        { id: 'B', exec },
        // (the engine reads the first key of the object only: `$fail: B` is ignored)
        { id: 'C', exec, depends_process: { $end: 'A', $fail: 'B' } }
      ]
    });
    const ignored = graph.edges.find(e => e.source === 'B' && e.target === 'C')!;
    expect(ignored.ignored).toBe(true);
    const cascade = computeCascade(graph, 'B');
    expect(cascade.nodes.has('C')).toBe(false);
    expect(cascade.edges.has(ignored.key)).toBe(false);
    expect(computeCascade(graph, 'A').nodes.get('C')).toMatchObject({ direction: 'down', depth: 1 });
  });

  it('ends on a cycle of a draft', () => {
    const graph = deriveChainGraph({
      id: 'CYCLE',
      processes: [
        { id: 'A', exec },
        { id: 'B', exec, depends_process: ['A', 'C'] },
        { id: 'C', exec, depends_process: ['B'] }
      ]
    });
    const cascade = computeCascade(graph, 'A');
    expect(depths(cascade, 'down')).toEqual({ B: 1, C: 2 });
    const fromB = computeCascade(graph, 'B');
    expect(fromB.nodes.get('C')).toMatchObject({ direction: 'down', depth: 1 });
    expect(fromB.nodes.get('A')).toMatchObject({ direction: 'up', depth: 1 });
  });

  it('is empty for a block that is not in the graph', () => {
    const cascade = computeCascade(orders, 'NOPE');
    expect(cascade.nodes.size).toBe(0);
    expect(cascade.edges.size).toBe(0);
  });
});

describe('the timing of a cascade', () => {
  it('starts at once, one step per depth, and fits in the total for a deep cascade', () => {
    expect(cascadeDelay(0, 3)).toBe(0);
    expect(cascadeDelay(1, 3)).toBeGreaterThan(0);
    expect(cascadeDelay(2, 3)).toBeGreaterThan(cascadeDelay(1, 3));
    for (const deepest of [1, 4, 20, 150])
      expect(cascadeDelay(deepest, deepest) + CASCADE_TRAVEL_MS).toBeLessThanOrEqual(CASCADE_TOTAL_MS);
  });
});
