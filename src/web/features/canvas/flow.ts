/**
 * From the chain graph, its layout and what is painted on it (selection, problems, inherited values, a run) to
 * the nodes and edges React Flow draws. Pure.
 */
import { MarkerType } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import type { InspectedProcess } from '../../../shared/api.ts';
import type { ChainGraph, DataFlow, DataFlowEdge } from '../../../shared/model/index.ts';
import { getT, modelField } from '../../i18n/index.ts';
import type { RunOverlay } from '../chain-editor/contracts.ts';
import type { EditorSelection } from '../chain-editor/selection.ts';
import { ACCENT, ERROR, MARKER, edgeLook } from './edges.tsx';
import { LANE_KEY } from './layout.ts';
import { edgeName } from './a11y.ts';
import type { Rect } from './layout.ts';
import type { ChainEdgeData, DataEdgeData, DropState, NodeIssues } from './state.ts';

const t = getT('canvas');

export interface FlowInput {
  graph: ChainGraph;
  rects: Map<string, Rect>;
  parents: Map<string, string>;
  selection: EditorSelection;
  issues: Map<string, NodeIssues>;
  inspected: Map<string, InspectedProcess>;
  overlay: RunOverlay | null;
  next: Record<string, string>;
  tz?: string;
  /** Keys of the selected blocks (a multiple selection; else the selected node). */
  picked?: Set<string>;
  /** Blocks can be dragged (into / out of a for_each, along the sequence). */
  editable?: boolean;
  /** The block being dragged and where it is now (relative to its parent). */
  drag?: { key: string; position: { x: number; y: number } } | null;
  /** Where the dragged block would go. */
  drop?: DropState | null;
  /** The data-flow layer is on: its data. */
  flow?: DataFlow | null;
}

export function buildNodes(input: FlowInput): Node[] {
  const { graph, rects, parents, selection, issues, inspected, overlay, drag, drop } = input;
  const selectedKey = selection.kind === 'node' ? selection.key : null;
  const picked = input.picked ?? new Set(selectedKey ? [selectedKey] : []);
  const items = new Map((input.flow?.items ?? []).map(use => [use.process, use]));
  const nodes: Node[] = [];
  const base = (key: string): Pick<Node, 'id' | 'position' | 'width' | 'height' | 'measured' | 'parentId'> | null => {
    const rect = rects.get(key);
    if (!rect) return null;
    const parent = parents.get(key);
    if (parent && !rects.has(parent)) return null;
    return {
      id: key,
      position: drag?.key === key ? drag.position : { x: rect.x, y: rect.y },
      width: rect.width,
      height: rect.height,
      // (the components fill exactly this box: React Flow needs it to drag before it measures them)
      measured: { width: rect.width, height: rect.height },
      ...(parent ? { parentId: parent } : {})
    };
  };
  const laneBase = base(LANE_KEY);
  let laneDone = !laneBase;
  for (const node of graph.nodes) {
    if (!laneDone && node.kind === 'process' && parents.get(node.key) === LANE_KEY) {
      const steps = graph.nodes.filter(n => n.kind === 'process' && n.placement.kind === 'sequence').length;
      const laneDrop =
        drop?.target.kind === 'lane'
          ? { ok: drop.ok, message: drop.message, x: laneGapX(input, drop.key, drop.target.index) }
          : undefined;
      nodes.push({
        ...laneBase!,
        type: 'lane',
        data: { steps, ...(laneDrop ? { drop: laneDrop } : {}) },
        selectable: false,
        focusable: false,
        draggable: false,
        connectable: false
      });
      laneDone = true;
    }
    const at = base(node.key);
    if (!at) continue;
    const common = {
      ...at,
      draggable: Boolean(input.editable) && node.kind === 'process',
      selected: picked.has(node.key),
      ...(drag?.key === node.key ? { zIndex: 1000 } : {}),
      ariaLabel:
        node.kind === 'start'
          ? t('node.startLabel')
          : t(node.kind === 'container' ? 'node.forEach' : 'node.process', { key: node.key })
    };
    if (node.kind === 'start') {
      nodes.push({
        ...common,
        type: 'start',
        data: { node, issues: issues.get(node.key), next: input.next, tz: input.tz }
      });
    } else if (node.kind === 'container') {
      nodes.push({
        ...common,
        type: 'container',
        data: {
          node,
          issues: issues.get(node.key),
          run: overlay?.nodes[node.key],
          rows: overlay?.containers[node.key],
          overlay: Boolean(overlay),
          ...(drop?.target.kind === 'container' && drop.target.key === node.key
            ? { drop: { ok: drop.ok, message: drop.message } }
            : {})
        }
      });
    } else {
      nodes.push({
        ...common,
        type: 'process',
        data: {
          node,
          issues: issues.get(node.key),
          inspected: inspected.get(node.key),
          run: overlay?.nodes[node.key],
          rows: node.perRow ? overlay?.containers[node.key] : undefined,
          overlay: Boolean(overlay),
          ...(items.has(node.key)
            ? { items: { fields: items.get(node.key)!.fields, perRow: items.get(node.key)!.perRow } }
            : {}),
          ...(drag?.key === node.key ? { dragging: true } : {})
        }
      });
    }
  }
  return nodes;
}

/** x (relative to the lane) of the gap where a block dropped at step `index` would go. */
function laneGapX(input: FlowInput, dragged: string, index: number): number {
  const steps = input.graph.nodes
    .filter(n => n.kind === 'process' && n.placement.kind === 'sequence' && n.key !== dragged)
    .map(n => input.rects.get(n.key))
    .filter((rect): rect is Rect => Boolean(rect))
    .sort((a, b) => a.x - b.x);
  if (steps.length === 0) return 16;
  if (index <= 0) return steps[0].x - 14;
  if (index >= steps.length) return steps[steps.length - 1].x + steps[steps.length - 1].width + 14;
  return (steps[index - 1].x + steps[index - 1].width + steps[index].x) / 2;
}

export function buildEdges(input: FlowInput, present: Set<string>): Edge[] {
  const { graph, selection, overlay } = input;
  const selectedId = selection.kind === 'edge' ? selection.id : null;
  const edges: Edge[] = [];
  for (const edge of graph.edges) {
    if (!present.has(edge.source) || !present.has(edge.target)) continue;
    const look = edgeLook(edge);
    let emphasis: ChainEdgeData['emphasis'] = null;
    let flowing = false;
    if (overlay) {
      const source = overlay.nodes[edge.source]?.status ?? overlay.containers[edge.source]?.status;
      if (source === 'end') emphasis = 'end';
      else if (source === 'error') emphasis = 'error';
      const target = overlay.containers[edge.target]?.status ?? overlay.nodes[edge.target]?.status;
      // (only a state the engine reported: a block that is not reported running has nothing flowing into it)
      flowing = target === 'running' && !edge.ignored;
    }
    const selected = selectedId === edge.key;
    const color = selected ? ACCENT : emphasis === 'error' ? ERROR : emphasis === 'end' ? MARKER.emphasis : look.marker;
    const data: ChainEdgeData = { edge, emphasis, ...(flowing ? { flowing } : {}) };
    edges.push({
      id: edge.key,
      source: edge.source,
      target: edge.target,
      type: 'chain',
      data,
      selected,
      deletable: false,
      focusable: edge.kind !== 'start',
      ariaLabel: edgeName(edge),
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color,
        width: 13,
        height: 13,
        strokeWidth: 1,
        markerUnits: 'userSpaceOnUse'
      }
    });
  }
  return edges;
}

// ───────────────────────────── Data flow ─────────────────────────────

/** Colour of the data-flow layer (distinct from dependencies: neutral, rows: cyan, fail: red, selection: blue). */
export const DATA_COLOR = 'var(--rs-data)';
const DATA_WARN = ERROR;

/** The lines of the data-flow layer: one per producer → reader, with every read it makes of it. */
export function buildDataEdges(
  graph: ChainGraph,
  flow: DataFlow,
  present: Set<string>,
  rects: Map<string, Rect>,
  parents: Map<string, string>
): Edge[] {
  // The lines pass under every block between their ends: the lowest bottom in that span, and a little more for
  // each line already there (so lines of the same span do not overlap).
  const absolute = (key: string): Rect | undefined => {
    const rect = rects.get(key);
    const holder = parents.get(key) ? rects.get(parents.get(key)!) : undefined;
    return rect && holder ? { ...rect, x: rect.x + holder.x, y: rect.y + holder.y } : rect;
  };
  // Blocks of a scope: the rows of a container (or the steps of the lane) between themselves; the top level
  // (blocks, containers and the lane as one box each) for the rest.
  const scopeOf = (key: string): string | null => {
    const parent = parents.get(key);
    return parent && rects.has(parent) ? parent : null;
  };
  const placed: { scope: string | null; x1: number; x2: number; floor: number }[] = [];
  const floorOf = (producer: string, reader: string): number | undefined => {
    const scope = scopeOf(producer) === scopeOf(reader) ? scopeOf(producer) : null;
    const top = (key: string) => (scope === null && scopeOf(key) ? scopeOf(key)! : key);
    const a = absolute(top(producer));
    const b = absolute(top(reader));
    if (!a || !b) return undefined;
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x + a.width, b.x + b.width);
    let bottom = Math.max(a.y + a.height, b.y + b.height);
    for (const key of rects.keys()) {
      if (scopeOf(key) !== scope) continue;
      const box = absolute(key)!;
      if (box.x < x2 && box.x + box.width > x1) bottom = Math.max(bottom, box.y + box.height);
    }
    // (under the `@ITEM` chips of the blocks, when they have them)
    let floor = bottom + (scope ? 36 : 42);
    while (placed.some(p => p.scope === scope && p.x1 < x2 && p.x2 > x1 && Math.abs(p.floor - floor) < 19)) floor += 20;
    placed.push({ scope, x1, x2, floor });
    return floor;
  };
  // Paths of the reads are relative to the chain; the field is relative to its reader.
  const base = new Map(graph.nodes.map(n => [n.key, n.path.slice(graph.path.length)]));
  const fieldOf = (read: DataFlowEdge) => {
    const at = base.get(read.reader) ?? [];
    return at.every((segment, i) => read.path[i] === segment) ? read.path.slice(at.length) : read.path;
  };
  const groups = new Map<string, DataFlowEdge[]>();
  for (const edge of flow.edges) {
    if (!edge.producer || !present.has(edge.producer) || !present.has(edge.reader)) continue;
    const id = `data:${edge.producer}>${edge.reader}`;
    groups.set(id, [...(groups.get(id) ?? []), edge]);
  }
  const problems = new Map(flow.problems.filter(p => p.kind === 'not-waiting').map(p => [p.path.join('.'), p]));
  const sorted = [...groups.entries()].sort(([, a], [, b]) => span(a[0]) - span(b[0]));
  function span(read: DataFlowEdge): number {
    const a = absolute(read.producer!);
    const b = absolute(read.reader);
    return a && b ? Math.abs(a.x - b.x) : 0;
  }
  return sorted.map(([id, reads]) => {
    const notWaiting = reads.some(read => !read.waits);
    const floor = floorOf(reads[0].producer!, reads[0].reader);
    const data: DataEdgeData = {
      producer: reads[0].producer!,
      reader: reads[0].reader,
      reads: reads.map(read => ({ read, field: fieldOf(read) })),
      notWaiting,
      problems: reads
        .filter(read => !read.waits)
        .map(read => {
          const problem = problems.get(read.path.join('.'));
          return problem ? modelField(problem, 'message') : read.text;
        }),
      ...(floor !== undefined ? { floor } : {})
    };
    const color = notWaiting ? DATA_WARN : DATA_COLOR;
    return {
      id,
      source: data.producer,
      target: data.reader,
      sourceHandle: 'data-out',
      targetHandle: 'data-in',
      type: 'data',
      data,
      selectable: false,
      focusable: false,
      deletable: false,
      zIndex: 2,
      ariaLabel: t('data.edge', {
        producer: data.producer,
        reader: data.reader,
        reads: reads.map(read => read.text).join(', ')
      }),
      markerEnd: {
        type: MarkerType.Arrow,
        color,
        width: 11,
        height: 11,
        strokeWidth: 1.4,
        markerUnits: 'userSpaceOnUse'
      }
    };
  });
}
