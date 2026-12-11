/**
 * What the canvas paints on top of the graph, from the rest of the app: diagnostics of `validate` (store),
 * effective values of `inspect` (inherited defaults), next occurrences of `explain`.
 */
import { useMemo } from 'react';
import type { Diagnostic, InspectedProcess } from '../../../shared/api.ts';
import {
  availableFixes,
  locateDiagnostic,
  type ChainGraph,
  type DataFlow,
  type ProjectModel,
  type QuickFix
} from '../../../shared/model/index.ts';
import { useExplain, useInspect } from '../../client/queries.ts';
import { diagnosticChain, useChains, useDiagnostics } from '../../store/project.ts';
import type { NodeIssue, NodeIssues } from './state.ts';
import { modelField, useLanguage } from '../../i18n/index.ts';

/** `availableFixes`, never throwing (a diagnostic the model cannot place has none). */
function fixesOf(project: ProjectModel, diagnostic: Diagnostic): QuickFix[] {
  try {
    return availableFixes(project, diagnostic);
  } catch {
    return [];
  }
}

/**
 * Diagnostics of the chain (with their quick fixes) and problems of its graph, by node key; with the data flow,
 * also its problems (a producer that does not exist, `@ITEM` outside the rows).
 */
export function useNodeIssues(
  chainId: string,
  graph: ChainGraph | null,
  project: ProjectModel | null,
  flow: DataFlow | null = null
) {
  const diagnostics = useDiagnostics();
  const chains = useChains();
  const language = useLanguage();
  return useMemo(() => {
    const map = new Map<string, NodeIssues>();
    if (!graph || !project) return map;
    const add = (key: string, issue: NodeIssue) => {
      const entry = map.get(key) ?? { level: 'warning', messages: [] };
      if (entry.messages.some(m => m.text === issue.text)) return;
      entry.messages.push(issue);
      if (issue.level === 'error') entry.level = 'error';
      map.set(key, entry);
    };
    for (const problem of graph.problems)
      if (problem.node) add(problem.node, { level: problem.level, text: modelField(problem, 'message', language) });
    for (const d of diagnostics) {
      if (d.level === 'info') continue;
      if (diagnosticChain(d, chains) !== chainId) continue;
      const target = locateDiagnostic(project, d);
      const key = target?.node ?? '@start';
      if (!graph.nodes.some(n => n.key === key)) continue;
      const fixes = fixesOf(project, d);
      add(key, {
        level: d.level,
        text: d.suggestion ? `${d.message} → ${d.suggestion}` : d.message,
        diagnostic: d,
        ...(fixes.length ? { fixes } : {})
      });
    }
    for (const problem of flow?.problems ?? []) {
      if (problem.kind === 'not-waiting') continue; // (drawn on its data edge)
      if (!graph.nodes.some(n => n.key === problem.node)) continue;
      add(problem.node, { level: 'warning', text: modelField(problem, 'message', language) });
    }
    return map;
  }, [diagnostics, chains, chainId, graph, project, flow, language]);
}

/** Effective values of each process as `inspect` reads them from disk, by node key. */
export function useInspected(chainId: string, graph: ChainGraph | null): Map<string, InspectedProcess> {
  const inspect = useInspect();
  return useMemo(() => {
    const map = new Map<string, InspectedProcess>();
    const chains = inspect.data?.chains;
    if (!chains || !graph) return map;
    for (const node of graph.nodes) {
      if (node.kind !== 'process') continue;
      const chain = node.parent
        ? chains.find(c => c.id === `${chainId}__${node.parent}`)
        : node.perRow
          ? chains.find(c => c.id === `${chainId}__${node.id}`)
          : chains.find(c => c.id === chainId);
      const process = chain?.processes.find(p => p.id === node.id);
      if (process) map.set(node.key, process);
    }
    return map;
  }, [inspect.data, chainId, graph]);
}

/** Next occurrence of each schedule trigger of the chain (by trigger id), from `explain`. */
export function useNextOccurrences(chainId: string, scheduled: boolean): Record<string, string> {
  const explain = useExplain(scheduled ? chainId : undefined, 20);
  return useMemo(() => {
    const out: Record<string, string> = {};
    for (const trigger of explain.data?.triggers ?? []) {
      const next = trigger.occurrences?.find(o => o.runs) ?? trigger.occurrences?.[0];
      if (next) out[trigger.id] = next.at;
    }
    return out;
  }, [explain.data]);
}
