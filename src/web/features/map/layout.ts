/**
 * Auto-layout of the map of chains with ELK (layered, left → right, groups as hierarchical nodes). Pure and
 * deterministic: the same chains, edges and grouping give the same picture; nothing is stored.
 */
import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import { groupOf, unknownKey, type MapChain, type MapData, type MapGrouping } from './model.ts';

export const MAP_SIZES = {
  chain: { width: 272 },
  unknown: { width: 200, height: 56 },
  group: { header: 34, side: 16, bottom: 16 }
} as const;

/** Start lines a node shows (more are summed up as "+N more"). */
export const MAX_STARTS = 3;

/** Height of a chain node: header, one line per start, the tags row. */
export function chainHeight(chain: MapChain): number {
  const lines = Math.min(chain.starts.length, MAX_STARTS) + (chain.starts.length > MAX_STARTS ? 1 : 0);
  return 40 + (chain.name ? 14 : 0) + lines * 19 + 30;
}

export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapLayout {
  /** By node key (chain id, `?ID` for an unknown chain, `group:NAME`): position relative to its parent. */
  rects: Map<string, MapRect>;
  /** The group node of each grouped chain. */
  parents: Map<string, string>;
  /** Group node keys in drawing order, with their name. */
  groups: { key: string; name: string }[];
  signature: string;
}

export const groupKey = (name: string) => `group:${name}`;

export function mapSignature(data: MapData, grouping: MapGrouping): string {
  const nodes = data.chains.map(c => `${c.id}|${groupOf(c, grouping)}|${chainHeight(c)}`);
  const edges = data.edges.map(e => `${e.from}>${e.to}`);
  return `${grouping}#${nodes.join(',')}#${data.unknown.join(',')}#${edges.join(',')}`;
}

const LAYERED: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'SPLINES',
  'elk.padding': '[top=0,left=0,bottom=0,right=0]',
  // Room between layers for the label of an edge ("› GET_PENDING").
  'elk.layered.spacing.nodeNodeBetweenLayers': '150',
  'elk.spacing.nodeNode': '28',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.randomSeed': '1'
};

/** Room between blocks that do not depend on each other. */
const GAP = 36;

const elk = new ELK();

interface Box {
  id: string;
  width: number;
  height: number;
}

interface Placed {
  width: number;
  height: number;
  positions: Map<string, { x: number; y: number }>;
}

/**
 * Lays out boxes and the edges between them: each connected part left → right with ELK (layered), then the
 * parts packed in rows (in the order of their first box) towards the aspect ratio given. Deterministic.
 */
async function arrange(boxes: Box[], edges: [string, string][], aspect: number): Promise<Placed> {
  // Connected parts, by union-find, in model order.
  const parent = new Map(boxes.map(box => [box.id, box.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const inner = edges.filter(([a, b]) => a !== b && parent.has(a) && parent.has(b));
  for (const [a, b] of inner) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  }
  const parts = new Map<string, Box[]>();
  for (const box of boxes) {
    const root = find(box.id);
    parts.set(root, [...(parts.get(root) ?? []), box]);
  }

  const blocks: Placed[] = [];
  for (const members of parts.values()) {
    if (members.length === 1) {
      const [box] = members;
      blocks.push({ width: box.width, height: box.height, positions: new Map([[box.id, { x: 0, y: 0 }]]) });
      continue;
    }
    const ids = new Set(members.map(box => box.id));
    const graph: ElkNode = {
      id: '@part',
      layoutOptions: LAYERED,
      children: members.map(box => ({ ...box })),
      edges: inner
        .filter(([a, b]) => ids.has(a) && ids.has(b))
        .map(([a, b], index): ElkExtendedEdge => ({ id: `e${index}`, sources: [a], targets: [b] }))
    };
    const result: ElkNode = await elk.layout(graph);
    const positions = new Map<string, { x: number; y: number }>();
    for (const child of result.children ?? [])
      positions.set(child.id, { x: Math.round(child.x ?? 0), y: Math.round(child.y ?? 0) });
    blocks.push({ width: Math.round(result.width ?? 0), height: Math.round(result.height ?? 0), positions });
  }

  // Rows of blocks, in order: of all the row widths that can be (the first k blocks side by side), the one whose
  // picture is nearest the aspect ratio asked for.
  const widest = Math.max(...blocks.map(block => block.width));
  let best: Placed | null = null;
  let bestScore = Infinity;
  let first = -GAP;
  for (const block of blocks) {
    first += block.width + GAP;
    const shelf = shelve(blocks, Math.max(first, widest));
    const score = Math.abs(Math.log(shelf.width / Math.max(1, shelf.height) / aspect));
    if (score < bestScore - 1e-9) {
      best = shelf;
      bestScore = score;
    }
  }
  return best!;
}

/** The blocks in rows no wider than `limit` (a block wider than it gets a row of its own). */
function shelve(blocks: Placed[], limit: number): Placed {
  const positions = new Map<string, { x: number; y: number }>();
  let x = 0;
  let y = 0;
  let row = 0;
  let width = 0;
  for (const block of blocks) {
    if (x > 0 && x + block.width > limit) {
      x = 0;
      y += row + GAP;
      row = 0;
    }
    for (const [id, at] of block.positions) positions.set(id, { x: x + at.x, y: y + at.y });
    x += block.width + GAP;
    row = Math.max(row, block.height);
    width = Math.max(width, x - GAP);
  }
  return { width, height: y + row, positions };
}

/**
 * Lays the map out: each group (its chains and the edges between them), then the whole map with each group as
 * one block. Chains that do not depend on each other pack in rows instead of one long column. Never rejects: a
 * failure gives a plain grid.
 */
export async function layoutMap(data: MapData, grouping: MapGrouping): Promise<MapLayout> {
  const signature = mapSignature(data, grouping);
  const parents = new Map<string, string>();
  const groups: { key: string; name: string }[] = [];
  const members = new Map<string, MapChain[]>();
  const unitOf = new Map<string, string>();
  for (const chain of data.chains) {
    const group = groupOf(chain, grouping);
    if (!group) {
      unitOf.set(chain.id, chain.id);
      continue;
    }
    const key = groupKey(group);
    if (!members.has(key)) {
      members.set(key, []);
      groups.push({ key, name: group });
    }
    members.get(key)!.push(chain);
    parents.set(chain.id, key);
    unitOf.set(chain.id, key);
  }
  for (const id of data.unknown) unitOf.set(unknownKey(id), unknownKey(id));
  const sourceOf = (from: string) => (data.chains.some(c => c.id === from) ? from : unknownKey(from));
  const chainBox = (chain: MapChain): Box => ({
    id: chain.id,
    width: MAP_SIZES.chain.width,
    height: chainHeight(chain)
  });
  const pairs: [string, string][] = data.edges.map(edge => [sourceOf(edge.from), edge.to]);

  const rects = new Map<string, MapRect>();
  try {
    const sizes = new Map<string, { width: number; height: number }>();
    for (const group of groups) {
      const chains = members.get(group.key)!;
      const inside = await arrange(chains.map(chainBox), pairs, 2);
      const { header, side, bottom } = MAP_SIZES.group;
      for (const chain of chains) {
        const at = inside.positions.get(chain.id)!;
        rects.set(chain.id, { x: at.x + side, y: at.y + header, ...chainBox(chain) });
      }
      sizes.set(group.key, { width: inside.width + 2 * side, height: inside.height + header + bottom });
    }

    const units: Box[] = [];
    const placed = new Set<string>();
    for (const chain of data.chains) {
      const unit = unitOf.get(chain.id)!;
      if (placed.has(unit)) continue;
      placed.add(unit);
      units.push(unit === chain.id ? chainBox(chain) : { id: unit, ...sizes.get(unit)! });
    }
    for (const id of data.unknown) units.push({ id: unknownKey(id), ...MAP_SIZES.unknown });
    const unitPairs = pairs
      .map(([a, b]): [string, string] => [unitOf.get(a) ?? a, unitOf.get(b) ?? b])
      .filter(([a, b], index, list) => a !== b && list.findIndex(([c, d]) => c === a && d === b) === index);
    const whole = await arrange(units, unitPairs, 2.2);
    for (const unit of units) {
      const at = whole.positions.get(unit.id)!;
      rects.set(unit.id, { x: at.x, y: at.y, width: unit.width, height: unit.height });
    }
  } catch {
    parents.clear();
    groups.length = 0;
    rects.clear();
    let x = 0;
    for (const chain of data.chains) {
      rects.set(chain.id, { x, y: 0, ...chainBox(chain) });
      x += MAP_SIZES.chain.width + 60;
    }
    for (const id of data.unknown) {
      rects.set(unknownKey(id), { x, y: 0, ...MAP_SIZES.unknown });
      x += MAP_SIZES.unknown.width + 60;
    }
  }
  return { rects, parents, groups, signature };
}
