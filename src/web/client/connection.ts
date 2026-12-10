import { create } from 'zustand';

/**
 * The state of the link with the Studio server: the session (cookie) and the event stream.
 * `expired` replaces the whole app with "Session expired" (a 401 cannot be fixed from the page).
 */
export interface ConnectionState {
  session: 'starting' | 'ok' | 'expired' | 'unreachable';
  /** Event stream: `connecting` the first time, `open`, `disconnected` while retrying (with the next attempt). */
  events: 'connecting' | 'open' | 'disconnected';
  retryAt: number | null;
  studioVersion: string | null;
  setSession: (session: ConnectionState['session']) => void;
}

export const useConnection = create<ConnectionState>(set => ({
  session: 'starting',
  events: 'connecting',
  retryAt: null,
  studioVersion: null,
  setSession: session => set({ session })
}));
