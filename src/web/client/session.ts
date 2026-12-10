import { api, ApiError } from './client.ts';
import { useConnection } from './connection.ts';

/**
 * The session exchange at start. The CLI opens the browser with `?token=…`: it is traded for the session cookie
 * (POST /api/session) and removed from the URL at once (history.replaceState), so it does not stay in the
 * history or get copied. Without a token, the cookie may already be there: GET /api/project tells.
 */
export async function startSession(): Promise<void> {
  const { setSession } = useConnection.getState();
  const url = new URL(window.location.href);
  const token = url.searchParams.get('token');
  if (token) {
    url.searchParams.delete('token');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    try {
      await api.session(token);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setSession('expired');
        return;
      }
      setSession(error instanceof ApiError && error.status === 0 ? 'unreachable' : 'expired');
      return;
    }
  }
  setSession('ok');
}
