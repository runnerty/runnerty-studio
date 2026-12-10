import http from 'node:http';

/**
 * A client of the engine's HTTP API (ws-api.ts) on the private unix socket of one run.
 *   POST /auth {user, password}            -> { success, token }
 *   GET  /chain/:chainId/:chainId_main      -> the chain, with the fields of chainsFieldsResponse
 *   POST /chain/stop/:chainId/:uniqueId     -> ""
 */

export interface ApiAnswer {
  status: number;
  body: string;
}

export class EngineApiError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, options: { code?: string; status?: number } = {}) {
    super(message);
    this.code = options.code;
    this.status = options.status;
  }
}

/** Biggest answer read (the chain with all its rows and outputs); more is an error, not a partial state. */
const MAX_ANSWER_BYTES = 64 * 1024 * 1024;

export class EngineApi {
  readonly socketPath: string;
  #user: string;
  #password: string;
  #token: string | undefined;

  constructor(socketPath: string, user: string, password: string) {
    this.socketPath = socketPath;
    this.#user = user;
    this.#password = password;
  }

  get loggedIn(): boolean {
    return this.#token !== undefined;
  }

  request(method: 'GET' | 'POST', urlPath: string, body?: unknown, timeoutMs = 5000): Promise<ApiAnswer> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers: Record<string, string> = { accept: 'application/json' };
      if (payload !== undefined) {
        headers['content-type'] = 'application/json';
        headers['content-length'] = String(Buffer.byteLength(payload));
      }
      if (this.#token) headers.authorization = `Bearer ${this.#token}`;
      const req = http.request({ socketPath: this.socketPath, method, path: urlPath, headers }, res => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER_BYTES) {
            req.destroy(new EngineApiError('The answer of the engine is too large', { code: 'ETOOLARGE' }));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', reject);
      });
      req.setTimeout(timeoutMs, () =>
        req.destroy(new EngineApiError('The engine did not answer', { code: 'ETIMEDOUT' }))
      );
      req.on('error', error => reject(error));
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  }

  /** Logs in. Rejects when the socket does not answer or the login is refused. */
  async login(): Promise<void> {
    const answer = await this.request('POST', '/auth', { user: this.#user, password: this.#password });
    let parsed: { success?: boolean; token?: unknown; message?: unknown } = {};
    try {
      parsed = JSON.parse(answer.body);
    } catch {
      // handled below
    }
    if (answer.status !== 200 || parsed.success !== true || typeof parsed.token !== 'string') {
      throw new EngineApiError(`The engine refused the login (${answer.status}: ${String(parsed.message ?? '')})`, {
        code: 'ELOGIN',
        status: answer.status
      });
    }
    this.#token = parsed.token;
  }

  /** The main execution of a chain, or `undefined` while the engine does not have it (404). */
  async chain(chainId: string): Promise<{ data: Record<string, unknown>; bytes: number } | undefined> {
    const id = encodeURIComponent(chainId);
    const answer = await this.request('GET', `/chain/${id}/${encodeURIComponent(`${chainId}_main`)}`);
    if (answer.status === 404) return undefined;
    if (answer.status === 401) {
      this.#token = undefined;
      throw new EngineApiError('The token is no longer valid', { code: 'EUNAUTHORIZED', status: 401 });
    }
    if (answer.status !== 200) {
      throw new EngineApiError(`The engine answered ${answer.status}`, { code: 'ESTATUS', status: answer.status });
    }
    let data: unknown;
    try {
      data = JSON.parse(answer.body);
    } catch {
      throw new EngineApiError('The engine did not answer JSON', { code: 'EJSON', status: answer.status });
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new EngineApiError('The engine did not answer a chain', { code: 'EJSON', status: answer.status });
    }
    return { data: data as Record<string, unknown>, bytes: Buffer.byteLength(answer.body) };
  }

  /** Asks the engine to stop an execution of a chain. */
  async stopChain(chainId: string, uniqueId: string): Promise<void> {
    const answer = await this.request(
      'POST',
      `/chain/stop/${encodeURIComponent(chainId)}/${encodeURIComponent(uniqueId)}`
    );
    if (answer.status !== 200) {
      throw new EngineApiError(`The engine did not stop the chain (${answer.status}: ${answer.body.slice(0, 200)})`, {
        code: 'ESTATUS',
        status: answer.status
      });
    }
  }
}
