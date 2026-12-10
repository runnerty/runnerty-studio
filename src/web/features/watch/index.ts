// Read-only watch of a running instance of the project, through its HTTP API. Import from here.
export { WatchPage } from './WatchPage.tsx';
export { useWatchStore } from './store.ts';
export type { WatchState } from './store.ts';
export { chainStatusView, mapWatchedProcess, watchOverlay } from './model.ts';
