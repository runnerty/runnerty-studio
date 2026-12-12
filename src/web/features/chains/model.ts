/** The chains of the project joined with what the server knows of them: one row per chain for tables. */
import { useMemo } from 'react';
import type { ExplainOccurrence, InspectedChain } from '../../../shared/api.ts';
import { chainsOfText } from '../../lib/chains.ts';
import type { ChainInfo } from '../../lib/chains.ts';
import { useExplainMany, useInspect } from '../../client/queries.ts';
import { useDocuments } from '../../store/documents.ts';
import type { FileState } from '../../store/documents.ts';
import { useChains, useProblemsByChain } from '../../store/project.ts';
import type { ProblemCount } from '../../store/project.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';

export type StartKind = 'schedule' | 'webhook' | 'after' | 'trigger' | 'manual';

export interface StartLine {
  kind: StartKind;
  text: string;
}

export interface ChainRow {
  chain: ChainInfo;
  inspected?: InspectedChain;
  /** for_each sub-chains of the engine (`CHAIN__PROCESS`). */
  subChains: InspectedChain[];
  starts: StartLine[];
  primaryStart: StartKind;
  /** Next occurrence that runs, when the chain has a schedule; `undefined` while loading. */
  next?: ExplainOccurrence | null;
  nextLoading: boolean;
  tz?: string;
  problems?: ProblemCount;
  dirty: boolean;
  /** How its file stands: `new` for a chain created in the draft (not on disk yet). */
  fileState: Exclude<FileState, 'removed'>;
  /** `namespace` of the chain (`runnerty -n NAME` loads only those). */
  namespace?: string;
  /** Processes of the chain itself (a for_each container counts as one). */
  processCount: number;
  /** Processes inside for_each containers (run once per row). */
  rowProcessCount: number;
}

export function startKindOf(text: string): StartKind {
  if (text.startsWith('schedule')) return 'schedule';
  if (text.startsWith('server')) return 'webhook';
  if (text.startsWith('after')) return 'after';
  return 'trigger';
}

/** Start lines from the chain file, when `inspect` has not answered (or the file does not parse there). */
function startsFromFile(chain: ChainInfo): StartLine[] {
  const out: StartLine[] = chain.triggers.map(t =>
    t.kind === 'schedule'
      ? { kind: 'schedule' as const, text: `schedule ${t.rule ?? ''}${t.tz ? ` (${t.tz})` : ''}` }
      : t.kind === 'server'
        ? {
            kind: 'webhook' as const,
            text: `server ${t.server?.method ?? 'POST'} ${t.server?.id ?? ''}${t.server?.path ?? ''}`
          }
        : { kind: 'trigger' as const, text: `trigger ${t.id}` }
  );
  for (const d of chain.dependsChains) out.push({ kind: 'after', text: `after ${d}` });
  return out;
}

export function useChainRows(nextCount = 20): { rows: ChainRow[]; loading: boolean; inspectError?: string } {
  const chains = useAllChains();
  const inspect = useInspect();
  const problems = useProblemsByChain();
  const drafts = useDocuments(s => s.drafts);
  const created = useDocuments(s => s.created);
  const namespaces = useNamespaces();
  const scheduled = useMemo(() => chains.filter(c => c.triggers.some(t => t.kind === 'schedule')), [chains]);
  const explains = useExplainMany(scheduled.map(c => ({ id: c.id, next: nextCount })));
  const explainData = explains.map(q => q.data);
  const explainLoading = explains.map(q => q.isLoading);
  // A stable key of the explain answers (the arrays above are new on every render).
  const explainKey = explains.map(q => `${q.dataUpdatedAt}:${q.isLoading}`).join('|');

  const rows = useMemo(() => {
    const inspected = new Map((inspect.data?.chains ?? []).map(c => [c.id, c]));
    return chains.map<ChainRow>(chain => {
      const own = inspected.get(chain.id);
      const subChains = (inspect.data?.chains ?? []).filter(c => c.id.startsWith(`${chain.id}__`));
      const starts: StartLine[] = own
        ? own.starts.map(text => ({ kind: startKindOf(text), text }))
        : startsFromFile(chain);
      const index = scheduled.indexOf(chain);
      const explain = index >= 0 ? explainData[index] : undefined;
      const occurrences = explain?.triggers.flatMap(t => t.occurrences ?? []) ?? [];
      const next =
        index >= 0
          ? explain
            ? (occurrences.filter(o => o.runs).sort((a, b) => a.at.localeCompare(b.at))[0] ?? null)
            : undefined
          : null;
      return {
        chain,
        inspected: own,
        subChains,
        starts,
        primaryStart: starts[0]?.kind ?? 'manual',
        next,
        nextLoading: index >= 0 && explainLoading[index],
        tz: chain.triggers.find(t => t.kind === 'schedule')?.tz,
        problems: problems.get(chain.id),
        dirty: drafts[chain.fileId] !== undefined,
        fileState:
          created[chain.fileId] !== undefined ? 'new' : drafts[chain.fileId] !== undefined ? 'modified' : 'clean',
        namespace: namespaces.get(chain.id),
        // As `runnerty validate` counts them: a for_each with its own processes is a container, not a process.
        processCount: chain.processes.filter(p => !p.parent && !chain.processes.some(q => q.parent === p.id)).length,
        rowProcessCount: chain.processes.filter(p => p.parent).length
      };
    });
    // explainData / explainLoading are read through explainKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chains, inspect.data, problems, drafts, created, namespaces, scheduled, explainKey]);

  return {
    rows,
    loading: inspect.isLoading,
    inspectError: inspect.data?.error ?? (inspect.error ? String(inspect.error.message) : undefined)
  };
}

/** `namespace` of each chain, read from the project as edited. */
export function useNamespaces(): Map<string, string> {
  const project = useProjectModel();
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const chain of project.chains) {
      const namespace = chain.value?.namespace;
      if (chain.id && typeof namespace === 'string' && namespace !== '') map.set(chain.id, namespace);
    }
    return map;
  }, [project]);
}

/**
 * Every chain of the plan: those of chain files (`useChains`, which keeps a chain whose draft does not parse),
 * plus the chains the plan holds inline (which have no file of their own).
 */
export function useAllChains(): ChainInfo[] {
  const fromFiles = useChains();
  const project = useProjectModel();
  return useMemo(() => {
    const known = new Set(fromFiles.map(chain => chain.id));
    const inline: ChainInfo[] = [];
    for (const chain of project.chains) {
      if (!chain.id || known.has(chain.id) || !chain.value || chain.chainPath !== undefined) continue;
      inline.push(...chainsOfText(chain.fileId, JSON.stringify(chain.value)).chains);
    }
    return inline.length ? [...fromFiles, ...inline] : fromFiles;
  }, [fromFiles, project]);
}

const START_ORDER: StartKind[] = ['schedule', 'webhook', 'after', 'trigger'];

/** One chain as the sidebar lists it. */
export interface ChainListItem {
  chain: ChainInfo;
  /** How it starts, from its file (one line per way; none: on demand). */
  starts: StartLine[];
  /** The way shown when there is room for one: a schedule first, then a webhook, another chain, any trigger. */
  primaryStart: StartKind;
  fileState: Exclude<FileState, 'removed'>;
  namespace?: string;
  problems?: ProblemCount;
}

/** The chains of the plan for lists (the sidebar), with their file state, namespace and problems. */
export function useChainList(): ChainListItem[] {
  const chains = useAllChains();
  const problems = useProblemsByChain();
  const drafts = useDocuments(s => s.drafts);
  const created = useDocuments(s => s.created);
  const namespaces = useNamespaces();
  return useMemo(
    () =>
      chains.map(chain => {
        const starts = startsFromFile(chain);
        return {
          chain,
          starts,
          primaryStart: START_ORDER.find(kind => starts.some(start => start.kind === kind)) ?? 'manual',
          fileState:
            created[chain.fileId] !== undefined ? 'new' : drafts[chain.fileId] !== undefined ? 'modified' : 'clean',
          namespace: namespaces.get(chain.id),
          problems: problems.get(chain.id)
        };
      }),
    [chains, problems, drafts, created, namespaces]
  );
}
