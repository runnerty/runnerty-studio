/**
 * `POST /api/schedules/occurrences`: every occurrence of a period, computed by the project's own engine, of what
 * is on disk or of the draft. Built on the client's generic `request`.
 */
import { useQuery } from '@tanstack/react-query';
import type { OccurrencesRequest, OccurrencesResult } from '../../../shared/api.ts';
import { request } from '../../client/client.ts';
import { useProjectStateKey } from '../../client/queries.ts';
import type { ProjectStateKey } from '../../client/queries.ts';
import { currentDraftSet, isDraftSetEmpty, useDocuments } from '../../store/documents.ts';

export function fetchOccurrences(body: OccurrencesRequest, signal?: AbortSignal): Promise<OccurrencesResult> {
  const out: OccurrencesRequest = { from: body.from, to: body.to };
  if (body.chains?.length) out.chains = body.chains;
  if (body.drafts?.length) out.drafts = body.drafts;
  if (body.removed?.length) out.removed = body.removed;
  return request<OccurrencesResult>('POST', '/api/schedules/occurrences', out, signal);
}

/** True while the editor has something unsaved. */
export function useHasDrafts(): boolean {
  return useDocuments(s => Object.keys(s.drafts).length + Object.keys(s.removed).length > 0);
}

/**
 * Occurrences of the period `[from, to]` (instants, both inclusive).
 * `source: 'draft'` takes the project as edited while there are unsaved changes, `saved` what is on disk.
 */
export function useOccurrences(span: { from: number; to: number } | null, source: 'draft' | 'saved') {
  const draftState = useProjectStateKey();
  const diskRevision = useDocuments(s => s.diskRevision);
  const ready = useDocuments(s => s.status === 'ready');
  const state: ProjectStateKey = source === 'draft' ? draftState : `disk:${diskRevision}`;
  const from = span ? new Date(span.from).toISOString() : '';
  const to = span ? new Date(span.to).toISOString() : '';
  return useQuery({
    queryKey: ['schedules', 'occurrences', from, to, state] as const,
    queryFn: ({ signal }) => {
      const set = state.startsWith('draft:') ? currentDraftSet() : undefined;
      return fetchOccurrences({ from, to, ...(set && !isDraftSetEmpty(set) ? set : {}) }, signal);
    },
    enabled: Boolean(span) && ready,
    // No placeholder: the answer of another period must never be shown as the one of this period.
    staleTime: 60_000,
    retry: 1
  });
}
