/**
 * Calls that take the project as the editor has it: they send the store's draft set (drafts, new files, removed
 * files) when there is one, and ask about what is on disk otherwise.
 */
import type { ExplainResult, InspectResult, TestRunRequest, TestRunResult } from '../../shared/api.ts';
import { currentDraftSet, isDraftSetEmpty } from '../store/documents.ts';
import { api } from './client.ts';

/** True when the editor has something unsaved (a draft, a new file or a removal). */
export function hasDrafts(): boolean {
  return !isDraftSetEmpty(currentDraftSet());
}

/** `inspect` of the project as edited (POST with the draft set), or of the disk when nothing is unsaved. */
export function inspectDraft(signal?: AbortSignal): Promise<InspectResult> {
  return api.inspect(hasDrafts() ? currentDraftSet() : undefined, signal);
}

/**
 * Next occurrences of a chain as edited: `POST /api/explain` with the draft set when there are drafts, else the
 * GET of what is on disk.
 */
export function explainDraft(chain: string, next = 20, signal?: AbortSignal): Promise<ExplainResult> {
  if (!hasDrafts()) return api.explain(chain, next, undefined, signal);
  return api.explainDraft({ chain, next, ...currentDraftSet() }, signal);
}

/**
 * `runnerty test` of the project as edited. The request's own `drafts` / `removed`, when given, win over the
 * store's draft set.
 */
export function runTests(request: TestRunRequest = {}, signal?: AbortSignal): Promise<TestRunResult> {
  const own = request.drafts !== undefined || request.removed !== undefined;
  return api.runTests(own ? request : { ...currentDraftSet(), ...request }, signal);
}
