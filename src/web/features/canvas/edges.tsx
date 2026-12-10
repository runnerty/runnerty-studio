/**
 * The edge of the canvas: one component for every kind (start, dependency, sequence, rows), styled by kind,
 * status and flags, with a small label for everything that is not a plain `end`, and a floating toolbar on the
 * selected edge (status selector and delete; an explanation for edges that cannot be edited).
 */
import { BaseEdge, EdgeLabelRenderer, EdgeToolbar, getBezierPath } from '@xyflow/react';
import type { Edge, EdgeProps } from '@xyflow/react';
import { Lock, Trash2, TriangleAlert } from 'lucide-react';
import { DEPENDENCY_STATUSES, type DependencyStatus, type GraphEdge } from '../../../shared/model/index.ts';
import { IconButton, SegmentedControl, Tooltip, cn } from '../../ui/index.ts';
import { useCanvas } from './state.ts';
import type { ChainEdgeData } from './state.ts';

export type ChainFlowEdge = Edge<ChainEdgeData, 'chain'>;

export interface EdgeLook {
  stroke: string;
  /** Colour of the arrow head (a hex: it is part of the marker's id). */
  marker: string;
  width: number;
  dash?: string;
  /** Short label parts drawn on the edge. */
  labels: { text: string; tone?: 'error' | 'cyan' | 'warning' | 'dim'; struck?: boolean; warning?: boolean }[];
  /** For the tooltip of the label. */
  title?: string;
}

const NEUTRAL = 'rgba(255, 255, 255, 0.40)';
const DIM = 'rgba(255, 255, 255, 0.18)';
export const ACCENT = '#5c8cff';
const ERROR = '#f0524f';
const CYAN = '#22b8d6';

const STATUS_TITLE: Record<DependencyStatus, string> = {
  end: 'Waits for it to end well',
  fail: 'Waits for it to fail',
  finalized: 'Waits for it to finish, well or not',
  ignored: 'Waits for it to be ignored',
  running: 'Waits for it to start running',
  stopped: 'Waits for it to be stopped'
};

/** How an edge looks (without selection). */
export function edgeLook(edge: GraphEdge): EdgeLook {
  if (edge.kind === 'start') return { stroke: 'rgba(255, 255, 255, 0.2)', marker: '#4b4b51', width: 1.25, labels: [] };
  if (edge.kind === 'sequence')
    return {
      stroke: 'rgba(255, 255, 255, 0.55)',
      marker: '#929297',
      width: 2.75,
      labels: [],
      title: 'Next step of the sequence'
    };
  if (edge.kind === 'rows')
    return {
      stroke: CYAN,
      marker: CYAN,
      width: 1.6,
      dash: '2 5',
      labels: [{ text: 'rows', tone: 'cyan' }],
      title: `Each row of ${edge.source} runs the processes of ${edge.target}`
    };
  const status = edge.status ?? 'end';
  const look: EdgeLook = {
    stroke: NEUTRAL,
    marker: '#727277',
    width: 1.5,
    labels: [],
    title: `${STATUS_TITLE[status]}: ${edge.source}`
  };
  switch (status) {
    case 'fail':
      look.stroke = ERROR;
      look.marker = ERROR;
      look.labels.push({ text: 'fail', tone: 'error' });
      break;
    case 'finalized':
      look.dash = '6 4';
      look.labels.push({ text: 'finalized' });
      break;
    case 'ignored':
      look.stroke = DIM;
      look.marker = '#3a3a3f';
      look.labels.push({ text: 'ignored', tone: 'dim' });
      break;
    case 'running':
    case 'stopped':
      look.dash = '1.5 4.5';
      look.labels.push({ text: status });
      break;
  }
  if (edge.afterRows) {
    look.labels.push({ text: 'after rows', tone: 'cyan' });
    look.title += `. It also waits for all the rows of ${(edge.rowsOf ?? []).join(', ')}`;
  }
  if (edge.opaque) {
    look.dash = '8 4';
    look.labels.push({ text: 'legacy', tone: 'warning' });
    look.title = `A legacy form of depends_process (3.x): edit it as JSON`;
  }
  if (edge.ignored) {
    look.stroke = DIM;
    look.marker = '#3a3a3f';
    look.dash = '3 4';
    if (look.labels.length === 0) look.labels.push({ text: status });
    look.labels = look.labels.map(label => ({ ...label, struck: true, tone: 'dim' }));
    look.labels[0] = { ...look.labels[0], warning: true };
    look.title = 'The engine does not read this term: it is a second key of the same object. Write it in a $and.';
  }
  return look;
}

/** Why an edge cannot be edited, or null. */
export function edgeLock(edge: GraphEdge): string | null {
  if (edge.kind === 'start')
    return 'Nothing to wait for: this process starts with the chain. Link another block to it to make it wait.';
  if (edge.kind === 'sequence')
    return 'Order of the sequence: each step runs after the previous one. Reorder steps in the JSON.';
  if (edge.kind === 'rows')
    return 'The for_each takes its rows from this process ("from"). Change it in the for_each header.';
  if (edge.opaque) return 'A legacy form of depends_process: edit it as JSON.';
  if (edge.ignored) return 'The engine does not read this term (a second key of the same object): edit it as JSON.';
  if (!edge.editable) return 'Part of a condition: edit it in the inspector.';
  return null;
}

const CURVATURE = 0.32;

/**
 * Where the label of an edge goes: on the curve, nearer the target than the middle, so the labels of the edges
 * that leave one block towards several (the common case) do not stack. Same curve as `getBezierPath`
 * (source on the right, target on the left).
 */
function labelPoint(sx: number, sy: number, tx: number, ty: number, t = 0.64): [number, number] {
  const dx = tx - sx;
  const offset = dx >= 0 ? 0.5 * dx : CURVATURE * 25 * Math.sqrt(-dx);
  const c1x = sx + offset;
  const c2x = tx - offset;
  const u = 1 - t;
  const x = u * u * u * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * tx;
  const y = u * u * u * sy + 3 * u * u * t * sy + 3 * u * t * t * ty + t * t * t * ty;
  return [x, y];
}

export function ChainEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
  markerEnd,
  style
}: EdgeProps<ChainFlowEdge>) {
  const ctx = useCanvas();
  const [path] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: CURVATURE
  });
  const [labelX, labelY] = labelPoint(sourceX, sourceY, targetX, targetY);
  if (!data) return null;
  const edge = data.edge;
  const look = edgeLook(edge);
  const lock = edgeLock(edge);
  let stroke = look.stroke;
  let width = look.width;
  if (data.emphasis === 'end') {
    stroke = edge.kind === 'rows' ? CYAN : 'rgba(255, 255, 255, 0.78)';
    width += 0.5;
  } else if (data.emphasis === 'error') {
    stroke = ERROR;
    width += 0.5;
  }
  if (selected) {
    stroke = ACCENT;
    width += 0.5;
  }
  const showLabel = look.labels.length > 0;
  const toolbar = selected && edge.kind !== 'start';
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{
          ...style,
          stroke,
          strokeWidth: width,
          strokeDasharray: look.dash,
          strokeLinecap: look.dash?.startsWith('1.5') || look.dash?.startsWith('2 ') ? 'round' : undefined
        }}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            className="rs-edge-label-anchor nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <Tooltip content={look.title}>
              <button
                type="button"
                className={cn('rs-edge-label', selected && 'is-selected')}
                onClick={() => ctx.selectEdge(id)}
                aria-label={`Edge ${edge.source} to ${edge.target}: ${look.labels.map(l => l.text).join(', ')}`}
              >
                {look.labels.map((label, i) => (
                  <span
                    key={i}
                    className={cn('rs-edge-label-part', label.struck && 'line-through')}
                    data-tone={label.tone}
                  >
                    {label.warning && <TriangleAlert />}
                    {label.text}
                  </span>
                ))}
              </button>
            </Tooltip>
          </div>
        </EdgeLabelRenderer>
      )}
      {toolbar && (
        <EdgeToolbar edgeId={id} x={labelX} y={labelY} alignY="top" isVisible className="nodrag nopan">
          <div className="rs-edge-toolbar" role="toolbar" aria-label={`Edge ${edge.source} to ${edge.target}`}>
            {ctx.editable && !lock ? (
              <>
                <SegmentedControl<DependencyStatus>
                  size="sm"
                  label="Status the target waits for"
                  value={edge.status ?? 'end'}
                  onValueChange={status => ctx.setEdgeStatus(edge, status)}
                  options={DEPENDENCY_STATUSES.map(status => ({ value: status, label: status }))}
                />
                <IconButton
                  size="sm"
                  label="Remove this dependency"
                  icon={<Trash2 />}
                  onClick={() => ctx.removeEdge(edge)}
                />
              </>
            ) : (
              <span className="flex max-w-72 items-start gap-1.5 px-1.5 py-1 text-[11px] leading-4 text-fg-2 whitespace-normal">
                <Lock className="mt-0.5 size-3 shrink-0 text-fg-3" />
                {ctx.editable ? lock : 'Read only.'}
              </span>
            )}
          </div>
        </EdgeToolbar>
      )}
    </>
  );
}

export const edgeTypes = { chain: ChainEdgeView };
