/**
 * TanStack Query hooks over the API. Keys that depend on the files on disk include the store's `diskRevision`, so
 * they refresh after a save or an external change; hooks that read the project as edited key on the store's
 * `revision` (debounced) while there are unsaved changes. `project` refreshes on the `project` event.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQueries, useQuery, QueryClient } from '@tanstack/react-query';
import type { ExplainResult, ModuleCatalog, TestRunRequest } from '../../shared/api.ts';
import { api, ApiError } from './client.ts';
import { explainDraft, inspectDraft, runTests } from './drafts.ts';
import { onModuleJobEnd } from './modules.ts';
import { useDocuments } from '../store/documents.ts';

export { addModule, addPackage, useActiveModuleAdd, useModuleAddJob, useModuleJobs } from './modules.ts';
export { explainDraft, hasDrafts, inspectDraft, runTests } from './drafts.ts';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) =>
        !(error instanceof ApiError && (error.status === 401 || error.status === 404)) && count < 2,
      refetchOnWindowFocus: false,
      staleTime: 30_000
    }
  }
});

/** How long the draft-aware queries wait after the last change before asking the server. */
export const DRAFT_QUERY_DEBOUNCE_MS = 500;

/**
 * What a query of the project depends on: `disk:<diskRevision>` while nothing is unsaved (one cached answer per
 * disk state), `draft:<revision>` otherwise.
 */
export type ProjectStateKey = `disk:${number}` | `draft:${number}`;

export const keys = {
  project: ['project'] as const,
  inspect: (state: ProjectStateKey) => ['inspect', state] as const,
  explain: (chain: string, next: number, state: ProjectStateKey) => ['explain', chain, next, state] as const,
  functions: ['functions'] as const,
  runs: ['runs'] as const,
  run: (id: string) => ['runs', id] as const,
  catalog: ['modules', 'catalog'] as const
};

// A job of `runnerty add` that ends changes the installed modules: ask for them again.
onModuleJobEnd(() => {
  void queryClient.invalidateQueries({ queryKey: keys.project });
  void queryClient.invalidateQueries({ queryKey: keys.catalog });
});

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (Object.is(value, debounced)) return;
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, debounced, ms]);
  return debounced;
}

/** The state key of the project as edited (debounced), see ProjectStateKey. */
export function useProjectStateKey(): ProjectStateKey {
  const raw = useDocuments<ProjectStateKey>(s =>
    Object.keys(s.drafts).length + Object.keys(s.removed).length > 0 ? `draft:${s.revision}` : `disk:${s.diskRevision}`
  );
  return useDebounced(raw, DRAFT_QUERY_DEBOUNCE_MS);
}

export function useProject() {
  return useQuery({ queryKey: keys.project, queryFn: ({ signal }) => api.project(signal), staleTime: Infinity });
}

/**
 * `inspect` (effective values, how each chain starts, queues) of the project as edited: of the disk while nothing
 * is unsaved (cheap: one answer per disk state), of the draft set otherwise (debounced). The previous answer stays
 * while the next one comes.
 */
export function useInspect() {
  const state = useProjectStateKey();
  const ready = useDocuments(s => s.status === 'ready');
  return useQuery({
    queryKey: keys.inspect(state),
    queryFn: ({ signal }) => (state.startsWith('disk:') ? api.inspect(undefined, signal) : inspectDraft(signal)),
    enabled: ready,
    placeholderData: previous => previous
  });
}

/**
 * Next occurrences of a chain (from now), as `runnerty explain CHAIN --next N`: of what is on disk, or with
 * `{ drafts: true }` of the project as edited (POST with the draft set while there are unsaved changes).
 */
export function useExplain(chain: string | undefined, next = 20, options: { drafts?: boolean } = {}) {
  const diskRevision = useDocuments(s => s.diskRevision);
  const projectState = useProjectStateKey();
  const state: ProjectStateKey = options.drafts ? projectState : `disk:${diskRevision}`;
  return useQuery({
    queryKey: keys.explain(chain ?? '', next, state),
    queryFn: ({ signal }) =>
      state.startsWith('disk:')
        ? api.explain(chain as string, next, undefined, signal)
        : explainDraft(chain as string, next, signal),
    enabled: Boolean(chain),
    placeholderData: previous => previous,
    staleTime: 60_000
  });
}

/** `explain` of several chains at once (Overview, Schedules), of what is on disk. Same cache as useExplain. */
export function useExplainMany(chains: { id: string; next: number }[]) {
  const diskRevision = useDocuments(s => s.diskRevision);
  return useQueries({
    queries: chains.map(c => ({
      queryKey: keys.explain(c.id, c.next, `disk:${diskRevision}`),
      queryFn: ({ signal }: { signal: AbortSignal }) => api.explain(c.id, c.next, undefined, signal),
      staleTime: 60_000,
      placeholderData: (previous: ExplainResult | undefined) => previous
    }))
  });
}

/**
 * `runnerty test` as a mutation: `mutate({ files?, name? })` runs the tests of the project as edited (the store's
 * draft set goes with the request). The result is `TestRunResult`.
 */
export function useRunTests() {
  return useMutation({ mutationFn: (request: TestRunRequest = {}) => runTests(request) });
}

/**
 * The official modules, installed or not, with where the list comes from (`ModuleCatalog`). `enabled: false` reads
 * nothing until it is wanted (the executor picker asks for it only when it opens).
 */
export function useModuleCatalog(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: keys.catalog,
    queryFn: ({ signal }) => api.moduleCatalog({}, signal),
    staleTime: 5 * 60_000,
    enabled: options.enabled ?? true
  });
}

/** Reads the official list again (`?refresh=1`) and puts the answer in the cache of useModuleCatalog. */
export async function refreshModuleCatalog(): Promise<ModuleCatalog> {
  const catalog = await api.moduleCatalog({ refresh: true });
  queryClient.setQueryData(keys.catalog, catalog);
  return catalog;
}

export function useFunctions() {
  return useQuery({ queryKey: keys.functions, queryFn: ({ signal }) => api.functions(signal), staleTime: Infinity });
}

/** Runs started from the Studio in this session (the run view of the next wave). */
export function useRuns() {
  return useQuery({ queryKey: keys.runs, queryFn: ({ signal }) => api.runs(signal) });
}

export function useRun(id: string | undefined) {
  return useQuery({
    queryKey: keys.run(id ?? ''),
    queryFn: ({ signal }) => api.run(id as string, signal),
    enabled: Boolean(id)
  });
}
