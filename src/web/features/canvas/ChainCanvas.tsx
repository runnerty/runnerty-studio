/**
 * The chain canvas: the graph of a chain as blocks and links (React Flow), laid out by ELK, edited only through
 * the operations of the model (`useChainEditor().apply`). Nothing about positions is ever stored.
 */
import '@xyflow/react/dist/base.css';
import '../../styles/canvas.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow
} from '@xyflow/react';
import type { Connection, Edge, Node } from '@xyflow/react';
import { Workflow } from 'lucide-react';
import {
  START_KEY,
  connect,
  disconnect,
  setEdgeStatus,
  type ChainGraph,
  type DependencyStatus,
  type GraphEdge
} from '../../../shared/model/index.ts';
import { EmptyState, Skeleton, StatusDot, toast } from '../../ui/index.ts';
import type { ChainCanvasProps } from '../chain-editor/contracts.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { useAddProcess } from './AddProcessMenu.tsx';
import { DeleteProcessDialog } from './DeleteProcessDialog.tsx';
import { useInspected, useNextOccurrences, useNodeIssues } from './decorations.ts';
import { edgeLock, edgeTypes } from './edges.tsx';
import { buildEdges, buildNodes } from './flow.ts';
import { LANE_KEY, layoutGraph, layoutSignature } from './layout.ts';
import type { Layout, Rect } from './layout.ts';
import { nodeTypes } from './nodes.tsx';
import { CanvasContext, useCanvasCommands } from './state.ts';
import type { CanvasContextValue } from './state.ts';

const FIT = { padding: 0.1, maxZoom: 1, minZoom: 0.15 } as const;
/** Below this zoom the blocks cannot be read: the first view starts at the left at this zoom instead. */
const READABLE_ZOOM = 0.72;
const ANIMATION_MS = 260;

/** The chain canvas. Works on its own (the run detail page) or inside the chain page. */
export function ChainCanvas(props: ChainCanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

// ───────────────────────────── Linking rules (cheap) ─────────────────────────────

/** Why `source` → `target` cannot be linked, or null. The model has the last word (see `connect`). */
function linkProblemIn(graph: ChainGraph, source: string, target: string): string | null {
  const from = graph.nodes.find(n => n.key === source);
  const to = graph.nodes.find(n => n.key === target);
  if (!from || !to || from.kind === 'start') return 'Not a process.';
  if (to.kind === 'start') return 'The start of the chain waits for nothing.';
  if (source === target) return 'A process cannot wait for itself.';
  if (to.kind === 'container' || (to.kind === 'process' && to.perRow))
    return 'A for_each runs after its "from": it cannot declare depends_process.';
  if (to.kind === 'process' && to.placement.kind === 'sequence')
    return 'A step of a sequence runs after the previous step.';
  const scope = (key: string) => {
    const node = graph.nodes.find(n => n.key === key);
    return node?.kind === 'process' && node.parent ? node.parent : null;
  };
  if (scope(source) !== scope(target)) return 'Links cannot cross the border of a for_each.';
  if (graph.edges.some(e => e.kind === 'dependency' && e.source === source && e.target === target && !e.ignored))
    return 'It already waits for it.';
  // A cycle: the target already leads to the source.
  const next = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (e.kind === 'start') continue;
    next.set(e.source, [...(next.get(e.source) ?? []), e.target]);
  }
  const seen = new Set<string>();
  const stack = [target];
  while (stack.length) {
    const key = stack.pop()!;
    if (key === source) return 'It would make a cycle.';
    if (seen.has(key)) continue;
    seen.add(key);
    stack.push(...(next.get(key) ?? []));
  }
  return null;
}

// ───────────────────────────── Layout with a short transition ─────────────────────────────

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

function useAnimatedLayout(graph: ChainGraph | null): { layout: Layout | null; rects: Map<string, Rect> } {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [rects, setRects] = useState<Map<string, Rect>>(new Map());
  const current = useRef<Map<string, Rect>>(new Map());
  const signature = graph ? layoutSignature(graph) : '';
  const latest = useRef('');
  const graphRef = useRef(graph);
  graphRef.current = graph;

  useEffect(() => {
    const g = graphRef.current;
    if (!g) return;
    latest.current = signature;
    let frame = 0;
    let cancelled = false;
    void layoutGraph(g).then(next => {
      if (cancelled || latest.current !== signature) return;
      const from = current.current;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setLayout(next);
      if (from.size === 0 || reduce) {
        current.current = next.rects;
        setRects(next.rects);
        return;
      }
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / ANIMATION_MS);
        const k = ease(t);
        const out = new Map<string, Rect>();
        for (const [key, to] of next.rects) {
          const a = from.get(key);
          out.set(
            key,
            a
              ? {
                  x: a.x + (to.x - a.x) * k,
                  y: a.y + (to.y - a.y) * k,
                  width: a.width + (to.width - a.width) * k,
                  height: a.height + (to.height - a.height) * k
                }
              : to
          );
        }
        current.current = out;
        setRects(out);
        if (t < 1) frame = requestAnimationFrame(step);
        else current.current = next.rects;
      };
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [signature]);

  return { layout, rects };
}

// ───────────────────────────── The canvas ─────────────────────────────

function CanvasInner({ chainId, readOnly, overlay }: ChainCanvasProps) {
  const editor = useChainEditor(chainId);
  const graph = editor?.graph ?? null;
  const selection = useSelectionOf(chainId);
  const flow = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const editable = Boolean(editor?.writable && !readOnly && !overlay);
  const [deleting, setDeleting] = useState<string | null>(null);

  const { layout, rects } = useAnimatedLayout(graph);
  const issues = useNodeIssues(chainId, graph, editor?.project ?? null);
  const inspected = useInspected(chainId, graph);
  const scheduled = Boolean(graph?.nodes.some(n => n.kind === 'start' && n.rows.some(r => r.kind === 'trigger')));
  const next = useNextOccurrences(chainId, scheduled);
  const tz = useMemo(() => {
    const trigger = editor?.chain.value?.triggers;
    if (!Array.isArray(trigger)) return undefined;
    for (const t of trigger) {
      const interval = (t as { schedule_interval?: { tz?: unknown } }).schedule_interval;
      if (interval && typeof interval === 'object' && typeof interval.tz === 'string') return interval.tz;
    }
    return undefined;
  }, [editor?.chain.value]);
  const adder = useAddProcess(editor);

  const select = useCallback(
    (key: string | null) => {
      const store = useEditorSelection.getState();
      if (key === null) store.clear(chainId);
      else store.select(chainId, { kind: 'node', key });
    },
    [chainId]
  );

  const selectEdge = useCallback(
    (id: string) => {
      useEditorSelection.getState().select(chainId, { kind: 'edge', id });
      // Keys (Delete, Escape, arrows) go to the canvas.
      wrapper.current?.focus({ preventScroll: true });
    },
    [chainId]
  );

  const applyEdgeStatus = useCallback(
    (edge: GraphEdge, status: DependencyStatus) => {
      if (!editor || !editable) return;
      editor.apply(setEdgeStatus(editor.doc, { source: edge.source, target: edge.target, path: edge.path }, status));
    },
    [editor, editable]
  );

  const removeEdge = useCallback(
    (edge: GraphEdge) => {
      if (!editor || !editable) return;
      const lock = edgeLock(edge);
      if (lock) {
        toast({ tone: 'warning', title: 'Not possible', description: lock });
        return;
      }
      const result = editor.apply(
        disconnect(editor.doc, { source: edge.source, target: edge.target, path: edge.path })
      );
      if (result.ok) useEditorSelection.getState().clear(chainId);
    },
    [editor, editable, chainId]
  );

  const context = useMemo<CanvasContextValue>(
    () => ({
      chainId,
      editable,
      linkProblem: (source, target) => (graph ? linkProblemIn(graph, source, target) : null),
      adder,
      selectEdge,
      setEdgeStatus: applyEdgeStatus,
      removeEdge
    }),
    [chainId, editable, graph, adder, selectEdge, applyEdgeStatus, removeEdge]
  );

  const nodes = useMemo<Node[]>(
    () =>
      graph && layout
        ? buildNodes({
            graph,
            rects,
            parents: layout.parents,
            selection,
            issues,
            inspected,
            overlay: overlay ?? null,
            next,
            tz
          })
        : [],
    [graph, layout, rects, selection, issues, inspected, overlay, next, tz]
  );
  const edges = useMemo<Edge[]>(() => {
    if (!graph || !layout) return [];
    const present = new Set(nodes.map(n => n.id));
    return buildEdges(
      { graph, rects, parents: layout.parents, selection, issues, inspected, overlay: overlay ?? null, next, tz },
      present
    );
  }, [graph, layout, rects, nodes, selection, issues, inspected, overlay, next, tz]);

  // ── Commands for the rest of the page ──
  const reveal = useCallback(
    (key: string) => {
      const internal = flow.getInternalNode(key);
      if (!internal) return;
      const { x, y } = internal.internals.positionAbsolute;
      const width = internal.measured.width ?? internal.width ?? 0;
      const height = internal.measured.height ?? internal.height ?? 0;
      const bounds = wrapper.current?.getBoundingClientRect();
      const viewport = flow.getViewport();
      if (bounds) {
        const left = x * viewport.zoom + viewport.x;
        const top = y * viewport.zoom + viewport.y;
        const inside =
          left >= 16 &&
          top >= 16 &&
          left + width * viewport.zoom <= bounds.width - 16 &&
          top + height * viewport.zoom <= bounds.height - 16;
        if (inside) return;
      }
      void flow.setCenter(x + width / 2, y + height / 2, { zoom: viewport.zoom, duration: 280 });
    },
    [flow]
  );
  const fit = useCallback(() => void flow.fitView({ ...FIT, duration: 280 }), [flow]);

  // The first view: the whole graph when it can be read at that zoom; else Start at the left, readable.
  const initialView = useCallback(() => {
    const bounds = wrapper.current?.getBoundingClientRect();
    if (!layout || !bounds) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [key, rect] of layout.rects) {
      if (layout.parents.has(key)) continue;
      minX = Math.min(minX, rect.x);
      minY = Math.min(minY, rect.y);
      maxX = Math.max(maxX, rect.x + rect.width);
      maxY = Math.max(maxY, rect.y + rect.height);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 40;
    const width = maxX - minX;
    const height = maxY - minY;
    const zoom = Math.min(1, (bounds.width - 2 * pad) / width, (bounds.height - 2 * pad) / height);
    if (zoom >= READABLE_ZOOM) {
      void flow.setViewport({
        zoom,
        x: (bounds.width - width * zoom) / 2 - minX * zoom,
        y: (bounds.height - height * zoom) / 2 - minY * zoom
      });
      return;
    }
    const z = READABLE_ZOOM;
    const y = height * z > bounds.height - 2 * pad ? pad - minY * z : (bounds.height - height * z) / 2 - minY * z;
    void flow.setViewport({ zoom: z, x: pad - minX * z, y });
  }, [flow, layout]);
  const initialized = useRef(false);
  useEffect(() => {
    if (!layout || initialized.current) return;
    initialized.current = true;
    requestAnimationFrame(initialView);
  }, [layout, initialView]);
  const remove = useCallback(
    (key: string) => {
      if (editable && key !== START_KEY && graph?.nodes.some(n => n.key === key)) setDeleting(key);
    },
    [editable, graph]
  );
  useEffect(
    () => useCanvasCommands.getState().register(chainId, { fit, reveal, remove }),
    [chainId, fit, reveal, remove]
  );

  // ── Interaction ──
  const onConnect = useCallback(
    (connection: Connection) => {
      if (!editor || !editable) return;
      editor.apply(connect(editor.doc, { source: connection.source, target: connection.target }));
    },
    [editor, editable]
  );

  const order = useMemo(() => (graph ? graph.nodes.map(n => n.key) : []), [graph]);

  const focusNode = useCallback((key: string) => {
    const element = wrapper.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(key)}"]`);
    element?.focus({ preventScroll: true });
  }, []);

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"], [role="menu"], [role="toolbar"]')) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key;
      if (key === 'Escape') {
        select(null);
        wrapper.current?.focus();
        event.preventDefault();
        return;
      }
      if (key === 'f' || key === 'F') {
        fit();
        event.preventDefault();
        return;
      }
      if (key === 'Delete' || key === 'Backspace') {
        event.preventDefault();
        if (!editable) return;
        if (selection.kind === 'edge') {
          const edge = graph?.edges.find(e => e.key === selection.id);
          if (edge) removeEdge(edge);
        } else if (selection.kind === 'node' && selection.key !== START_KEY) {
          setDeleting(selection.key);
        }
        return;
      }
      if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(key) && order.length) {
        event.preventDefault();
        const currentKey =
          selection.kind === 'node'
            ? selection.key
            : selection.kind === 'edge'
              ? graph?.edges.find(e => e.key === selection.id)?.target
              : undefined;
        const index = currentKey ? order.indexOf(currentKey) : -1;
        const forward = key === 'ArrowRight' || key === 'ArrowDown';
        const nextIndex = index < 0 ? 0 : forward ? Math.min(order.length - 1, index + 1) : Math.max(0, index - 1);
        const nextKey = order[nextIndex];
        select(nextKey);
        reveal(nextKey);
        requestAnimationFrame(() => focusNode(nextKey));
      }
    },
    [select, fit, editable, selection, graph, removeEdge, order, reveal, focusNode]
  );

  // Tab moves the focus between blocks: the focused block is the selection.
  const onFocus = useCallback(
    (event: ReactFocusEvent<HTMLDivElement>) => {
      const element = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node');
      const key = element?.dataset.id;
      if (!key || key === LANE_KEY) return;
      if (selection.kind === 'node' && selection.key === key) return;
      if (element !== event.target) return; // a button inside a block
      select(key);
    },
    [selection, select]
  );

  if (!editor || !graph) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState compact icon={<Workflow />} title="No graph" description="The chain could not be read." />
      </div>
    );
  }

  return (
    <CanvasContext.Provider value={context}>
      <div
        ref={wrapper}
        className="rs-canvas h-full w-full"
        tabIndex={0}
        aria-label={`Graph of ${chainId}. Arrows move the selection, Delete removes it, F fits the view.`}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        data-editable={editable || undefined}
        data-overlay={overlay ? true : undefined}
      >
        {layout ? (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            minZoom={0.2}
            maxZoom={1.75}
            nodesDraggable={false}
            nodesConnectable={editable}
            elementsSelectable
            nodesFocusable
            edgesFocusable
            selectNodesOnDrag={false}
            elevateNodesOnSelect={false}
            deleteKeyCode={null}
            selectionKeyCode={null}
            multiSelectionKeyCode={null}
            zoomOnDoubleClick={false}
            connectionRadius={28}
            isValidConnection={c => c.source !== c.target && c.target !== START_KEY}
            onConnect={onConnect}
            onNodeClick={(_, node) => {
              if (node.type !== 'lane') select(node.id);
            }}
            onEdgeClick={(_, edge) => selectEdge(edge.id)}
            onPaneClick={() => {
              select(null);
              wrapper.current?.focus({ preventScroll: true });
            }}
            attributionPosition="top-right"
          >
            {overlay && (
              <Panel position="top-left" className="rs-overlay-note">
                <StatusDot status={overlay.run.status === 'running' ? 'running' : 'neutral'} size="xs" label={null} />
                Run of {new Date(overlay.run.startedAt).toLocaleTimeString()} · editing is paused while a run is shown
              </Panel>
            )}
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="rgba(255,255,255,0.09)" />
            <Controls showInteractive={false} position="bottom-left" fitViewOptions={{ ...FIT, duration: 280 }} />
            <MiniMap
              style={{ width: 168, height: 104 }}
              position="bottom-right"
              pannable
              zoomable
              ariaLabel="Minimap of the chain"
              nodeColor={node =>
                node.type === 'lane' ? 'transparent' : node.type === 'container' ? 'rgba(34,184,214,0.10)' : '#2a2a2f'
              }
              nodeStrokeColor={node =>
                node.selected
                  ? '#5c8cff'
                  : node.type === 'container'
                    ? 'rgba(34,184,214,0.5)'
                    : 'rgba(255,255,255,0.14)'
              }
              nodeStrokeWidth={2}
              nodeBorderRadius={6}
              maskColor="rgba(9,9,10,0.72)"
              bgColor="#111113"
            />
          </ReactFlow>
        ) : (
          <div className="h-full p-4">
            <Skeleton className="h-full" />
          </div>
        )}
      </div>
      <DeleteProcessDialog editor={editor} nodeKey={deleting} onClose={() => setDeleting(null)} />
    </CanvasContext.Provider>
  );
}
