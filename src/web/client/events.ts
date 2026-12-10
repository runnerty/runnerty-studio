import type { StudioEvent } from '../../shared/api.ts';
import { useConnection } from './connection.ts';

type Listener = (event: StudioEvent) => void;
type ReconnectListener = () => void;

const listeners = new Set<Listener>();
const reconnectListeners = new Set<ReconnectListener>();

/** Listen to every event of the stream. Returns the unsubscribe function. */
export function onStudioEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called when the stream comes back after a cut: whatever happened meanwhile was missed, reload. */
export function onReconnect(listener: ReconnectListener): () => void {
  reconnectListeners.add(listener);
  return () => reconnectListeners.delete(listener);
}

const BACKOFF = [1000, 2000, 4000, 8000, 15000];

let source: EventSource | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;
let everOpened = false;
let stopped = false;

/**
 * Opens /api/events and keeps it open: on an error the stream is closed and opened again with a growing delay
 * (1 s … 15 s), and the connection state shows "disconnected" meanwhile. Each `data:` line is one StudioEvent.
 */
export function connectEvents(): () => void {
  stopped = false;
  open();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    source?.close();
    source = null;
  };
}

function open(): void {
  if (stopped) return;
  const es = new EventSource('/api/events', { withCredentials: true });
  source = es;
  es.onopen = () => {
    const wasCut = everOpened && attempt > 0;
    attempt = 0;
    everOpened = true;
    useConnection.setState({ events: 'open', retryAt: null });
    if (wasCut) reconnectListeners.forEach(fn => fn());
  };
  es.onmessage = message => {
    let event: StudioEvent;
    try {
      event = JSON.parse(message.data) as StudioEvent;
    } catch {
      return;
    }
    if (event.type === 'hello') useConnection.setState({ studioVersion: event.studio });
    listeners.forEach(fn => fn(event));
  };
  es.onerror = () => {
    es.close();
    if (source === es) source = null;
    if (stopped) return;
    const delay = BACKOFF[Math.min(attempt, BACKOFF.length - 1)];
    attempt++;
    useConnection.setState({ events: 'disconnected', retryAt: Date.now() + delay });
    timer = setTimeout(open, delay);
  };
}

/** Try now instead of waiting for the next attempt. */
export function reconnectNow(): void {
  if (timer) clearTimeout(timer);
  source?.close();
  source = null;
  open();
}
