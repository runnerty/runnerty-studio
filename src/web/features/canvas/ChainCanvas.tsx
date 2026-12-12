/**
 * The chain canvas: the graph of a chain as blocks and links (React Flow), laid out by ELK, edited only through
 * the operations of the model (`useChainEditor().apply`). Nothing about positions is ever stored.
 */
import '@xyflow/react/dist/base.css';
import '../../styles/canvas.css';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
  copyTexts,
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
import { getT, modelField, useT } from '../../i18n/index.ts';
import { Button, EmptyState, IconButton, Kbd, Skeleton, StatusDot, toast } from '../../ui/index.ts';
import { announce } from '../../ui/announce.tsx';
import { inTextField, matches } from '../../app/keymap.ts';
import { dependencyName, describeNode, edgeName, moveFrom, nodeTitle } from './a11y.ts';
import type { Move } from './a11y.ts';
import { nodeDetails } from './badges.tsx';
import { executorName } from './executors.ts';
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
import { CASCADE_TRAVEL_MS, cascadeDelay, cascadeIndex, computeCascade } from './cascade.ts';
import type { Cascade } from './cascade.ts';
import { buildDataEdges, buildEdges, buildNodes } from './flow.ts';
import { LANE_KEY, layoutGraph, layoutSignature } from './layout.ts';
import type { Layout, Rect } from './layout.ts';
import { MotionContext } from './motion.tsx';
import { nodeTypes } from './nodes.tsx';
import { runTime } from './run.ts';
import { CanvasContext, useCanvasCommands, useDataFlow } from './state.ts';
import type { CanvasContextValue, DropState, EdgeCascade, MenuTarget } from './state.ts';

const FIT = { padding: 0.1, maxZoom: 1, minZoom: 0.15 } as const;
/** Below this zoom the blocks cannot be read: the first view starts at the left at this zoom instead. */
const READABLE_ZOOM = 0.72;
const ANIMATION_MS = 260;

/** Moves of the view take this long, or no time when the user asks for less motion. */
function viewDuration(ms: number): number {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
}

const t = getT('canvas');

/** The labels of React Flow's own controls, in the words of the Studio. */
function ariaLabels() {
  return {
    'controls.ariaLabel': t('canvas.zoom'),
    'controls.zoomIn.ariaLabel': t('canvas.zoomIn'),
    'controls.zoomOut.ariaLabel': t('canvas.zoomOut'),
    'controls.fitView.ariaLabel': t('canvas.fit'),
    'minimap.ariaLabel': t('canvas.minimapHint')
  };
}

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
  if (!from || !to || from.kind === 'start') return t('link.notProcess');
  if (to.kind === 'start') return t('link.toStart');
  if (source === target) return t('link.self');
  if (to.kind === 'container' || (to.kind === 'process' && to.perRow)) return t('link.toForEach');
  if (to.kind === 'process' && to.placement.kind === 'sequence') return t('link.toStep');
  const scope = (key: string) => {
    const node = graph.nodes.find(n => n.key === key);
    return node?.kind === 'process' && node.parent ? node.parent : null;
  };
  if (scope(source) !== scope(target)) return t('link.acrossForEach');
  if (graph.edges.some(e => e.kind === 'dependency' && e.source === source && e.target === target && !e.ignored))
    return t('link.already');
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
    if (key === source) return t('link.cycle');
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
        done: t('drop.step', { id, index: index + 1 })
      };
    }
    return {
      target: { kind: 'lane', index },
      result: structure.toSequence(editor, key, index),
      done: t('drop.toSequence', { id, index: index + 1 })
    };
  }
  const container = graph.nodes.find(n => n.kind === 'container' && inside(layout.rects.get(n.key), point));
  if (container && container.kind === 'container') {
    if (node.parent === container.key) return null;
    return {
      target: { kind: 'container', key: container.key },
      result: structure.moveInto(editor, key, container.key),
      done: t('drop.into', { id, container: container.id })
    };
  }
  if (node.parent) {
    const from = graph.nodes.find(n => n.key === node.parent);
    const name = from?.kind === 'container' ? from.id : node.parent;
    return {
      target: { kind: 'out-of-rows', container: node.parent },
      result: structure.moveOut(editor, key),
      done: t('drop.outOfRows', { id, container: name })
    };
  }
  if (node.placement.kind === 'sequence') {
    return {
      target: { kind: 'out-of-sequence' },
      result: structure.outOfSequence(editor, key),
      done: t('drop.outOfSequence', { id })
    };
  }
  return null;
}

// ───────────────────────────── The canvas ─────────────────────────────

/** Blocks that can be part of a multiple selection. */
const pickable = (graph: ChainGraph | null, key: string): boolean =>
  Boolean(graph?.nodes.some(n => n.key === key && n.kind !== 'start'));

function CanvasInner({ chainId, readOnly, overlay, overlayNote }: ChainCanvasProps) {
  const tr = useT('canvas');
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
  /** The block that had the focus last: the canvas's tab stop when nothing is selected. */
  const [lastFocused, setLastFocused] = useState<string | null>(null);
  /** For ←: the block each block was reached from with →. */
  const cameFrom = useRef(new Map<string, string>());
  const descBase = useId();
  /** A link just made from the keyboard, to select once it is in the graph. */
  const pendingLink = useRef<{ source: string; target: string } | null>(null);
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

  // ── The cascade of the selected block (one block): what it sets in motion and what it waits for ──
  const cascades = useMemo(() => (graph ? cascadeIndex(graph) : null), [graph]);
  const origin = picked.length === 1 ? picked[0] : null;
  const cascade = useMemo<Cascade | null>(
    () => (graph && cascades && origin ? computeCascade(graph, origin, cascades) : null),
    [graph, cascades, origin]
  );
  // A new number for every new origin: its light plays again (and only then, not on every render).
  const [cascadeRun, setCascadeRun] = useState<{ origin: string | null; n: number }>({ origin: null, n: 0 });
  if (origin !== cascadeRun.origin) setCascadeRun({ origin, n: cascadeRun.n + 1 });
  /** What mounts after the chain was first drawn is new (motion.tsx): blocks and links that come in. */
  const [motionReady, setMotionReady] = useState(false);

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

  /** Focus of a block or a link (the keys go to the canvas from there). */
  const focusElement = useCallback((target: { node?: string; edge?: string }) => {
    const selector = target.edge
      ? `.react-flow__edge[data-id="${CSS.escape(target.edge)}"]`
      : target.node
        ? `.react-flow__node[data-id="${CSS.escape(target.node)}"]`
        : null;
    const element = selector ? wrapper.current?.querySelector<HTMLElement | SVGElement>(selector) : null;
    if (element) {
      // The new tab stop first (the roving tabindex follows the selection on the next render).
      element.setAttribute('tabindex', '0');
      element.focus({ preventScroll: true });
      return true;
    }
    return false;
  }, []);

  /** Focus of a block or a link that may not be drawn yet (a new link waits for the layout): tries for a second. */
  const focusSoon = useCallback(
    (target: { node?: string; edge?: string }) => {
      let tries = 0;
      const attempt = () => {
        if (focusElement(target)) return;
        if (tries++ < 12) window.setTimeout(attempt, 100);
        else wrapper.current?.focus({ preventScroll: true });
      };
      requestAnimationFrame(attempt);
    },
    [focusElement]
  );

  const selectEdge = useCallback(
    (id: string) => {
      setMulti([]);
      useEditorSelection.getState().select(chainId, { kind: 'edge', id });
      // Keys (Delete, Escape, arrows) go to the canvas: the link has the focus.
      focusSoon({ edge: id });
    },
    [chainId, focusSoon]
  );

  const applyEdgeStatus = useCallback(
    (edge: GraphEdge, status: DependencyStatus) => {
      if (!editor || !editable) return;
      const result = editor.apply(
        setEdgeStatus(editor.doc, { source: edge.source, target: edge.target, path: edge.path }, status)
      );
      if (result.ok) announce(dependencyName(edge.target, edge.source, status));
    },
    [editor, editable]
  );

  const removeEdge = useCallback(
    (edge: GraphEdge) => {
      if (!editor || !editable) return;
      const lock = edgeLock(edge);
      if (lock) {
        toast({ tone: 'warning', title: t('canvas.notPossible'), description: lock });
        return;
      }
      const result = editor.apply(
        disconnect(editor.doc, { source: edge.source, target: edge.target, path: edge.path })
      );
      if (result.ok) {
        announce(t('canvas.linkRemoved', { link: edgeName(edge) }));
        useEditorSelection.getState().select(chainId, { kind: 'node', key: edge.target });
        requestAnimationFrame(() => focusElement({ node: edge.target }));
      }
    },
    [editor, editable, chainId, focusElement]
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
      void flowApi.setCenter(x + width / 2, y + height / 2, { zoom: viewport.zoom, duration: viewDuration(280) });
    },
    [flowApi]
  );
  revealRef.current = reveal;
  const fit = useCallback(() => void flowApi.fitView({ ...FIT, duration: viewDuration(280) }), [flowApi]);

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
  useEffect(() => {
    if (!layout || motionReady) return;
    const timer = window.setTimeout(() => setMotionReady(true), ANIMATION_MS + 400);
    return () => window.clearTimeout(timer);
  }, [layout, motionReady]);
  const motion = useMemo(() => ({ ready: motionReady }), [motionReady]);
  const remove = useCallback(
    (key: string) => {
      if (editable && key !== START_KEY && graph?.nodes.some(n => n.key === key)) setDeleting(key);
    },
    [editable, graph]
  );
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const focusCanvas = useCallback(
    (target?: { node?: string; edge?: string }) => {
      const current = selectionRef.current;
      const goal =
        target ??
        (current.kind === 'node' ? { node: current.key } : current.kind === 'edge' ? { edge: current.id } : {});
      if (!focusElement(goal) && !focusElement({ node: START_KEY })) wrapper.current?.focus({ preventScroll: true });
    },
    [focusElement]
  );
  useEffect(
    () => useCanvasCommands.getState().register(chainId, { fit, reveal, remove, focus: focusCanvas }),
    [chainId, fit, reveal, remove, focusCanvas]
  );

  // ── Structural operations, quick fixes, the data-flow layer ──
  const run = useCallback(
    (result: OperationResult | null, options: { announce?: boolean } = {}) => {
      if (!editor || !editable || !result) return;
      const applied = runOperation(editor, result, options);
      if (applied.ok) {
        setMulti([]);
        wrapper.current?.focus({ preventScroll: true });
        // Back on the block once the new layout is drawn (the keyboard keeps its place).
        window.setTimeout(() => {
          if (document.activeElement === wrapper.current) focusCanvas();
        }, ANIMATION_MS + 200);
      }
    },
    [editor, editable, focusCanvas]
  );

  const applyFix = useCallback(
    (diagnostic: Diagnostic, fix: QuickFix) => {
      if (!editor || !editable) return;
      let result: ProjectOperationResult;
      try {
        result = applyModelFix(editor.project, diagnostic, fix.id);
      } catch (error) {
        toast({ tone: 'warning', title: t('canvas.notPossible'), description: (error as Error).message });
        return;
      }
      if (!result.ok) {
        toast({ tone: 'warning', title: t('canvas.notPossible'), description: modelField(result, 'message') });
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
          copyTexts(result, { ok: true as const, edits: changes[0].edits, summary: result.summary }),
          { label: modelField(fix, 'title') }
        );
        if (applied.ok)
          toast({ tone: 'success', title: t('canvas.fixed'), description: modelField(result, 'summary') });
      } else {
        void confirmProjectChange(result, { title: modelField(fix, 'title'), confirmLabel: t('canvas.applyFix') });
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
              if (!editable) return;
              const result = editor.apply(connect(editor.doc, { source, target }));
              if (result.ok) {
                announce(t('canvas.linked', { link: dependencyName(target, source, 'end') }));
                // The link exists in the next graph: it is selected (and focused) then.
                pendingLink.current = { source, target };
              } else
                toast({ tone: 'warning', title: t('canvas.notPossible'), description: modelField(result, 'message') });
            },
            selectEdge,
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
      setDataFlow,
      selectEdge
    ]
  );
  const entries = useMemo(() => (menu && host ? menuEntries(host, menu.target) : []), [menu, host]);

  const closeMenu = useCallback(
    (restore: boolean) => {
      const target = menu?.target;
      setMenu(null);
      if (!restore) return;
      requestAnimationFrame(() => {
        // (an action may have moved the focus on purpose: to the inspector, a dialog, a new link)
        const active = document.activeElement;
        if (active && active !== document.body && !wrapper.current?.contains(active)) return;
        if (active && active !== document.body && active !== wrapper.current) return;
        const current = selectionRef.current;
        if (current.kind === 'edge') focusCanvas({ edge: current.id });
        else if (current.kind === 'node') focusCanvas({ node: current.key });
        else if (target?.kind === 'node' || target?.kind === 'add' || target?.kind === 'link')
          focusCanvas({ node: target.key });
        else if (target?.kind === 'edge') focusCanvas({ edge: target.id });
        else focusCanvas();
      });
    },
    [menu, focusCanvas]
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
    // (`tr`: the accessible names of the blocks follow the language)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph, layout, rects, selection, issues, inspected, overlay, next, tz, pickedSet, editable, drag, drop, flow, tr]
  );
  // ── The keyboard: one tab stop (the selected block, else the last one focused, else Start), arrows inside ──
  const activeEdge = selection.kind === 'edge' ? selection.id : null;
  const activeNode =
    selection.kind === 'node'
      ? selection.key
      : activeEdge
        ? null
        : lastFocused && graph?.nodes.some(n => n.key === lastFocused)
          ? lastFocused
          : START_KEY;
  // What the cascade of each block is, in words (the animation of the cascade never says it alone).
  const cascadeWords = useMemo(() => {
    const out = new Map<string, string>();
    if (!graph || !cascades) return out;
    for (const node of graph.nodes) out.set(node.key, cascadeText(computeCascade(graph, node.key, cascades)));
    return out;
    // (`tr` is new when the language changes: the texts are made again in the new one)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, cascades, tr]);
  const descriptions = useMemo(() => {
    const out = new Map<string, { id: string; text: string }>();
    if (!graph) return out;
    graph.nodes.forEach((node, i) => {
      const execName = node.kind === 'process' ? executorName(node.executor?.type, node.executor?.id) : undefined;
      const words = cascadeWords.get(node.key);
      out.set(node.key, {
        id: `${descBase}-d${i}`,
        text:
          describeNode(node, {
            graph,
            issues: issues.get(node.key),
            run: overlay?.nodes[node.key],
            executorLabel: execName,
            details: nodeDetails(node, inspected.get(node.key))
          }) + (words ? ` ${words}.` : '')
      });
    });
    return out;
    // (`tr` is new when the language changes: the texts are made again in the new one)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, issues, overlay, inspected, descBase, cascadeWords, tr]);
  const keyboardHelp = `${descBase}-help`;
  useEffect(() => {
    const wanted = pendingLink.current;
    if (!wanted || !graph) return;
    const edge = graph.edges.find(e => e.source === wanted.source && e.target === wanted.target);
    if (!edge) return;
    pendingLink.current = null;
    selectEdge(edge.key);
  }, [graph, selectEdge]);
  const reachableNodes = useMemo<Node[]>(
    () =>
      nodes.map(n => {
        if (n.type === 'lane') return n;
        const active = n.id === activeNode;
        const lit = cascadeOfNode(cascade, n.id, cascadeRun.n);
        return {
          ...n,
          data: { ...n.data, active },
          ...(lit.style ? { style: { ...n.style, ...lit.style } } : {}),
          domAttributes: {
            tabIndex: active ? 0 : -1,
            'aria-describedby': descriptions.get(n.id)?.id,
            ...(pickedSet.has(n.id) ? { 'aria-current': 'true' as const } : {}),
            ...lit.attributes
          }
        };
      }),
    [nodes, activeNode, descriptions, pickedSet, cascade, cascadeRun.n]
  );

  const edges = useMemo<Edge[]>(() => {
    if (!graph || !layout) return [];
    const present = new Set(nodes.map(n => n.id));
    const chainEdges = buildEdges(
      { graph, rects, parents: layout.parents, selection, issues, inspected, overlay: overlay ?? null, next, tz },
      present
    );
    const reachable = chainEdges.map(e => {
      const lit = cascadeOfEdge(cascade, e.id, cascadeRun.n);
      return {
        ...e,
        ...(lit.data ? { data: { ...e.data, cascade: lit.data }, style: { ...e.style, ...lit.style } } : {}),
        domAttributes: { tabIndex: e.id === activeEdge ? 0 : -1, 'aria-describedby': keyboardHelp, ...lit.attributes }
      };
    });
    return flow ? [...reachable, ...buildDataEdges(graph, flow, present, rects, layout.parents)] : reachable;
    // (`tr`: the accessible names of the links follow the language)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    graph,
    layout,
    rects,
    nodes,
    selection,
    issues,
    inspected,
    overlay,
    next,
    tz,
    flow,
    activeEdge,
    keyboardHelp,
    cascade,
    cascadeRun.n,
    tr
  ]);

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
        message: cached.result.ok ? cached.done : modelField(cached.result, 'message')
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
      toast({ tone: 'warning', title: t('canvas.notPossible'), description: modelField(done.result, 'message') });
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

  /** Selects a block, brings it into view and gives it the focus. */
  const goTo = useCallback(
    (key: string) => {
      select(key);
      reveal(key);
      requestAnimationFrame(() => focusNode(key));
    },
    [select, reveal, focusNode]
  );

  /** The inspector of the selection (Enter): its selected tab, or its first control. */
  const toInspector = useCallback(() => {
    requestAnimationFrame(() => {
      const aside = document.querySelector<HTMLElement>('aside[data-inspector]');
      const target =
        aside?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ??
        aside?.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex="0"]');
      target?.focus();
    });
  }, []);

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || inTextField(target)) return;
      if (target.closest('[role="menu"], [role="toolbar"], [role="dialog"], .react-flow__controls')) return;
      const native = event.nativeEvent;
      const onEdge = target.closest<SVGElement>('.react-flow__edge');
      const blockElement = target.closest<HTMLElement>('.react-flow__node');
      const onNode = target === blockElement;
      const onCanvas = Boolean(blockElement) || Boolean(onEdge) || target === wrapper.current;
      // The context menu: Shift+F10 or the menu key (also from a button of the block).
      if (matches('canvas.menu', native)) {
        event.preventDefault();
        openMenu(menuTargetOfSelection());
        return;
      }
      // The other keys belong to the blocks and links; a button inside a block keeps Enter and Space.
      if (!onCanvas) return;
      if (blockElement && !onNode && (native.key === 'Enter' || native.key === ' ')) return;
      const edgeId = onEdge?.getAttribute('data-id') ?? (selection.kind === 'edge' ? selection.id : null);
      const edge = edgeId ? graph?.edges.find(e => e.key === edgeId) : undefined;
      const blockKey = blockElement?.dataset.id;
      const nodeKey =
        blockKey && blockKey !== LANE_KEY
          ? blockKey
          : selection.kind === 'node'
            ? selection.key
            : onEdge
              ? null
              : activeNode;
      if (matches('canvas.move-up', native) || matches('canvas.move-down', native)) {
        event.preventDefault();
        if (!editor || !editable || !nodeKey) return;
        const result = shiftResult(editor, nodeKey, matches('canvas.move-up', native) ? -1 : 1);
        if (result) run(result, { announce: true });
        return;
      }
      if (matches('canvas.escape', native)) {
        event.preventDefault();
        select(null);
        if (nodeKey) setLastFocused(nodeKey);
        return;
      }
      if (matches('canvas.fit', native)) {
        event.preventDefault();
        fit();
        return;
      }
      if (matches('canvas.dataflow', native)) {
        event.preventDefault();
        setDataFlow(!dataFlow);
        announce(dataFlow ? t('canvas.dataFlowHidden') : t('canvas.dataFlowShown'));
        return;
      }
      if (matches('canvas.delete', native)) {
        event.preventDefault();
        if (!editable) return;
        if (edge) removeEdge(edge);
        else if (nodeKey && nodeKey !== START_KEY) setDeleting(nodeKey);
        return;
      }
      if (matches('canvas.inspect', native)) {
        event.preventDefault();
        if (edge) useEditorSelection.getState().select(chainId, { kind: 'edge', id: edge.key });
        else if (nodeKey) select(nodeKey);
        toInspector();
        return;
      }
      if (matches('canvas.add', native)) {
        event.preventDefault();
        if (editable && nodeKey) openMenu({ kind: 'add', key: nodeKey });
        return;
      }
      if (matches('canvas.link', native)) {
        event.preventDefault();
        if (editable && nodeKey && nodeKey !== START_KEY) openMenu({ kind: 'link', key: nodeKey });
        return;
      }
      if (matches('canvas.extend', native)) {
        event.preventDefault();
        if (!graph || !nodeKey) return;
        const forward = native.key === 'ArrowRight' || native.key === 'ArrowDown';
        const nextKey = order[Math.max(0, Math.min(order.length - 1, order.indexOf(nodeKey) + (forward ? 1 : -1)))];
        if (pickable(graph, nextKey) && pickable(graph, nodeKey)) {
          const keys = [...new Set([...picked.filter(k => pickable(graph, k)), nodeKey, nextKey])];
          setMulti(keys);
          useEditorSelection.getState().select(chainId, { kind: 'node', key: nextKey });
          announce(t('selection.count', { count: keys.length }));
        } else select(nextKey);
        reveal(nextKey);
        requestAnimationFrame(() => focusNode(nextKey));
        return;
      }
      const moves: [Parameters<typeof matches>[0], Move][] = [
        ['canvas.next', 'right'],
        ['canvas.previous', 'left'],
        ['canvas.sibling-down', 'down'],
        ['canvas.sibling-up', 'up'],
        ['canvas.start', 'home'],
        ['canvas.last', 'end']
      ];
      const move = moves.find(([id]) => matches(id, native))?.[1];
      if (!move || !graph) return;
      event.preventDefault();
      if (edge && (move === 'right' || move === 'left')) {
        goTo(move === 'right' ? edge.target : edge.source);
        return;
      }
      const from = edge ? edge.target : nodeKey;
      const to = moveFrom(graph, from, move, from ? cameFrom.current.get(from) : null);
      if (!to) {
        announce(
          move === 'right'
            ? t('canvas.nothingWaits')
            : move === 'left'
              ? t('canvas.waitsForNothing')
              : move === 'down'
                ? t('canvas.lastBlock')
                : t('canvas.firstBlock')
        );
        return;
      }
      if (move === 'right' && from) cameFrom.current.set(to, from);
      goTo(to);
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
      chainId,
      activeNode,
      goTo,
      toInspector
    ]
  );

  // Tab moves the focus between blocks: the focused block is the selection. (Not a pointer: a press that
  // becomes a drag must not select, and a click selects by itself.)
  const pointerDown = useRef(false);
  const onFocus = useCallback(
    (event: ReactFocusEvent<HTMLDivElement>) => {
      const target = event.target as Element;
      const edgeElement = target.closest?.('.react-flow__edge');
      if (edgeElement && edgeElement === target) {
        const id = edgeElement.getAttribute('data-id');
        if (pointerDown.current || !id || (selection.kind === 'edge' && selection.id === id)) return;
        setMulti([]);
        useEditorSelection.getState().select(chainId, { kind: 'edge', id });
        return;
      }
      const element = target.closest<HTMLElement>('.react-flow__node');
      const key = element?.dataset.id;
      if (!key || key === LANE_KEY) return;
      if (element !== target) return; // a button inside a block
      setLastFocused(key);
      if (pointerDown.current) return;
      if (selection.kind === 'node' && selection.key === key) return;
      if (picked.includes(key)) return;
      select(key);
    },
    [selection, select, picked, chainId]
  );

  /** After a dialog of the canvas: when its block is gone (deleted, wrapped), the focus comes back to the graph. */
  const refocusAfterDialog = () =>
    window.setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) focusCanvas();
    }, ANIMATION_MS + 300);

  if (!editor || !graph) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState compact icon={<Workflow />} title={tr('canvas.noGraph')} description={tr('canvas.unreadable')} />
      </div>
    );
  }

  const single = picked.length === 1 ? graph.nodes.find(n => n.key === picked[0]) : undefined;
  const singlePlain = single?.kind === 'process' && single.placement.kind === 'processes' && !single.perRow;
  const singleContainer = picked.length === 1 && single?.kind === 'container' ? single : undefined;
  // Every selected block has a visible way to its menu (the keyboard also has Shift+F10 and the menu key).
  const showToolbar = !drag && picked.length > 0;

  return (
    <CanvasContext.Provider value={context}>
      <div
        ref={wrapper}
        className="rs-canvas h-full w-full"
        // The blocks hold the tab stop (one at a time); the canvas itself only takes the focus from the code.
        tabIndex={layout ? -1 : 0}
        role="application"
        aria-roledescription={tr('canvas.roleDescription')}
        aria-label={tr('canvas.label', { chain: chainId })}
        aria-describedby={keyboardHelp}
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
        data-cascade={cascade && cascade.nodes.size > 0 ? true : undefined}
      >
        {layout ? (
          <MotionContext.Provider value={motion}>
            <ReactFlow
              nodes={reachableNodes}
              edges={edges}
              disableKeyboardA11y
              ariaLabelConfig={ariaLabels()}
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
                  {overlayNote ?? tr('canvas.overlayNote', { time: runTime(overlay.run.startedAt) })}
                </Panel>
              )}
              {showToolbar && (
                <Panel
                  position="top-center"
                  className="rs-selection-bar"
                  role="toolbar"
                  aria-label={tr('selection.label')}
                >
                  <span className="px-1.5 text-[11.5px] text-fg-2">
                    {picked.length > 1 ? (
                      tr('selection.count', { count: picked.length })
                    ) : (
                      <span className="font-mono text-fg">{single ? nodeTitle(single) : picked[0]}</span>
                    )}
                  </span>
                  {editable && (
                    <>
                      {singleContainer ? (
                        <>
                          <AddProcessMenu
                            adder={adder}
                            anchor={{ kind: 'container', key: singleContainer.key }}
                            title={tr('container.addRow', { id: singleContainer.id })}
                          >
                            <Button size="sm" variant="subtle" icon={<Plus />}>
                              {tr('selection.addRow')}
                            </Button>
                          </AddProcessMenu>
                          <Button
                            size="sm"
                            variant="subtle"
                            icon={<PackageOpen />}
                            title={tr('selection.unwrapHint')}
                            onClick={() => run(structure.unwrap(editor, singleContainer.key), { announce: true })}
                          >
                            {tr('selection.unwrap')}
                          </Button>
                        </>
                      ) : picked.length > 1 || singlePlain ? (
                        <Button
                          size="sm"
                          variant="subtle"
                          icon={<Repeat />}
                          onClick={() =>
                            setForEach({
                              mode: 'wrap',
                              keys: picked.filter(k => pickable(graph, k) && !k.includes('/'))
                            })
                          }
                        >
                          {tr('selection.runPerRow')}
                        </Button>
                      ) : null}
                      {singlePlain && (
                        <Button size="sm" variant="subtle" onClick={() => setForEach({ mode: 'make', keys: picked })}>
                          {tr('selection.makePerRow')}
                        </Button>
                      )}
                    </>
                  )}
                  <IconButton
                    size="sm"
                    label={single ? tr('selection.actionsOf', { name: nodeTitle(single) }) : tr('selection.actions')}
                    icon={<Ellipsis />}
                    onClick={event => {
                      const box = event.currentTarget.getBoundingClientRect();
                      openMenu(menuTargetOfSelection(), { x: box.left, y: box.bottom + 4 });
                    }}
                  />
                  {picked.length > 1 && (
                    <IconButton size="sm" label={tr('selection.clear')} icon={<X />} onClick={() => select(null)} />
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
                  <span className="rs-legend-line" aria-hidden="true" /> {tr('legend.read')}
                  <span className="rs-legend-line is-warning" aria-hidden="true" /> {tr('legend.notWaiting')}
                  <span className="rs-item">item</span> {tr('legend.item')}
                  <Kbd keys="d" className="ml-1" />
                </Panel>
              )}
              <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--rs-dots)" />
              <Controls
                showInteractive={false}
                position="bottom-left"
                fitViewOptions={{ ...FIT, duration: viewDuration(280) }}
              />
              <MiniMap
                style={{ width: 168, height: 104 }}
                position="bottom-right"
                pannable
                zoomable
                ariaLabel={tr('canvas.minimap')}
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
          </MotionContext.Provider>
        ) : (
          <div className="h-full p-4">
            <Skeleton className="h-full" />
          </div>
        )}
        <div hidden>
          <span id={keyboardHelp}>{editable ? tr('canvas.keyboardHelp') : tr('canvas.keyboardHelpReadOnly')}</span>
          {[...descriptions.values()].map(d => (
            <span key={d.id} id={d.id}>
              {d.text}
            </span>
          ))}
        </div>
      </div>
      <DeleteProcessDialog
        editor={editor}
        nodeKey={deleting}
        onClose={() => {
          setDeleting(null);
          refocusAfterDialog();
        }}
      />
      <ForEachDialog
        editor={editor}
        request={forEach}
        onClose={() => {
          setForEach(null);
          refocusAfterDialog();
        }}
      />
      <CanvasMenu menu={menu} entries={entries} adder={adder} onClose={closeMenu} />
    </CanvasContext.Provider>
  );
}

// ───────────────────────────── The cascade on the blocks and links ─────────────────────────────

/** `Sets 7 processes in motion, 3 only if it fails. 2 processes run before it`, or '' for a block alone. */
function cascadeText(cascade: Cascade): string {
  const parts: string[] = [];
  if (cascade.counts.down) {
    const down = t('cascade.down', { count: cascade.counts.down });
    parts.push(
      cascade.counts.onlyOnFail ? `${down}, ${t('cascade.onlyOnFail', { count: cascade.counts.onlyOnFail })}` : down
    );
  }
  if (cascade.counts.up) parts.push(t('cascade.up', { count: cascade.counts.up }));
  return parts.join('. ');
}

/** `data-*` attributes (not in React Flow's types: spread, they are passed as they are). */
type DataAttributes = Record<`data-${string}`, string>;

/**
 * How a block takes part in the cascade: `origin` (the selected block), `down`, `up` or `none` (the rest, while a
 * cascade is shown), the run it belongs to (`a` / `b`: its CSS animation plays again on a new selection), its
 * outcome (`fail`: it runs only if the origin fails), and when its ring lights (ms).
 */
function cascadeOfNode(
  cascade: Cascade | null,
  key: string,
  run: number
): { attributes: DataAttributes; style?: Record<string, string> } {
  if (!cascade) return { attributes: {} };
  const node = cascade.nodes.get(key);
  const role = key === cascade.origin ? 'origin' : (node?.direction ?? 'none');
  const attributes: DataAttributes = { 'data-cascade': role, 'data-cascade-run': run % 2 ? 'a' : 'b' };
  if (node?.outcome === 'fail') attributes['data-cascade-outcome'] = 'fail';
  if (!node) return { attributes };
  // Downstream, it lights when the light of the link before it arrives; upstream, all at once.
  const delay =
    node.direction === 'down'
      ? cascadeDelay(node.depth - 1, cascade.depth.down) + Math.round(CASCADE_TRAVEL_MS * 0.7)
      : 0;
  return { attributes, style: { '--rs-cascade-delay': `${delay}ms` } };
}

/** How a link takes part in the cascade: its data for the edge (its light), its attributes and its delay. */
function cascadeOfEdge(
  cascade: Cascade | null,
  id: string,
  run: number
): { attributes: DataAttributes; data?: EdgeCascade; style?: Record<string, string> } {
  if (!cascade) return { attributes: {} };
  const edge = cascade.edges.get(id);
  if (!edge) return { attributes: { 'data-cascade': 'none' } };
  const delay = edge.direction === 'down' ? cascadeDelay(edge.depth, cascade.depth.down) : 0;
  return {
    attributes: { 'data-cascade': edge.direction, 'data-cascade-tone': edge.tone },
    data: { direction: edge.direction, tone: edge.tone, delay, run },
    // (the link takes its colour when its light has nearly arrived)
    style: {
      '--rs-cascade-lit': `${edge.direction === 'down' ? delay + Math.round(CASCADE_TRAVEL_MS * 0.8) : 0}ms`
    }
  };
}
