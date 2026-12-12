/**
 * The cascade of a block (pure): what it sets in motion (downstream) and what it waits for (upstream), with the
 * depth of each block and link along the way. The canvas animates it when a block is selected, and the
 * description of each block says it in words, so the animation never carries the meaning alone.
 *
 * It follows what the engine does, not only the lines that are drawn:
 *  - a link is followed in its direction; a link that the engine does not read (`ignored`) is not;
 *  - a for_each container starts its rows (the rows with nothing to wait for inside it), and it ends when all its
 *    rows have ended: what waits for the container comes after its rows;
 *  - a row process leads to the end of its container, and so to what waits for the container;
 *  - a link marked `afterRows` (from the `from` of a for_each) also waits for the rows of that for_each;
 *  - Start leads to the roots of the chain (and what starts the chain, `depends_chains` or triggers, is Start).
 *
 * The depth is the longest way from the selected block (a block waits for all it depends on), so the blocks light
 * up in the order they would run. Downstream blocks also say under which outcome of the selected block they run:
 * `fail` when every way to them leaves it by a `$fail` link (they run only if it fails).
 */
import { START_KEY } from '../../../shared/model/index.ts';
import type { ChainGraph, DependencyStatus, GraphEdge } from '../../../shared/model/index.ts';

export type CascadeDirection = 'down' | 'up';

/** The outcomes of the selected block under which a downstream block runs. */
export type CascadeOutcome = 'end' | 'fail' | 'any';

/** How a link of the cascade is drawn: in the colour of its own kind. */
export type CascadeTone = 'accent' | 'fail' | 'rows';

export interface CascadeNode {
  key: string;
  direction: CascadeDirection;
  /** 1 for a block next to the selected one; more for the blocks after (or before) it. */
  depth: number;
  /** Downstream: under which outcome of the selected block it runs. */
  outcome?: CascadeOutcome;
}

export interface CascadeEdge {
  key: string;
  direction: CascadeDirection;
  /** The depth of the block it leaves from (downstream) or of the block it reaches (upstream): 0 at the origin. */
  depth: number;
  tone: CascadeTone;
}

export interface Cascade {
  origin: string;
  nodes: Map<string, CascadeNode>;
  edges: Map<string, CascadeEdge>;
  /** The deepest block of each direction (0 when there is none). */
  depth: { down: number; up: number };
  /**
   * Counts for the words: blocks downstream, of those the ones that run only if it fails, blocks upstream (Start
   * is not counted: it is not a process).
   */
  counts: { down: number; onlyOnFail: number; up: number };
}

/** The end of a for_each container (all its rows done): a step of the cascade that is not a block. */
const DONE = '\u0000done:';
const done = (key: string) => `${DONE}${key}`;
const isDone = (key: string) => key.startsWith(DONE);

interface Step {
  to: string;
  /** The link drawn for this step, if any. */
  edge?: GraphEdge;
  /** 0 for a step that takes no time (the last row of a container to its end). */
  weight: 0 | 1;
  /** The outcomes of the source under which it is taken. */
  outcomes: Outcomes;
}

/** A set of outcomes as two flags. */
type Outcomes = 1 | 2 | 3;
const END = 1;
const FAIL = 2;
const BOTH = 3;

const STATUS_OUTCOMES: Record<DependencyStatus, Outcomes> = {
  end: END,
  fail: FAIL,
  finalized: BOTH,
  // (these wait for a state, not for an outcome: either outcome can lead to them)
  ignored: BOTH,
  running: BOTH,
  stopped: BOTH
};

function outcomesOf(edge: GraphEdge): Outcomes {
  if (edge.kind !== 'dependency') return END;
  return STATUS_OUTCOMES[edge.status ?? 'end'];
}

/** The tone of a link: the colour it already has (fail: red, rows: cyan), else the accent. */
function toneOf(edge: GraphEdge): CascadeTone {
  if (edge.kind === 'dependency' && edge.status === 'fail') return 'fail';
  if (edge.kind === 'rows') return 'rows';
  return 'accent';
}

/** The steps from every block, and to every block: the graph of the cascade. */
export interface CascadeIndex {
  forward: Map<string, Step[]>;
  backward: Map<string, (Step & { from: string })[]>;
}

export function cascadeIndex(graph: ChainGraph): CascadeIndex {
  const forward = new Map<string, Step[]>();
  const backward = new Map<string, (Step & { from: string })[]>();
  const add = (from: string, step: Step) => {
    const list = forward.get(from);
    if (list) list.push(step);
    else forward.set(from, [step]);
    const back = backward.get(step.to);
    const entry = { ...step, from };
    if (back) back.push(entry);
    else backward.set(step.to, [entry]);
  };
  const containers = new Map<string, string[]>();
  const byId = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.kind === 'container') containers.set(node.key, node.children);
    if (node.kind !== 'start' && !(node.kind === 'process' && node.parent)) byId.set(node.id, node.key);
  }
  // Rows that wait for something inside their container: the others start with it.
  const waitsInside = new Set<string>();
  for (const edge of graph.edges)
    if (edge.scope !== null && !edge.ignored && edge.kind !== 'start') waitsInside.add(edge.target);

  for (const edge of graph.edges) {
    if (edge.ignored) continue;
    // What waits for a container waits for its end.
    const from = containers.has(edge.source) ? done(edge.source) : edge.source;
    add(from, { to: edge.target, edge, weight: 1, outcomes: outcomesOf(edge) });
    if (edge.afterRows)
      for (const id of edge.rowsOf ?? []) {
        const key = byId.get(id);
        if (!key) continue;
        // (the same link: it is the one drawn for this wait, labelled "after rows")
        add(containers.has(key) ? done(key) : key, { to: edge.target, edge, weight: 1, outcomes: BOTH });
      }
  }
  for (const [key, children] of containers) {
    for (const child of children) {
      if (!waitsInside.has(child)) add(key, { to: child, weight: 1, outcomes: BOTH });
      add(child, { to: done(key), weight: 0, outcomes: BOTH });
    }
    if (children.length === 0) add(key, { to: done(key), weight: 0, outcomes: BOTH });
  }
  return { forward, backward };
}

/**
 * The cascade of `origin`. `index` may be given when many cascades of one graph are computed (the descriptions of
 * every block).
 */
export function computeCascade(graph: ChainGraph, origin: string, index = cascadeIndex(graph)): Cascade {
  const cascade: Cascade = {
    origin,
    nodes: new Map(),
    edges: new Map(),
    depth: { down: 0, up: 0 },
    counts: { down: 0, onlyOnFail: 0, up: 0 }
  };
  if (!graph.nodes.some(n => n.key === origin)) return cascade;

  // ── Downstream ──
  // A container's cascade goes on from its end, after its rows; a row's goes on to its container's end.
  const down = walk(origin, key => index.forward.get(key) ?? []);
  const outcomes = new Map<string, Outcomes>();
  for (const key of down.order) {
    let set = 0;
    for (const step of index.backward.get(key) ?? []) {
      if (step.from === origin) set |= step.outcomes;
      else if (down.depth.has(step.from)) set |= outcomes.get(step.from) ?? 0;
    }
    outcomes.set(key, (set || BOTH) as Outcomes);
  }
  for (const [key, depth] of down.depth) {
    if (key === origin || isDone(key)) continue;
    const set = outcomes.get(key) ?? BOTH;
    const outcome: CascadeOutcome = set === FAIL ? 'fail' : set === END ? 'end' : 'any';
    cascade.nodes.set(key, { key, direction: 'down', depth, outcome });
    cascade.depth.down = Math.max(cascade.depth.down, depth);
    cascade.counts.down++;
    if (outcome === 'fail') cascade.counts.onlyOnFail++;
  }
  for (const [from, steps] of index.forward) {
    const depth = down.depth.get(from);
    if (depth === undefined) continue;
    for (const step of steps) {
      if (!step.edge || !down.depth.has(step.to) || step.to === origin) continue;
      // (a link after rows is reached from its source and from the rows: its light leaves at the first)
      const known = cascade.edges.get(step.edge.key);
      if (known && known.depth <= depth) continue;
      cascade.edges.set(step.edge.key, { key: step.edge.key, direction: 'down', depth, tone: toneOf(step.edge) });
    }
  }

  // ── Upstream ── (what it waits for: the same steps backwards)
  const up = walk(origin, key => (index.backward.get(key) ?? []).map(step => ({ ...step, to: step.from })));
  for (const [key, depth] of up.depth) {
    if (key === origin || isDone(key) || cascade.nodes.has(key)) continue;
    cascade.nodes.set(key, { key, direction: 'up', depth });
    cascade.depth.up = Math.max(cascade.depth.up, depth);
    if (key !== START_KEY) cascade.counts.up++;
  }
  for (const [to, steps] of index.backward) {
    const depth = up.depth.get(to);
    if (depth === undefined) continue;
    for (const step of steps)
      if (step.edge && up.depth.has(step.from) && step.from !== origin && !cascade.edges.has(step.edge.key))
        cascade.edges.set(step.edge.key, { key: step.edge.key, direction: 'up', depth, tone: toneOf(step.edge) });
  }
  return cascade;
}

/**
 * Every block reached from `origin` through `next`, with its depth: the longest way (in weight) from the origin
 * within what is reached. A cycle (a draft can have one; the engine refuses it) keeps the shortest depth for the
 * blocks on it.
 */
function walk(origin: string, next: (key: string) => Step[]): { depth: Map<string, number>; order: string[] } {
  // Reach (breadth first: the shortest depths, the fallback for cycles).
  const shortest = new Map<string, number>([[origin, 0]]);
  const queue = [origin];
  for (let i = 0; i < queue.length; i++) {
    const key = queue[i];
    for (const step of next(key)) {
      if (shortest.has(step.to)) continue;
      shortest.set(step.to, shortest.get(key)! + step.weight);
      queue.push(step.to);
    }
  }
  // Longest ways: Kahn's order over what was reached.
  const incoming = new Map<string, number>();
  for (const key of shortest.keys()) incoming.set(key, 0);
  for (const key of shortest.keys())
    for (const step of next(key)) if (step.to !== origin) incoming.set(step.to, incoming.get(step.to)! + 1);
  const depth = new Map<string, number>([[origin, 0]]);
  const order: string[] = [];
  const ready = [origin];
  while (ready.length) {
    const key = ready.shift()!;
    order.push(key);
    for (const step of next(key)) {
      if (step.to === origin) continue;
      depth.set(step.to, Math.max(depth.get(step.to) ?? 0, depth.get(key)! + step.weight));
      const left = incoming.get(step.to)! - 1;
      incoming.set(step.to, left);
      if (left === 0) ready.push(step.to);
    }
  }
  // Blocks on a cycle never got ready: their shortest depth.
  const ordered = new Set(order);
  for (const [key, value] of shortest)
    if (!ordered.has(key)) {
      depth.set(key, value);
      order.push(key);
    }
  return { depth, order };
}

// ───────────────────────────── Timing ─────────────────────────────

/** How long the light takes along one link, and the longest the whole cascade may take (ms). */
export const CASCADE_TRAVEL_MS = 700;
export const CASCADE_TOTAL_MS = 2400;
/**
 * The cascade repeats while its block is selected: every link sends its light again each cycle. The cycle leaves a
 * pause after the deepest light (`--rs-cascade-cycle` in styles/canvas.css, whose keyframes travel in its first
 * fifth: CASCADE_TRAVEL_MS / CASCADE_CYCLE_MS).
 */
export const CASCADE_CYCLE_MS = 3500;
const STEP_MAX_MS = 420;

/**
 * When the light leaves the blocks at `depth` (ms after the selection): one step per depth, shorter when the
 * cascade is deep, so the whole of it fits in `CASCADE_TOTAL_MS`.
 */
export function cascadeDelay(depth: number, deepest: number): number {
  if (depth <= 0 || deepest <= 0) return 0;
  const room = CASCADE_TOTAL_MS - CASCADE_TRAVEL_MS;
  const step = Math.min(STEP_MAX_MS, room / deepest);
  return Math.round(depth * step);
}
