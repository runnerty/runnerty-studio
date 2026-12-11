/**
 * The routes of "Watching a running engine" (src/shared/api.ts), typed. GET and POST go through the app's own
 * `request`; DELETE, which it does not send, is made here the same way: same-origin cookies, the Studio header,
 * a 401 flips the app to "Session expired", a network failure is an ApiError with status 0.
 */
import { STUDIO_HEADER } from '../../../shared/api.ts';
import type { EngineConnectRequest, EngineWatch } from '../../../shared/api.ts';
import { ApiError, request } from '../../client/client.ts';
import { useConnection } from '../../client/connection.ts';

async function remove(path: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'DELETE',
      headers: { accept: 'application/json', [STUDIO_HEADER]: '1' },
      credentials: 'same-origin'
    });
  } catch {
    throw new ApiError(0, 'The Studio server cannot be reached.', undefined, { key: 'error.network' });
  }
  if (response.status === 401) {
    useConnection.getState().setSession('expired');
    throw new ApiError(401, 'Session expired', 'session', { key: 'error.session' });
  }
  if (response.ok) return;
  let err: { error?: string; code?: string } = {};
  try {
    err = (await response.json()) as typeof err;
  } catch {
    // not JSON: the status says it
  }
  if (err.error) throw new ApiError(response.status, err.error, err.code);
  throw new ApiError(response.status, `Request failed (${response.status}).`, err.code, {
    key: 'error.failed',
    status: response.status
  });
}

export const watchApi = {
  /** The current state of the watch, as the server last read it. */
  state: (signal?: AbortSignal) => request<EngineWatch>('GET', '/api/engine', undefined, signal),
  /** Connects to a running instance. The body carries the password once; nothing keeps it. */
  connect: (body: EngineConnectRequest) => request<EngineWatch>('POST', '/api/engine/connect', body),
  disconnect: () => remove('/api/engine/connect')
};
