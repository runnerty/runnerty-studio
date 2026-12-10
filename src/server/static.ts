import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { CONTENT_SECURITY_POLICY } from './auth.ts';

/** The built web app (dist/web), with a fallback to index.html for the routes of the single-page app. */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
};

/** dist/web next to the compiled server (dist/server); from the sources (src/server), the repo's dist/web. */
export function defaultWebDir(): string {
  const here = import.meta.dirname;
  return path.basename(path.dirname(here)) === 'dist'
    ? path.join(here, '..', 'web')
    : path.join(here, '..', '..', 'dist', 'web');
}

function securityHeaders(html: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'x-content-type-options': 'nosniff',
    // The first URL carries the token: never send it to anyone in a Referer.
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY'
  };
  if (html) headers['content-security-policy'] = CONTENT_SECURITY_POLICY;
  return headers;
}

const NOT_BUILT = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Runnerty Studio</title></head>
<body style="font-family: system-ui, sans-serif; background: #0a0a0b; color: #eee; padding: 3rem">
<h1>Runnerty Studio</h1>
<p>The web app is not built. Run <code>npm run build</code> in the Studio's repository, or <code>npm run dev</code> for development.</p>
</body></html>
`;

async function fileAt(file: string): Promise<{ size: number } | null> {
  try {
    const info = await stat(file);
    return info.isFile() ? { size: info.size } : null;
  } catch {
    return null;
  }
}

export async function serveStatic(
  req: IncomingMessage,
  res: ServerResponse,
  webDir: string,
  pathname: string
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', ...securityHeaders(false) });
    res.end();
    return;
  }
  const root = path.resolve(webDir);
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, securityHeaders(false));
    res.end();
    return;
  }
  let file = path.resolve(root, '.' + path.posix.normalize('/' + decoded));
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(404, securityHeaders(false));
    res.end();
    return;
  }
  let found = file === root ? null : await fileAt(file);
  if (!found) {
    // A path with an extension that does not exist is a missing asset, not a route of the app.
    if (path.extname(decoded) && path.extname(decoded) !== '.html') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...securityHeaders(false) });
      res.end('Not found');
      return;
    }
    file = path.join(root, 'index.html');
    found = await fileAt(file);
  }
  if (!found) {
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      ...securityHeaders(true)
    });
    res.end(req.method === 'HEAD' ? undefined : NOT_BUILT);
    return;
  }
  const extension = path.extname(file).toLowerCase();
  const html = extension === '.html';
  const hashedAsset =
    /[-.][A-Za-z0-9_-]{8,}\.(js|css|woff2?|svg|png)$/.test(file) && file.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'content-type': TYPES[extension] ?? 'application/octet-stream',
    'content-length': found.size,
    'cache-control': html ? 'no-store' : hashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...securityHeaders(html)
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).pipe(res);
}
