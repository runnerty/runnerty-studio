/**
 * What the map of chains draws, from the project as edited (`deriveProjectGraph`): one node per chain of the plan
 * (the engine's `CHAIN__PROCESS` rows of a for_each are not chains of the plan, so they are not here), an edge per
 * `depends_chains` item, the chains named there that the plan does not have, and what each chain's group is.
 * Nothing is stored: the picture is derived again whenever the project changes.
 */
import { useMemo } from 'react';
import { isObject } from '../../../shared/jsonedit.ts';
import { deriveProjectGraph } from '../../../shared/model/index.ts';
import type { Diagnostic } from '../../../shared/api.ts';
import { useDocuments } from '../../store/documents.ts';
import type { FileState } from '../../store/documents.ts';
import { useDiagnostics, useProblemsByChain } from '../../store/project.ts';
import type { ProblemCount } from '../../store/project.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';
import { modelStarts, useLanguage } from '../../i18n/index.ts';

export type MapStartKind = 'schedule' | 'webhook' | 'after' | 'manual' | 'trigger' | 'disabled';

export interface MapStart {
  kind: MapStartKind;
  /** In the active language. */
  text: string;
  /** What an `after` start waits for: `CHAIN` or `CHAIN › PROCESS`. */
  after?: string;
}

export interface MapChain {
  id: string;
  name?: string;
  fileId: string;
  starts: MapStart[];
  queue?: string;
  namespace?: string;
  disabled: boolean;
  processes: number;
  /** Test files that run it. */
  tests: string[];
  problems?: ProblemCount;
  fileState: Exclude<FileState, 'removed'>;
  /** A legacy iterable chain: it runs once per row of `source` (its depends_chains). */
  iterable?: { mode: string; source?: string; process?: string };
}

export interface MapEdge {
  id: string;
  /** The chain waited for (or the unknown id). */
  from: string;
  to: string;
  /** The process of `from` it waits for. */
  process?: string;
  /** False when `from` (or its process) is not in the plan. */
  known: boolean;
  /** The edge of an iterable chain to its source (rows). */
  rows: boolean;
  /** What `runnerty validate` says about it, when it says something. */
  problem?: string;
}

export interface MapData {
  chains: MapChain[];
  edges: MapEdge[];
  /** Chain ids named in depends_chains that the plan does not have. */
  unknown: string[];
  queues: { name: string; concurrency?: number }[];
  namespaces: string[];
}

export type MapGrouping = 'none' | 'queue' | 'namespace';

/** The id of the node of a chain the plan does not have. */
export const unknownKey = (id: string) => `?${id}`;

export function startKindOf(text: string): MapStartKind {
  if (text.startsWith('schedule')) return 'schedule';
  if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s/.test(text) || text.startsWith('server')) return 'webhook';
  if (text.startsWith('after ')) return 'after';
  if (text === 'on demand') return 'manual';
  if (text.startsWith('disabled')) return 'disabled';
  return 'trigger';
}

/** The validate message about a `depends_chains` edge (unknown chain / process), if any. */
function edgeProblem(diagnostics: Diagnostic[], to: string, from: string, process?: string): string | undefined {
  const found = diagnostics.find(
    d =>
      (d.code === 'unknown-chain' || d.code === 'unknown-process') &&
      (d.chain === to || d.chain?.startsWith(`${to}__`) === true) &&
      (d.message.includes(from) || (process !== undefined && d.message.includes(process)))
  );
  return found?.message;
}

export function useMapData(): MapData {
  const project = useProjectModel();
  const problems = useProblemsByChain();
  const diagnostics = useDiagnostics();
  const drafts = useDocuments(s => s.drafts);
  const created = useDocuments(s => s.created);
  const language = useLanguage();
  return useMemo(() => {
    const graph = deriveProjectGraph(project);
    const ids = new Set(graph.nodes.map(node => node.id));
    const chains: MapChain[] = graph.nodes.map(node => {
      const value = project.chains.find(chain => chain.id === node.id)?.value ?? null;
      const iterable =
        value && value.iterable !== undefined
          ? (() => {
              const depends = value.depends_chains;
              const first = Array.isArray(depends) ? depends[0] : depends;
              const source =
                typeof first === 'string'
                  ? first
                  : isObject(first)
                    ? (first.chain_id as string | undefined)
                    : undefined;
              const process = isObject(first) && typeof first.process_id === 'string' ? first.process_id : undefined;
              return { mode: String(value.iterable), source, process };
            })()
          : undefined;
      return {
        id: node.id,
        ...(node.name !== undefined ? { name: node.name } : {}),
        fileId: node.fileId,
        starts: (() => {
          const shown = modelStarts(node, language);
          return node.starts.map((text, index) => {
            const kind = startKindOf(text);
            return { kind, text: shown[index], ...(kind === 'after' ? { after: text.slice('after '.length) } : {}) };
          });
        })(),
        ...(node.queue ? { queue: node.queue } : {}),
        ...(node.namespace ? { namespace: node.namespace } : {}),
        disabled: node.disabled,
        processes: node.processes,
        tests: node.tests,
        problems: problems.get(node.id),
        fileState:
          created[node.fileId] !== undefined ? 'new' : drafts[node.fileId] !== undefined ? 'modified' : 'clean',
        ...(iterable ? { iterable } : {})
      };
    });
    const iterables = new Map(chains.filter(c => c.iterable).map(c => [c.id, c.iterable!]));
    const edges: MapEdge[] = graph.edges.map((edge, index) => ({
      id: `e${index}:${edge.from}>${edge.to}`,
      from: edge.from,
      to: edge.to,
      ...(edge.process ? { process: edge.process } : {}),
      known: edge.known,
      rows: iterables.get(edge.to)?.source === edge.from,
      problem: edge.known ? undefined : edgeProblem(diagnostics, edge.to, edge.from, edge.process)
    }));
    const unknown = [...new Set(graph.edges.filter(edge => !ids.has(edge.from)).map(edge => edge.from))];
    return {
      chains,
      edges,
      unknown,
      queues: graph.queues
        .filter(queue => queue.chains.length > 0)
        .map(queue => ({
          name: queue.name,
          ...(queue.concurrency !== undefined ? { concurrency: queue.concurrency } : {})
        })),
      namespaces: graph.namespaces.map(namespace => namespace.name)
    };
  }, [project, problems, diagnostics, drafts, created, language]);
}

/** The group of a chain under a grouping ('' = none). */
export function groupOf(chain: MapChain, grouping: MapGrouping): string {
  if (grouping === 'queue') return chain.queue ?? '';
  if (grouping === 'namespace') return chain.namespace ?? '';
  return '';
}

/** Subtle colors of the groups, in a fixed order (same name, same color while the list does not change). */
export const GROUP_COLORS = [
  'var(--rs-accent)',
  'var(--rs-cyan)',
  'var(--rs-warning)',
  'var(--rs-end)',
  'var(--rs-violet)',
  'var(--rs-pink)',
  'var(--rs-white-series)'
];

export function groupColors(names: string[]): Map<string, string> {
  return new Map([...names].sort().map((name, index) => [name, GROUP_COLORS[index % GROUP_COLORS.length]]));
}
