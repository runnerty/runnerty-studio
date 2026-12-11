// A fake npm registry on 127.0.0.1 for the tests that add a module: `runnerty add` (and the npm it runs) is pointed
// at it with npm_config_* variables, so nothing is ever installed from the real registry. It serves the packages it
// is given (a package.json, a schema.json and a scaffold, packed with the system tar) with the metadata the registry
// gives of them (description, license, maintainers, scripts, publish date...), and records what is asked.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface FakePackage {
  name: string;
  version: string;
  /** Files of the package, by path inside it (`package.json` is made from name and version when not given). */
  files: Record<string, string>;
  /**
   * What the registry says of the version besides name, version and dist (description, license, author,
   * maintainers, repository, keywords, scripts, dependencies...): the Studio shows it before installing.
   */
  manifest?: Record<string, unknown>;
  /** When the version was published (the `time` of the package document). */
  publishedAt?: string;
}

export interface FakeRegistry {
  url: string;
  /** Paths asked, in order. */
  requests: string[];
  /** npm_config_* for a child that must use this registry only (and its own empty config and cache). */
  env: Record<string, string>;
  close(): Promise<void>;
}

function pack(dir: string, pkg: FakePackage): Buffer {
  const root = path.join(dir, pkg.name.replace('/', '__'));
  const files = { 'package.json': JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2), ...pkg.files };
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, 'package', file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const out = path.join(root, 'package.tgz');
  const tar = spawnSync('tar', ['-czf', out, '-C', root, 'package'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' }
  });
  if (tar.status !== 0) throw new Error(`tar failed: ${String(tar.stderr)}`);
  return readFileSync(out);
}

/** npm settings that make it use only `registry`: no user or global npmrc, a cache of its own, no audit. */
function npmEnv(registry: string, dir: string): Record<string, string> {
  // (two files: npm refuses to load one file as both)
  const user = path.join(dir, 'user-npmrc');
  const global = path.join(dir, 'global-npmrc');
  writeFileSync(user, '');
  writeFileSync(global, '');
  return {
    npm_config_registry: registry,
    npm_config_userconfig: user,
    npm_config_globalconfig: global,
    npm_config_cache: path.join(dir, 'npm-cache'),
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
    npm_config_fetch_retries: '0',
    npm_config_fetch_timeout: '20000'
  };
}

export async function startFakeRegistry(packages: FakePackage[]): Promise<FakeRegistry> {
  const dir = mkdtempSync(path.join(tmpdir(), 'studio-fake-registry-'));
  const tarballs = new Map<string, Buffer>();
  const requests: string[] = [];
  let base = '';
  const server: Server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    requests.push(pathname);
    const tarball = tarballs.get(pathname);
    if (tarball) {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': tarball.length });
      res.end(tarball);
      return;
    }
    const pkg = packages.find(item => pathname === `/${item.name}`);
    if (!pkg) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"error":"Not found"}');
      return;
    }
    const file = `/-/${pkg.name}-${pkg.version}.tgz`;
    const bytes = tarballs.get(file)!;
    const doc = {
      name: pkg.name,
      'dist-tags': { latest: pkg.version, next: pkg.version },
      ...(pkg.publishedAt ? { time: { [pkg.version]: pkg.publishedAt } } : {}),
      versions: {
        [pkg.version]: {
          ...pkg.manifest,
          name: pkg.name,
          version: pkg.version,
          dist: {
            tarball: `${base}${file}`,
            shasum: createHash('sha1').update(bytes).digest('hex'),
            integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`
          }
        }
      }
    };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(doc));
  });
  for (const pkg of packages) tarballs.set(`/-/${pkg.name}-${pkg.version}.tgz`, pack(dir, pkg));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `${base}/`,
    requests,
    env: npmEnv(`${base}/`, dir),
    close: () =>
      new Promise<void>(resolve =>
        server.close(() => {
          rmSync(dir, { recursive: true, force: true });
          resolve();
        })
      )
  };
}

/** npm settings for a registry that cannot be reached (a closed port): every install fails as without network. */
export function unreachableRegistryEnv(): { env: Record<string, string>; cleanup(): void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'studio-no-registry-'));
  return { env: npmEnv('http://127.0.0.1:9/', dir), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
