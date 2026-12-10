import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  DraftFile,
  ExprRequest,
  FileDoc,
  RunPreviewRequest,
  RunRequest,
  SaveRequest,
  SaveResult,
  StudioEvent,
  ValidateRequest
} from '../shared/api.ts';
import { Auth, newToken } from './auth.ts';
import type { ProjectContext } from './context.ts';
import { loadDocuments, readFileDoc, resolveId, toId } from './documents.ts';
import { explain, expr, FunctionCatalog, inspect } from './engine.ts';
import { EventHub } from './events.ts';
import { formatForSave } from './format.ts';
import { EnvRedactor, ProjectInfoSource, readEnvEntries, refreshPlanPath, STUDIO_VERSION } from './project.ts';
import { HttpError, readJsonBody, Router, sendError, sendJson, type RouteContext } from './router.ts';
import type { RunService } from './runs/service.ts';
import { removeStaleShadows } from './shadow.ts';
import { serveStatic, defaultWebDir } from './static.ts';
import { recoverInterruptedSaves, transactionalWrite, type Recovery, type TxHooks } from './txsave.ts';
import { newErrors, Validator } from './validate.ts';
import { ProjectWatcher } from './watch.ts';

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
}

export interface StudioServer {
  /** URL to open: with the token. */
  url: string;
  port: number;
  token: string;
  recovered: Recovery;
  close(): Promise<void>;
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

async function listenFrom(server: ReturnType<typeof createServer>, first: number): Promise<number> {
  if (first === 0) return listen(server, 0);
  for (let port = first; port < first + PORT_ATTEMPTS && port <= 65535; port++) {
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

function draftsOf(value: unknown): DraftFile[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new HttpError(400, '`drafts` must be a list.', 'bad-request');
  return value as DraftFile[];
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
    },
    onProject: () => {
      refreshPlanPath(project);
      info.invalidate();
      validator.invalidate();
      functions.invalidate();
      void refreshRedactor().finally(() => hub.send({ type: 'project' }));
    }
  });
  watcher.rememberAll(await loadDocuments(project));

  const unsubscribe = [
    runs.onRun(run => hub.send({ type: 'run', run })),
    runs.onLog((id, lines) => hub.send({ type: 'run-log', id, lines }))
  ];

  // ───────────── save ─────────────

  let saving: Promise<unknown> = Promise.resolve();
  const save = async (request: SaveRequest): Promise<SaveResult> => {
    const body = asObject(request);
    if (!Array.isArray(body.files) || !body.files.length)
      throw new HttpError(400, '`files` must be a non-empty list.', 'bad-request');
    const files = body.files as SaveRequest['files'];
    const ids = new Set<string>();
    for (const file of files) {
      if (!file || typeof file.id !== 'string' || typeof file.text !== 'string' || typeof file.baseHash !== 'string') {
        throw new HttpError(400, 'Every file needs `id`, `text` and `baseHash`.', 'bad-request');
      }
      if (ids.has(file.id)) throw new HttpError(400, `The file "${file.id}" is given twice.`, 'bad-request');
      ids.add(file.id);
      resolveId(project.root, file.id);
    }
    const docs = await loadDocuments(project);
    const targets = files.map(file => {
      const doc = docs.find(item => item.id === file.id);
      if (!doc) throw new HttpError(404, `No file of the project has the id "${file.id}".`, 'unknown-file');
      if (!doc.writable) {
        throw new HttpError(
          403,
          `${doc.id} is read only: ${doc.readOnlyReason ?? 'the Studio does not write it.'}`,
          'read-only'
        );
      }
      return { doc, file };
    });
    const conflicts = targets
      .filter(({ doc, file }) => doc.hash !== file.baseHash)
      .map(({ doc }) => ({ id: doc.id, diskHash: doc.hash }));
    if (conflicts.length) return { ok: false, reason: 'conflict', conflicts };

    const formatted = await Promise.all(targets.map(({ doc, file }) => formatForSave(doc, file.text)));
    if (body.force !== true) {
      const drafts = targets.map(({ doc }, index) => ({ id: doc.id, text: formatted[index] }));
      const [draft, disk] = [await validator.validate(docs, drafts), await validator.validate(docs, [])];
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

    const outcome = await watcher.exclusive(async () => {
      const result = await transactionalWrite(
        project.root,
        targets.map(({ doc, file }, index) => ({ path: doc.path, baseHash: file.baseHash, text: formatted[index] })),
        options.txHooks
      );
      if (!result.ok) return { result, written: [] as FileDoc[] };
      const written = await Promise.all(targets.map(({ doc }) => readFileDoc(project.root, doc.path, doc.kind)));
      watcher.remember(written);
      return { result, written };
    });
    const { result, written } = outcome;
    if (!result.ok) {
      if (result.reason === 'conflict') {
        return {
          ok: false,
          reason: 'conflict',
          conflicts: result.conflicts.map(item => ({ id: toId(project.root, item.path), diskHash: item.diskHash }))
        };
      }
      return result;
    }
    if (targets.some(({ doc }) => doc.kind === 'config' || doc.kind === 'plan')) refreshPlanPath(project);
    const now = await loadDocuments(project);
    // A plan that names other chain files now: they are documents too.
    const extra = now.filter(
      doc => !written.some(item => item.id === doc.id) && !docs.some(item => item.id === doc.id)
    );
    const removed = docs.filter(doc => !now.some(item => item.id === doc.id)).map(doc => doc.id);
    watcher.remember(extra, removed);
    await refreshRedactor(now);
    hub.send({ type: 'files', changed: [...written, ...extra], removed });
    const diagnostics = await validator.validate(now, []);
    return { ok: true, files: written, diagnostics: diagnostics.diagnostics };
  };

  // ───────────── routes ─────────────

  const router = new Router()
    .get('/api/project', () => info.info())
    .get('/api/documents', async () => {
      const files = await loadDocuments(project);
      watcher.rememberAll(files);
      return { files };
    })
    .post('/api/validate', async ({ body }) => {
      const live = validator.liveTicket();
      const request = asObject(await body()) as unknown as ValidateRequest;
      return validator.validate(await loadDocuments(project), draftsOf(request.drafts), { live });
    })
    .post('/api/save', async ({ body }) => {
      const request = (await body()) as SaveRequest;
      const run = saving.then(() => save(request));
      saving = run.catch(() => undefined);
      return run;
    })
    .post('/api/inspect', async ({ body }) => {
      const request = asObject(await body());
      return inspect(project, await loadDocuments(project), draftsOf(request.drafts));
    })
    .get('/api/explain', ({ query }) =>
      explain(project, {
        chain: query.get('chain') ?? undefined,
        next: query.get('next') ?? undefined,
        at: query.get('at') ?? undefined
      })
    )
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
    .get('/api/runs', () => ({ runs: runs.list() }))
    .get('/api/runs/:id', ({ params }) => {
      const run = runs.get(params.id);
      if (!run) throw new HttpError(404, 'No run with that id.', 'unknown-run');
      return run;
    })
    .post('/api/runs/:id/stop', async ({ params, body }) => {
      const request = asObject(await body());
      if (!runs.get(params.id)) throw new HttpError(404, 'No run with that id.', 'unknown-run');
      return runs.stop(params.id, request.force === true);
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
    close: async () => {
      if (closed) return;
      closed = true;
      for (const stop of unsubscribe) stop();
      hub.close();
      await watcher.close();
      await new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  };
}

export type { StudioEvent };
