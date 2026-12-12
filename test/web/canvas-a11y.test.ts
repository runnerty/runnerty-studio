import { describe, expect, it } from 'vitest';
import { START_KEY, deriveChainGraph } from '../../src/shared/model/index.ts';
import { describeNode, edgeName, moveFrom } from '../../src/web/features/canvas/a11y.ts';
import { badgeSpecs, nodeDetails, shownBadges } from '../../src/web/features/canvas/badges.tsx';
import { cardHeight } from '../../src/web/features/canvas/layout.ts';
import { SHORTCUTS, inTextField, keysOf, matches } from '../../src/web/app/keymap.ts';

const exec = { id: 'shell_default', command: 'echo' };
const chain = {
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
          { id: 'SAVE', exec, depends_process: ['SCORE'] }
        ]
      }
    },
    { id: 'REPORT', exec, depends_process: { $finalized: 'PER_ORDER' } }
  ]
};
const graph = deriveChainGraph(chain);
const key = (id: string) => graph.nodes.find(n => n.kind !== 'start' && n.id === id)!.key;

describe('the arrow keys of the canvas', () => {
  it('go right along the links and back left the same way', () => {
    const first = moveFrom(graph, START_KEY, 'right');
    expect(first).toBe(key('GET_PENDING'));
    const next = moveFrom(graph, first, 'right');
    expect([key('NOTHING_TO_DO'), key('PER_ORDER')]).toContain(next);
    expect(moveFrom(graph, next, 'left', first)).toBe(first);
  });

  it('enter a for_each by its first row, and leave its first row to the for_each', () => {
    expect(moveFrom(graph, key('PER_ORDER'), 'right')).toBe(key('SCORE'));
    expect(moveFrom(graph, key('SCORE'), 'left')).toBe(key('PER_ORDER'));
    expect(moveFrom(graph, key('SCORE'), 'right')).toBe(key('SAVE'));
  });

  it('go up and down between blocks that wait for the same block', () => {
    const down = moveFrom(graph, key('NOTHING_TO_DO'), 'down');
    const up = moveFrom(graph, key('PER_ORDER'), 'up');
    expect(down).toBe(key('PER_ORDER'));
    expect(up).toBe(key('NOTHING_TO_DO'));
  });

  it('Home is Start and End the last block', () => {
    expect(moveFrom(graph, key('REPORT'), 'home')).toBe(START_KEY);
    expect(moveFrom(graph, START_KEY, 'end')).toBe(graph.nodes[graph.nodes.length - 1].key);
  });
});

describe('what a block and a link say', () => {
  it('a row process says where it is and what it waits for', () => {
    const save = graph.nodes.find(n => n.key === key('SAVE'))!;
    const text = describeNode(save, { graph, executorLabel: 'Shell executor' });
    expect(text).toContain('Executor shell_default (Shell executor)');
    expect(text).toContain('Row process 2 of for_each PER_ORDER, once per row of GET_PENDING');
    expect(text).toMatch(/Waits for .*SCORE/);
  });

  it('a link says who waits for whom and on what', () => {
    const edge = graph.edges.find(e => e.target === key('REPORT'))!;
    expect(edgeName(edge)).toBe('REPORT after PER_ORDER, finalized');
  });
});

describe('what a block shows and what it only says', () => {
  const tuned = deriveChainGraph({
    id: 'TUNED',
    processes: [
      { id: 'PLAIN', exec, output_share: [{ key: 'k', name: 'n', value: 'v' }] },
      { id: 'OWN', exec, retries: 3, notifications: { on_fail: [{ id: 'mail' }] }, depends_process: ['PLAIN'] }
    ]
  });
  const node = (id: string) => tuned.nodes.find(n => n.kind === 'process' && n.id === id)!;
  const inherited = { id: 'PLAIN', retries: 1, timeout: { delay: '2m' }, inherited: ['retries', 'timeout'] };

  it('draws a badge only for a setting written on the block, never an inherited default', () => {
    const plain = node('PLAIN');
    const own = node('OWN');
    if (plain.kind !== 'process' || own.kind !== 'process') throw new Error('not a process');
    expect(shownBadges(badgeSpecs(plain.badges, inherited as never), plain.badges)).toEqual([]);
    expect(shownBadges(badgeSpecs(own.badges), own.badges).map(spec => spec.key)).toEqual(['retries']);
    expect(cardHeight(own)).toBeGreaterThan(cardHeight(plain));
  });

  it('still says the settings it does not draw', () => {
    const plain = node('PLAIN');
    const text = describeNode(plain, { graph: tuned, details: nodeDetails(plain, inherited as never) });
    expect(text).toMatch(/Retries: 1 \(inherited/);
    expect(text).toMatch(/Timeout 2m/);
  });
});

describe('the shortcuts table', () => {
  const event = (key: string, extra: Partial<KeyboardEvent> = {}) =>
    ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...extra }) as KeyboardEvent;

  it('matches what it lists', () => {
    expect(matches('palette', event('k', { ctrlKey: true }))).toBe(true);
    expect(matches('palette', event('k'))).toBe(false);
    expect(matches('shortcuts', event('?', { shiftKey: true }))).toBe(true);
    expect(matches('canvas.move-up', event('ArrowUp', { altKey: true }))).toBe(true);
    expect(matches('canvas.sibling-up', event('ArrowUp', { altKey: true }))).toBe(false);
    expect(matches('canvas.menu', event('F10', { shiftKey: true }))).toBe(true);
    expect(keysOf('save')).toBe('mod+s');
  });

  it('has one entry per id', () => {
    const ids = SHORTCUTS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('knows a text field when it sees none', () => {
    expect(inTextField(null)).toBe(false);
  });
});
