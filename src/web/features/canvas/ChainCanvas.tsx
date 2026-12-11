/**
 * The chain canvas: the graph of a chain as blocks and links (React Flow), laid out by ELK, edited only through
 * the operations of the model (`useChainEditor().apply`). Nothing about positions is ever stored.
 */
import '@xyflow/react/dist/base.css';
import '../../styles/canvas.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent
} from 'react';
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
import type { Connection, Edge, Node, NodeChangeset } from '@xyflow/react';
import { Ellipsis, PackageOpen, Plus, Repeat, Workflow, X } from 'lucide-react';
import type { Diagnostic } from '../../../shared/api.ts';
import type { JsonPath } from '../../../shared/jsonedit.ts';
import {
  START_KEY,
  applyFix as applyModelFix,
  connect,
  deriveDataFlow,
  disconnect,
  setEdgeStatus,
  type ChainGraph,
  type DependencyStatus,
  type GraphEdge,
  type OperationResult,
  type ProcessNode,
  type ProjectOperationResult,
  type QuickFix
} from '../../../shared/model/index.ts';
import { Button, EmptyState, IconButton, Kbd, Skeleton, StatusDot, toast } from '../../ui/index.ts';
import type { ChainCanvasProps } from '../chain-editor/contracts.ts';
import { useEditorSelection, useSelectionOf } from '../chain-editor/selection.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { confirmProjectChange } from '../changes/index.ts';
import { AddProcessMenu, useAddProcess } from './AddProcessMenu.tsx';
import { runOperation, shiftResult, structure, takePendingReveal } from './actions.ts';
import { CanvasMenu, menuEntries } from './ContextMenu.tsx';
import type { MenuHost, OpenMenu } from './ContextMenu.tsx';
import { DeleteProcessDialog } from './DeleteProcessDialog.tsx';
import { useInspected, useNextOccurrences, useNodeIssues } from './decorations.ts';
import { edgeLock, edgeTypes } from './edges.tsx';
import { ForEachDialog } from './ForEachDialog.tsx';
import type { ForEachRequest } from './ForEachDialog.tsx';
import { buildDataEdges, buildEdges, buildNodes } from './flow.ts';
import { LANE_KEY, layoutGraph, layoutSignature } from './layout.ts';
import type { Layout, Rect } from './layout.ts';
import { nodeTypes } from './nodes.tsx';
import { CanvasContext, useCanvasCommands, useDataFlow } from './state.ts';
import type { CanvasContextValue, DropState, MenuTarget } from './state.ts';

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

function useAnimatedLayout(
  graph: ChainGraph | null,
  dataFlow: boolean,
  onSettled: () => void
): { layout: Layout | null; rects: Map<string, Rect> } {
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const [layout, setLayout] = useState<Layout | null>(null);
  const [rects, setRects] = useState<Map<string, Rect>>(new Map());
  const current = useRef<Map<string, Rect>>(new Map());
  const signature = graph ? layoutSignature(graph, { dataFlow }) : '';
  const latest = useRef('');
  const graphRef = useRef(graph);
  graphRef.current = graph;

  useEffect(() => {
    const g = graphRef.current;
    if (!g) return;
    latest.current = signature;
    let frame = 0;
    let cancelled = false;
    void layoutGraph(g, { dataFlow }).then(next => {
      if (cancelled || latest.current !== signature) return;
      const from = current.current;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setLayout(next);
      if (from.size === 0 || reduce) {
        current.current = next.rects;
        setRects(next.rects);
        requestAnimationFrame(() => settled.current());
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
        else {
          current.current = next.rects;
          requestAnimationFrame(() => settled.current());
        }
      };
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [signature, dataFlow]);

  return { layout, rects };
}

// ───────────────────────────── Dropping a dragged block ─────────────────────────────

const inside = (rect: Rect | undefined, p: { x: number; y: number }): boolean =>
  Boolean(rect && p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height);

/** Where `key` would go if released at `point` (flow coordinates), and the operation that does it. */
function dropAt(
  editor: ChainEditor,
  layout: Layout,
  key: string,
  point: { x: number; y: number }
): { target: DropState['target']; result: OperationResult | null; done: string } | null {
  const graph = editor.graph;
  const node = graph.nodes.find((n): n is ProcessNode => n.kind === 'process' && n.key === key);
  if (!node) return null;
  const id = node.id || key;
  const lane = layout.rects.get(LANE_KEY);
  if (lane && inside(lane, point)) {
    const centers = graph.nodes
      .filter(n => n.kind === 'process' && n.placement.kind === 'sequence' && n.key !== key)
      .map(n => layout.rects.get(n.key))
      .filter((r): r is Rect => Boolean(r))
      .map(r => lane.x + r.x + r.width / 2);
    const index = centers.filter(x => x < point.x).length;
    if (node.placement.kind === 'sequence') {
      if (index === node.placement.index) return null;
      return {
        target: { kind: 'lane', index },
        result: structure.moveStep(editor, key, index),
        done: `Release to make ${id} step ${index + 1}`
      };
    }
    return {
      target: { kind: 'lane', index },
      result: structure.toSequence(editor, key, index),
      done: `Release to make ${id} step ${index + 1} of the sequence`
    };
  }
  const container = graph.nodes.find(n => n.kind === 'container' && inside(layout.rects.get(n.key), point));
  if (container && container.kind === 'container') {
    if (node.parent === container.key) return null;
    return {
      target: { kind: 'container', key: container.key },
      result: structure.moveInto(editor, key, container.key),
      done: `Release to run ${id} once per row of ${container.id}`
    };
  }
  if (node.parent) {
    const from = graph.nodes.find(n => n.key === node.parent);
    const name = from?.kind === 'container' ? from.id : node.parent;
    return {
      target: { kind: 'out-of-rows', container: node.parent },
      result: structure.moveOut(editor, key),
      done: `Release to move ${id} out of the rows of ${name}`
    };
  }
  if (node.placement.kind === 'sequence') {
    return {
      target: { kind: 'out-of-sequence' },
      result: structure.outOfSequence(editor, key),
      done: `Release to move ${id} out of the sequence`
    };
  }
  return null;
}

// ───────────────────────────── The canvas ─────────────────────────────

/** Blocks that can be part of a multiple selection. */
const pickable = (graph: ChainGraph | null, key: string): boolean =>
  Boolean(graph?.nodes.some(n => n.key === key && n.kind !== 'start'));

function CanvasInner({ chainId, readOnly, overlay, overlayNote }: ChainCanvasProps) {
  const editor = useChainEditor(chainId);
  const graph = editor?.graph ?? null;
  const selection = useSelectionOf(chainId);
  const flowApi = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const editable = Boolean(editor?.writable && !readOnly && !overlay);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [dataFlow, setDataFlow] = useDataFlow(chainId);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [forEach, setForEach] = useState<ForEachRequest | null>(null);
  const [multi, setMulti] = useState<string[]>([]);
  const [drag, setDrag] = useState<{ key: string; position: { x: number; y: number } } | null>(null);
  const [drop, setDrop] = useState<DropState | null>(null);
  const dragKey = useRef<string | null>(null);
  const dropCache = useRef(new Map<string, ReturnType<typeof dropAt>>());
  const dropping = useRef<{ result: OperationResult | null; state: DropState } | null>(null);

  const revealRef = useRef<(key: string) => void>(() => undefined);
  const { layout, rects } = useAnimatedLayout(graph, dataFlow, () => {
    const key = takePendingReveal(chainId);
    if (key) revealRef.current(key);
  });
  const flow = useMemo(
    () => (dataFlow && editor?.chain.value ? deriveDataFlow(editor.chain.value) : null),
    [dataFlow, editor?.chain.value]
  );
  const issues = useNodeIssues(chainId, graph, editor?.project ?? null, flow);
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

  // The selected blocks: a multiple selection (shift-click, marquee) holds the selected node; else that node.
  const selectedKey = selection.kind === 'node' ? selection.key : null;
  const picked = useMemo(
    () => (selectedKey && multi.length > 1 && multi.includes(selectedKey) ? multi : selectedKey ? [selectedKey] : []),
    [multi, selectedKey]
  );
  const pickedSet = useMemo(() => new Set(picked), [picked]);

  const select = useCallback(
    (key: string | null) => {
      const store = useEditorSelection.getState();
      setMulti([]);
      if (key === null) store.clear(chainId);
      else store.select(chainId, { kind: 'node', key });
    },
    [chainId]
  );

  /** Shift-click: adds a block to the selection, or takes it out. */
  const toggle = useCallback(
    (key: string) => {
      if (!pickable(graph, key)) return select(key);
      const base = picked.filter(k => pickable(graph, k));
      const nextKeys = base.includes(key) ? base.filter(k => k !== key) : [...base, key];
      if (nextKeys.length === 0) return select(null);
      setMulti(nextKeys);
      const primary = nextKeys.includes(key) ? key : nextKeys[nextKeys.length - 1];
      useEditorSelection.getState().select(chainId, { kind: 'node', key: primary });
    },
    [graph, picked, select, chainId]
  );

  const selectEdge = useCallback(
    (id: string) => {
      setMulti([]);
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

  // ── Commands for the rest of the page ──
  const reveal = useCallback(
    (key: string) => {
      const internal = flowApi.getInternalNode(key);
      if (!internal) return;
      const { x, y } = internal.internals.positionAbsolute;
      const width = internal.measured.width ?? internal.width ?? 0;
      const height = internal.measured.height ?? internal.height ?? 0;
      const bounds = wrapper.current?.getBoundingClientRect();
      const viewport = flowApi.getViewport();
      if (bounds) {
        const left = x * viewport.zoom + viewport.x;
        const top = y * viewport.zoom + viewport.y;
        const inView =
          left >= 16 &&
          top >= 16 &&
          left + width * viewport.zoom <= bounds.width - 16 &&
          top + height * viewport.zoom <= bounds.height - 16;
        if (inView) return;
      }
      void flowApi.setCenter(x + width / 2, y + height / 2, { zoom: viewport.zoom, duration: 280 });
    },
    [flowApi]
  );
  revealRef.current = reveal;
  const fit = useCallback(() => void flowApi.fitView({ ...FIT, duration: 280 }), [flowApi]);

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
      void flowApi.setViewport({
        zoom,
        x: (bounds.width - width * zoom) / 2 - minX * zoom,
        y: (bounds.height - height * zoom) / 2 - minY * zoom
      });
      return;
    }
    const z = READABLE_ZOOM;
    const y = height * z > bounds.height - 2 * pad ? pad - minY * z : (bounds.height - height * z) / 2 - minY * z;
    void flowApi.setViewport({ zoom: z, x: pad - minX * z, y });
  }, [flowApi, layout]);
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

  // ── Structural operations, quick fixes, the data-flow layer ──
  const run = useCallback(
    (result: OperationResult | null, options: { announce?: boolean } = {}) => {
      if (!editor || !editable || !result) return;
      const applied = runOperation(editor, result, options);
      if (applied.ok) {
        setMulti([]);
        wrapper.current?.focus({ preventScroll: true });
      }
    },
    [editor, editable]
  );

  const applyFix = useCallback(
    (diagnostic: Diagnostic, fix: QuickFix) => {
      if (!editor || !editable) return;
      let result: ProjectOperationResult;
      try {
        result = applyModelFix(editor.project, diagnostic, fix.id);
      } catch (error) {
        toast({ tone: 'warning', title: 'Not possible', description: (error as Error).message });
        return;
      }
      if (!result.ok) {
        toast({ tone: 'warning', title: 'Not possible', description: result.message });
        return;
      }
      const changes = result.changes.filter(change => change.edits.length > 0);
      const oneFile =
        changes.length === 1 &&
        changes[0].fileId === editor.file.id &&
        !result.create?.length &&
        !result.remove?.length;
      if (oneFile) {
        const applied = editor.apply(
          { ok: true, edits: changes[0].edits, summary: result.summary },
          { label: fix.title }
        );
        if (applied.ok) toast({ tone: 'success', title: 'Fixed', description: result.summary });
      } else {
        void confirmProjectChange(result, { title: fix.title, confirmLabel: 'Apply fix' });
      }
    },
    [editor, editable]
  );

  const focusRead = useCallback(
    (reader: string, field: JsonPath) => {
      setMulti([]);
      useEditorSelection.getState().select(chainId, { kind: 'node', key: reader }, field);
      reveal(reader);
    },
    [chainId, reveal]
  );

  // ── The context menu ──
  const openMenu = useCallback(
    (target: MenuTarget, at?: { x: number; y: number }) => {
      let point = at;
      if (!point) {
        const element =
          target.kind === 'node'
            ? wrapper.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(target.key)}"]`)
            : target.kind === 'edge'
              ? wrapper.current?.querySelector<HTMLElement>(`.react-flow__edge[data-id="${CSS.escape(target.id)}"]`)
              : null;
        const box = (element ?? wrapper.current)?.getBoundingClientRect();
        point = box
          ? element
            ? { x: box.left + Math.min(24, box.width / 2), y: box.top + Math.min(box.height, 40) }
            : { x: box.left + box.width / 2 - 120, y: box.top + 60 }
          : { x: 200, y: 200 };
      }
      setMenu({ target, ...point });
    },
    [wrapper]
  );

  const menuTargetOfSelection = useCallback((): MenuTarget => {
    if (picked.length > 1) return { kind: 'selection' };
    if (selection.kind === 'node') return { kind: 'node', key: selection.key };
    if (selection.kind === 'edge') return { kind: 'edge', id: selection.id };
    return { kind: 'pane' };
  }, [picked, selection]);

  const host = useMemo<MenuHost | null>(
    () =>
      editor
        ? {
            editor,
            editable,
            adder,
            dataFlow,
            picked,
            linkProblem: (source, target) => (graph ? linkProblemIn(graph, source, target) : null),
            run,
            connect: (source, target) => {
              if (editable) editor.apply(connect(editor.doc, { source, target }));
            },
            forEach: (mode, keys) => setForEach({ mode, keys }),
            remove,
            select: key => {
              select(key);
              if (key) reveal(key);
            },
            setEdgeStatus: applyEdgeStatus,
            removeEdge,
            fit,
            toggleDataFlow: () => setDataFlow(!dataFlow),
            clearPicked: () => select(null)
          }
        : null,
    [
      editor,
      editable,
      adder,
      dataFlow,
      picked,
      graph,
      run,
      remove,
      select,
      reveal,
      applyEdgeStatus,
      removeEdge,
      fit,
      setDataFlow
    ]
  );
  const entries = useMemo(() => (menu && host ? menuEntries(host, menu.target) : []), [menu, host]);

  const closeMenu = useCallback(
    (restore: boolean) => {
      const target = menu?.target;
      setMenu(null);
      if (!restore) return;
      requestAnimationFrame(() => {
        const element =
          target?.kind === 'node'
            ? wrapper.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(target.key)}"]`)
            : null;
        (element ?? wrapper.current)?.focus({ preventScroll: true });
      });
    },
    [menu]
  );

  const context = useMemo<CanvasContextValue>(
    () => ({
      chainId,
      editable,
      linkProblem: (source, target) => (graph ? linkProblemIn(graph, source, target) : null),
      adder,
      selectEdge,
      setEdgeStatus: applyEdgeStatus,
      removeEdge,
      openMenu,
      applyFix,
      focusRead
    }),
    [chainId, editable, graph, adder, selectEdge, applyEdgeStatus, removeEdge, openMenu, applyFix, focusRead]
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
            tz,
            picked: pickedSet,
            editable,
            drag,
            drop,
            flow
          })
        : [],
    [graph, layout, rects, selection, issues, inspected, overlay, next, tz, pickedSet, editable, drag, drop, flow]
  );
  const edges = useMemo<Edge[]>(() => {
    if (!graph || !layout) return [];
    const present = new Set(nodes.map(n => n.id));
    const chainEdges = buildEdges(
      { graph, rects, parents: layout.parents, selection, issues, inspected, overlay: overlay ?? null, next, tz },
      present
    );
    return flow ? [...chainEdges, ...buildDataEdges(graph, flow, present, rects, layout.parents)] : chainEdges;
  }, [graph, layout, rects, nodes, selection, issues, inspected, overlay, next, tz, flow]);

  // ── Interaction ──
  const onConnect = useCallback(
    (connection: Connection) => {
      if (!editor || !editable) return;
      editor.apply(connect(editor.doc, { source: connection.source, target: connection.target }));
    },
    [editor, editable]
  );

  // Dragging a block: React Flow reports its position; the canvas draws it there and says where it would go.
  const onNodesChange = useCallback((changes: NodeChangeset) => {
    for (const change of changes) {
      if (change.type === 'position' && change.position && change.id === dragKey.current)
        setDrag({ key: change.id, position: change.position });
    }
  }, []);

  const onNodeDragStart = useCallback(
    (_: MouseEvent | TouchEvent, node: Node) => {
      if (!editable) return;
      dragKey.current = node.id;
      dropCache.current = new Map();
      dropping.current = null;
      setDrag({ key: node.id, position: node.position });
      // (the selection changes on release: selecting now would open the inspector and move the canvas)
      setMulti([]);
    },
    [editable]
  );

  const onNodeDrag = useCallback(
    (event: MouseEvent | TouchEvent, node: Node) => {
      if (!editor || !layout || dragKey.current !== node.id) return;
      const pointer = 'clientX' in event ? event : event.changedTouches[0];
      if (!pointer) return;
      const point = flowApi.screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY });
      const found = dropAt(editor, layout, node.id, point);
      const signature = found
        ? `${found.target.kind}:${'key' in found.target ? found.target.key : 'index' in found.target ? found.target.index : ''}`
        : '';
      if (found && !dropCache.current.has(signature)) dropCache.current.set(signature, found);
      const cached = found ? dropCache.current.get(signature)! : null;
      if (!cached || !cached.result) {
        dropping.current = null;
        setDrop(previous => (previous ? null : previous));
        return;
      }
      const state: DropState = {
        key: node.id,
        target: cached.target,
        ok: cached.result.ok,
        message: cached.result.ok ? cached.done : cached.result.message
      };
      dropping.current = { result: cached.result, state };
      setDrop(previous =>
        previous &&
        previous.message === state.message &&
        JSON.stringify(previous.target) === JSON.stringify(state.target)
          ? previous
          : state
      );
    },
    [editor, layout, flowApi]
  );

  const onNodeDragStop = useCallback(() => {
    const done = dropping.current;
    dragKey.current = null;
    dropping.current = null;
    setDrag(null);
    setDrop(null);
    if (!done || !editor) return;
    if (done.result && done.result.ok) run(done.result, { announce: true });
    else if (done.result && !done.result.ok)
      toast({ tone: 'warning', title: 'Not possible', description: done.result.message });
  }, [editor, run]);

  // Marquee (shift + drag on the pane): the blocks inside the box become the selection.
  const marquee = useRef<{ x: number; y: number } | null>(null);
  const onSelectionStart = useCallback((event: ReactMouseEvent) => {
    marquee.current = { x: event.clientX, y: event.clientY };
  }, []);
  const onSelectionEnd = useCallback(
    (event: ReactMouseEvent) => {
      const start = marquee.current;
      marquee.current = null;
      if (!start || !layout || !graph) return;
      const a = flowApi.screenToFlowPosition(start);
      const b = flowApi.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
      if (box.x2 - box.x < 4 && box.y2 - box.y < 4) return;
      const absolute = (key: string): Rect | undefined => {
        const rect = layout.rects.get(key);
        const parent = layout.parents.get(key);
        const holder = parent ? layout.rects.get(parent) : undefined;
        return rect && holder ? { ...rect, x: rect.x + holder.x, y: rect.y + holder.y } : rect;
      };
      const keys = graph.nodes
        .filter(n => n.kind !== 'start')
        .map(n => n.key)
        .filter(key => {
          const r = absolute(key);
          return r && r.x >= box.x && r.y >= box.y && r.x + r.width <= box.x2 && r.y + r.height <= box.y2;
        });
      if (keys.length === 0) return;
      setMulti(keys);
      useEditorSelection.getState().select(chainId, { kind: 'node', key: keys[0] });
      wrapper.current?.focus({ preventScroll: true });
    },
    [layout, graph, flowApi, chainId]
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
      const key = event.key;
      // The context menu: Shift+F10 or the menu key.
      if (key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) {
        event.preventDefault();
        openMenu(menuTargetOfSelection());
        return;
      }
      // Alt+↑ / Alt+↓: a step earlier / later; a process up / down in the file.
      if (event.altKey && !event.metaKey && !event.ctrlKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
        event.preventDefault();
        if (!editor || !editable || selection.kind !== 'node') return;
        const result = shiftResult(editor, selection.key, key === 'ArrowUp' ? -1 : 1);
        if (result) run(result);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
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
      if (key === 'd' || key === 'D') {
        setDataFlow(!dataFlow);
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
        // Shift+arrows: add the next block to the selection.
        if (event.shiftKey && currentKey && pickable(graph, nextKey) && pickable(graph, currentKey)) {
          const keys = [...new Set([...picked.filter(k => pickable(graph, k)), currentKey, nextKey])];
          setMulti(keys);
          useEditorSelection.getState().select(chainId, { kind: 'node', key: nextKey });
        } else select(nextKey);
        reveal(nextKey);
        requestAnimationFrame(() => focusNode(nextKey));
      }
    },
    [
      select,
      fit,
      editable,
      selection,
      graph,
      removeEdge,
      order,
      reveal,
      focusNode,
      openMenu,
      menuTargetOfSelection,
      editor,
      run,
      dataFlow,
      setDataFlow,
      picked,
      chainId
    ]
  );

  // Tab moves the focus between blocks: the focused block is the selection. (Not a pointer: a press that
  // becomes a drag must not select, and a click selects by itself.)
  const pointerDown = useRef(false);
  const onFocus = useCallback(
    (event: ReactFocusEvent<HTMLDivElement>) => {
      if (pointerDown.current) return;
      const element = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node');
      const key = element?.dataset.id;
      if (!key || key === LANE_KEY) return;
      if (selection.kind === 'node' && selection.key === key) return;
      if (picked.includes(key)) return;
      if (element !== event.target) return; // a button inside a block
      select(key);
    },
    [selection, select, picked]
  );

  if (!editor || !graph) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState compact icon={<Workflow />} title="No graph" description="The chain could not be read." />
      </div>
    );
  }

  const single = picked.length === 1 ? graph.nodes.find(n => n.key === picked[0]) : undefined;
  const singlePlain = single?.kind === 'process' && single.placement.kind === 'processes' && !single.perRow;
  const singleContainer = picked.length === 1 && single?.kind === 'container' ? single : undefined;
  const showToolbar = editable && !drag && (picked.length > 1 || singlePlain || Boolean(singleContainer));

  return (
    <CanvasContext.Provider value={context}>
      <div
        ref={wrapper}
        className="rs-canvas h-full w-full"
        tabIndex={0}
        aria-label={`Graph of ${chainId}. Arrows move the selection (Shift adds to it), Delete removes it, F fits the view, D shows the data flow, Shift+F10 opens the actions.`}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onPointerDownCapture={() => {
          pointerDown.current = true;
          const release = () => {
            pointerDown.current = false;
            window.removeEventListener('pointerup', release, true);
          };
          window.addEventListener('pointerup', release, true);
        }}
        data-editable={editable || undefined}
        data-overlay={overlay ? true : undefined}
        data-dataflow={dataFlow || undefined}
        data-dragging={drag ? true : undefined}
      >
        {layout ? (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            minZoom={0.2}
            maxZoom={1.75}
            nodesDraggable={editable}
            nodesConnectable={editable}
            elementsSelectable
            nodesFocusable
            edgesFocusable
            selectNodesOnDrag={false}
            elevateNodesOnSelect={false}
            nodeDragThreshold={5}
            deleteKeyCode={null}
            selectionKeyCode={editable ? 'Shift' : null}
            multiSelectionKeyCode={null}
            zoomOnDoubleClick={false}
            connectionRadius={28}
            isValidConnection={c => c.source !== c.target && c.target !== START_KEY}
            onConnect={onConnect}
            onNodesChange={onNodesChange}
            onNodeDragStart={onNodeDragStart}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onSelectionStart={onSelectionStart}
            onSelectionEnd={onSelectionEnd}
            onNodeClick={(event, node) => {
              if (node.type === 'lane') return;
              if (event.shiftKey && editable) toggle(node.id);
              else select(node.id);
            }}
            onEdgeClick={(_, edge) => {
              if (edge.type !== 'data') selectEdge(edge.id);
            }}
            onPaneClick={() => {
              select(null);
              wrapper.current?.focus({ preventScroll: true });
            }}
            onNodeContextMenu={(event, node) => {
              event.preventDefault();
              const at = { x: event.clientX, y: event.clientY };
              if (node.type === 'lane') return openMenu({ kind: 'pane' }, at);
              if (picked.length > 1 && picked.includes(node.id)) return openMenu({ kind: 'selection' }, at);
              select(node.id);
              openMenu({ kind: 'node', key: node.id }, at);
            }}
            onEdgeContextMenu={(event, edge) => {
              event.preventDefault();
              const at = { x: event.clientX, y: event.clientY };
              if (edge.type === 'data') {
                select(edge.target);
                return openMenu({ kind: 'node', key: edge.target }, at);
              }
              selectEdge(edge.id);
              openMenu({ kind: 'edge', id: edge.id }, at);
            }}
            onPaneContextMenu={event => {
              event.preventDefault();
              openMenu({ kind: 'pane' }, { x: event.clientX, y: event.clientY });
            }}
            attributionPosition="top-right"
          >
            {overlay && overlayNote !== null && (
              <Panel position="top-left" className="rs-overlay-note">
                <StatusDot status={overlay.run.status === 'running' ? 'running' : 'neutral'} size="xs" label={null} />
                {overlayNote ??
                  `Run of ${new Date(overlay.run.startedAt).toLocaleTimeString()} · editing is paused while a run is shown`}
              </Panel>
            )}
            {showToolbar && (
              <Panel position="top-center" className="rs-selection-bar" role="toolbar" aria-label="Selection">
                <span className="px-1.5 text-[11.5px] text-fg-2">
                  {picked.length > 1 ? (
                    `${picked.length} blocks selected`
                  ) : (
                    <span className="font-mono text-fg">
                      {single && single.kind !== 'start' ? single.id : picked[0]}
                    </span>
                  )}
                </span>
                {singleContainer ? (
                  <>
                    <AddProcessMenu
                      adder={adder}
                      anchor={{ kind: 'container', key: singleContainer.key }}
                      title={`Add a row process to ${singleContainer.id}`}
                    >
                      <Button size="sm" variant="subtle" icon={<Plus />}>
                        Add row process
                      </Button>
                    </AddProcessMenu>
                    <Button
                      size="sm"
                      variant="subtle"
                      icon={<PackageOpen />}
                      title="The rows go back to the chain, after the process that gave them"
                      onClick={() => run(structure.unwrap(editor, singleContainer.key), { announce: true })}
                    >
                      Unwrap
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="subtle"
                    icon={<Repeat />}
                    onClick={() =>
                      setForEach({ mode: 'wrap', keys: picked.filter(k => pickable(graph, k) && !k.includes('/')) })
                    }
                  >
                    Run per row
                  </Button>
                )}
                {singlePlain && (
                  <Button size="sm" variant="subtle" onClick={() => setForEach({ mode: 'make', keys: picked })}>
                    Make per row
                  </Button>
                )}
                <IconButton
                  size="sm"
                  label="More actions (Shift+F10)"
                  icon={<Ellipsis />}
                  onClick={event => {
                    const box = event.currentTarget.getBoundingClientRect();
                    openMenu(menuTargetOfSelection(), { x: box.left, y: box.bottom + 4 });
                  }}
                />
                {picked.length > 1 && (
                  <IconButton size="sm" label="Clear the selection" icon={<X />} onClick={() => select(null)} />
                )}
              </Panel>
            )}
            {drop && (
              <Panel position="top-center" className="rs-drop-hint" data-ok={drop.ok || undefined}>
                <span role="status">{drop.message}</span>
              </Panel>
            )}
            {dataFlow && !overlay && (
              <Panel position="top-left" className="rs-dataflow-legend">
                <span className="rs-legend-line" aria-hidden="true" /> data read (@OUT, @FILE)
                <span className="rs-legend-line is-warning" aria-hidden="true" /> read without waiting
                <span className="rs-item">item</span> @ITEM fields
                <Kbd keys="d" className="ml-1" />
              </Panel>
            )}
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--rs-dots)" />
            <Controls showInteractive={false} position="bottom-left" fitViewOptions={{ ...FIT, duration: 280 }} />
            <MiniMap
              style={{ width: 168, height: 104 }}
              position="bottom-right"
              pannable
              zoomable
              ariaLabel="Minimap of the chain"
              nodeColor={node =>
                node.type === 'lane'
                  ? 'transparent'
                  : node.type === 'container'
                    ? 'color-mix(in srgb, var(--rs-cyan) 10%, transparent)'
                    : 'var(--rs-minimap-node)'
              }
              nodeStrokeColor={node =>
                node.selected
                  ? 'var(--rs-edge-selected)'
                  : node.type === 'container'
                    ? 'color-mix(in srgb, var(--rs-cyan) 50%, transparent)'
                    : 'var(--rs-line-strong)'
              }
              nodeStrokeWidth={2}
              nodeBorderRadius={6}
              maskColor="var(--rs-minimap-mask)"
              bgColor="var(--rs-card)"
            />
          </ReactFlow>
        ) : (
          <div className="h-full p-4">
            <Skeleton className="h-full" />
          </div>
        )}
      </div>
      <DeleteProcessDialog editor={editor} nodeKey={deleting} onClose={() => setDeleting(null)} />
      <ForEachDialog editor={editor} request={forEach} onClose={() => setForEach(null)} />
      <CanvasMenu menu={menu} entries={entries} adder={adder} onClose={closeMenu} />
    </CanvasContext.Provider>
  );
}
