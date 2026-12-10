import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { SESSION_COOKIE, STUDIO_HEADER } from '../shared/api.ts';
import { HttpError } from './router.ts';

/**
 * Who may talk to the Studio.
 *
 * - The server listens on 127.0.0.1 only. A random token is printed at start; the web app exchanges it for an
 *   HttpOnly, SameSite=Strict cookie (POST /api/session). Every other /api route needs that cookie.
 * - `Host` must be the Studio's own (127.0.0.1:<port>, localhost:<port>, or the dev server's): a page of another
 *   name that resolves to 127.0.0.1 (DNS rebinding) is refused.
 * - A request that changes something needs the header `x-runnerty-studio: 1` (a cross-site form cannot set it)
 *   and, when the browser sends `Origin`, one of the Studio's own origins.
 */

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:";

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Compares two secrets in constant time (both are hashed first, so the length does not leak either). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name || name in cookies) continue;
    cookies[name] = part.slice(index + 1).trim();
  }
  return cookies;
}

export interface AuthOptions {
  token: string;
  port: number;
  /** Origin of the Vite dev server that proxies /api (`http://127.0.0.1:5173`). */
  devOrigin?: string;
}

export class Auth {
  readonly token: string;
  /** The cookie's value: its own secret, so the token itself is never stored in the browser. */
  private readonly session = randomBytes(32).toString('base64url');
  private port: number;
  private readonly devOrigin?: URL;

  constructor(options: AuthOptions) {
    this.token = options.token;
    this.port = options.port;
    if (options.devOrigin) {
      const url = new URL(options.devOrigin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:')
        throw new Error(`Invalid dev origin: ${options.devOrigin}`);
      this.devOrigin = url;
    }
  }

  /** The port is known once the server listens. */
  setPort(port: number): void {
    this.port = port;
  }

  /** Name of the cookie: with the port, so two Studios open at once do not replace each other's session. */
  get cookieName(): string {
    return `${SESSION_COOKIE}_${this.port}`;
  }

  hosts(): string[] {
    const hosts = [`127.0.0.1:${this.port}`, `localhost:${this.port}`];
    if (this.devOrigin) hosts.push(this.devOrigin.host);
    return hosts;
  }

  origins(): string[] {
    const origins = [`http://127.0.0.1:${this.port}`, `http://localhost:${this.port}`];
    if (this.devOrigin) origins.push(this.devOrigin.origin);
    return origins;
  }

  /** DNS rebinding defence: every request, static files included. */
  checkHost(req: IncomingMessage): void {
    const host = String(req.headers.host ?? '').toLowerCase();
    if (!this.hosts().includes(host)) throw new HttpError(403, 'Unknown host.', 'bad-host');
  }

  /** Header and Origin rules for requests that change something (any method but GET/HEAD). */
  checkMutation(req: IncomingMessage): void {
    if (req.method === 'GET' || req.method === 'HEAD') return;
    if (req.headers[STUDIO_HEADER] !== '1') {
      throw new HttpError(403, `Missing header ${STUDIO_HEADER}: 1.`, 'missing-header');
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !this.origins().includes(String(origin).toLowerCase())) {
      throw new HttpError(403, 'Cross-origin request refused.', 'bad-origin');
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      throw new HttpError(403, 'Cross-site request refused.', 'bad-origin');
    }
  }

  isAuthenticated(req: IncomingMessage): boolean {
    const value = parseCookies(req.headers.cookie)[this.cookieName];
    return typeof value === 'string' && safeEqual(value, this.session);
  }

  checkSession(req: IncomingMessage): void {
    if (!this.isAuthenticated(req))
      throw new HttpError(401, 'No session: open the URL printed by runnerty-studio.', 'no-session');
  }

  /** POST /api/session: the Set-Cookie header for a valid token. */
  exchange(token: unknown): string {
    if (typeof token !== 'string' || !safeEqual(token, this.token)) {
      throw new HttpError(401, 'Invalid token.', 'bad-token');
    }
    return `${this.cookieName}=${this.session}; HttpOnly; SameSite=Strict; Path=/`;
  }
}
