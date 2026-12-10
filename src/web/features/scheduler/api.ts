/**
 * The durable scheduler's registry, read through the server (`runnerty scheduler … --json`), and the two actions
 * that change it (recover, backfill). Queries refresh on the `scheduler` event and when the stream comes back.
 */
import { useEffect } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type {
  BackfillRequest,
  DeadlineCheck,
  Firing,
  FiringFile,
  FiringStep,
  RecoverRequest,
  SchedulerActionResult,
  SchedulerList,
  SchedulerStatusResult
} from '../../../shared/api.ts';
import { request } from '../../client/client.ts';
import { queryClient } from '../../client/queries.ts';
import { onReconnect, onStudioEvent } from '../../client/events.ts';

const get = <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal);

function query(params: Record<string, string | number | boolean | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== false) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const schedulerApi = {
  status: (signal?: AbortSignal) => get<SchedulerStatusResult>('/api/scheduler/status', signal),
  firings: (filter: { chain?: string; state?: string; limit?: number }, signal?: AbortSignal) =>
    get<SchedulerList<Firing>>(`/api/scheduler/firings${query(filter)}`, signal),
  steps: (id: number, signal?: AbortSignal) =>
    get<SchedulerList<FiringStep>>(`/api/scheduler/firings/${id}/steps`, signal),
  files: (id: number, signal?: AbortSignal) =>
    get<SchedulerList<FiringFile>>(`/api/scheduler/firings/${id}/files`, signal),
  deadlines: (filter: { chain?: string; missed?: boolean }, signal?: AbortSignal) =>
    get<SchedulerList<DeadlineCheck>>(
      `/api/scheduler/deadlines${query({ chain: filter.chain, missed: filter.missed ? 1 : undefined })}`,
      signal
    ),
  recover: (body: RecoverRequest) => request<SchedulerActionResult>('POST', '/api/scheduler/recover', body),
  backfill: (body: BackfillRequest) => request<SchedulerActionResult>('POST', '/api/scheduler/backfill', body)
};

const KEY = ['scheduler'] as const;

/** Keeps the registry's queries fresh: the server says when the registry changed on disk. */
export function useSchedulerEvents(): void {
  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: KEY });
    const off = [
      onStudioEvent(event => {
        if (event.type === 'scheduler') refresh();
      }),
      onReconnect(refresh)
    ];
    return () => off.forEach(fn => fn());
  }, []);
}

export function useSchedulerStatus() {
  return useQuery({
    queryKey: [...KEY, 'status'],
    queryFn: ({ signal }) => schedulerApi.status(signal),
    staleTime: 15_000
  });
}

/** The firings, newest first. The registry gives at most `limit` (1,000). */
export function useFirings(filter: { chain?: string; state?: string; limit?: number } = {}) {
  return useQuery({
    queryKey: [...KEY, 'firings', filter.chain ?? '', filter.state ?? '', filter.limit ?? 0],
    queryFn: ({ signal }) => schedulerApi.firings(filter, signal),
    placeholderData: previous => previous,
    staleTime: 15_000
  });
}

export function useFiringSteps(id: number | undefined) {
  return useQuery({
    queryKey: [...KEY, 'steps', id ?? 0],
    queryFn: ({ signal }) => schedulerApi.steps(id as number, signal),
    enabled: id !== undefined,
    staleTime: 15_000
  });
}

export function useFiringFiles(id: number | undefined) {
  return useQuery({
    queryKey: [...KEY, 'files', id ?? 0],
    queryFn: ({ signal }) => schedulerApi.files(id as number, signal),
    enabled: id !== undefined,
    staleTime: 15_000
  });
}

export function useDeadlineChecks(filter: { chain?: string; missed?: boolean } = {}) {
  return useQuery({
    queryKey: [...KEY, 'deadlines', filter.chain ?? '', filter.missed ? 1 : 0],
    queryFn: ({ signal }) => schedulerApi.deadlines(filter, signal),
    placeholderData: previous => previous,
    staleTime: 15_000
  });
}

/** Recover or backfill: a preview changes nothing; without it the registry changes, so everything is read again. */
export function useRecover() {
  return useMutation({
    mutationFn: (body: RecoverRequest) => schedulerApi.recover(body),
    onSuccess: (_data, body) => {
      if (!body.preview) void queryClient.invalidateQueries({ queryKey: KEY });
    }
  });
}

export function useBackfill() {
  return useMutation({
    mutationFn: (body: BackfillRequest) => schedulerApi.backfill(body),
    onSuccess: (_data, body) => {
      if (!body.preview) void queryClient.invalidateQueries({ queryKey: KEY });
    }
  });
}
