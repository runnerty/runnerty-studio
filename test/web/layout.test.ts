import { expect, it } from 'vitest';
import { deriveChainGraph } from '../../src/shared/model/index.ts';
import { LANE_KEY, layoutGraph } from '../../src/web/features/canvas/layout.ts';
import { layoutMap } from '../../src/web/features/map/layout.ts';
import type { MapData } from '../../src/web/features/map/model.ts';

it('lays out a sequence and a grouped map concurrently without falling back to a flat row', async () => {
  const graph = deriveChainGraph({
    id: 'CHAIN',
    sequence: ['FIRST', 'LAST'].map(id => ({ id, exec: { id: 'shell' } }))
  });
  const map: MapData = {
    chains: ['A', 'B'].map(id => ({
      id,
      fileId: 'plan.json',
      queue: 'daily',
      starts: [],
      disabled: false,
      processes: 1,
      tests: [],
      fileState: 'clean'
    })),
    edges: [{ id: 'edge', from: 'A', to: 'B', known: true, rows: false }],
    queues: [{ name: 'daily' }],
    namespaces: [],
    unknown: []
  };
  const [canvas, project] = await Promise.all([layoutGraph(graph), layoutMap(map, 'queue')]);
  expect(canvas.parents.get('FIRST')).toBe(LANE_KEY);
  expect(canvas.rects.get('LAST')!.x).toBeGreaterThan(canvas.rects.get('FIRST')!.x);
  expect(project.parents.get('B')).toBe('group:daily');
  expect(project.rects.get('B')!.x).toBeGreaterThan(project.rects.get('A')!.x);
});
