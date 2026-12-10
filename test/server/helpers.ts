import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import type { LogLine, RunPreview, RunPreviewRequest, RunRequest, RunSnapshot } from '../../src/shared/api.ts';
import type { ProjectContext } from '../../src/server/context.ts';
import { createStudioServer, type StudioServer, type StudioServerOptions } from '../../src/server/index.ts';
import { locateProject, parseEnvFile } from '../../src/server/project.ts';
import type { RunService } from '../../src/server/runs/service.ts';

export const REPO = path.resolve(import.meta.dirname, '..', '..');
export const FIXTURE = path.join(REPO, 'test', 'fixtures', 'demo');

/** A copy of the demo under <repo>/.tmp (so runnerty finds the repo's node_modules walking up), with .env. */
export function copyDemo(): { dir: string; project: ProjectContext; remove: () => void } {
  const base = path.join(REPO, '.tmp', `server-${randomBytes(6).toString('hex')}`);
  const dir = path.join(base, 'demo');
  mkdirSync(base, { recursive: true });
  cpSync(FIXTURE, dir, { recursive: true });
  copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'));
  const { project } = locateProject({ dir });
  return { dir: project.root, project, remove: () => rmSync(base, { recursive: true, force: true }) };
}

/** Every file of a folder (relative path → content), skipping .runnerty. */
export function snapshotFiles(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const name of readdirSync(folder)) {
      const file = path.join(folder, name);
      if (name === '.runnerty') continue;
      if (statSync(file).isDirectory()) walk(file);
      else files.set(path.relative(dir, file), readFileSync(file, 'utf8'));
    }
  };
  walk(dir);
  return files;
}

export function envValues(dir: string): string[] {
  return [...parseEnvFile(readFileSync(path.join(dir, '.env'), 'utf8')).values()].filter(Boolean);
}

export class FakeRuns implements RunService {
  runListeners = new Set<(run: RunSnapshot) => void>();
  logListeners = new Set<(id: string, lines: LogLine[]) => void>();
  runs: RunSnapshot[] = [];
  swept = false;
  disposed = false;

  async preview(request: RunPreviewRequest): Promise<RunPreview> {
    return { text: `preview ${request.chain}`, runs: [], skipped: [] };
  }
  async start(request: RunRequest): Promise<RunSnapshot> {
    const run: RunSnapshot = {
      id: `run-${this.runs.length + 1}`,
      chain: request.chain,
      status: 'starting',
      observation: 'api',
      startedAt: new Date().toISOString(),
      processes: [],
      forEach: [],
      revision: 1
    };
    this.runs.unshift(run);
    for (const listener of this.runListeners) listener(run);
    return run;
  }
  list(): RunSnapshot[] {
    return this.runs;
  }
  get(id: string): RunSnapshot | undefined {
    return this.runs.find(run => run.id === id);
  }
  /** Runs of earlier sessions (tests set them). */
  stored: RunSnapshot[] = [];
  redact: (<T>(value: T) => T) | undefined;
  async listAll(): Promise<RunSnapshot[]> {
    const ids = new Set(this.runs.map(run => run.id));
    return [...this.runs, ...this.stored.filter(run => !ids.has(run.id))];
  }
  async find(id: string): Promise<RunSnapshot | undefined> {
    return this.get(id) ?? this.stored.find(run => run.id === id);
  }
  setRedactor(redact: <T>(value: T) => T): void {
    this.redact = redact;
  }
  async stop(id: string): Promise<RunSnapshot> {
    const run = this.get(id) as RunSnapshot;
    run.status = 'stopped';
    return run;
  }
  onRun(listener: (run: RunSnapshot) => void): () => void {
    this.runListeners.add(listener);
    return () => this.runListeners.delete(listener);
  }
  onLog(listener: (id: string, lines: LogLine[]) => void): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }
  emitLog(id: string, lines: LogLine[]): void {
    for (const listener of this.logListeners) listener(id, lines);
  }
  async sweep(): Promise<void> {
    this.swept = true;
  }
  async dispose(): Promise<void> {
    this.disposed = true;
  }
}

export interface Response {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: any;
}

export function rawRequest(
  port: number,
  method: string,
  pathname: string,
  options: { headers?: Record<string, string>; body?: string } = {}
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path: pathname,
        headers: {
          host: `127.0.0.1:${port}`,
          // (Node sends a DELETE body without chunks: its length must be said, as a browser does)
          ...(options.body !== undefined ? { 'content-length': String(Buffer.byteLength(options.body)) } : {}),
          ...options.headers
        }
      },
      res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => (text += chunk));
        res.on('end', () => {
          let json: unknown;
          try {
            json = text ? JSON.parse(text) : undefined;
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

export interface Studio {
  server: StudioServer;
  runs: FakeRuns;
  cookie: string;
  port: number;
  /** An authenticated request; a body is sent as JSON with the Studio header. */
  api: (method: string, pathname: string, body?: unknown, headers?: Record<string, string>) => Promise<Response>;
  close: () => Promise<void>;
}

export async function startStudio(
  project: ProjectContext,
  options: Partial<StudioServerOptions> = {}
): Promise<Studio> {
  const runs = new FakeRuns();
  const server = await createStudioServer({
    project,
    runs,
    port: 0,
    webDir: path.join(REPO, '.tmp', 'no-web'),
    debounceMs: 100,
    // Never the network in tests: the shipped list of modules, no user cache.
    catalog: { offline: true, cacheDir: null },
    ...options
  });
  const port = server.port;
  const session = await rawRequest(port, 'POST', '/api/session', {
    headers: { 'content-type': 'application/json', 'x-runnerty-studio': '1', origin: `http://127.0.0.1:${port}` },
    body: JSON.stringify({ token: server.token })
  });
  if (session.status !== 204) throw new Error(`session: ${session.status} ${session.text}`);
  const cookie = String((session.headers['set-cookie'] as string[])[0]).split(';')[0];
  const api: Studio['api'] = (method, pathname, body, headers = {}) =>
    rawRequest(port, method, pathname, {
      headers: {
        cookie,
        ...(method !== 'GET' ? { 'x-runnerty-studio': '1', 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: body === undefined ? (method !== 'GET' ? '{}' : undefined) : JSON.stringify(body)
    });
  return { server, runs, cookie, port, api, close: () => server.close() };
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function waitFor<T>(check: () => T | undefined | false, timeoutMs = 5000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting');
    await sleep(25);
  }
}

/** Listens to GET /api/events and collects the events. */
export function listenEvents(studio: Studio): Promise<{ events: any[]; close: () => void; raw: () => string }> {
  return new Promise((resolve, reject) => {
    const events: any[] = [];
    let raw = '';
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: studio.port,
        method: 'GET',
        path: '/api/events',
        headers: { host: `127.0.0.1:${studio.port}`, cookie: studio.cookie }
      },
      res => {
        if (res.statusCode !== 200) return reject(new Error(`events: ${res.statusCode}`));
        res.setEncoding('utf8');
        let buffer = '';
        res.on('data', (chunk: string) => {
          raw += chunk;
          buffer += chunk;
          let index;
          while ((index = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            for (const line of block.split('\n')) if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6)));
          }
        });
        res.on('error', () => undefined);
        resolve({ events, close: () => req.destroy(), raw: () => raw });
      }
    );
    req.on('error', () => undefined);
    req.end();
  });
}
