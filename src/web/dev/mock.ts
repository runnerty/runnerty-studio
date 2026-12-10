/**
 * A mock of the Studio server for development and screenshots: `VITE_MOCK=1 vite`. Loaded only then (main.tsx
 * imports it behind `import.meta.env.VITE_MOCK === '1'`, so a production build drops it).
 *
 * It answers every route of src/shared/api.ts from the demo fixture (test/fixtures/demo) held in memory:
 * documents, validate (JSON errors of drafts + a fixed set of diagnostics so Problems is not empty), save (with
 * hash conflicts and the validation refusal), inspect (a snapshot of the real CLI's answer), explain (next
 * occurrences computed from the cron rules of the chain files), functions (snapshot) and a fake event stream.
 *
 * From the browser console: `__studioMock.touch('chains/orders-pipeline.json')` simulates a change made outside,
 * `__studioMock.remove(id)`, `__studioMock.disconnect(ms)`, `__studioMock.expire()`.
 */
import type {
  Diagnostic,
  ExplainResult,
  ExplainTrigger,
  FileDoc,
  FileKind,
  InspectResult,
  ProjectInfo,
  SaveRequest,
  SaveResult,
  StudioEvent,
  ValidateRequest,
  ValidateResult
} from '../../shared/api.ts';
import { TESTED_ENGINE_VERSION } from '../../shared/api.ts';
import inspectSnapshot from './data/inspect.json';
import functionsSnapshot from './data/functions.json';
import { nextOccurrences } from './cron.ts';
import { installMockRuns } from './mock-runs.ts';

const ROOT = '/projects/demo';

const raw = import.meta.glob('../../../test/fixtures/demo/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

function kindOf(id: string): FileKind | null {
  if (id === 'config.json') return 'config';
  if (id === 'plan.json') return 'plan';
  if (id.startsWith('chains/')) return 'chain';
  if (id.startsWith('tests/') && id.endsWith('.test.json')) return 'test';
  return null;
}

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0;
  for (const b of data) h = (h * 31 + b) >>> 0;
  return h.toString(16);
}

const files = new Map<string, FileDoc>();
const order = ['config.json', 'plan.json'];

async function init(): Promise<void> {
  const entries = Object.entries(raw)
    .map(([path, text]) => ({ id: path.replace(/^.*test\/fixtures\/demo\//, ''), text }))
    .filter(e => kindOf(e.id) !== null);
  const plan = JSON.parse(entries.find(e => e.id === 'plan.json')?.text ?? '{"chains":[]}') as {
    chains: { chain_path: string }[];
  };
  for (const c of plan.chains) order.push(c.chain_path);
  for (const e of entries) if (!order.includes(e.id)) order.push(e.id);
  for (const e of entries) await putFile(e.id, e.text);
}

async function putFile(id: string, text: string): Promise<FileDoc> {
  const kind = kindOf(id) as FileKind;
  const doc: FileDoc = {
    id,
    path: `${ROOT}/${id}`,
    kind,
    writable: kind !== 'test',
    readOnlyReason: kind === 'test' ? 'Tests are read only in this version of the Studio.' : undefined,
    text,
    hash: await sha256(text),
    prettierStable: true,
    eol: '\n'
  };
  files.set(id, doc);
  return doc;
}

function docs(): FileDoc[] {
  return order.filter(id => files.has(id)).map(id => files.get(id) as FileDoc);
}

// ───────────────────────────── Project ─────────────────────────────

const project: ProjectInfo = {
  root: ROOT,
  name: 'runnerty-4-demo',
  configFile: 'config.json',
  planFile: 'plan.json',
  engine: { version: '4.0.0-alpha.1', tested: false, testedVersion: TESTED_ENGINE_VERSION },
  node: '24.15.0',
  studio: '0.1.0',
  env: {
    file: '.env',
    names: [
      { name: 'MYSQL_HOST', set: true },
      { name: 'MYSQL_PORT', set: true },
      { name: 'MYSQL_USER', set: true },
      { name: 'MYSQL_PASSWORD', set: true },
      { name: 'MYSQL_DATABASE', set: true },
      { name: 'WEBHOOK_PORT', set: false },
      { name: 'WEBHOOK_APIKEY', set: false }
    ]
  },
  modules: [
    ['@runnerty/executor-shell', 'executor'],
    ['@runnerty/executor-wait', 'executor'],
    ['@runnerty/executor-js', 'executor'],
    ['@runnerty/executor-json2csv', 'executor'],
    ['@runnerty/executor-mysql', 'executor'],
    ['@runnerty/notifier-console', 'notifier'],
    ['@runnerty/trigger-schedule', 'trigger'],
    ['@runnerty/trigger-server', 'trigger']
  ].map(([name, kind]) => ({
    name,
    type: name.replace('@runnerty/', '@runnerty-'),
    kind: kind as 'executor' | 'notifier' | 'trigger',
    version: '4.0.0-alpha.0',
    schema: {}
  })),
  engineSchemas: {},
  run: { supported: true }
};

// ───────────────────────────── Diagnostics ─────────────────────────────

const baseDiagnostics: Diagnostic[] = [
  {
    level: 'error',
    code: 'config',
    file: `${ROOT}/config.json`,
    fileId: 'config.json',
    path: 'general.servers[0].port',
    message:
      'Invalid servers config - server webhooks: port "" is not a port (a number from 1 to 65535). If it is an @ENV, check that the variable is set.'
  },
  {
    level: 'warning',
    code: 'notification-never-sent',
    file: `${ROOT}/chains/retries-and-timeouts.json`,
    fileId: 'chains/retries-and-timeouts.json',
    chain: 'RETRIES_AND_TIMEOUTS',
    process: 'SLOW',
    path: 'notifications.on_fail',
    message: 'on_fail is an empty list: SLOW fails without any notification (the default of config.json is silenced).',
    suggestion: 'Remove the empty list to inherit the default notification of config.json.'
  },
  {
    level: 'warning',
    code: 'when',
    file: `${ROOT}/chains/orders-pipeline.json`,
    fileId: 'chains/orders-pipeline.json',
    chain: 'ORDERS_PIPELINE',
    process: 'REPORT',
    path: 'when',
    message:
      'When there are no pending orders REPORT is ignored, and RECORD_RUN, which depends on its end, is ignored too.',
    suggestion: 'Use {"$finalized": "REPORT"} in RECORD_RUN if it must record every run.'
  },
  {
    level: 'info',
    code: 'queue-limit',
    file: `${ROOT}/config.json`,
    fileId: 'config.json',
    path: 'general.queues.concurrency.shop_db',
    message:
      'The queue "shop_db" runs one chain at a time: ORDERS_PIPELINE, STOCK_ALERTS and DEMO_RESET wait for each other.'
  }
];

function jsonError(id: string, text: string): Diagnostic | null {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    const kind = kindOf(id);
    return {
      level: 'error',
      code: kind === 'chain' ? 'invalid-chain' : kind === 'plan' ? 'invalid-plan' : 'config',
      file: `${ROOT}/${id}`,
      fileId: id,
      message: `${id} is not valid JSON: ${(error as Error).message}`
    };
  }
}

function validate(drafts: { id: string; text: string }[]): Diagnostic[] {
  const out = [...baseDiagnostics];
  for (const draft of drafts) {
    const error = jsonError(draft.id, draft.text);
    if (error) out.unshift(error);
  }
  return out;
}

// ───────────────────────────── inspect / explain ─────────────────────────────

function inspect(): InspectResult {
  const result = structuredClone(inspectSnapshot) as InspectResult;
  for (const chain of result.chains) {
    if (chain.file) chain.fileId = chain.file.replace(`${ROOT}/`, '');
  }
  return result;
}

interface ChainJson {
  id?: string;
  disable?: boolean;
  triggers?: {
    id?: string;
    schedule_interval?: { rule?: string; tz?: string } | string;
    deadline?: string;
    server?: { id?: string; path?: string; method?: string };
  }[];
  depends_chains?: unknown;
}

function chainJson(id: string): { chain: ChainJson; fileId: string } | null {
  for (const doc of files.values()) {
    if (doc.kind !== 'chain') continue;
    try {
      const data = JSON.parse(doc.text) as ChainJson;
      if (data.id === id) return { chain: data, fileId: doc.id };
    } catch {
      // a broken file has no chain to explain
    }
  }
  return null;
}

/** A disallow calendar of the mock, so the Schedules screen shows a skipped occurrence. */
const HOLIDAYS = ['2026-12-25', '2027-01-01', '2027-01-06'];

function explain(chainId: string, next: number): ExplainResult {
  const requested = Math.min(Math.max(1, next), 100);
  const found = chainJson(chainId);
  if (!found)
    return {
      chain: chainId,
      diagnostics: [],
      depends_chains: [],
      triggers: [],
      requested,
      limit: 100,
      error: `There is no chain ${chainId} in the plan.`
    };
  const { chain, fileId } = found;
  const triggers: ExplainTrigger[] = (chain.triggers ?? []).map(t => {
    if (t.schedule_interval) {
      const rule = typeof t.schedule_interval === 'string' ? t.schedule_interval : (t.schedule_interval.rule ?? '');
      const tz = typeof t.schedule_interval === 'string' ? undefined : t.schedule_interval.tz;
      const occurrences = nextOccurrences(rule, tz ?? 'UTC', requested).map(at => {
        const day = new Intl.DateTimeFormat('en-CA', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(at);
        const holiday = chainId === 'STOCK_ALERTS' && HOLIDAYS.includes(day);
        return {
          at: at.toISOString(),
          runs: !holiday,
          reasons: holiday ? ['the date is in the calendar "holidays" (disallow)'] : []
        };
      });
      return {
        id: t.id ?? 'schedule',
        description: `schedule ${rule}${tz ? ` (${tz})` : ''}${t.deadline ? `, deadline ${t.deadline}` : ''}`,
        kind: 'schedule',
        manager: 'scheduler',
        durable_recovery: true,
        missed: 'last',
        missed_max_age_ms: 86_400_000,
        occurrences
      };
    }
    if (t.server) {
      return {
        id: t.id ?? 'server',
        description: `server ${(t.server.method ?? 'post').toUpperCase()} ${t.server.id ?? ''}${t.server.path ?? ''}`,
        kind: 'server',
        note: 'It does not depend on the date: it starts the chain when it receives its event.'
      };
    }
    return { id: t.id ?? 'trigger', description: `trigger ${t.id}`, kind: 'other' };
  });
  return {
    chain: chainId,
    diagnostics: [],
    file: `${ROOT}/${fileId}`,
    disabled: chain.disable === true,
    depends_chains: [],
    triggers,
    requested,
    limit: 100
  };
}

// ───────────────────────────── Save ─────────────────────────────

async function save(body: SaveRequest): Promise<SaveResult> {
  const conflicts = body.files
    .filter(f => files.get(f.id)?.hash !== f.baseHash)
    .map(f => ({ id: f.id, diskHash: files.get(f.id)?.hash ?? null }));
  if (conflicts.length) return { ok: false, reason: 'conflict', conflicts };
  const before = validate([]);
  const after = validate(body.files);
  const newErrors = after.filter(d => d.level === 'error' && !before.some(b => b.message === d.message));
  if (newErrors.length && !body.force) return { ok: false, reason: 'validation', newErrors, diagnostics: after };
  const written: FileDoc[] = [];
  for (const f of body.files) written.push(await putFile(f.id, f.text));
  setTimeout(() => emit({ type: 'files', changed: written, removed: [] }), 30);
  return { ok: true, files: written, diagnostics: validate([]) };
}

// ───────────────────────────── fetch ─────────────────────────────

let expired = false;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function handle(method: string, url: URL, body: unknown): Promise<Response> {
  const path = url.pathname;
  if (path === '/api/session' && method === 'POST') {
    expired = false;
    return new Response(null, { status: 204 });
  }
  if (expired) return json({ error: 'Session expired', code: 'session' }, 401);
  await wait(path === '/api/validate' ? 260 : 90 + Math.random() * 120);
  if (path === '/api/project') return json(project);
  if (path === '/api/documents') return json({ files: docs() });
  if (path === '/api/validate') {
    const drafts = (body as ValidateRequest).drafts ?? [];
    const result: ValidateResult = { diagnostics: validate(drafts), chains: 8, processes: 23 };
    return json(result);
  }
  if (path === '/api/save') return json(await save(body as SaveRequest));
  if (path === '/api/inspect') return json(inspect());
  if (path === '/api/explain') {
    return json(explain(url.searchParams.get('chain') ?? '', Number(url.searchParams.get('next') ?? 20)));
  }
  if (path === '/api/functions') return json(functionsSnapshot);
  if (path === '/api/expr') return json({ items: [], error: 'Not available in the mock.' });
  if (path === '/api/runs' && method === 'GET') return json({ runs: [] });
  if (path.startsWith('/api/runs')) return json({ error: 'Runs are not available in the mock.' }, 501);
  return json({ error: `No route ${method} ${path}` }, 404);
}

const realFetch = window.fetch.bind(window);
const ready = init();

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    window.location.href
  );
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  await ready;
  if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
  return handle(method, url, body);
};

// ───────────────────────────── Event stream ─────────────────────────────

const sources = new Set<MockEventSource>();
let down = false;

function emit(event: StudioEvent): void {
  for (const s of sources) s.deliver(event);
}

class MockEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly url: string;
  readonly withCredentials: boolean;
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  constructor(url: string | URL, init?: EventSourceInit) {
    super();
    this.url = String(url);
    this.withCredentials = Boolean(init?.withCredentials);
    setTimeout(() => {
      if (this.readyState === 2) return;
      if (down || expired) {
        this.readyState = 2;
        this.onerror?.(new Event('error'));
        return;
      }
      this.readyState = 1;
      sources.add(this);
      this.onopen?.(new Event('open'));
      this.deliver({ type: 'hello', studio: project.studio });
    }, 150);
  }

  deliver(event: StudioEvent): void {
    if (this.readyState !== 1) return;
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) }));
  }

  fail(): void {
    this.readyState = 2;
    sources.delete(this);
    this.onerror?.(new Event('error'));
  }

  close(): void {
    this.readyState = 2;
    sources.delete(this);
  }
}

if (new URL(window.location.href).pathname.startsWith('/api/events') === false) {
  (window as unknown as { EventSource: unknown }).EventSource = MockEventSource;
}

const controls = {
  /** Simulates an edit made outside the Studio: appends a space at the end of the file (or sets `text`). */
  async touch(id: string, text?: string) {
    const doc = files.get(id);
    if (!doc) return `no file ${id}`;
    const next = await putFile(id, text ?? doc.text.replace(/\n?$/, ' \n'));
    emit({ type: 'files', changed: [next], removed: [] });
    return next.hash;
  },
  remove(id: string) {
    files.delete(id);
    emit({ type: 'files', changed: [], removed: [id] });
  },
  /** Cuts the event stream for `ms` milliseconds. */
  disconnect(ms = 5000) {
    down = true;
    for (const s of [...sources]) s.fail();
    setTimeout(() => (down = false), ms);
  },
  expire() {
    expired = true;
    for (const s of [...sources]) s.fail();
  },
  emit
};

(window as unknown as { __studioMock: typeof controls }).__studioMock = controls;
installMockRuns(emit);
console.info('[studio] mock API active');
