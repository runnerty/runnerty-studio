import { stat } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import type { EngineConnectRequest, EngineWatch, WatchedChain } from '../shared/api.ts';
import { HttpError } from './router.ts';
import { errorFields, said, type Said } from './text.ts';

/**
 * A read-only watch of an engine of the project that is already running with its HTTP API (`general.api`, ws-api of
 * the engine): `POST <base>/auth` once, then every 2 s `GET <base>/chains` and `GET <base>/chain/:id/:id_main`.
 *
 * Only local targets: `http(s)://127.0.0.1|localhost|[::1][:port][/basePath]` or the absolute path of a unix socket.
 * The password is used for the login and dropped; the token is kept in memory only, never written, logged or
 * returned. https is accepted with a self-signed certificate (only loopback targets are ever reached).
 *
 * The fields of the answers are whatever that engine's `chainsFieldsResponse` lets through: what is there is mapped,
 * and a missing status is `unknown`, never guessed.
 */

const LOCAL_URL = /^(https?):\/\/(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?(\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)?$/i;
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;
const MAX_CREDENTIAL = 1024;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

export interface EngineTarget {
  /** What is shown: without credentials. */
  label: string;
  protocol: 'http:' | 'https:' | 'unix:';
  host?: string;
  port?: number;
  socketPath?: string;
  basePath: string;
}

/** The target of a connect request, refused (400) unless it is local. Makes no request. */
export async function parseTarget(request: { url?: unknown; socketPath?: unknown }): Promise<EngineTarget> {
  const hasUrl = request.url !== undefined && request.url !== null && request.url !== '';
  const hasSocket = request.socketPath !== undefined && request.socketPath !== null && request.socketPath !== '';
  if (hasUrl === hasSocket) throw new HttpError(400, 'Give either `url` or `socketPath`.', 'bad-target');
  if (hasUrl) {
    const raw = request.url;
    if (typeof raw !== 'string' || raw.length > 2048) throw new HttpError(400, '`url` must be a text.', 'bad-target');
    const match = LOCAL_URL.exec(raw.trim());
    if (!match)
      throw new HttpError(
        400,
        'Only a local engine can be watched: http(s)://127.0.0.1, localhost or [::1], with an optional port and base path.',
        'not-local'
      );
    const protocol = `${match[1].toLowerCase()}:` as 'http:' | 'https:';
    const hostname = match[2].toLowerCase();
    const port = match[3] ? Number(match[3]) : protocol === 'https:' ? 443 : 80;
    if (port < 1 || port > 65535) throw new HttpError(400, 'Invalid port.', 'bad-target');
    let basePath = (match[4] ?? '').replace(/\/+$/, '');
    if (basePath.split('/').some(part => part === '.' || part === '..'))
      throw new HttpError(400, 'Invalid base path.', 'bad-target');
    if (basePath === '/') basePath = '';
    const host = hostname === '[::1]' ? '::1' : hostname;
    return {
      label: `${protocol}//${hostname}:${port}${basePath}`,
      protocol,
      host,
      port,
      basePath
    };
  }
  const socketPath = request.socketPath;
  if (typeof socketPath !== 'string' || socketPath.length > 1024 || socketPath.includes('\0'))
    throw new HttpError(400, '`socketPath` must be a text.', 'bad-target');
  if (!path.isAbsolute(socketPath)) throw new HttpError(400, '`socketPath` must be an absolute path.', 'bad-target');
  let info;
  try {
    info = await stat(socketPath);
  } catch {
    throw new HttpError(400, `There is no socket at ${socketPath}.`, 'bad-target');
  }
  if (!info.isSocket()) throw new HttpError(400, `${socketPath} is not a socket.`, 'bad-target');
  return { label: `unix:${socketPath}`, protocol: 'unix:', socketPath, basePath: '' };
}

interface Answer {
  status: number;
  body: string;
}

function request(
  target: EngineTarget,
  method: 'GET' | 'POST',
  route: string,
  options: { token?: string; body?: unknown; timeoutMs?: number } = {}
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (payload !== undefined) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(payload));
    }
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    const base = { method, path: `${target.basePath}${route}`, headers };
    const onAnswer = (res: http.IncomingMessage): void => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_ANSWER_BYTES) {
          req.destroy(new Error('The answer of the engine is too large.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    };
    let req: http.ClientRequest;
    if (target.protocol === 'unix:') req = http.request({ ...base, socketPath: target.socketPath }, onAnswer);
    else if (target.protocol === 'https:')
      // Only loopback targets are ever reached (parseTarget): a self-signed certificate is accepted there.
      req = https.request({ ...base, host: target.host, port: target.port, rejectUnauthorized: false }, onAnswer);
    else req = http.request({ ...base, host: target.host, port: target.port }, onAnswer);
    req.setTimeout(options.timeoutMs ?? 5000, () => req.destroy(new Error('The engine did not answer in time.')));
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function parse(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

function mapChain(raw: Json, detail: Json | undefined): WatchedChain {
  const source = detail ?? raw;
  const chain: WatchedChain = {
    id: String(source.id ?? raw.id),
    status: text(source.status) ?? 'unknown',
    processes: []
  };
  const name = text(source.name) ?? text(raw.name);
  if (name) chain.name = name;
  const startedAt = text(source.started_at);
  if (startedAt) chain.started_at = startedAt;
  const endedAt = text(source.ended_at);
  if (endedAt) chain.ended_at = endedAt;
  const processes = Array.isArray(source.processes) ? source.processes.filter(isObject) : [];
  chain.processes = processes
    .filter(process => typeof process.id === 'string')
    .map(process => {
      const item: WatchedChain['processes'][number] = {
        id: process.id as string,
        status: text(process.status) ?? 'unknown'
      };
      if (text(process.started_at)) item.started_at = text(process.started_at);
      if (text(process.ended_at)) item.ended_at = text(process.ended_at);
      return item;
    });
  return chain;
}

class LoginError extends Error {
  readonly said: Said;
  constructor(said: Said) {
    super(said.text);
    this.said = said;
  }
}

/** The errors of a watch the Studio writes (the web translates them: `error.<code>` of its `watch` namespace). */
export const WatchError = {
  unreachable: (target: string, detail: string): Said =>
    said(`The engine at ${target} cannot be reached: ${detail}`, 'engine-unreachable', { target, detail }),
  loginRefused: (detail: string): Said => said(`The engine refused the login: ${detail}`, 'login-refused', { detail }),
  sessionExpired: (): Said =>
    said(
      'The engine no longer accepts the session (the token expired, or the engine restarted): connect again.',
      'session-expired'
    ),
  notAnswering: (detail: string): Said =>
    said(`The engine does not answer: ${detail}`, 'engine-not-answering', { detail })
};

export interface EngineWatchOptions {
  pollMs?: number;
  timeoutMs?: number;
}

export class EngineWatcher {
  readonly options: EngineWatchOptions;
  #target: EngineTarget | undefined;
  #token: string | undefined;
  #watch: EngineWatch = { connected: false, chains: [] };
  #timer: NodeJS.Timeout | undefined;
  #generation = 0;
  #listeners = new Set<(watch: EngineWatch) => void>();
  #lastEmitted = '';

  constructor(options: EngineWatchOptions = {}) {
    this.options = options;
  }

  get(): EngineWatch {
    return structuredClone(this.#watch);
  }

  onChange(listener: (watch: EngineWatch) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(watch: EngineWatch): void {
    this.#watch = watch;
    const { readAt: _readAt, ...rest } = watch;
    const key = JSON.stringify(rest);
    if (key === this.#lastEmitted) return;
    this.#lastEmitted = key;
    for (const listener of this.#listeners) {
      try {
        listener(this.get());
      } catch {
        // a listener never breaks the watch
      }
    }
  }

  /** Validates the target (no request for one that is not local), logs in and reads once. */
  async connect(body: EngineConnectRequest): Promise<EngineWatch> {
    if (!isObject(body)) throw new HttpError(400, 'The body must be a JSON object.', 'bad-request');
    const target = await parseTarget(body);
    const user = body.user;
    let password: unknown = body.password;
    if (typeof user !== 'string' || !user || user.length > MAX_CREDENTIAL)
      throw new HttpError(400, '`user` is required.', 'bad-request');
    if (typeof password !== 'string' || !password || password.length > MAX_CREDENTIAL)
      throw new HttpError(400, '`password` is required.', 'bad-request');
    this.disconnect();
    const generation = this.#generation;
    this.#target = target;
    try {
      this.#token = await this.#login(target, user, password as string);
    } catch (error) {
      if (generation !== this.#generation) return this.get();
      this.#target = undefined;
      const why =
        error instanceof LoginError ? error.said : WatchError.unreachable(target.label, (error as Error).message);
      this.#set({ connected: false, target: target.label, chains: [], ...errorFields(why) });
      return this.get();
    } finally {
      password = undefined;
    }
    await this.#poll(generation);
    return this.get();
  }

  async #login(target: EngineTarget, user: string, password: string): Promise<string> {
    const answer = await request(target, 'POST', '/auth', {
      body: { user, password },
      timeoutMs: this.options.timeoutMs
    });
    const parsed = parse(answer.body);
    const token = isObject(parsed) ? parsed.token : undefined;
    if (answer.status === 200 && isObject(parsed) && parsed.success === true && typeof token === 'string') return token;
    const message = isObject(parsed) && typeof parsed.message === 'string' ? parsed.message : `status ${answer.status}`;
    throw new LoginError(WatchError.loginRefused(message.slice(0, 200)));
  }

  async #poll(generation: number): Promise<void> {
    if (generation !== this.#generation || !this.#target || !this.#token) return;
    const target = this.#target;
    const token = this.#token;
    try {
      const chains = await this.#read(target, token);
      if (generation !== this.#generation) return;
      this.#set({ connected: true, target: target.label, readAt: new Date().toISOString(), chains });
    } catch (error) {
      if (generation !== this.#generation) return;
      if ((error as { status?: number }).status === 401) {
        this.#token = undefined;
        this.#set({
          connected: false,
          target: target.label,
          chains: this.#watch.chains,
          ...errorFields(WatchError.sessionExpired())
        });
        return;
      }
      this.#set({
        connected: false,
        target: target.label,
        chains: this.#watch.chains,
        ...(this.#watch.readAt ? { readAt: this.#watch.readAt } : {}),
        ...errorFields(WatchError.notAnswering((error as Error).message))
      });
    }
    if (generation !== this.#generation) return;
    this.#timer = setTimeout(() => void this.#poll(generation), this.options.pollMs ?? 2000);
    this.#timer.unref();
  }

  async #get(target: EngineTarget, token: string, route: string): Promise<Answer> {
    const answer = await request(target, 'GET', route, { token, timeoutMs: this.options.timeoutMs });
    if (answer.status === 401) throw Object.assign(new Error('Unauthorized'), { status: 401 });
    return answer;
  }

  async #read(target: EngineTarget, token: string): Promise<WatchedChain[]> {
    const list = await this.#get(target, token, '/chains');
    if (list.status !== 200) throw new Error(`GET /chains answered ${list.status}`);
    const chains = parse(list.body);
    if (!Array.isArray(chains)) throw new Error('GET /chains did not answer a list.');
    const entries = chains.filter(isObject).filter(chain => typeof chain.id === 'string');
    const result: WatchedChain[] = new Array(entries.length);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < entries.length) {
        const index = next++;
        const raw = entries[index];
        const id = raw.id as string;
        const answer = await this.#get(
          target,
          token,
          `/chain/${encodeURIComponent(id)}/${encodeURIComponent(`${id}_main`)}`
        );
        const detail = answer.status === 200 ? parse(answer.body) : undefined;
        result[index] = mapChain(raw, isObject(detail) ? detail : undefined);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, entries.length) }, worker));
    return result;
  }

  /** Forgets the target and the token. */
  disconnect(): void {
    this.#generation++;
    clearTimeout(this.#timer);
    this.#target = undefined;
    this.#token = undefined;
    this.#set({ connected: false, chains: [] });
  }

  close(): void {
    this.disconnect();
    this.#listeners.clear();
  }
}
