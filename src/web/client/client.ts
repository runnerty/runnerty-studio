import { STUDIO_HEADER } from '../../shared/api.ts';
import type {
  ChainReads,
  ConnectionTestResult,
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
  PackageAddRequest,
  PackageMetadata,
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
  ValidateResult,
  ValueSetList,
  ValueSetSaveRequest
} from '../../shared/api.ts';
import { useConnection } from './connection.ts';
import { getLanguage, getT, translate } from '../i18n/index.ts';

/** The client's own errors (no answer, an answer that is not JSON…): a message of the `client` namespace. */
type ClientMessage =
  { key: 'error.network' | 'error.session' } | { key: 'error.badAnswer' | 'error.failed'; status: number };

/**
 * An answer of the server that is not 2xx: `{ error, code? }` of the contract, with the HTTP status.
 *
 * `message` is in the active language, read when it is read: the client's own errors are messages of the `client`
 * namespace; a server error with a known `code` is its translation (`code.<code>`), and in English, or with a code
 * the client does not know, it is the server's own text. `serverMessage` is always the server's text.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly serverMessage: string;
  readonly #own?: ClientMessage;
  constructor(status: number, message: string, code?: string, own?: ClientMessage) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.serverMessage = message;
    this.#own = own;
    Object.defineProperty(this, 'message', { get: () => this.#localized(), configurable: true });
  }

  #localized(): string {
    const t = getT('client');
    const own = this.#own;
    if (own) return 'status' in own ? t(own.key, { status: own.status }) : t(own.key);
    const key = `code.${this.code}`;
    const language = getLanguage();
    if (language === 'en' || !this.code || !t.has(key)) return this.serverMessage;
    return translate(language, 'client', key, { detail: this.serverMessage });
  }
}

type Method = 'GET' | 'POST' | 'DELETE';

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
    throw new ApiError(0, 'The Studio server cannot be reached.', undefined, { key: 'error.network' });
  }
  if (response.status === 401) {
    useConnection.getState().setSession('expired');
    throw new ApiError(401, 'Session expired', 'session', { key: 'error.session' });
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiError(response.status, `Unexpected answer from the server (${response.status}).`, undefined, {
        key: 'error.badAnswer',
        status: response.status
      });
    }
  }
  if (!response.ok) {
    const err = (data ?? {}) as { error?: string; code?: string };
    throw err.error
      ? new ApiError(response.status, err.error, err.code)
      : new ApiError(response.status, `Request failed (${response.status}).`, err.code, {
          key: 'error.failed',
          status: response.status
        });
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
  /** What the npm registry says of a package outside the official list (read by the server; refused offline). */
  packageMetadata: (spec: string, signal?: AbortSignal) =>
    request<PackageMetadata>('POST', '/api/modules/package', { spec }, signal),
  /** Starts `runnerty add <name>@<version>` for a package outside the list, after its metadata was shown. */
  addPackage: (body: PackageAddRequest) => request<ModuleAddJob>('POST', '/api/modules/add-package', body),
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
    request<RunSnapshot>('POST', `/api/runs/${encodeURIComponent(id)}/stop`, force ? { force: true } : {}),
  /** The values a chain reads that nothing defines (`runnerty expr` of its processes, on disk). */
  chainReads: (chain: string, signal?: AbortSignal) =>
    request<ChainReads>('GET', `/api/chains/${encodeURIComponent(chain)}/reads`, undefined, signal),
  valueSets: (chain: string, signal?: AbortSignal) =>
    request<ValueSetList>('GET', `/api/value-sets?${new URLSearchParams({ chain })}`, undefined, signal),
  saveValueSet: (body: ValueSetSaveRequest) => request<ValueSetList>('POST', '/api/value-sets', body),
  deleteValueSet: (chain: string, name: string) =>
    request<ValueSetList>('DELETE', `/api/value-sets?${new URLSearchParams({ chain, name })}`),
  /** Tests the connection of a declared executor (it contacts the real server). */
  testConnection: (executor: string) => request<ConnectionTestResult>('POST', '/api/connections/test', { executor })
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
