/** Derived, memoised views of the document store for the screens. */
import { useMemo } from 'react';
import type { Diagnostic, DiagnosticLevel } from '../../shared/api.ts';
import { readChains, ownerChain } from '../lib/chains.ts';
import type { ChainInfo } from '../lib/chains.ts';
import { useDocuments } from './documents.ts';

/** Every chain of the project, read from the current texts (drafts included). */
export function useChains(): ChainInfo[] {
  const docs = useDocuments(s => s.docs);
  const drafts = useDocuments(s => s.drafts);
  const order = useDocuments(s => s.order);
  return useMemo(() => readChains(docs, drafts, order), [docs, drafts, order]);
}

export function useChain(id: string | undefined): ChainInfo | undefined {
  const chains = useChains();
  return useMemo(() => chains.find(c => c.id === id), [chains, id]);
}

export function useDiagnostics(): Diagnostic[] {
  return useDocuments(s => s.validation.diagnostics);
}

export interface ProblemCount {
  error: number;
  warning: number;
  info: number;
}

export const emptyCount = (): ProblemCount => ({ error: 0, warning: 0, info: 0 });

export function countByLevel(list: Diagnostic[]): ProblemCount {
  const out = emptyCount();
  for (const d of list) out[d.level as DiagnosticLevel]++;
  return out;
}

/**
 * The chain a diagnostic belongs to (its plan chain, not the engine's for_each sub-chain), or by its file when
 * it names no chain. Undefined for diagnostics of the config or the plan.
 */
export function diagnosticChain(d: Diagnostic, chains: ChainInfo[]): string | undefined {
  const known = new Set(chains.map(c => c.id));
  if (d.chain) return ownerChain(d.chain, known);
  if (d.fileId) {
    const inFile = chains.filter(c => c.fileId === d.fileId);
    if (inFile.length === 1) return inFile[0].id;
  }
  return undefined;
}

/** Problems per chain id. */
export function useProblemsByChain(): Map<string, ProblemCount> {
  const chains = useChains();
  const diagnostics = useDiagnostics();
  return useMemo(() => {
    const map = new Map<string, ProblemCount>();
    for (const d of diagnostics) {
      const chain = diagnosticChain(d, chains);
      if (!chain) continue;
      const count = map.get(chain) ?? emptyCount();
      count[d.level]++;
      map.set(chain, count);
    }
    return map;
  }, [chains, diagnostics]);
}
