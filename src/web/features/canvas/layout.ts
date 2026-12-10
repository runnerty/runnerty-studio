/**
 * Auto-layout of a chain graph with ELK (layered, left → right, containers as hierarchical nodes).
 * Pure and deterministic: the same graph gives the same picture. Positions are never stored anywhere: they are
 * computed again from the graph whenever its structure changes.
 *
 * Every node has a fixed size computed here from the graph (the node components fill exactly that box), so the
 * handles measured by React Flow are where the layout expects them.
 */
import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import type { ChainGraph, GraphNode, StartNode } from '../../../shared/model/index.ts';

/** Key of the synthetic lane node that holds the steps of a `sequence`. */
export const LANE_KEY = '@sequence';

export const SIZES = {
  process: { width: 248, height: 104 },
  /** A process without a name has no name line. */
  processCompact: 88,
  /** Extra room for the stacked look of a for_each with its own exec. */
  stack: 8,
  start: { width: 268 },
  container: { header: 64, side: 20, bottom: 20 },
  lane: { header: 34, side: 16, bottom: 16 }
} as const;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  /** By node key (and LANE_KEY): position relative to the parent (container / lane), size. */
  rects: Map<string, Rect>;
  /** Parent of each nested node (container key or LANE_KEY). */
  parents: Map<string, string>;
  signature: string;
}

/** Height of the Start node: header, one row per trigger (two lines) or other start, counters. */
export function startHeight(node: StartNode): number {
  const rows = node.rows.reduce((sum, row) => sum + (row.kind === 'trigger' ? 42 : 26), 0);
  return 44 + rows + (startCounters(node).length ? 32 : 6) + 6;
}

/** The small counters at the bottom of the Start node. */
export function startCounters(node: StartNode): { key: string; label: string; title: string }[] {
  const header = node.header;
  const out: { key: string; label: string; title: string }[] = [];
  const notifications = Object.values(header.notifications).filter(n => n > 0).length;
  if (notifications)
    out.push({
      key: 'notifications',
      label: `${notifications} notify`,
      title: `Notifications of the chain: ${Object.keys(header.notifications).join(', ')}`
    });
  if (header.customValues)
    out.push({ key: 'custom', label: `${header.customValues} values`, title: 'Custom values of the chain' });
  if (header.deadlines.length)
    out.push({
      key: 'deadlines',
      label: `${header.deadlines.length} deadline${header.deadlines.length > 1 ? 's' : ''}`,
      title: header.deadlines.map(d => d.text).join('\n')
    });
  if (header.defaultsProcesses.length)
    out.push({
      key: 'defaults',
      label: `${header.defaultsProcesses.length} defaults`,
      title: `Defaults for its processes: ${header.defaultsProcesses.join(', ')}`
    });
  if (header.iterable) out.push({ key: 'iterable', label: 'iterable', title: 'Legacy iterable chain: edit as JSON' });
  return out;
}

/** Size of a leaf node. */
export function leafSize(node: GraphNode): { width: number; height: number } {
  if (node.kind === 'start') return { width: SIZES.start.width, height: startHeight(node) };
  if (node.kind === 'process' && node.perRow)
    return { width: SIZES.process.width + SIZES.stack, height: SIZES.process.height + SIZES.stack };
  return { width: SIZES.process.width, height: cardHeight(node) };
}

/** Height of the card of a process block: with or without its name line. */
export function cardHeight(node: GraphNode): number {
  return node.kind === 'process' && !node.name && !node.perRow ? SIZES.processCompact : SIZES.process.height;
}

/** Whether the chain has a `sequence` lane. */
export function hasLane(graph: ChainGraph): boolean {
  return graph.nodes.some(n => n.kind === 'process' && n.placement.kind === 'sequence');
}

/** Parent of a node in the canvas: its container, the sequence lane, or none. */
export function parentOf(node: GraphNode): string | undefined {
  if (node.kind !== 'process') return undefined;
  if (node.parent) return node.parent;
  if (node.placement.kind === 'sequence') return LANE_KEY;
  return undefined;
}

/** What makes a different picture: nodes, their parents and sizes, edges. Badges and texts do not. */
export function layoutSignature(graph: ChainGraph): string {
  const nodes = graph.nodes.map(n => {
    const size = n.kind === 'container' ? 'c' : `${leafSize(n).width}x${leafSize(n).height}`;
    return `${n.key}|${parentOf(n) ?? ''}|${size}`;
  });
  const edges = graph.edges.map(e => `${e.kind}:${e.source}>${e.target}`);
  return `${nodes.join(',')}#${edges.join(',')}`;
}

const ROOT_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.edgeRouting': 'SPLINES',
  'elk.layered.spacing.nodeNodeBetweenLayers': '84',
  'elk.spacing.nodeNode': '32',
  'elk.spacing.edgeNode': '24',
  'elk.layered.spacing.edgeNodeBetweenLayers': '32',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.crossingMinimization.forceNodeModelOrder': 'false',
  'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
  'elk.randomSeed': '1'
};

const elk = new ELK();

/** Lays the graph out. Resolves with the rects of every node; never rejects (a failure gives a plain grid). */
export async function layoutGraph(graph: ChainGraph): Promise<Layout> {
  const signature = layoutSignature(graph);
  const byKey = new Map(graph.nodes.map(n => [n.key, n]));
  const parents = new Map<string, string>();
  const elkNodes = new Map<string, ElkNode>();
  const root: ElkNode = { id: '@root', layoutOptions: ROOT_OPTIONS, children: [], edges: [] };

  const lane = hasLane(graph);
  if (lane) {
    const laneNode: ElkNode = {
      id: LANE_KEY,
      children: [],
      edges: [],
      layoutOptions: {
        'elk.padding': `[top=${SIZES.lane.header},left=${SIZES.lane.side},bottom=${SIZES.lane.bottom},right=${SIZES.lane.side}]`,
        'elk.layered.spacing.nodeNodeBetweenLayers': '56'
      }
    };
    elkNodes.set(LANE_KEY, laneNode);
  }

  for (const node of graph.nodes) {
    let elkNode: ElkNode;
    if (node.kind === 'container') {
      elkNode = {
        id: node.key,
        children: [],
        edges: [],
        layoutOptions: {
          'elk.padding': `[top=${SIZES.container.header},left=${SIZES.container.side},bottom=${SIZES.container.bottom},right=${SIZES.container.side}]`,
          'elk.layered.spacing.nodeNodeBetweenLayers': '56',
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': `(${SIZES.process.width + 2 * SIZES.container.side}, ${SIZES.process.height + SIZES.container.header + SIZES.container.bottom})`
        }
      };
    } else {
      elkNode = { id: node.key, ...leafSize(node) };
    }
    elkNodes.set(node.key, elkNode);
  }

  // The lane goes where its first step would be in the model order: after Start.
  let laneAdded = false;
  for (const node of graph.nodes) {
    const parent = parentOf(node);
    const elkNode = elkNodes.get(node.key)!;
    if (parent) {
      parents.set(node.key, parent);
      const holder = elkNodes.get(parent);
      if (holder) {
        if (parent === LANE_KEY && !laneAdded) {
          root.children!.push(holder);
          laneAdded = true;
        }
        holder.children!.push(elkNode);
        continue;
      }
    }
    root.children!.push(elkNode);
  }

  const holderOf = (key: string): string | undefined => parents.get(key);
  graph.edges.forEach((edge, index) => {
    if (!byKey.has(edge.source) || !byKey.has(edge.target)) return;
    const elkEdge: ElkExtendedEdge = { id: `e${index}`, sources: [edge.source], targets: [edge.target] };
    const a = holderOf(edge.source);
    const b = holderOf(edge.target);
    const holder = a && a === b ? elkNodes.get(a) : root;
    (holder ?? root).edges!.push(elkEdge);
  });

  const rects = new Map<string, Rect>();
  try {
    const result = await elk.layout(root);
    const visit = (node: ElkNode) => {
      for (const child of node.children ?? []) {
        rects.set(child.id, {
          x: Math.round(child.x ?? 0),
          y: Math.round(child.y ?? 0),
          width: Math.round(child.width ?? 0),
          height: Math.round(child.height ?? 0)
        });
        visit(child);
      }
    };
    visit(result);
  } catch {
    // A plain row as a last resort: the graph is still readable.
    let x = 0;
    for (const node of graph.nodes) {
      const size = node.kind === 'container' ? { ...SIZES.process } : leafSize(node);
      rects.set(node.key, { x, y: 0, ...size });
      x += size.width + 80;
    }
    parents.clear();
  }
  return { rects, parents, signature };
}
