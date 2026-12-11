/**
 * The map of chains: the whole project as a graph (React Flow, laid out by ELK, nothing stored). One node per
 * chain of the plan, an edge per `depends_chains`, queues or namespaces as groups. Click a chain for its summary
 * and actions; double-click opens it.
 */
import '@xyflow/react/dist/base.css';
import './map.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow
} from '@xyflow/react';
import type { Edge } from '@xyflow/react';
import { ChevronDown, ChevronUp, Maximize, MousePointerClick, Network, Plus } from 'lucide-react';
import { Button, EmptyState, SegmentedControl, Skeleton } from '../../ui/index.ts';
import { PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useDocuments } from '../../store/documents.ts';
import { openCreateChain } from '../chain-actions/index.ts';
import { MapSidePanel } from './MapSidePanel.tsx';
import { MAP_SIZES, chainHeight, layoutMap, mapSignature } from './layout.ts';
import type { MapLayout } from './layout.ts';
import { groupColors, groupOf, unknownKey, useMapData } from './model.ts';
import type { MapData, MapGrouping } from './model.ts';
import { EDGE_COLORS, edgeLook } from './look.ts';
import { mapNodeTypes } from './nodes.tsx';
import type { MapFlowNode } from './nodes.tsx';

/** Room for the legend at the bottom. */
const FIT = { padding: { top: '6%', left: '6%', right: '6%', bottom: '110px' }, maxZoom: 1, minZoom: 0.2 } as const;
const GROUPING_KEY = 'studio.map.grouping';
/** About a double-click: the panel of a selected chain waits this long. */
const PANEL_DELAY_MS = 240;

function storedGrouping(): MapGrouping | null {
  try {
    const value = window.localStorage.getItem(GROUPING_KEY);
    return value === 'none' || value === 'queue' || value === 'namespace' ? value : null;
  } catch {
    return null;
  }
}

export function MapPage({ chain }: { chain?: string }) {
  return (
    <ReactFlowProvider>
      <MapInner selected={chain} />
    </ReactFlowProvider>
  );
}

function MapInner({ selected }: { selected?: string }) {
  const status = useDocuments(s => s.status);
  const data = useMapData();
  const [chosen, setChosen] = useState<MapGrouping | null>(storedGrouping);
  const [legend, setLegend] = useState(true);
  const grouping: MapGrouping =
    chosen ??
    (data.queues.length && data.chains.some(c => c.queue) ? 'queue' : data.namespaces.length ? 'namespace' : 'none');
  const setGrouping = (value: MapGrouping) => {
    setChosen(value);
    try {
      window.localStorage.setItem(GROUPING_KEY, value);
    } catch {
      // Not kept: fine.
    }
  };

  const signature = mapSignature(data, grouping);
  const [layout, setLayout] = useState<MapLayout | null>(null);
  useEffect(() => {
    let alive = true;
    void layoutMap(data, grouping).then(result => {
      if (alive) setLayout(result);
    });
    return () => {
      alive = false;
    };
    // The layout depends on the signature only (texts and badges do not move anything).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const select = useCallback((id: string | undefined) => navigate(paths.map(id), { replace: true }), []);
  const open = useCallback((id: string) => navigate(paths.chain(id)), []);

  const groupNames = useMemo(
    () => [...new Set(data.chains.map(c => groupOf(c, grouping)).filter(Boolean))],
    [data, grouping]
  );
  const colors = useMemo(() => groupColors(groupNames), [groupNames]);

  const related = useMemo(() => {
    if (!selected) return null;
    const set = new Set<string>([selected]);
    for (const edge of data.edges) {
      const from = data.chains.some(c => c.id === edge.from) ? edge.from : unknownKey(edge.from);
      if (from === selected || edge.to === selected) {
        set.add(from);
        set.add(edge.to);
      }
    }
    return set;
  }, [selected, data]);

  const nodes = useMemo<MapFlowNode[]>(() => {
    if (!layout || layout.signature !== signature) return [];
    const out: MapFlowNode[] = [];
    for (const group of layout.groups) {
      const rect = layout.rects.get(group.key);
      if (!rect) continue;
      out.push({
        id: group.key,
        type: 'mapGroup',
        position: { x: rect.x, y: rect.y },
        style: { width: rect.width, height: rect.height },
        width: rect.width,
        height: rect.height,
        selectable: false,
        focusable: false,
        draggable: false,
        zIndex: -1,
        data: {
          name: group.name,
          grouping: grouping === 'namespace' ? 'namespace' : 'queue',
          color: colors.get(group.name) ?? 'var(--rs-white-series)',
          count: data.chains.filter(c => groupOf(c, grouping) === group.name).length,
          concurrency: grouping === 'queue' ? data.queues.find(q => q.name === group.name)?.concurrency : undefined
        }
      });
    }
    for (const chain of data.chains) {
      const rect = layout.rects.get(chain.id);
      if (!rect) continue;
      const parent = layout.parents.get(chain.id);
      const group = groupOf(chain, grouping);
      out.push({
        id: chain.id,
        type: 'chain',
        position: { x: rect.x, y: rect.y },
        width: MAP_SIZES.chain.width,
        height: chainHeight(chain),
        ...(parent ? { parentId: parent } : {}),
        selected: chain.id === selected,
        draggable: false,
        className: related && !related.has(chain.id) ? 'rs-dim' : undefined,
        data: { chain, ...(group ? { color: colors.get(group) } : {}) }
      });
    }
    for (const id of data.unknown) {
      const key = unknownKey(id);
      const rect = layout.rects.get(key);
      if (!rect) continue;
      out.push({
        id: key,
        type: 'unknown',
        position: { x: rect.x, y: rect.y },
        width: MAP_SIZES.unknown.width,
        height: MAP_SIZES.unknown.height,
        selected: key === selected,
        draggable: false,
        className: related && !related.has(key) ? 'rs-dim' : undefined,
        data: { id, by: data.edges.filter(e => e.from === id).map(e => e.to) }
      });
    }
    return out;
  }, [layout, signature, data, grouping, colors, selected, related]);

  const edges = useMemo<Edge[]>(() => edgesOf(data, selected), [data, selected]);

  const flow = useReactFlow();
  const fit = useCallback(() => void flow.fitView({ ...FIT, duration: 260 }), [flow]);
  useEffect(() => {
    if (!nodes.length) return;
    const timer = window.setTimeout(() => void flow.fitView({ ...FIT, duration: 0 }), 30);
    return () => window.clearTimeout(timer);
    // Fit when the picture changes, not on every selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout?.signature, nodes.length > 0]);

  const links = data.edges.length;
  const summary = [
    `${data.chains.length} chain${data.chains.length === 1 ? '' : 's'}`,
    `${links} depends_chains link${links === 1 ? '' : 's'}`,
    data.queues.length ? `${data.queues.length} queue${data.queues.length === 1 ? '' : 's'}` : null,
    data.namespaces.length ? `${data.namespaces.length} namespace${data.namespaces.length === 1 ? '' : 's'}` : null
  ]
    .filter(Boolean)
    .join(' · ');

  // The panel follows the selection a moment later: a double-click opens the chain before a panel can cover it.
  const [panelFor, setPanelFor] = useState<string | undefined>(selected);
  useEffect(() => {
    if (!selected) {
      setPanelFor(undefined);
      return;
    }
    const timer = window.setTimeout(() => setPanelFor(selected), PANEL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [selected]);
  const canvasRef = useRef<HTMLElement>(null);
  // Once the panel is there, bring the selected node into view if the panel covers it.
  useEffect(() => {
    if (!panelFor) return;
    const timer = window.setTimeout(() => {
      const node = flow.getInternalNode(panelFor);
      const box = canvasRef.current?.getBoundingClientRect();
      if (!node || !box) return;
      const { x, y, zoom } = flow.getViewport();
      const left = node.internals.positionAbsolute.x * zoom + x;
      const right = left + (node.measured.width ?? 0) * zoom;
      const margin = 24;
      const shift = right > box.width - margin ? box.width - margin - right : left < margin ? margin - left : 0;
      if (shift) void flow.setViewport({ x: x + shift, y, zoom }, { duration: 220 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [panelFor, flow]);
  const shownId = panelFor === selected ? panelFor : undefined;
  const selectedChain = shownId ? data.chains.find(c => c.id === shownId) : undefined;
  const selectedUnknown = shownId?.startsWith('?') ? data.unknown.find(id => unknownKey(id) === shownId) : undefined;

  return (
    <div className="mx-auto flex h-full w-full max-w-[1560px] flex-col gap-4 px-6 pt-5 pb-5">
      <PageHeader
        title="Map"
        description="Every chain of the plan and what starts it. Laid out automatically from the files: nothing is stored."
        aside={status === 'ready' ? <span className="text-2xs text-fg-3">{summary}</span> : undefined}
        toolbar={
          <>
            <span className="text-xs text-fg-3">Group by</span>
            <SegmentedControl<MapGrouping>
              label="Group by"
              size="sm"
              value={grouping}
              onValueChange={setGrouping}
              options={[
                { value: 'none', label: 'None' },
                { value: 'queue', label: 'Queue', disabled: !data.chains.some(c => c.queue) },
                { value: 'namespace', label: 'Namespace', disabled: !data.namespaces.length }
              ]}
            />
          </>
        }
        actions={
          <>
            <Button icon={<Maximize />} onClick={fit} disabled={!nodes.length}>
              Fit
            </Button>
            <Button variant="primary" icon={<Plus />} onClick={() => void openCreateChain()}>
              New chain
            </Button>
          </>
        }
      />
      <div className="flex min-h-[420px] flex-1 gap-3">
        <section
          ref={canvasRef}
          aria-label="Map of chains"
          className="rs-map relative min-w-0 flex-1 overflow-hidden rounded-card border border-line"
          onKeyDown={event => {
            if (event.key === 'Enter' && selected && !selected.startsWith('?')) open(selected);
            if (event.key === 'Escape' && selected) select(undefined);
          }}
        >
          {status !== 'ready' ? (
            <div className="flex h-full items-center justify-center">
              <Skeleton className="h-40 w-[60%]" />
            </div>
          ) : !data.chains.length ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={<Network />}
                title="No chains yet"
                description="The plan has no chains. Create the first one."
                actions={
                  <Button variant="primary" icon={<Plus />} onClick={() => void openCreateChain()}>
                    New chain
                  </Button>
                }
              />
            </div>
          ) : (
            <ReactFlow<MapFlowNode, Edge>
              nodes={nodes}
              edges={edges}
              nodeTypes={mapNodeTypes}
              nodesDraggable={false}
              nodesConnectable={false}
              edgesFocusable={false}
              elementsSelectable
              minZoom={0.15}
              maxZoom={1.6}
              fitView
              fitViewOptions={FIT}
              onNodeClick={(_, node) => node.type !== 'mapGroup' && select(node.id)}
              onPaneClick={() => selected && select(undefined)}
              // d3-zoom's double-click zoom stops the event before React sees it: a double-click opens the chain.
              zoomOnDoubleClick={false}
            >
              <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--rs-dots)" />
              <Controls showInteractive={false} position="bottom-left" />
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                ariaLabel="Overview of the map"
                bgColor="var(--rs-map-minimap-bg)"
                maskColor="var(--rs-map-minimap-mask)"
                nodeColor={node =>
                  node.type === 'mapGroup'
                    ? 'color-mix(in srgb, var(--rs-ink) 4%, transparent)'
                    : node.type === 'unknown'
                      ? 'color-mix(in srgb, var(--rs-error) 60%, transparent)'
                      : node.id === selected
                        ? 'var(--rs-edge-selected)'
                        : 'color-mix(in srgb, var(--rs-ink) 28%, transparent)'
                }
                nodeStrokeWidth={0}
                nodeBorderRadius={4}
              />
              <Panel position="bottom-center">
                <Legend open={legend} onToggle={() => setLegend(v => !v)} />
              </Panel>
            </ReactFlow>
          )}
        </section>
        {(selectedChain || selectedUnknown) && (
          <MapSidePanel
            data={data}
            chain={selectedChain}
            unknown={selectedUnknown}
            onSelect={select}
            onClose={() => select(undefined)}
          />
        )}
      </div>
    </div>
  );
}

function edgesOf(data: MapData, selected: string | undefined): Edge[] {
  const ids = new Set(data.chains.map(c => c.id));
  const out: Edge[] = [];
  for (const edge of data.edges) {
    const source = ids.has(edge.from) ? edge.from : unknownKey(edge.from);
    if (!ids.has(edge.to) || source === edge.to) continue;
    const look = edgeLook(edge);
    const near = !selected || source === selected || edge.to === selected;
    out.push({
      id: edge.id,
      source,
      target: edge.to,
      type: 'default',
      selectable: false,
      focusable: false,
      className: near ? undefined : 'rs-dim',
      ariaLabel: `${edge.to} starts after ${edge.from}${edge.process ? ` › ${edge.process}` : ''}${edge.problem ? `: ${edge.problem}` : ''}`,
      style: {
        stroke: look.color,
        strokeWidth: selected && near ? 1.8 : 1.3,
        ...(look.dash ? { strokeDasharray: look.dash } : {})
      },
      markerEnd: { type: MarkerType.ArrowClosed, color: look.color, width: 14, height: 14 },
      ...(look.label
        ? {
            label: look.label,
            labelStyle: { fill: edge.known ? 'var(--rs-edge-emph)' : 'var(--rs-error)' },
            labelBgPadding: [5, 2] as [number, number],
            labelBgBorderRadius: 4,
            labelBgStyle: {
              fill: 'var(--rs-raised)',
              stroke: edge.known ? 'var(--rs-line-strong)' : 'color-mix(in srgb, var(--rs-error) 45%, transparent)'
            }
          }
        : {})
    });
  }
  return out;
}

function LegendLine({ color, dash, label, text }: { color: string; dash?: string; label?: string; text: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg width="30" height="10" aria-hidden="true" className="shrink-0">
        <line x1="1" y1="5" x2="24" y2="5" stroke={color} strokeWidth="1.4" strokeDasharray={dash} />
        <path d="M23 1.5 L29 5 L23 8.5 Z" fill={color} />
      </svg>
      {label && (
        <span className="rounded-[4px] border border-line-strong bg-card px-1 font-mono text-[9.5px] text-fg-2">
          {label}
        </span>
      )}
      <span>{text}</span>
    </li>
  );
}

function Legend({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="flex max-w-[760px] items-start gap-3 rounded-control border border-line-strong bg-raised/95 py-1.5 pl-1.5 pr-3 text-[10.5px] text-fg-3 shadow-float backdrop-blur">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex h-5 shrink-0 items-center gap-1 rounded-[5px] px-1.5 font-medium text-fg-2 hover:bg-tile-hover hover:text-fg"
      >
        Legend
        {open ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
      </button>
      {open && (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 py-0.5">
          <LegendLine color={EDGE_COLORS.end} text="after the chain ends" />
          <LegendLine color={EDGE_COLORS.process} label="› P" text="after its process P" />
          <LegendLine color={EDGE_COLORS.rows} dash="2 4" text="iterable: one run per row" />
          <LegendLine color={EDGE_COLORS.unknown} dash="5 4" text="not in the plan" />
          <li className="flex items-center gap-1.5">
            <span className="size-[7px] rounded-full bg-error" />
            <span className="size-[7px] rounded-full bg-warning" /> problems
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-[7px] rounded-full bg-fg" /> unsaved
          </li>
          <li className="flex items-center gap-1.5">
            <span className="rounded-[4px] bg-accent-soft px-1 text-[10px] font-medium leading-4 text-accent-text">
              new
            </span>
            not on disk yet
          </li>
          <li className="flex items-center gap-1.5 text-fg-4">
            <MousePointerClick className="size-3" aria-hidden="true" /> double-click opens
          </li>
        </ul>
      )}
    </div>
  );
}
