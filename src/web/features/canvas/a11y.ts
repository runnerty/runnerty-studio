/**
 * The canvas for the keyboard and for screen readers (pure): where the arrow keys go from a block, and what a
 * block says about itself (its description: executor, where it is, what it waits for, its problems, its run state).
 *
 * The arrows follow the graph: → goes to a block that waits for this one, ← to one this one waits for (back the
 * way you came when there are several), ↓ / ↑ to the next / previous sibling (blocks that wait for the same
 * blocks), and, when there is no such block, to the next / previous block of the list (the Outline's order).
 * Home is Start; End is the last block.
 */
import { START_KEY } from '../../../shared/model/index.ts';
import type { ChainGraph, DependencyStatus, GraphEdge, GraphNode } from '../../../shared/model/index.ts';
import { getT, modelField } from '../../i18n/index.ts';
import type { NodeRunState } from '../chain-editor/contracts.ts';
import { runTitle } from './run.ts';
import type { NodeIssues } from './state.ts';

const t = getT('canvas');

const STATUS = {
  end: 'status.end',
  fail: 'status.fail',
  finalized: 'status.finalized',
  ignored: 'status.ignored',
  running: 'status.running',
  stopped: 'status.stopped'
} as const satisfies Record<DependencyStatus, string>;

/** The status a link waits for, as a word inside a sentence (`finalized` / `finalizado`). */
export function statusWord(status: DependencyStatus | undefined): string {
  return t(STATUS[status ?? 'end']);
}

/** `REPORT after PER_ORDER, finalized`: a dependency of `target` on `source`. */
export function dependencyName(target: string, source: string, status: DependencyStatus | undefined): string {
  return t('edge.dependency', { target, source, status: statusWord(status) });
}

/** The accessible name of a link: what waits for what, and how (`REPORT after PER_ORDER, finalized`). */
export function edgeName(edge: GraphEdge): string {
  switch (edge.kind) {
    case 'start':
      return t('edge.start', { target: edge.target });
    case 'sequence':
      return t('edge.sequence', { target: edge.target, source: edge.source });
    case 'rows':
      return t('edge.rows', { target: edge.target, source: edge.source });
    default:
      return [
        dependencyName(edge.target, edge.source, edge.status),
        edge.afterRows ? t('edge.afterRows') : '',
        edge.inCondition ? t('edge.inCondition') : '',
        edge.ignored ? t('edge.ignoredByEngine') : ''
      ]
        .filter(Boolean)
        .join(', ');
  }
}

export type Move = 'right' | 'left' | 'down' | 'up' | 'home' | 'end';

interface Links {
  next: Map<string, string[]>;
  previous: Map<string, string[]>;
}

/** Links between blocks (dependencies, steps, rows), in the order of the list; not the data-flow layer. */
function links(graph: ChainGraph): Links {
  const order = new Map(graph.nodes.map((n, i) => [n.key, i]));
  const next = new Map<string, string[]>();
  const previous = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (e.ignored) continue;
    if (!next.get(e.source)?.includes(e.target)) next.set(e.source, [...(next.get(e.source) ?? []), e.target]);
    if (!previous.get(e.target)?.includes(e.source))
      previous.set(e.target, [...(previous.get(e.target) ?? []), e.source]);
  }
  const byOrder = (a: string, b: string) => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  for (const list of next.values()) list.sort(byOrder);
  for (const list of previous.values()) list.sort(byOrder);
  return { next, previous };
}

/**
 * The block an arrow key goes to from `from` (null: stay). `cameFrom` is the block the last → came from, so
 * ← goes back the same way.
 */
export function moveFrom(graph: ChainGraph, from: string | null, move: Move, cameFrom?: string | null): string | null {
  const keys = graph.nodes.map(n => n.key);
  if (keys.length === 0) return null;
  if (move === 'home' || from === null || !keys.includes(from)) return move === 'end' ? keys[keys.length - 1] : keys[0];
  if (move === 'end') return keys[keys.length - 1];
  const { next, previous } = links(graph);
  const node = graph.nodes.find(n => n.key === from)!;
  const index = keys.indexOf(from);
  const inList = (delta: number) => keys[index + delta] ?? null;

  if (move === 'right') {
    // Into a for_each: its first row; else what waits for it.
    if (node.kind === 'container' && node.children.length) return node.children[0];
    return next.get(from)?.[0] ?? null;
  }
  if (move === 'left') {
    const before = previous.get(from) ?? [];
    if (cameFrom && before.includes(cameFrom)) return cameFrom;
    if (before.length) return before[0];
    // The first row of a for_each: back to its container.
    if (node.kind === 'process' && node.parent) return node.parent;
    return null;
  }
  // Siblings: the blocks that wait for the same first block (or the rows of the same for_each).
  const parentOf = (key: string): string | null => {
    const n = graph.nodes.find(x => x.key === key);
    const p = previous.get(key)?.[0];
    if (p) return p;
    return n?.kind === 'process' && n.parent ? `rows:${n.parent}` : null;
  };
  const mine = parentOf(from);
  const siblings = mine === null ? [] : keys.filter(k => k !== START_KEY && parentOf(k) === mine);
  const at = siblings.indexOf(from);
  if (siblings.length > 1 && at >= 0) {
    const target = siblings[at + (move === 'down' ? 1 : -1)];
    if (target) return target;
  }
  return inList(move === 'down' ? 1 : -1);
}

/** `PER_ORDER/SAVE` → `SAVE`; Start → `Start`. */
export function nodeTitle(node: GraphNode): string {
  if (node.kind === 'start') return t('node.start');
  return node.id || node.key;
}

/** Where a block is: step n of the sequence, row process of a for_each, process n of the chain. */
export function placeText(graph: ChainGraph, node: GraphNode): string {
  if (node.kind === 'start') return t('place.start');
  if (node.kind === 'container') {
    return t('place.container', { count: node.children.length, from: node.forEach.from ?? t('place.itsFrom') });
  }
  const p = node.placement;
  if (p.kind === 'sequence') {
    const steps = graph.nodes.filter(n => n.kind === 'process' && n.placement.kind === 'sequence').length;
    return t('place.step', { index: p.index + 1, steps });
  }
  if (p.kind === 'row') {
    const container = graph.nodes.find(n => n.key === p.container);
    const id = container && container.kind === 'container' ? container.id : p.container;
    const from = container && container.kind === 'container' ? container.forEach.from : undefined;
    return from ? t('place.rowFrom', { index: p.index + 1, id, from }) : t('place.row', { index: p.index + 1, id });
  }
  if (node.perRow) return t('place.perRow', { from: node.perRow.from ?? t('place.itsFrom') });
  return t('place.process');
}

export interface DescribeInput {
  graph: ChainGraph;
  issues?: NodeIssues;
  run?: NodeRunState;
  executorLabel?: string;
  /** Settings the block does not show (inherited values, outputs, notifications…), in words. */
  details?: string[];
}

/** The description of a block (its name is `Process KEY`, `for_each KEY` or `Start of the chain`). */
export function describeNode(node: GraphNode, input: DescribeInput): string {
  const { graph, issues, run } = input;
  const parts: string[] = [];
  if (node.kind === 'start') {
    parts.push(
      node.rows.map(r => (r.kind === 'on-demand' ? t('start.onDemand') : modelField(r, 'text'))).join('; ') ||
        t('describe.noTrigger')
    );
  } else if (node.kind === 'process') {
    const executor = node.executor?.id;
    parts.push(
      !executor
        ? t('describe.noExecutor')
        : input.executorLabel
          ? t('describe.executorLabeled', { executor, label: input.executorLabel })
          : t('describe.executor', { executor })
    );
    if (node.executor?.summary) parts.push(node.executor.summary);
  }
  parts.push(placeText(graph, node));
  if (node.kind !== 'start') {
    const incoming = graph.edges.filter(e => e.target === node.key && e.kind !== 'start');
    const fromStart = graph.edges.some(e => e.target === node.key && e.kind === 'start');
    if (node.kind === 'process' && node.join)
      parts.push(t('describe.waitsForJoin', { text: modelField(node.join, 'text') }));
    else if (incoming.length) {
      const list = incoming
        .map(e =>
          e.kind === 'dependency'
            ? t('describe.waitsForStatus', { source: e.source, status: statusWord(e.status) })
            : e.source
        )
        .join(', ');
      parts.push(t('describe.waitsFor', { list }));
    } else if (fromStart) parts.push(t('describe.fromStart'));
  }
  const outgoing = graph.edges.filter(e => e.source === node.key && e.kind !== 'start');
  if (outgoing.length) parts.push(t('describe.then', { list: outgoing.map(e => e.target).join(', ') }));
  if (input.details?.length) parts.push(input.details.join('; '));
  if (issues?.messages.length) {
    parts.push(
      t('describe.problems', { count: issues.messages.length, list: issues.messages.map(m => m.text).join('; ') })
    );
  }
  if (run) parts.push(t('describe.run', { state: runTitle(run) }));
  return parts.filter(Boolean).join('. ') + '.';
}

/** The links of a block, for its menu: what it waits for, and what waits for it. */
export function linksOf(graph: ChainGraph, key: string): { id: string; name: string; direction: 'in' | 'out' }[] {
  return graph.edges
    .filter(e => e.kind !== 'start' && (e.target === key || e.source === key))
    .map(e => ({ id: e.key, name: edgeName(e), direction: e.target === key ? ('in' as const) : ('out' as const) }));
}
