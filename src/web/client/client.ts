import { STUDIO_HEADER } from '../../shared/api.ts';
import type {
  DocumentSet,
  DraftSet,
  ExplainRequest,
  ExplainResult,
  ExprRequest,
  ExprResult,
  FunctionEntry,
  InspectResult,
  ModuleAddJob,
  ModuleAddRequest,
  ModuleCatalog,
  ProjectInfo,
  RunPreview,
  RunPreviewRequest,
  RunRequest,
  RunSnapshot,
  SaveRequest,
  SaveResult,
  TestRunRequest,
  TestRunResult,
  ValidateRequest,
  ValidateResult
} from '../../shared/api.ts';
import { useConnection } from './connection.ts';

/** An answer of the server that is not 2xx: `{ error, code? }` of the contract, with the HTTP status. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type Method = 'GET' | 'POST';

/**
 * One request to /api. Same-origin cookies; mutating requests carry the Studio header. A 401 flips the app to
 * "Session expired" (and still throws, so callers stop). Network failures throw an ApiError with status 0.
 */
export async function request<T>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (method !== 'GET') headers[STUDIO_HEADER] = '1';
  if (body !== undefined) headers['content-type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, 'The Studio server cannot be reached.');
  }
  if (response.status === 401) {
    useConnection.getState().setSession('expired');
    throw new ApiError(401, 'Session expired', 'session');
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiError(response.status, `Unexpected answer from the server (${response.status}).`);
    }
  }
  if (!response.ok) {
    const err = (data ?? {}) as { error?: string; code?: string };
    throw new ApiError(response.status, err.error ?? `Request failed (${response.status}).`, err.code);
  }
  return data as T;
}

/** Every route of the contract (src/shared/api.ts), typed. */
export const api = {
  session: (token: string) => request<void>('POST', '/api/session', { token }),
  project: (signal?: AbortSignal) => request<ProjectInfo>('GET', '/api/project', undefined, signal),
  documents: (signal?: AbortSignal) => request<DocumentSet>('GET', '/api/documents', undefined, signal),
  validate: (body: ValidateRequest, signal?: AbortSignal) =>
    request<ValidateResult>('POST', '/api/validate', body, signal),
  save: (body: SaveRequest) => request<SaveResult>('POST', '/api/save', body),
  /** `inspect` of the project with a draft set applied (`{}` or no argument: what is on disk). */
  inspect: (draftSet?: DraftSet, signal?: AbortSignal) =>
    request<InspectResult>('POST', '/api/inspect', compactDraftSet(draftSet), signal),
  /** `explain` of what is on disk. */
  explain: (chain: string, next = 20, at?: string, signal?: AbortSignal) => {
    const query = new URLSearchParams({ chain, next: String(next) });
    if (at) query.set('at', at);
    return request<ExplainResult>('GET', `/api/explain?${query}`, undefined, signal);
  },
  /** `explain` of a draft (the body carries the draft set). */
  explainDraft: (body: ExplainRequest, signal?: AbortSignal) =>
    request<ExplainResult>('POST', '/api/explain', compactDraftSet(body), signal),
  /** `runnerty test` of the project with a draft set applied. */
  runTests: (body: TestRunRequest, signal?: AbortSignal) =>
    request<TestRunResult>('POST', '/api/tests/run', compactDraftSet(body), signal),
  /** The official modules. `refresh`: read the official list again instead of the server's cached copy. */
  moduleCatalog: (options: { refresh?: boolean } = {}, signal?: AbortSignal) =>
    request<ModuleCatalog>('GET', `/api/modules/catalog${options.refresh ? '?refresh=1' : ''}`, undefined, signal),
  /** Starts `runnerty add <name>`: the job runs on the server; follow it with the module-add events. */
  addModule: (body: ModuleAddRequest) => request<ModuleAddJob>('POST', '/api/modules/add', body),
  moduleAddJob: (id: string, signal?: AbortSignal) =>
    request<ModuleAddJob>('GET', `/api/modules/add/${encodeURIComponent(id)}`, undefined, signal),
  expr: (body: ExprRequest, signal?: AbortSignal) => request<ExprResult>('POST', '/api/expr', body, signal),
  functions: (signal?: AbortSignal) =>
    request<{ functions: FunctionEntry[] }>('GET', '/api/functions', undefined, signal),
  runPreview: (body: RunPreviewRequest) => request<RunPreview>('POST', '/api/runs/preview', body),
  runStart: (body: RunRequest) => request<RunSnapshot>('POST', '/api/runs', body),
  runs: (signal?: AbortSignal) => request<{ runs: RunSnapshot[] }>('GET', '/api/runs', undefined, signal),
  run: (id: string, signal?: AbortSignal) =>
    request<RunSnapshot>('GET', `/api/runs/${encodeURIComponent(id)}`, undefined, signal),
  runStop: (id: string, force?: boolean) =>
    request<RunSnapshot>('POST', `/api/runs/${encodeURIComponent(id)}/stop`, force ? { force: true } : {})
};

/** A draft set without its empty parts: `{}` means "what is on disk". */
export function compactDraftSet<T extends DraftSet>(body: T | undefined): T | DraftSet {
  if (!body) return {};
  const out = { ...body };
  if (!out.drafts?.length) delete out.drafts;
  if (!out.removed?.length) delete out.removed;
  return out;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
