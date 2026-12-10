/**
 * TanStack Query hooks over the API. Keys that depend on the files on disk include the store's `diskRevision`, so
 * they refresh after a save or an external change. `project` refreshes on the `project` event.
 */
import { useQueries, useQuery, QueryClient } from '@tanstack/react-query';
import type { ExplainResult } from '../../shared/api.ts';
import { api, ApiError } from './client.ts';
import { useDocuments } from '../store/documents.ts';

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

export const keys = {
  project: ['project'] as const,
  inspect: (diskRevision: number) => ['inspect', diskRevision] as const,
  explain: (chain: string, next: number, diskRevision: number) => ['explain', chain, next, diskRevision] as const,
  functions: ['functions'] as const,
  runs: ['runs'] as const,
  run: (id: string) => ['runs', id] as const
};

export function useProject() {
  return useQuery({ queryKey: keys.project, queryFn: ({ signal }) => api.project(signal), staleTime: Infinity });
}

/** `inspect` of what is on disk (effective values, how each chain starts, queues). */
export function useInspect() {
  const diskRevision = useDocuments(s => s.diskRevision);
  const ready = useDocuments(s => s.status === 'ready');
  return useQuery({
    queryKey: keys.inspect(diskRevision),
    queryFn: ({ signal }) => api.inspect(undefined, signal),
    enabled: ready,
    placeholderData: previous => previous
  });
}

/** Next occurrences of a chain (from now), as `runnerty explain CHAIN --next N`. */
export function useExplain(chain: string | undefined, next = 20) {
  const diskRevision = useDocuments(s => s.diskRevision);
  return useQuery({
    queryKey: keys.explain(chain ?? '', next, diskRevision),
    queryFn: ({ signal }) => api.explain(chain as string, next, undefined, signal),
    enabled: Boolean(chain),
    placeholderData: previous => previous,
    staleTime: 60_000
  });
}

/** `explain` of several chains at once (Overview, Schedules). Same cache as useExplain. */
export function useExplainMany(chains: { id: string; next: number }[]) {
  const diskRevision = useDocuments(s => s.diskRevision);
  return useQueries({
    queries: chains.map(c => ({
      queryKey: keys.explain(c.id, c.next, diskRevision),
      queryFn: ({ signal }: { signal: AbortSignal }) => api.explain(c.id, c.next, undefined, signal),
      staleTime: 60_000,
      placeholderData: (previous: ExplainResult | undefined) => previous
    }))
  });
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
