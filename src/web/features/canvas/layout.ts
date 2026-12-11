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
import { getT, modelField } from '../../i18n/index.ts';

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
  /** Bottom of a container with the data-flow layer on: room for the `@ITEM` chips and the lines of its rows. */
  containerDataFlowBottom: 62,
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
  const t = getT('canvas');
  const header = node.header;
  const out: { key: string; label: string; title: string }[] = [];
  const notifications = Object.values(header.notifications).filter(n => n > 0).length;
  if (notifications)
    out.push({
      key: 'notifications',
      label: t('start.notify', { count: notifications }),
      title: t('start.notifications', { list: Object.keys(header.notifications).join(', ') })
    });
  if (header.customValues)
    out.push({
      key: 'custom',
      label: t('start.values', { count: header.customValues }),
      title: t('start.customValues')
    });
  if (header.deadlines.length)
    out.push({
      key: 'deadlines',
      label: t('start.deadlines', { count: header.deadlines.length }),
      title: header.deadlines.map(d => modelField(d, 'text')).join('\n')
    });
  if (header.defaultsProcesses.length)
    out.push({
      key: 'defaults',
      label: t('start.defaults', { count: header.defaultsProcesses.length }),
      title: t('start.defaultsHint', { list: header.defaultsProcesses.join(', ') })
    });
  if (header.iterable) out.push({ key: 'iterable', label: t('start.iterable'), title: t('start.iterableHint') });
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
export interface LayoutOptions {
  /** The data-flow layer is on: containers keep room under their rows for its chips and lines. */
  dataFlow?: boolean;
}

export function layoutSignature(graph: ChainGraph, options: LayoutOptions = {}): string {
  const nodes = graph.nodes.map(n => {
    const size = n.kind === 'container' ? 'c' : `${leafSize(n).width}x${leafSize(n).height}`;
    return `${n.key}|${parentOf(n) ?? ''}|${size}`;
  });
  const edges = graph.edges.map(e => `${e.kind}:${e.source}>${e.target}`);
  return `${nodes.join(',')}#${edges.join(',')}${options.dataFlow ? '#data' : ''}`;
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

/**
 * The nodes in an order that follows the edges (a node after what it waits for), ties broken by the order of the
 * file. ELK reads the model order (cycle breaking, crossing minimisation): giving it the file order as it is
 * would turn edges backwards when a process is moved up in the file, which changes nothing of what runs when.
 */
export function modelOrder(graph: ChainGraph): GraphNode[] {
  const index = new Map(graph.nodes.map((n, i) => [n.key, i]));
  const incoming = new Map(graph.nodes.map(n => [n.key, 0]));
  const next = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!index.has(edge.source) || !index.has(edge.target) || edge.source === edge.target) continue;
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    next.set(edge.source, [...(next.get(edge.source) ?? []), edge.target]);
  }
  // A container comes before its rows (they are its children for ELK).
  for (const node of graph.nodes)
    if (node.kind === 'container')
      for (const child of node.children) {
        if (!index.has(child)) continue;
        incoming.set(child, (incoming.get(child) ?? 0) + 1);
        next.set(node.key, [...(next.get(node.key) ?? []), child]);
      }
  const ready = graph.nodes.filter(n => incoming.get(n.key) === 0).map(n => n.key);
  const out: string[] = [];
  const done = new Set<string>();
  while (out.length < graph.nodes.length) {
    if (ready.length === 0) {
      // A cycle: take the first node left in file order.
      const first = graph.nodes.find(n => !done.has(n.key))!;
      ready.push(first.key);
    }
    ready.sort((a, b) => index.get(a)! - index.get(b)!);
    const key = ready.shift()!;
    if (done.has(key)) continue;
    done.add(key);
    out.push(key);
    for (const target of next.get(key) ?? []) {
      const left = (incoming.get(target) ?? 0) - 1;
      incoming.set(target, left);
      if (left === 0 && !done.has(target)) ready.push(target);
    }
  }
  const byKey = new Map(graph.nodes.map(n => [n.key, n]));
  return out.map(key => byKey.get(key)!);
}

/** Lays the graph out. Resolves with the rects of every node; never rejects (a failure gives a plain grid). */
export async function layoutGraph(graph: ChainGraph, options: LayoutOptions = {}): Promise<Layout> {
  const signature = layoutSignature(graph, options);
  const bottom = options.dataFlow ? SIZES.containerDataFlowBottom : SIZES.container.bottom;
  const byKey = new Map(graph.nodes.map(n => [n.key, n]));
  const ordered = modelOrder(graph);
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

  for (const node of ordered) {
    let elkNode: ElkNode;
    if (node.kind === 'container') {
      elkNode = {
        id: node.key,
        children: [],
        edges: [],
        layoutOptions: {
          'elk.padding': `[top=${SIZES.container.header},left=${SIZES.container.side},bottom=${bottom},right=${SIZES.container.side}]`,
          'elk.layered.spacing.nodeNodeBetweenLayers': '56',
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': `(${SIZES.process.width + 2 * SIZES.container.side}, ${SIZES.process.height + SIZES.container.header + bottom})`
        }
      };
    } else {
      elkNode = { id: node.key, ...leafSize(node) };
    }
    elkNodes.set(node.key, elkNode);
  }

  // The lane goes where its first step would be in the model order: after Start.
  let laneAdded = false;
  for (const node of ordered) {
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
  const rank = new Map(ordered.map((n, i) => [n.key, i]));
  const edges = graph.edges
    .map((edge, index) => ({ edge, index }))
    .sort((a, b) => (rank.get(a.edge.source) ?? 0) - (rank.get(b.edge.source) ?? 0) || a.index - b.index);
  edges.forEach(({ edge, index }) => {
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
