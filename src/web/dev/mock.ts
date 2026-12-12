/**
 * A mock of the Studio server for development and screenshots: `VITE_MOCK=1 vite`. Loaded only then (main.tsx
 * imports it behind `import.meta.env.VITE_MOCK === '1'`, so a production build drops it).
 *
 * It answers every route of src/shared/api.ts from the demo fixture (test/fixtures/demo) held in memory:
 * documents, validate (JSON errors of the drafts, new files included, + a fixed set of diagnostics so Problems is
 * not empty), save (writes, creates and removes in one go, with hash conflicts — also for a new file whose path
 * exists and a removed file that changed — and the validation refusal), inspect (a snapshot of the real CLI's
 * answer: drafts are ignored), explain (next occurrences computed from the cron rules of the chain files, of the
 * draft set for POST), tests (faked: see `runTests`), the module catalog (catalog/modules.json of this repo), a
 * scripted `runnerty add` job through the fake event stream, functions (snapshot) and a fake event stream.
 * The modules carry the real `schema` of the @runnerty packages installed in this repo, so forms look right.
 *
 * From the browser console: `__studioMock.touch('chains/orders-pipeline.json')` simulates a change made outside,
 * `__studioMock.create(id, text)` a file that appears, `__studioMock.remove(id)`, `__studioMock.disconnect(ms)`,
 * `__studioMock.expire()`. `__studio` (mock only) is the document store, for scripted checks.
 */
import type {
  CatalogModule,
  Diagnostic,
  DraftSet,
  ExplainRequest,
  ExplainResult,
  ExplainTrigger,
  FileDoc,
  FileKind,
  InspectResult,
  JsonSchema,
  LogLine,
  ModuleAddJob,
  ModuleAddRequest,
  ModuleCatalog,
  ModuleKind,
  ProjectInfo,
  SaveRequest,
  SaveResult,
  StudioEvent,
  TestCaseResult,
  TestRunRequest,
  TestRunResult,
  ValidateRequest,
  ValidateResult
} from '../../shared/api.ts';
import { TESTED_ENGINE_VERSION } from '../../shared/api.ts';
import inspectSnapshot from './data/inspect.json';
import functionsSnapshot from './data/functions.json';
import { nextOccurrences } from './cron.ts';
import { installMockRuns } from './mock-runs.ts';
import { installMockWatch } from './mock-watch.ts';
import { installMockSchedules } from './mock-schedules.ts';
import { installMockTests } from './mock-tests.ts';
import { useDocuments } from '../store/documents.ts';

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
    writable: true,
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

/** The schema.json of the @runnerty modules installed in this repo (devDependencies), as the server reads them. */
const schemas = import.meta.glob('../../../node_modules/@runnerty/*/schema.json', {
  import: 'default',
  eager: true
}) as Record<string, { definitions?: { config?: JsonSchema; params?: JsonSchema } }>;

function moduleSchema(name: string): { config?: JsonSchema; params?: JsonSchema } {
  const entry = Object.entries(schemas).find(([path]) => path.endsWith(`/${name}/schema.json`));
  const definitions = entry?.[1].definitions;
  return definitions?.config && definitions.params ? { config: definitions.config, params: definitions.params } : {};
}

const project: ProjectInfo = {
  root: ROOT,
  name: 'runnerty-4-demo',
  configFile: 'config.json',
  planFile: 'plan.json',
  engine: {
    version: '4.0.0-alpha.1',
    tested: false,
    testedVersion: TESTED_ENGINE_VERSION,
    source: 'project',
    location: '/home/dev/orders/node_modules/runnerty'
  },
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
    schema: moduleSchema(name)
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

function validate(drafts: { id: string; text: string }[], removed: string[] = []): Diagnostic[] {
  const out = [...baseDiagnostics];
  for (const draft of drafts) {
    const error = jsonError(draft.id, draft.text);
    if (error) out.unshift(error);
  }
  // A removed chain file that the plan (as drafted) still names: the error validate would give.
  const planText = drafts.find(d => d.id === 'plan.json')?.text ?? files.get('plan.json')?.text ?? '';
  for (const id of removed) {
    if (planText.includes(`"${id}"`))
      out.unshift({
        level: 'error',
        code: 'invalid-plan',
        file: `${ROOT}/plan.json`,
        fileId: 'plan.json',
        message: `The plan names ${id}, which this change removes.`
      });
  }
  return out;
}

/** The texts of the project with a draft set applied (new files in, removed files out). */
function view(set: DraftSet = {}): Map<string, string> {
  const out = new Map<string, string>();
  for (const doc of docs()) if (!set.removed?.includes(doc.id)) out.set(doc.id, doc.text);
  for (const draft of set.drafts ?? []) out.set(draft.id, draft.text);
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

function chainJson(id: string, texts: Map<string, string> = view()): { chain: ChainJson; fileId: string } | null {
  for (const [fileId, text] of texts) {
    if (kindOf(fileId) !== 'chain') continue;
    try {
      const data = JSON.parse(text) as ChainJson;
      if (data.id === id) return { chain: data, fileId };
    } catch {
      // a broken file has no chain to explain
    }
  }
  return null;
}

/** A disallow calendar of the mock, so the Schedules screen shows a skipped occurrence. */
const HOLIDAYS = ['2026-12-25', '2027-01-01', '2027-01-06'];

function explain(chainId: string, next: number, set?: DraftSet): ExplainResult {
  const requested = Math.min(Math.max(1, next), 100);
  const found = chainJson(chainId, view(set));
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
  const remove = body.remove ?? [];
  const conflicts = [
    ...body.files
      .filter(f => (files.get(f.id)?.hash ?? null) !== f.baseHash)
      .map(f => ({ id: f.id, diskHash: files.get(f.id)?.hash ?? null })),
    ...remove
      .filter(r => files.get(r.id)?.hash !== r.baseHash)
      .map(r => ({ id: r.id, diskHash: files.get(r.id)?.hash ?? null }))
  ];
  if (conflicts.length) return { ok: false, reason: 'conflict', conflicts };
  const before = validate([]);
  const after = validate(
    body.files,
    remove.map(r => r.id)
  );
  const newErrors = after.filter(d => d.level === 'error' && !before.some(b => b.message === d.message));
  if (newErrors.length && !body.force) return { ok: false, reason: 'validation', newErrors, diagnostics: after };
  const written: FileDoc[] = [];
  for (const f of body.files) {
    if (!order.includes(f.id)) order.push(f.id);
    written.push(await putFile(f.id, f.text));
  }
  for (const r of remove) files.delete(r.id);
  const removed = remove.map(r => r.id);
  setTimeout(() => emit({ type: 'files', changed: written, removed }), 30);
  return { ok: true, files: written, removed, diagnostics: validate([]) };
}

// ───────────────────────────── Tests (faked) ─────────────────────────────

interface TestFileJson {
  chain?: string;
  simulate?: Record<string, unknown>;
  tests?: { name: string; simulate?: Record<string, unknown>; expect?: { processes?: Record<string, unknown> } }[];
}

/** Ids of every process of a chain: `processes`, `sequence` steps (also parallel ones) and for_each rows. */
function processIds(value: unknown, out: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) processIds(item, out);
    return out;
  }
  if (!value || typeof value !== 'object') return out;
  const node = value as { id?: unknown; processes?: unknown; sequence?: unknown; for_each?: { processes?: unknown } };
  if (typeof node.id === 'string') out.add(node.id);
  processIds(node.processes, out);
  processIds(node.sequence, out);
  processIds(node.for_each?.processes, out);
  return out;
}

/**
 * Fakes `runnerty test`: every case of the test files passes, unless it names a process (in `simulate` or
 * `expect.processes`) that its chain, as drafted, no longer has (a process renamed or deleted without its test).
 * Nothing is run.
 */
function runTests(body: TestRunRequest): TestRunResult {
  const texts = view(body);
  const tests: TestCaseResult[] = [];
  for (const [fileId, text] of texts) {
    if (kindOf(fileId) !== 'test' || (body.files && !body.files.includes(fileId))) continue;
    let data: TestFileJson;
    try {
      data = JSON.parse(text) as TestFileJson;
    } catch (error) {
      tests.push({
        file: `${ROOT}/${fileId}`,
        fileId,
        name: fileId,
        passed: false,
        failures: [],
        error: String(error)
      });
      continue;
    }
    const chain = data.chain ? chainJson(data.chain, texts) : null;
    const top = chain?.chain as { processes?: unknown; sequence?: unknown } | undefined;
    const ids = processIds([top?.processes, top?.sequence], new Set());
    for (const c of data.tests ?? []) {
      if (body.name && !c.name.includes(body.name)) continue;
      const named = new Set([
        ...Object.keys(data.simulate ?? {}),
        ...Object.keys(c.simulate ?? {}),
        ...Object.keys(c.expect?.processes ?? {})
      ]);
      const failures = chain
        ? [...named].filter(id => !ids.has(id)).map(id => `process ${id} is not in chain ${data.chain}`)
        : [`there is no chain ${data.chain} in the plan`];
      tests.push({ file: `${ROOT}/${fileId}`, fileId, name: c.name, passed: !failures.length, failures });
    }
  }
  const passed = tests.filter(t => t.passed).length;
  return { tests, passed, failed: tests.length - passed, skipped: 0 };
}

// ───────────────────────────── Modules: catalog and add ─────────────────────────────

interface CatalogEntry {
  name: string;
  title: string;
  description: string;
  repository: string;
  docs?: string;
  tags?: string[];
  runnerty: Record<string, { tag: string; range: string; status?: 'stable' | 'beta' | 'alpha' }>;
  deprecated?: string;
}
type CatalogFile = { executors: CatalogEntry[]; notifiers: CatalogEntry[]; triggers: CatalogEntry[] };

const catalogFiles = import.meta.glob('../../../catalog/modules.json', { import: 'default', eager: true }) as Record<
  string,
  CatalogFile
>;

/** Used when catalog/modules.json is not there (yet). */
const fallbackCatalog: CatalogFile = {
  executors: [
    {
      name: '@runnerty/executor-shell',
      title: 'Shell',
      description: 'Runs shell commands on this machine or on a remote one over SSH.',
      repository: 'https://github.com/runnerty/executor-shell',
      tags: ['shell', 'ssh'],
      runnerty: {
        '4': { tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' },
        '3': { tag: 'latest', range: '^3.x' }
      }
    },
    {
      name: '@runnerty/executor-http',
      title: 'HTTP',
      description: 'Calls HTTP APIs and saves their answers.',
      repository: 'https://github.com/runnerty/executor-http',
      tags: ['http'],
      runnerty: {
        '4': { tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' },
        '3': { tag: 'latest', range: '^3.x' }
      }
    }
  ],
  notifiers: [
    {
      name: '@runnerty/notifier-console',
      title: 'Console',
      description: 'Writes notifications to the console.',
      repository: 'https://github.com/runnerty/notifier-console',
      tags: ['console'],
      runnerty: { '4': { tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' } }
    }
  ],
  triggers: [
    {
      name: '@runnerty/trigger-schedule',
      title: 'Schedule',
      description: 'Starts chains on a cron schedule.',
      repository: 'https://github.com/runnerty/trigger-schedule',
      tags: ['cron'],
      runnerty: { '4': { tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' } }
    }
  ]
};

function catalog(): ModuleCatalog {
  const source = Object.values(catalogFiles)[0] ?? fallbackCatalog;
  const kinds: [keyof CatalogFile, CatalogModule['kind']][] = [
    ['executors', 'executor'],
    ['notifiers', 'notifier'],
    ['triggers', 'trigger']
  ];
  const modules = kinds.flatMap(([group, kind]) =>
    (source[group] ?? []).map<CatalogModule>(entry => {
      const installed = project.modules.find(m => m.name === entry.name);
      return {
        name: entry.name,
        kind,
        title: entry.title,
        description: entry.description,
        repository: entry.repository,
        docs: entry.docs,
        tags: entry.tags ?? [],
        majors: Object.keys(entry.runnerty)
          .map(Number)
          .sort((a, b) => a - b),
        support: entry.runnerty['4'],
        deprecated: entry.deprecated,
        installed: Boolean(installed),
        installedVersion: installed?.version
      };
    })
  );
  return { modules, major: 4, source: 'bundled' };
}

const addJobs = new Map<string, ModuleAddJob & { log: LogLine[] }>();
let addSeq = 0;

/**
 * A scripted `runnerty add`: a few lines of npm over ~2.5 s, then the module is "installed" (it joins the
 * project's modules, a `project` event follows). A name with `fail` in it fails.
 */
function addModule(body: ModuleAddRequest): ModuleAddJob {
  const id = `add-${++addSeq}`;
  const fails = body.name.includes('fail');
  const job: ModuleAddJob & { log: LogLine[] } = {
    id,
    name: body.name,
    command: `npx runnerty add ${body.name}${body.scaffold ? '' : ' --without_scaffold'}`,
    status: 'running',
    startedAt: new Date().toISOString(),
    log: []
  };
  addJobs.set(id, job);
  const script = [
    `Adding ${body.name} to ${project.name}`,
    `npm install ${body.name}@next`,
    fails ? `npm error 404 Not Found - GET https://registry.npmjs.org/${body.name}` : `added 4 packages in 2s`,
    fails ? 'runnerty add failed' : `${body.name} added`
  ];
  script.forEach((text, i) =>
    setTimeout(
      () => {
        const line: LogLine = {
          seq: job.log.length + 1,
          at: new Date().toISOString(),
          stream: fails && i >= 2 ? 'stderr' : 'stdout',
          text
        };
        job.log.push(line);
        emit({ type: 'module-add-log', id, lines: [line] });
        if (i === script.length - 1) {
          job.status = fails ? 'failed' : 'done';
          job.exitCode = fails ? 1 : 0;
          job.endedAt = new Date().toISOString();
          if (!fails && !project.modules.some(m => m.name === body.name)) {
            const kind = (/^@runnerty\/(executor|notifier|trigger)-/.exec(body.name)?.[1] ?? 'unknown') as ModuleKind;
            project.modules.push({
              name: body.name,
              type: body.name.replace('@runnerty/', '@runnerty-'),
              kind,
              version: '4.0.0-alpha.0',
              schema: moduleSchema(body.name)
            });
          }
          const { log: _log, ...withoutLog } = job;
          emit({ type: 'module-add', job: withoutLog });
          if (!fails) emit({ type: 'project' });
        }
      },
      600 * (i + 1)
    )
  );
  const { log: _log, ...withoutLog } = job;
  setTimeout(() => emit({ type: 'module-add', job: withoutLog }), 10);
  return withoutLog;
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
  if (path === '/api/env' && method === 'GET')
    return json({
      file: '.env',
      exists: true,
      fromFlag: false,
      writable: true,
      names: project.env.names,
      example: { file: '.env.example', exists: true, names: project.env.names.map(entry => entry.name) },
      gitignore: { exists: true, covers: true, line: '.env' }
    });
  if (path.startsWith('/api/env/')) return json({ error: 'The env file is not written in the mock.' }, 501);
  if (path === '/api/documents') return json({ files: docs() });
  if (path === '/api/validate') {
    const request = body as ValidateRequest;
    const result: ValidateResult = {
      diagnostics: validate(request.drafts ?? [], request.removed ?? []),
      chains: 8,
      processes: 23
    };
    return json(result);
  }
  if (path === '/api/save') return json(await save(body as SaveRequest));
  if (path === '/api/inspect') return json(inspect());
  if (path === '/api/explain' && method === 'POST') {
    const request = body as ExplainRequest;
    return json(explain(request.chain, request.next ?? 20, request));
  }
  if (path === '/api/explain') {
    return json(explain(url.searchParams.get('chain') ?? '', Number(url.searchParams.get('next') ?? 20)));
  }
  if (path === '/api/tests/run') {
    await wait(700);
    return json(runTests((body ?? {}) as TestRunRequest));
  }
  if (path === '/api/modules/catalog') return json(catalog());
  if (path === '/api/modules/add' && method === 'POST') {
    const request = body as ModuleAddRequest;
    if (!/^@?[a-z0-9][\w./-]*$/i.test(request?.name ?? '') || /[@:#]/.test(request.name.slice(1)))
      return json({ error: 'Give a package name, without a version.', code: 'invalid' }, 400);
    if ([...addJobs.values()].some(j => j.status === 'running'))
      return json({ error: 'Another module is being added.', code: 'busy' }, 409);
    return json(addModule(request));
  }
  if (path.startsWith('/api/modules/add/')) {
    const job = addJobs.get(decodeURIComponent(path.slice('/api/modules/add/'.length)));
    return job ? json(job) : json({ error: 'No such job.' }, 404);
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
  /** Simulates a file created outside the Studio. */
  async create(id: string, text = '{\n  "id": "FROM_OUTSIDE",\n  "processes": []\n}\n') {
    if (!order.includes(id)) order.push(id);
    const doc = await putFile(id, text);
    emit({ type: 'files', changed: [doc], removed: [] });
    return doc.hash;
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
// The document store, for scripted checks and screenshots (mock mode only).
(window as unknown as { __studio: typeof useDocuments }).__studio = useDocuments;
installMockRuns(emit);
installMockWatch(emit);
installMockSchedules(emit, view, ready);
installMockTests(view, ready);
console.info('[studio] mock API active');
