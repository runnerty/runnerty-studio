/**
 * The watch of a running instance in the mock API (`VITE_MOCK=1`): `/api/engine*` answered as the real server does
 * (src/server/engine-watch.ts), with a scripted instance whose chains move every 2 s:
 *
 *   ORDERS_PIPELINE       a 24 s cycle: not running, then its processes one after another, then ended
 *                         (the for_each PER_ORDER is not listed by the API: it gets no state)
 *   STOCK_ALERTS          ended in error; SUMMARY did not run
 *   CUSTOMER_SEGMENTS     running for good
 *   RETRIES_AND_TIMEOUTS  running; SLOW reports a status the Studio does not know; CLOSE is not listed
 *   DEMO_RESET            not running, never started
 *   NIGHTLY_BACKUP        a chain of another plan: not in this project
 *
 * Login: any user; the password `wrong` is refused. `window.__studioMockWatch.lose()` makes the instance stop
 * answering, `.expire()` makes it refuse the token. Hooked from mock.ts with `installMockWatch(emit)`.
 */
import type { EngineConnectRequest, EngineWatch, StudioEvent, WatchedChain } from '../../shared/api.ts';

type Emit = (event: StudioEvent) => void;
type Process = WatchedChain['processes'][number];

const LOCAL_URL = /^(https?):\/\/(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?(\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)?$/i;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

let watch: EngineWatch = { connected: false, chains: [] };
let since = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let lastEmitted = '';

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** A process `stop` before `start`, `running` until `end`, then `end` (or `status`). */
function step(id: string, t: number, base: number, start: number, end: number, status = 'end'): Process {
  if (t < start) return { id, status: 'stop' };
  if (t < end) return { id, status: 'running', started_at: iso(base + start * 1000) };
  return { id, status, started_at: iso(base + start * 1000), ended_at: iso(base + end * 1000) };
}

function chains(now: number): WatchedChain[] {
  const elapsed = (now - since) / 1000;
  const t = elapsed % 24;
  const cycle = now - t * 1000;
  const orders: WatchedChain =
    t < 3
      ? {
          id: 'ORDERS_PIPELINE',
          name: 'Pending orders: score, approve and report',
          status: 'stop',
          processes: ['GET_PENDING', 'NOTHING_TO_DO', 'REPORT', 'RECORD_RUN'].map(id => ({ id, status: 'stop' }))
        }
      : {
          id: 'ORDERS_PIPELINE',
          name: 'Pending orders: score, approve and report',
          status: t < 16 ? 'running' : 'end',
          started_at: iso(cycle + 3000),
          ...(t >= 16 ? { ended_at: iso(cycle + 16_000) } : {}),
          processes: [
            step('GET_PENDING', t, cycle, 3, 6),
            t < 6 ? { id: 'NOTHING_TO_DO', status: 'stop' } : { id: 'NOTHING_TO_DO', status: 'ignored' },
            step('REPORT', t, cycle, 10, 13),
            step('RECORD_RUN', t, cycle, 13, 16)
          ]
        };
  const start = since - 95_000;
  return [
    orders,
    {
      id: 'STOCK_ALERTS',
      name: 'Low stock alerts',
      status: 'error',
      started_at: iso(start),
      ended_at: iso(start + 3000),
      processes: [
        { id: 'GET_LOW_STOCK', status: 'end', started_at: iso(start + 300), ended_at: iso(start + 800) },
        { id: 'SUMMARY', status: 'stop' }
      ]
    },
    {
      id: 'CUSTOMER_SEGMENTS',
      status: 'running',
      started_at: iso(start + 20_000),
      processes: [
        { id: 'GET_CUSTOMERS', status: 'running', started_at: iso(start + 20_400) },
        { id: 'SEGMENT', status: 'stop' },
        { id: 'TO_CSV', status: 'stop' },
        { id: 'SHOW', status: 'stop' }
      ]
    },
    {
      id: 'RETRIES_AND_TIMEOUTS',
      status: 'running',
      started_at: iso(start + 60_000),
      processes: [
        { id: 'FLAKY', status: elapsed % 8 < 4 ? 'running' : 'end', started_at: iso(start + 60_300) },
        { id: 'SLOW', status: 'paused', started_at: iso(start + 60_300) },
        { id: 'FALLBACK', status: 'stop' }
      ]
    },
    {
      id: 'DEMO_RESET',
      status: 'stop',
      processes: ['ORDERS_PENDING', 'REMOVE_WEBHOOK_ORDERS', 'EMPTY_RUNS', 'EMPTY_ALERTS'].map(id => ({
        id,
        status: 'stop'
      }))
    },
    {
      id: 'NIGHTLY_BACKUP',
      name: 'Backup of another plan',
      status: 'running',
      started_at: iso(start + 80_000),
      processes: [
        { id: 'DUMP', status: 'end', started_at: iso(start + 80_000), ended_at: iso(start + 84_000) },
        { id: 'UPLOAD', status: 'running', started_at: iso(start + 84_000) }
      ]
    }
  ];
}

function set(next: EngineWatch, emit: Emit): void {
  watch = next;
  const { readAt: _readAt, ...rest } = next;
  const key = JSON.stringify(rest);
  if (key === lastEmitted) return;
  lastEmitted = key;
  emit({ type: 'engine', watch: structuredClone(next) });
}

function stop(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}

function poll(emit: Emit): void {
  if (!watch.target) return;
  const now = Date.now();
  set({ connected: true, target: watch.target, readAt: iso(now), chains: chains(now) }, emit);
}

function connect(body: EngineConnectRequest, emit: Emit): Response {
  const hasUrl = Boolean(body.url);
  const hasSocket = Boolean(body.socketPath);
  if (hasUrl === hasSocket) return json({ error: 'Give either `url` or `socketPath`.', code: 'bad-target' }, 400);
  let target: string;
  if (hasUrl) {
    const match = LOCAL_URL.exec(String(body.url).trim());
    if (!match) {
      return json(
        {
          error:
            'Only a local engine can be watched: http(s)://127.0.0.1, localhost or [::1], with an optional port and base path.',
          code: 'not-local'
        },
        400
      );
    }
    const port = match[3] ?? (match[1] === 'https' ? '443' : '80');
    target = `${match[1].toLowerCase()}://${match[2].toLowerCase()}:${port}${(match[4] ?? '').replace(/\/+$/, '')}`;
  } else {
    if (!String(body.socketPath).startsWith('/')) {
      return json({ error: '`socketPath` must be an absolute path.', code: 'bad-target' }, 400);
    }
    target = String(body.socketPath);
  }
  if (!body.user) return json({ error: '`user` is required.', code: 'bad-request' }, 400);
  if (!body.password) return json({ error: '`password` is required.', code: 'bad-request' }, 400);
  stop();
  if (body.password === 'wrong') {
    set(
      {
        connected: false,
        target,
        chains: [],
        error: 'The engine refused the login: Unauthorized: wrong user or password.'
      },
      emit
    );
    return json(watch);
  }
  since = Date.now();
  watch = { connected: true, target, chains: [] };
  poll(emit);
  timer = setInterval(() => poll(emit), 2000);
  return json(watch);
}

export function installMockWatch(emit: Emit): void {
  const inner = window.fetch;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      window.location.href
    );
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/engine')) return inner(input, init);
    await new Promise(resolve => setTimeout(resolve, 60 + Math.random() * 90));
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.pathname === '/api/engine' && method === 'GET') return json(watch);
    if (url.pathname === '/api/engine/connect' && method === 'POST') {
      await new Promise(resolve => setTimeout(resolve, 300));
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as EngineConnectRequest) : null;
      if (!body) return json({ error: 'The body must be a JSON object.', code: 'bad-request' }, 400);
      return connect(body, emit);
    }
    if (url.pathname === '/api/engine/connect' && method === 'DELETE') {
      stop();
      set({ connected: false, chains: [] }, emit);
      return new Response(null, { status: 204 });
    }
    return json({ error: `No route ${method} ${url.pathname}` }, 404);
  };
  (window as unknown as { __studioMockWatch: unknown }).__studioMockWatch = {
    /** The instance stops answering (as when it is stopped). */
    lose() {
      if (!watch.target) return;
      stop();
      set(
        {
          connected: false,
          target: watch.target,
          chains: watch.chains,
          ...(watch.readAt ? { readAt: watch.readAt } : {}),
          error: `The engine does not answer: connect ECONNREFUSED ${watch.target.replace(/^https?:\/\//, '')}`
        },
        emit
      );
    },
    /** The instance refuses the token (it expired, or the instance restarted). */
    expire() {
      if (!watch.target) return;
      stop();
      set(
        {
          connected: false,
          target: watch.target,
          chains: watch.chains,
          error: 'The engine no longer accepts the session (the token expired, or the engine restarted): connect again.'
        },
        emit
      );
    }
  };
}
