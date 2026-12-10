import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../../src/server/auth.ts';
import { copyDemo, FakeRuns, rawRequest, startStudio, type Studio } from './helpers.ts';
import { createStudioServer } from '../../src/server/index.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;

beforeAll(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
});

afterAll(async () => {
  await studio?.close();
  demo?.remove();
});

const json = { 'content-type': 'application/json' };

describe('session, cookie, Host, Origin and header', () => {
  it('listens on 127.0.0.1 and prints a URL with the token', () => {
    expect(studio.server.url).toBe(`http://127.0.0.1:${studio.port}/?token=${encodeURIComponent(studio.server.token)}`);
  });

  it('sets an HttpOnly, SameSite=Strict, Path=/ cookie for the right token', async () => {
    const res = await rawRequest(studio.port, 'POST', '/api/session', {
      headers: { ...json, 'x-runnerty-studio': '1' },
      body: JSON.stringify({ token: studio.server.token })
    });
    expect(res.status).toBe(204);
    const cookie = String((res.headers['set-cookie'] as string[])[0]);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toContain(studio.server.token);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('refuses a wrong token', async () => {
    for (const token of ['nope', '', studio.server.token + 'x', 42]) {
      const res = await rawRequest(studio.port, 'POST', '/api/session', {
        headers: { ...json, 'x-runnerty-studio': '1' },
        body: JSON.stringify({ token })
      });
      expect(res.status).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('every /api route needs the cookie', async () => {
    for (const [method, route] of [
      ['GET', '/api/project'],
      ['GET', '/api/documents'],
      ['GET', '/api/events'],
      ['GET', '/api/functions'],
      ['GET', '/api/runs'],
      ['POST', '/api/validate'],
      ['POST', '/api/save'],
      ['POST', '/api/expr']
    ]) {
      const res = await rawRequest(studio.port, method, route, {
        headers: method === 'POST' ? { ...json, 'x-runnerty-studio': '1' } : {},
        body: method === 'POST' ? '{}' : undefined
      });
      expect(res.status, `${method} ${route}`).toBe(401);
    }
    const forged = await rawRequest(studio.port, 'GET', '/api/project', { headers: { cookie: `${studio.cookie}x` } });
    expect(forged.status).toBe(401);
    const ok = await studio.api('GET', '/api/project');
    expect(ok.status).toBe(200);
  });

  it('refuses a foreign Host (DNS rebinding), also for static files', async () => {
    for (const host of [
      'evil.example.com',
      `evil.example.com:${studio.port}`,
      '127.0.0.1',
      `127.0.0.1:${studio.port + 1}`
    ]) {
      const api = await rawRequest(studio.port, 'GET', '/api/project', { headers: { host, cookie: studio.cookie } });
      expect(api.status, host).toBe(403);
      const page = await rawRequest(studio.port, 'GET', '/', { headers: { host } });
      expect(page.status, host).toBe(403);
    }
    const localhost = await rawRequest(studio.port, 'GET', '/api/project', {
      headers: { host: `localhost:${studio.port}`, cookie: studio.cookie }
    });
    expect(localhost.status).toBe(200);
  });

  it('a mutating request needs the header and a same-origin Origin', async () => {
    const body = JSON.stringify({ drafts: [] });
    const noHeader = await rawRequest(studio.port, 'POST', '/api/validate', {
      headers: { ...json, cookie: studio.cookie },
      body
    });
    expect(noHeader.status).toBe(403);
    const wrongHeader = await rawRequest(studio.port, 'POST', '/api/validate', {
      headers: { ...json, cookie: studio.cookie, 'x-runnerty-studio': 'yes' },
      body
    });
    expect(wrongHeader.status).toBe(403);
    const crossOrigin = await studio.api(
      'POST',
      '/api/validate',
      { drafts: [] },
      { origin: 'http://evil.example.com' }
    );
    expect(crossOrigin.status).toBe(403);
    const otherPort = await studio.api(
      'POST',
      '/api/validate',
      { drafts: [] },
      { origin: `http://127.0.0.1:${studio.port + 1}` }
    );
    expect(otherPort.status).toBe(403);
    const sameOrigin = await studio.api(
      'POST',
      '/api/validate',
      { drafts: [] },
      { origin: `http://127.0.0.1:${studio.port}` }
    );
    expect(sameOrigin.status).toBe(200);
    expect(sameOrigin.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('a body that is too large or not JSON is refused', async () => {
    const big = await studio.api('POST', '/api/validate', {
      drafts: [{ id: 'config.json', text: 'x'.repeat(2 * 1024 * 1024 + 10) }]
    });
    expect(big.status).toBe(413);
    const text = await rawRequest(studio.port, 'POST', '/api/validate', {
      headers: { 'content-type': 'text/plain', cookie: studio.cookie, 'x-runnerty-studio': '1' },
      body: '{}'
    });
    expect(text.status).toBe(415);
  });

  it('serves a page with the CSP when the web app is not built, and GET /?token= only serves it', async () => {
    const res = await rawRequest(studio.port, 'GET', `/?token=${studio.server.token}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.text).toContain('not built');
  });

  it('serves the built web app with an SPA fallback and no path traversal', async () => {
    const webDir = path.join(demo.dir, '..', 'web');
    mkdirSync(path.join(webDir, 'assets'), { recursive: true });
    writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(path.join(webDir, 'assets', 'app.js'), 'console.log(1)');
    writeFileSync(path.join(demo.dir, '..', 'secret.txt'), 'secret');
    const runs = new FakeRuns();
    const server = await createStudioServer({ project: demo.project, runs, port: 0, webDir });
    try {
      const page = await rawRequest(server.port, 'GET', '/chains/ORDERS_PIPELINE');
      expect(page.text).toContain('<title>app</title>');
      expect(page.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
      const asset = await rawRequest(server.port, 'GET', '/assets/app.js');
      expect(asset.headers['content-type']).toContain('javascript');
      const missing = await rawRequest(server.port, 'GET', '/assets/missing.js');
      expect(missing.status).toBe(404);
      for (const evil of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt']) {
        const res = await rawRequest(server.port, 'GET', evil);
        expect(res.text, evil).not.toBe('secret');
      }
    } finally {
      await server.close();
    }
  });

  it('accepts the dev origin as Host and Origin', async () => {
    const runs = new FakeRuns();
    const server = await createStudioServer({
      project: demo.project,
      runs,
      port: 0,
      token: 'fixed-token-for-dev',
      devOrigin: 'http://127.0.0.1:5173'
    });
    try {
      expect(server.url).toBe('http://127.0.0.1:5173/?token=fixed-token-for-dev');
      const session = await rawRequest(server.port, 'POST', '/api/session', {
        headers: { ...json, host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173', 'x-runnerty-studio': '1' },
        body: JSON.stringify({ token: 'fixed-token-for-dev' })
      });
      expect(session.status).toBe(204);
    } finally {
      await server.close();
    }
  });

  it('takes the next port when the first one is busy', async () => {
    const runs = new FakeRuns();
    const server = await createStudioServer({ project: demo.project, runs, port: studio.port });
    try {
      expect(server.port).toBeGreaterThan(studio.port);
    } finally {
      await server.close();
    }
  });
});
