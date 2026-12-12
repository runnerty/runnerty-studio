import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  BackfillRequest,
  EngineConnectRequest,
  EnvExampleRequest,
  EnvFromExampleRequest,
  EnvGitignoreRequest,
  EnvValueRequest,
  ExplainRequest,
  ExprRequest,
  FileDoc,
  ModuleAddRequest,
  OccurrencesRequest,
  PackageAddRequest,
  PackageMetadata,
  PackageMetadataRequest,
  RecoverRequest,
  RunPreviewRequest,
  RunRequest,
  SaveRequest,
  SaveResult,
  StudioEvent,
  TestRunRequest
} from '../shared/api.ts';
import { Auth, newToken } from './auth.ts';
import { CatalogSource, majorOf, moduleCatalog, type CatalogOptions } from './catalog.ts';
import type { ProjectContext } from './context.ts';
import { loadDocuments, readFileDoc } from './documents.ts';
import { explain, expr, FunctionCatalog, inspect } from './engine.ts';
import { EngineWatcher, type EngineWatchOptions } from './engine-watch.ts';
import { EnvService } from './env.ts';
import type { AtomicWriteHooks } from './env-file.ts';
import { EventHub } from './events.ts';
import { checkPackageName, ModuleAdder, type ModuleAdderOptions } from './module-add.ts';
import { installedVersion } from './modules.ts';
import {
  describePackage,
  fetchPackument,
  parsePackageSpec,
  PROTECTED_PACKAGES,
  registryFor,
  type FetchFn,
  type PackageSpec
} from './npm-package.ts';
import { EnvRedactor, ProjectInfoSource, readEnvEntries, refreshPlanPath, STUDIO_VERSION } from './project.ts';
import { HttpError, readJsonBody, Router, sendError, sendJson, type RouteContext } from './router.ts';
import type { RunService } from './runs/service.ts';
import { prepareSave } from './save.ts';
import { SchedulerService, type SchedulerOptions } from './scheduler.ts';
import { ScheduleOccurrencesService, type OccurrencesOptions } from './schedules.ts';
import { removeStaleShadows } from './shadow.ts';
import { chainReads } from './reads.ts';
import { ConnectionTester, type ConnectionTesterOptions } from './runs/connection-test.ts';
import { serveStatic, defaultWebDir } from './static.ts';
import { runTests } from './tests.ts';
import { recoverInterruptedSaves, transactionalWrite, type Recovery, type TxHooks } from './txsave.ts';
import { draftSetOf, newErrors, Validator } from './validate.ts';
import { ValueSetStore } from './value-sets.ts';
import { ProjectWatcher } from './watch.ts';
import { isBadPort } from '../shared/bad-ports.ts';

export interface StudioServerOptions {
  project: ProjectContext;
  runs: RunService;
  /** Fixed token (STUDIO_TOKEN); a random one when not given. */
  token?: string;
  /** Port to try first (the next free one is used when it is busy); 0 for any. Default 4400. */
  port?: number;
  /** Origin of the Vite dev server that proxies /api. */
  devOrigin?: string;
  /** Folder of the built web app (default dist/web). */
  webDir?: string;
  /** Folder of the runnerty package (default: from project.runnertyBin). */
  runnertyPackageDir?: string;
  /** Debounce of the watcher, ms. */
  debounceMs?: number;
  /** Fault injection for the transactional save (tests). */
  txHooks?: TxHooks;
  /** Where the list of official modules comes from (`--offline`, `--catalog`; tests inject the fetch). */
  catalog?: CatalogOptions;
  /** `runnerty add` jobs (tests inject the spawn). */
  moduleAdd?: Pick<ModuleAdderOptions, 'spawn' | 'env' | 'timeoutMs' | 'maxLogLines'>;
  /** The npm registry read for a package outside the official list (tests inject the fetch). */
  registry?: { fetch?: FetchFn; timeoutMs?: number };
  /** Occurrences of a period (tests). */
  occurrences?: OccurrencesOptions;
  /** The registry of the durable scheduler (tests). */
  scheduler?: SchedulerOptions;
  /** The watch of a running engine (tests). */
  engineWatch?: EngineWatchOptions;
  /** Fault injection for the writes of the env file, .env.example and .gitignore (tests). */
  envHooks?: AtomicWriteHooks;
  /** Connection tests of executors (tests inject the spawn and the timeout). */
  connectionTest?: ConnectionTesterOptions;
}

export interface StudioServer {
  /** URL to open: with the token. */
  url: string;
  port: number;
  token: string;
  recovered: Recovery;
  /** `exiting`: the process ends right after, so the file watchers are left to the system (see watch.ts). */
  close(options?: { exiting?: boolean }): Promise<void>;
}

const PORT_ATTEMPTS = 50;

function listen(server: ReturnType<typeof createServer>, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve((server.address() as AddressInfo).port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

/**
 * Listens on `first`, or on the next free port after it; never on a port that browsers refuse to open (BAD_PORTS):
 * those are skipped, and a port the system picks (`0`) that is one of them is given back for another.
 */
async function listenFrom(server: ReturnType<typeof createServer>, first: number): Promise<number> {
  if (first === 0) {
    for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt++) {
      const port = await listen(server, 0);
      if (!isBadPort(port)) return port;
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
    throw new Error('The system kept giving a port that browsers refuse to open.');
  }
  for (let port = first; port < first + PORT_ATTEMPTS && port <= 65535; port++) {
    if (isBadPort(port)) continue;
    try {
      return await listen(server, port);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    }
  }
  throw new Error(`No free port between ${first} and ${first + PORT_ATTEMPTS - 1}.`);
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new HttpError(400, 'The body must be a JSON object.', 'bad-request');
  return value as Record<string, unknown>;
}

/** An AbortSignal that fires when the client goes away before the answer is sent. */
function abandoned(res: ServerResponse): AbortSignal {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  return controller.signal;
}

export async function createStudioServer(options: StudioServerOptions): Promise<StudioServer> {
  const { project, runs } = options;
  const token = options.token ?? newToken();
  const auth = new Auth({ token, port: options.port ?? 4400, devOrigin: options.devOrigin });
  const webDir = options.webDir ?? defaultWebDir();

  // A save that a previous Studio left half done is undone before anything reads the files.
  const recovered = await recoverInterruptedSaves(project.root);
  await removeStaleShadows(project);

  const info = new ProjectInfoSource(project, options.runnertyPackageDir);
  info.recovered = recovered;
  const validator = new Validator(project);
  const functions = new FunctionCatalog(project);
  const redactor = new EnvRedactor();
  const refreshRedactor = async (docs?: FileDoc[]): Promise<void> => {
    redactor.update(await readEnvEntries(project), docs ?? (await loadDocuments(project)), project.root);
  };
  await refreshRedactor();

  const hub = new EventHub({
    hello: () => ({ type: 'hello', studio: STUDIO_VERSION }),
    transform: event => redactor.value(event)
  });

  const watcher = new ProjectWatcher(project, {
    load: () => loadDocuments(project),
    debounceMs: options.debounceMs,
    onFiles: (changed, removed) => {
      void refreshRedactor().finally(() => hub.send({ type: 'files', changed, removed }));
      // The registry is where the config says.
      if (changed.some(doc => doc.kind === 'config')) void scheduler.refreshWatch();
    },
    onProject: () => refreshProject()
  });
  watcher.rememberAll(await loadDocuments(project));

  // The history of runs is written as the browser gets it: env values hidden.
  runs.setRedactor(value => redactor.value(value));
  const occurrences = new ScheduleOccurrencesService(project, options.occurrences);
  const scheduler = new SchedulerService(project, options.scheduler);
  await scheduler.watch(() => hub.send({ type: 'scheduler' }));
  const engineWatch = new EngineWatcher(options.engineWatch);
  const valueSets = new ValueSetStore(project);
  const connections = new ConnectionTester(project, options.connectionTest);

  const unsubscribe = [
    runs.onRun(run => hub.send({ type: 'run', run })),
    runs.onLog((id, lines) => hub.send({ type: 'run-log', id, lines })),
    engineWatch.onChange(watch => hub.send({ type: 'engine', watch }))
  ];

  // ───────────── save ─────────────

  let saving: Promise<unknown> = Promise.resolve();
  const save = async (request: SaveRequest): Promise<SaveResult> => {
    const docs = await loadDocuments(project);
    const prepared = await prepareSave(project, docs, asObject(request));
    if ('conflicts' in prepared) return { ok: false, reason: 'conflict', conflicts: prepared.conflicts };
    const { writes, creates, removes } = prepared;

    if ((request as { force?: unknown }).force !== true) {
      const set = {
        drafts: [...writes, ...creates].map(item => ({ id: item.id, text: item.text })),
        removed: removes.map(item => item.id)
      };
      const [draft, disk] = [await validator.validate(docs, set), await validator.validate(docs, [])];
      if (draft.error || disk.error) {
        return {
          ok: false,
          reason: 'failed',
          error: `runnerty validate could not run: ${draft.error ?? disk.error}`,
          restored: true
        };
      }
      const added = newErrors(disk.diagnostics, draft.diagnostics);
      if (added.length) return { ok: false, reason: 'validation', newErrors: added, diagnostics: draft.diagnostics };
    }

    const entries = [
      ...writes.map(item => ({ path: item.path, baseHash: item.baseHash, text: item.text })),
      ...creates.map(item => ({ path: item.path, baseHash: null, text: item.text, mode: item.mode })),
      ...removes.map(item => ({ path: item.path, baseHash: item.baseHash, remove: true as const }))
    ];
    const ids = new Map([...writes, ...creates, ...removes].map(item => [item.path, item.id]));
    const outcome = await watcher.exclusive(async () => {
      const result = await transactionalWrite(project.root, entries, options.txHooks);
      if (!result.ok) return { result };
      if (writes.some(item => item.kind === 'config' || item.kind === 'plan') || creates.length || removes.length)
        refreshPlanPath(project);
      if (writes.some(item => item.kind === 'config')) void scheduler.refreshWatch();
      const now = await loadDocuments(project);
      const byId = new Map(now.map(doc => [doc.id, doc]));
      const written = await Promise.all(
        [...writes, ...creates].map(
          async item => byId.get(item.id) ?? (await readFileDoc(project.root, item.path, item.kind))
        )
      );
      // A plan that names other chain files now: they are documents too; and the ones it no longer names (removed
      // or not) are gone from the documents.
      const knownIds = new Set([...docs, ...written].map(doc => doc.id));
      const extra = now.filter(doc => !knownIds.has(doc.id));
      const removed = docs.filter(doc => !byId.has(doc.id)).map(doc => doc.id);
      watcher.remember([...written, ...extra], removed);
      return { result, now, written, extra, removed };
    });
    const { result } = outcome;
    if (!result.ok) {
      if (result.reason === 'conflict') {
        return {
          ok: false,
          reason: 'conflict',
          conflicts: result.conflicts.map(item => ({ id: ids.get(item.path) ?? item.path, diskHash: item.diskHash }))
        };
      }
      return result;
    }
    const { now, written, extra, removed } = outcome as Required<typeof outcome>;
    await refreshRedactor(now);
    // One event for the whole change; the watcher already knows these hashes and does not announce it again.
    hub.send({ type: 'files', changed: [...written, ...extra], removed });
    const diagnostics = await validator.validate(now, []);
    const answer: SaveResult = { ok: true, files: written, diagnostics: diagnostics.diagnostics };
    if (removed.length) answer.removed = removed;
    return answer;
  };

  // ───────────── modules ─────────────

  const catalogSource = new CatalogSource({ studioVersion: STUDIO_VERSION, ...options.catalog });
  const refreshProject = (): void => {
    refreshPlanPath(project);
    info.invalidate();
    validator.invalidate();
    functions.invalidate();
    void refreshRedactor().finally(() => hub.send({ type: 'project' }));
  };
  const adder = new ModuleAdder(project, {
    ...options.moduleAdd,
    onJob: job => hub.send({ type: 'module-add', job }),
    onLog: (id, lines) => hub.send({ type: 'module-add-log', id, lines }),
    // The modules are scanned again; the watcher announces config.json / package.json / plan sample changes.
    onEnd: () => refreshProject()
  });
  const addModule = async (request: ModuleAddRequest): Promise<unknown> => {
    const body = asObject(request) as unknown as ModuleAddRequest;
    const name = checkPackageName(body.name);
    // Only modules of the official list, and only with a version for the project's Runnerty major.
    const catalog = await moduleCatalog(catalogSource, project);
    const entry = catalog.modules.find(item => item.name === name);
    if (!entry) {
      throw new HttpError(
        403,
        `${name} is not in the list of official modules: the Studio only adds those. Install others with npm.`,
        'not-in-catalog'
      );
    }
    if (!entry.support) {
      throw new HttpError(
        409,
        `${name} has no version for Runnerty ${majorOf(project.engineVersion)} yet (it has for ${entry.majors.join(', ')}).`,
        'unsupported-module'
      );
    }
    return adder.start(body);
  };

  // ───────────── environment ─────────────

  const env = new EnvService(project, {
    load: () => loadDocuments(project),
    // The redactor learns a new value before anything else is answered (a run log printed right after hides it);
    // the browser reads the names again. The watcher sees the change too, and says the same.
    written: async () => {
      await refreshRedactor();
      hub.send({ type: 'project' });
    },
    hooks: options.envHooks
  });

  // ───────────── packages outside the official list ─────────────

  /** What was shown of a spec (the exact version it resolved to), by spec: installing needs it, recent. */
  const shown = new Map<string, { name: string; version: string; at: number }>();
  const SHOWN_FOR_MS = 15 * 60_000;
  const checkOther = async (raw: unknown): Promise<PackageSpec> => {
    const spec = parsePackageSpec(raw);
    if (PROTECTED_PACKAGES.includes(spec.name))
      throw new HttpError(403, `${spec.name} is not a module: it is not added from the Studio.`, 'protected-package');
    const catalog = await moduleCatalog(catalogSource, project);
    if (catalog.modules.some(item => item.name === spec.name))
      throw new HttpError(
        409,
        `${spec.name} is an official module: add it from the list of official modules.`,
        'official-module'
      );
    if (options.catalog?.offline)
      throw new HttpError(
        409,
        'The Studio was started with --offline: it does not read the npm registry, so it cannot show what the package is. Install it in a terminal, or start the Studio without --offline.',
        'offline'
      );
    return spec;
  };
  const packageMetadata = async (request: PackageMetadataRequest): Promise<PackageMetadata> => {
    const spec = await checkOther(asObject(request).spec);
    const registry = await registryFor(project.root, spec.name, { ...process.env, ...options.moduleAdd?.env });
    const packument = await fetchPackument(registry, spec.name, { ...options.registry, studioVersion: STUDIO_VERSION });
    const catalog = await moduleCatalog(catalogSource, project);
    const metadata = describePackage(packument, spec, {
      registry: registry.origin,
      official: catalog.modules.map(item => item.name),
      installed: await installedVersion(project.root, spec.name)
    });
    shown.set(spec.spec, { name: metadata.name, version: metadata.version, at: Date.now() });
    return metadata;
  };
  const addPackage = async (request: PackageAddRequest): Promise<unknown> => {
    const body = asObject(request);
    const spec = await checkOther(body.spec);
    if (body.confirm !== spec.name)
      throw new HttpError(400, `Type the name of the package (${spec.name}) to install it.`, 'confirm-mismatch');
    const seen = shown.get(spec.spec);
    if (!seen || Date.now() - seen.at > SHOWN_FOR_MS)
      throw new HttpError(
        409,
        `Read what the registry says of ${spec.spec} first (it is shown before installing).`,
        'metadata-first'
      );
    return adder.startPackage(seen.name, seen.version);
  };

  // ───────────── routes ─────────────

  const router = new Router()
    .get('/api/project', () => info.info())
    // Reading a snapshot for one tab must not acknowledge pending changes for every event subscriber.
    .get('/api/documents', async () => ({ files: await loadDocuments(project) }))
    .post('/api/validate', async ({ body }) => {
      const live = validator.liveTicket();
      const request = draftSetOf(asObject(await body()));
      return validator.validate(await loadDocuments(project), request, { live });
    })
    .post('/api/save', async ({ body }) => {
      const request = (await body()) as SaveRequest;
      const run = saving.then(() => save(request));
      saving = run.catch(() => undefined);
      return run;
    })
    .post('/api/inspect', async ({ body }) => {
      const request = draftSetOf(asObject(await body()));
      return inspect(project, await loadDocuments(project), request);
    })
    .get('/api/explain', ({ query }) =>
      explain(project, {
        chain: query.get('chain') ?? undefined,
        next: query.get('next') ?? undefined,
        at: query.get('at') ?? undefined
      })
    )
    .post('/api/explain', async ({ body }) => {
      const request = asObject(await body()) as unknown as ExplainRequest;
      const drafts = draftSetOf(request);
      return explain(project, request, { docs: await loadDocuments(project), drafts });
    })
    .post('/api/tests/run', async ({ body, res }) => {
      const request = asObject(await body()) as unknown as TestRunRequest;
      const signal = abandoned(res);
      // One runnerty at a time: in the queue of the validations.
      return validator.exclusive(async () =>
        signal.aborted
          ? { tests: [], passed: 0, failed: 0, skipped: 0, error: 'Stopped: the request was abandoned.' }
          : runTests(project, await loadDocuments(project), request, { signal })
      );
    })
    .get('/api/modules/catalog', ({ query }) => moduleCatalog(catalogSource, project, query.get('refresh') === '1'))
    .post('/api/modules/add', async ({ body }) => addModule((await body()) as ModuleAddRequest))
    .post('/api/modules/package', async ({ body }) => packageMetadata((await body()) as PackageMetadataRequest))
    .post('/api/modules/add-package', async ({ body }) => addPackage((await body()) as PackageAddRequest))
    .get('/api/modules/add/:id', ({ params }) => {
      const job = adder.get(params.id);
      if (!job) throw new HttpError(404, 'No module job with that id.', 'unknown-job');
      return job;
    })
    .post('/api/expr', async ({ body }) => expr(project, asObject(await body()) as ExprRequest))
    .get('/api/functions', () => functions.get())
    .post('/api/runs/preview', async ({ body }) => {
      const request = asObject(await body()) as unknown as RunPreviewRequest;
      if (typeof request.chain !== 'string' || !request.chain)
        throw new HttpError(400, '`chain` is required.', 'bad-request');
      return runs.preview(request);
    })
    .post('/api/runs', async ({ body }) => {
      const request = asObject(await body()) as unknown as RunRequest;
      if (typeof request.chain !== 'string' || !request.chain)
        throw new HttpError(400, '`chain` is required.', 'bad-request');
      return runs.start(request);
    })
    .get('/api/runs', async ({ query }) => ({
      runs: query.get('history') === '1' ? await runs.listAll() : runs.list()
    }))
    .get('/api/runs/:id', async ({ params }) => {
      const run = await runs.find(params.id);
      if (!run) throw new HttpError(404, 'No run with that id.', 'unknown-run');
      return run;
    })
    .post('/api/runs/:id/stop', async ({ params, body }) => {
      const request = asObject(await body());
      if (!runs.get(params.id)) throw new HttpError(404, 'No run with that id.', 'unknown-run');
      return runs.stop(params.id, request.force === true);
    })
    .post('/api/schedules/occurrences', async ({ body }) => {
      const request = asObject(await body()) as unknown as OccurrencesRequest;
      return occurrences.occurrences(await loadDocuments(project), request);
    })
    .get('/api/scheduler/status', () => scheduler.status())
    .get('/api/scheduler/firings', ({ query }) =>
      scheduler.firings({
        chain: query.get('chain') ?? undefined,
        state: query.get('state') ?? undefined,
        limit: query.get('limit') ?? undefined
      })
    )
    .get('/api/scheduler/firings/:id/steps', ({ params }) => scheduler.steps(params.id))
    .get('/api/scheduler/firings/:id/files', ({ params }) => scheduler.files(params.id))
    .get('/api/scheduler/deadlines', ({ query }) =>
      scheduler.deadlines({
        chain: query.get('chain') ?? undefined,
        missed: query.get('missed') ?? undefined,
        limit: query.get('limit') ?? undefined
      })
    )
    .post('/api/scheduler/recover', async ({ body }) =>
      scheduler.recover(asObject(await body()) as unknown as RecoverRequest)
    )
    .post('/api/scheduler/backfill', async ({ body }) =>
      scheduler.backfill(asObject(await body()) as unknown as BackfillRequest)
    )
    .post('/api/engine/connect', async ({ body }) =>
      engineWatch.connect(asObject(await body()) as unknown as EngineConnectRequest)
    )
    .delete('/api/engine/connect', async ({ req, res }) => {
      engineWatch.disconnect();
      // A body is not read, but drained: an unread one makes the server close the connection after the answer.
      if (!req.readableEnded)
        await new Promise<void>(resolve => {
          req.once('end', resolve);
          req.once('error', () => resolve());
          req.resume();
        });
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return undefined;
    })
    .get('/api/engine', () => engineWatch.get())
    .get('/api/env', () => env.status())
    .post('/api/env/value', async ({ body }) => env.setValue(asObject(await body()) as unknown as EnvValueRequest))
    .post('/api/env/from-example', async ({ body }) =>
      env.fromExample(asObject(await body()) as unknown as EnvFromExampleRequest)
    )
    .post('/api/env/example', async ({ body }) =>
      env.updateExample(asObject(await body()) as unknown as EnvExampleRequest)
    )
    .post('/api/env/gitignore', async ({ body }) =>
      env.gitignore(asObject(await body()) as unknown as EnvGitignoreRequest)
    )
    .get('/api/chains/:id/reads', ({ params }) => chainReads(project, params.id))
    .get('/api/value-sets', ({ query }) => valueSets.list(query.get('chain')))
    .post('/api/value-sets', async ({ body }) => valueSets.save(await body()))
    .delete('/api/value-sets', async ({ req, query }) => {
      // (a body is not read, but drained, as DELETE /api/engine/connect does)
      if (!req.readableEnded)
        await new Promise<void>(resolve => {
          req.once('end', resolve);
          req.once('error', () => resolve());
          req.resume();
        });
      return valueSets.remove(query.get('chain'), query.get('name'));
    })
    .post('/api/connections/test', async ({ body }) => {
      const request = asObject(await body());
      return connections.test(request.executor);
    })
    .get('/api/events', ({ req, res }) => {
      hub.connect(req, res);
      return undefined;
    });

  const handleApi = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    auth.checkMutation(req);
    if (url.pathname === '/api/session') {
      if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.', 'method-not-allowed');
      const body = asObject(await readJsonBody(req));
      const cookie = auth.exchange(body.token);
      res.writeHead(204, { 'set-cookie': cookie, 'cache-control': 'no-store' });
      res.end();
      return;
    }
    auth.checkSession(req);
    const match = router.match(req.method ?? 'GET', url.pathname);
    if (!match) throw new HttpError(404, 'Unknown route.', 'not-found');
    const context: RouteContext = {
      req,
      res,
      params: match.params,
      query: url.searchParams,
      body: () => readJsonBody(req)
    };
    const value = await match.handler(context);
    if (value === undefined) return;
    sendJson(res, 200, redactor.value(value));
  };

  const server = createServer((req, res) => {
    void (async () => {
      let url: URL;
      try {
        auth.checkHost(req);
        url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/api' || url.pathname.startsWith('/api/')) await handleApi(req, res, url);
        else await serveStatic(req, res, webDir, url.pathname);
      } catch (error) {
        if (res.headersSent) {
          res.destroy();
          return;
        }
        if (error instanceof HttpError) sendError(res, error.status, redactor.text(error.message), error.code);
        else if ((error as { code?: unknown })?.code === 'invalid-run-request')
          // A run request the run service refuses (unknown chain, an `until` it cannot take, bad custom values).
          sendError(res, 400, redactor.text((error as Error).message), 'invalid-run-request');
        else sendError(res, 500, redactor.text((error as Error)?.message ?? 'Internal error'), 'internal');
      }
    })();
  });
  server.headersTimeout = 30_000;
  server.requestTimeout = 0;

  const port = await listenFrom(server, options.port ?? 4400);
  auth.setPort(port);
  await watcher.start();

  const base = options.devOrigin ? new URL(options.devOrigin).origin : `http://127.0.0.1:${port}`;
  let closed = false;
  return {
    url: `${base}/?token=${encodeURIComponent(token)}`,
    port,
    token,
    recovered,
    close: async ({ exiting = false } = {}) => {
      if (closed) return;
      closed = true;
      for (const stop of unsubscribe) stop();
      engineWatch.close();
      scheduler.close();
      await connections.close();
      await adder.close();
      hub.close();
      await watcher.close({ release: !exiting });
      await new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  };
}

export type { StudioEvent };
