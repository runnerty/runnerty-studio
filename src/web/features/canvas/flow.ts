/**
 * From the chain graph, its layout and what is painted on it (selection, problems, inherited values, a run) to
 * the nodes and edges React Flow draws. Pure.
 */
import { MarkerType } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import type { InspectedProcess } from '../../../shared/api.ts';
import type { ChainGraph } from '../../../shared/model/index.ts';
import type { RunOverlay } from '../chain-editor/contracts.ts';
import type { EditorSelection } from '../chain-editor/selection.ts';
import { ACCENT, edgeLook } from './edges.tsx';
import { LANE_KEY } from './layout.ts';
import type { Rect } from './layout.ts';
import type { ChainEdgeData, NodeIssues } from './state.ts';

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
}

export function buildNodes(input: FlowInput): Node[] {
  const { graph, rects, parents, selection, issues, inspected, overlay } = input;
  const selectedKey = selection.kind === 'node' ? selection.key : null;
  const nodes: Node[] = [];
  const base = (key: string): Pick<Node, 'id' | 'position' | 'width' | 'height' | 'parentId'> | null => {
    const rect = rects.get(key);
    if (!rect) return null;
    const parent = parents.get(key);
    if (parent && !rects.has(parent)) return null;
    return {
      id: key,
      position: { x: rect.x, y: rect.y },
      width: rect.width,
      height: rect.height,
      ...(parent ? { parentId: parent } : {})
    };
  };
  const laneBase = base(LANE_KEY);
  let laneDone = !laneBase;
  for (const node of graph.nodes) {
    if (!laneDone && node.kind === 'process' && parents.get(node.key) === LANE_KEY) {
      const steps = graph.nodes.filter(n => n.kind === 'process' && n.placement.kind === 'sequence').length;
      nodes.push({
        ...laneBase!,
        type: 'lane',
        data: { steps },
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
      draggable: false,
      selected: selectedKey === node.key,
      ariaLabel:
        node.kind === 'start'
          ? 'Start of the chain'
          : `${node.kind === 'container' ? 'for_each' : 'Process'} ${node.key}`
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
          overlay: Boolean(overlay)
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
          overlay: Boolean(overlay)
        }
      });
    }
  }
  return nodes;
}

export function buildEdges(input: FlowInput, present: Set<string>): Edge[] {
  const { graph, selection, overlay } = input;
  const selectedId = selection.kind === 'edge' ? selection.id : null;
  const edges: Edge[] = [];
  for (const edge of graph.edges) {
    if (!present.has(edge.source) || !present.has(edge.target)) continue;
    const look = edgeLook(edge);
    let emphasis: ChainEdgeData['emphasis'] = null;
    if (overlay) {
      const source = overlay.nodes[edge.source]?.status ?? overlay.containers[edge.source]?.status;
      if (source === 'end') emphasis = 'end';
      else if (source === 'error') emphasis = 'error';
    }
    const selected = selectedId === edge.key;
    const color = selected ? ACCENT : emphasis === 'error' ? '#f0524f' : emphasis === 'end' ? '#c4c4c9' : look.marker;
    const data: ChainEdgeData = { edge, emphasis };
    edges.push({
      id: edge.key,
      source: edge.source,
      target: edge.target,
      type: 'chain',
      data,
      selected,
      deletable: false,
      focusable: edge.kind !== 'start',
      ariaLabel: `${edge.kind === 'dependency' ? `${edge.status ?? 'end'} of` : edge.kind} ${edge.source} to ${edge.target}`,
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
