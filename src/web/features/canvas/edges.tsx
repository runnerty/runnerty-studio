/**
 * The edge of the canvas: one component for every kind (start, dependency, sequence, rows), styled by kind,
 * status and flags, with a small label for everything that is not a plain `end`, and a floating toolbar on the
 * selected edge (status selector and delete; an explanation for edges that cannot be edited).
 */
import { BaseEdge, EdgeLabelRenderer, EdgeToolbar, getBezierPath } from '@xyflow/react';
import type { Edge, EdgeProps } from '@xyflow/react';
import { FileText, Lock, Trash2, TriangleAlert } from 'lucide-react';
import type { JsonPath } from '../../../shared/jsonedit.ts';
import { DEPENDENCY_STATUSES, type DependencyStatus, type GraphEdge } from '../../../shared/model/index.ts';
import { IconButton, SegmentedControl, Tooltip, cn } from '../../ui/index.ts';
import { useCanvas } from './state.ts';
import type { ChainEdgeData, DataEdgeData } from './state.ts';

export type ChainFlowEdge = Edge<ChainEdgeData, 'chain'>;
export type DataFlowEdgeType = Edge<DataEdgeData, 'data'>;

export interface EdgeLook {
  stroke: string;
  /** Colour of the arrow head (a solid token: it is part of the marker's id). */
  marker: string;
  width: number;
  dash?: string;
  /** Short label parts drawn on the edge. */
  labels: { text: string; tone?: 'error' | 'cyan' | 'warning' | 'dim'; struck?: boolean; warning?: boolean }[];
  /** For the tooltip of the label. */
  title?: string;
}

// Colours are the theme's tokens (styles/tokens.css): an edge follows a theme switch without being rebuilt.
const NEUTRAL = 'var(--rs-edge)';
const DIM = 'var(--rs-edge-dim)';
export const ACCENT = 'var(--rs-edge-selected)';
export const ERROR = 'var(--rs-error)';
const CYAN = 'var(--rs-cyan)';
export const MARKER = {
  neutral: 'var(--rs-marker)',
  start: 'var(--rs-marker-start)',
  dim: 'var(--rs-marker-dim)',
  strong: 'var(--rs-marker-strong)',
  emphasis: 'var(--rs-marker-emph)'
} as const;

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
  if (edge.kind === 'start') return { stroke: 'var(--rs-edge-start)', marker: MARKER.start, width: 1.25, labels: [] };
  if (edge.kind === 'sequence')
    return {
      stroke: 'var(--rs-edge-strong)',
      marker: MARKER.strong,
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
    marker: MARKER.neutral,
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
      look.marker = MARKER.dim;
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
    look.marker = MARKER.dim;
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
    stroke = edge.kind === 'rows' ? CYAN : 'var(--rs-edge-emph)';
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
                // (the link itself is the keyboard's way to it: see the canvas's arrow keys)
                tabIndex={-1}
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

// ───────────────────────────── Data flow ─────────────────────────────

const DATA = 'var(--rs-data)';

/** `exec.command`, `notifications.on_end[0].message`. */
export function fieldText(path: JsonPath): string {
  return path
    .map((segment, i) => (typeof segment === 'number' ? `[${segment}]` : `${i ? '.' : ''}${segment}`))
    .join('');
}

const VIA: Record<string, string> = {
  depends_process: 'it waits for it (depends_process)',
  sequence: 'it runs after it (sequence)',
  rows: 'its rows start after it (from of the for_each)',
  'chain end': 'the chain notifies when every process has finished'
};

/**
 * A line of the data-flow layer: producer → reader of `@OUT/@FILE/@FILESIZE`, thin, dashed, violet, leaving and
 * reaching the blocks by their bottom so it never reads as a dependency. Red with a warning when the reader may
 * run before the producer. Its label names what is read; a click selects the reader on the field that reads it.
 */
export function DataEdgeView({ sourceX, sourceY, targetX, targetY, data, markerEnd }: EdgeProps<DataFlowEdgeType>) {
  const ctx = useCanvas();
  if (!data) return null;
  // Both control points at the same depth: the lowest point (t = ½) is at `floor`.
  const lowest = Math.max(sourceY, targetY) + 26;
  const cy = (Math.max(lowest, data.floor ?? lowest) - 0.125 * (sourceY + targetY)) / 0.75;
  const path = `M ${sourceX},${sourceY} C ${sourceX},${cy} ${targetX},${cy} ${targetX},${targetY}`;
  const labelX = (sourceX + targetX) / 2;
  const labelY = 0.125 * sourceY + 0.75 * cy + 0.125 * targetY;
  const warn = data.notWaiting;
  const names = new Map<string, { read: DataEdgeData['reads'][number]; count: number }>();
  for (const item of data.reads) {
    const name = `${item.read.kind === 'output' ? '' : item.read.kind === 'file' ? 'file ' : 'size '}${item.read.name}`;
    const known = names.get(name);
    if (known) known.count++;
    else names.set(name, { read: item, count: 1 });
  }
  const title = (
    <span className="flex max-w-96 flex-col gap-1 py-0.5 text-[11.5px] leading-4">
      {data.reads.map(({ read, field }, i) => (
        <span key={i}>
          <span className="font-mono text-fg">{read.reader === '@start' ? 'The chain' : read.reader}</span> reads{' '}
          <span className="font-mono">{read.text}</span> in{' '}
          <span className="font-mono text-fg-2">{fieldText(field)}</span>
          {read.waits ? (
            <span className="text-fg-3"> · {VIA[read.via ?? ''] ?? 'it waits for it'}</span>
          ) : (
            <span className="text-error"> · it does not wait for {read.producerId}</span>
          )}
        </span>
      ))}
      {data.problems.map((problem, i) => (
        <span key={`p${i}`} className="text-error">
          {problem}
        </span>
      ))}
    </span>
  );
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={10}
        className="rs-data-edge"
        style={{
          stroke: warn ? ERROR : DATA,
          strokeWidth: warn ? 1.4 : 1.15,
          strokeDasharray: '4 3',
          strokeOpacity: warn ? 0.95 : 0.72
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="rs-edge-label-anchor nodrag nopan"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          <Tooltip content={title}>
            <span
              className={cn('rs-data-label', warn && 'is-warning')}
              role="group"
              aria-label={`Data read by ${data.reader}`}
            >
              {warn ? <TriangleAlert aria-hidden="true" /> : <FileText aria-hidden="true" />}
              {[...names.entries()].map(([name, { read }]) => (
                <button
                  key={name}
                  type="button"
                  className="rs-data-part"
                  onClick={event => {
                    event.stopPropagation();
                    ctx.focusRead(read.read.reader, read.field);
                  }}
                  aria-label={readLabel(name, read.read, fieldText(read.field))}
                >
                  {name}
                </button>
              ))}
            </span>
          </Tooltip>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

/** `rows: @OUT(A, rows) read by B in exec.command, go to the field`: the name starts with the visible text. */
function readLabel(name: string, read: { text: string; reader: string; waits: boolean }, field: string): string {
  return `${name}: ${read.text} read by ${read.reader} in ${field}${read.waits ? '' : ' (it does not wait for it)'}, go to the field`;
}

export const edgeTypes = { chain: ChainEdgeView, data: DataEdgeView };
