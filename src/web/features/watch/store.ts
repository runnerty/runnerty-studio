/**
 * The watch of a running instance, as the Studio server reports it: `GET /api/engine` when the Watch page is first
 * shown (and on every `hello` after that), then every `engine` event. The store holds no credentials: the
 * password goes from the form straight into the connect request.
 */
import { create } from 'zustand';
import type { EngineConnectRequest, EngineWatch } from '../../../shared/api.ts';
import { errorMessage } from '../../client/client.ts';
import { onStudioEvent } from '../../client/events.ts';
import { watchApi } from './client.ts';

export interface WatchState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** Why the state could not be read from the Studio server. */
  error?: string;
  watch: EngineWatch | null;
  load(): Promise<void>;
  connect(body: EngineConnectRequest): Promise<EngineWatch>;
  disconnect(): Promise<void>;
  /** A state pushed by the server (`engine` event): it wins over a read still on its way. */
  receive(watch: EngineWatch): void;
}

export const useWatchStore = create<WatchState>((set, get) => {
  let seq = 0;
  return {
    status: 'idle',
    watch: null,

    async load() {
      const mine = ++seq;
      if (get().status !== 'ready') set({ status: 'loading' });
      try {
        const watch = await watchApi.state();
        if (mine !== seq) return;
        set({ status: 'ready', error: undefined, watch });
      } catch (error) {
        if (mine !== seq) return;
        set({ status: get().status === 'ready' ? 'ready' : 'error', error: errorMessage(error) });
      }
    },

    async connect(body) {
      const watch = await watchApi.connect(body);
      ++seq;
      set({ status: 'ready', error: undefined, watch });
      return watch;
    },

    async disconnect() {
      await watchApi.disconnect();
      ++seq;
      const target = get().watch?.target;
      set({ watch: { connected: false, chains: [], ...(target ? { target } : {}) } });
    },

    receive(watch) {
      ++seq;
      set({ status: 'ready', error: undefined, watch });
    }
  };
});

onStudioEvent(event => {
  const store = useWatchStore.getState();
  if (event.type === 'engine') store.receive(event.watch);
  else if (event.type === 'hello' && store.status !== 'idle') void store.load();
});
