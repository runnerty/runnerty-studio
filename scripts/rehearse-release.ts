// Release rehearsal, without publishing: packs the Studio from a clean copy of this repository, installs the
// tarball in a temp copy of the demo fixture with runnerty@next and the fixture's modules from npm, starts it with
// `npx runnerty-studio` and checks it from outside, then checks the refusals of the CLI. Nothing is published.
//
//   node scripts/rehearse-release.ts [--tarball <file.tgz>] [--port <n>] [--keep]
//
//   --tarball  use this tarball instead of packing one (from a clean copy: this checkout's dist/ is not touched)
//   --port     port of the Studio under test (default: a free one in 4600-5599)
//   --keep     leave the temp folder (its path is printed)
//
// Needs the network (npm registry). Exit code 0 when every check passes.
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const REPO = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
  devDependencies: Record<string, string>;
};

const { values: args } = parseArgs({
  options: { tarball: { type: 'string' }, port: { type: 'string' }, keep: { type: 'boolean', default: false } }
});

/** The modules that the demo fixture declares (in the repo they are devDependencies of the Studio). */
const FIXTURE_MODULES = Object.keys(pkg.devDependencies).filter(name => name.startsWith('@runnerty/'));
/** Folders and files of the repository that never go into the tarball. */
const FORBIDDEN = [
  /^package\/src\//,
  /^package\/test\//,
  /^package\/e2e\//,
  /^package\/\.tmp\//,
  /fixtures\//,
  /\.map$/,
  /^package\/scripts\//,
  /^package\/docs\//,
  /^package\/design\//,
  /^package\/catalog\//,
  /node_modules\//,
  /\.env$/
];
const REQUIRED = [
  'LICENSE',
  'README.md',
  'CHANGELOG.md',
  'THIRD-PARTY-NOTICES',
  'package.json',
  'dist/cli.js',
  'dist/web/index.html',
  'dist/catalog/modules.json',
  'dist/server/index.js'
];

const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'studio-rehearsal-')));
const children: ChildProcess[] = [];
let failures = 0;

function ok(message: string): void {
  console.log(`  ✔ ${message}`);
}
function fail(message: string): void {
  failures++;
  console.log(`  ✖ ${message}`);
}
function check(condition: unknown, message: string, detail = ''): boolean {
  if (condition) ok(message);
  else fail(detail ? `${message}\n      ${detail.split('\n').join('\n      ')}` : message);
  return Boolean(condition);
}
function step(title: string): void {
  console.log(`\n${title}`);
}
function sh(command: string, commandArgs: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  return execFileSync(command, commandArgs, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024
  });
}
/** Runs a command and returns its exit code and output, whatever the code. */
function attempt(
  command: string,
  commandArgs: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeout = 60_000
): { code: number; output: string } {
  try {
    // A refusal is immediate: a Studio that starts instead is stopped by the timeout.
    return {
      code: 0,
      output: execFileSync(command, commandArgs, {
        cwd,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout,
        killSignal: 'SIGTERM'
      })
    };
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}
const npm = (commandArgs: string[], cwd: string): string =>
  sh('npm', [...commandArgs, '--no-audit', '--no-fund', '--loglevel=error'], cwd);

function portIsFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}
async function freePort(): Promise<number> {
  for (let i = 0; i < 200; i++) {
    const port = 4600 + Math.floor(Math.random() * 1000);
    if (await portIsFree(port)) return port;
  }
  throw new Error('No free port in 4600-5599');
}

/** The environment of the Studio under test: offline cache of its own, no colours. */
function studioEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1', XDG_CACHE_HOME: path.join(work, 'cache') };
  delete env.FORCE_COLOR;
  delete env.STUDIO_TOKEN;
  delete env.STUDIO_DEV_ORIGIN;
  return env;
}

function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        // Already gone.
      }
      resolve();
    }, 20_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      // npx and the Studio under it: the whole process group started here.
      process.kill(-child.pid!, 'SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function cleanup(): Promise<void> {
  for (const child of children) await stopChild(child);
  if (args.keep) console.log(`\nKept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
process.on('SIGINT', () => void cleanup().then(() => process.exit(130)));

// ───────────── 1. the tarball ─────────────

function pack(): string {
  step('1. Pack the tarball from a clean copy of the repository');
  const copy = path.join(work, 'repo');
  const skip = new Set(['node_modules', 'dist', '.tmp', '.git', '.DS_Store', 'test-results', 'playwright-report']);
  cpSync(REPO, copy, {
    recursive: true,
    filter: source => {
      const relative = path.relative(REPO, source);
      if (!relative) return true;
      const first = relative.split(path.sep)[0];
      if (skip.has(first) || path.basename(source) === '.DS_Store') return false;
      // The project state of the fixtures (.runnerty/) is not part of the repository.
      return !relative.split(path.sep).includes('.runnerty');
    }
  });
  npm(['ci'], copy);
  const out = path.join(work, 'pack');
  mkdirSync(out);
  // `npm pack` runs prepack, which builds (its output goes to stdout too: the tarball is found in the folder).
  sh('npm', ['pack', '--pack-destination', out, '--loglevel=error'], copy);
  const tarballs = readdirSync(out).filter(file => file.endsWith('.tgz'));
  if (tarballs.length !== 1) throw new Error(`npm pack wrote ${tarballs.length} tarballs`);
  ok(`npm pack (prepack built it): ${tarballs[0]}`);
  return path.join(out, tarballs[0]);
}

function checkTarball(tarball: string): void {
  step(`2. Contents of ${path.basename(tarball)}`);
  const files = sh('tar', ['-tzf', tarball], work).split('\n').filter(Boolean);
  const listed = new Set(files.map(file => file.replace(/^package\//, '')));
  const missing = REQUIRED.filter(file => !listed.has(file));
  check(!missing.length, `has ${REQUIRED.join(', ')}`, `missing: ${missing.join(', ')}`);
  const forbidden = files.filter(file => FORBIDDEN.some(pattern => pattern.test(file)));
  check(
    !forbidden.length,
    'nothing from src/, test/, e2e/, scripts/, docs/, .tmp/, fixtures, no source maps',
    forbidden.slice(0, 20).join('\n')
  );
  const unpacked = path.join(work, 'unpacked');
  mkdirSync(unpacked);
  sh('tar', ['-xzf', tarball, '-C', unpacked], work);
  const manifest = JSON.parse(readFileSync(path.join(unpacked, 'package', 'package.json'), 'utf8')) as {
    version: string;
    publishConfig?: { tag?: string; access?: string };
  };
  check(manifest.version === pkg.version, `version ${manifest.version}`);
  check(
    manifest.publishConfig?.tag === 'next' && manifest.publishConfig.access === 'public',
    'publishConfig: tag next, access public'
  );
  const notices = readFileSync(path.join(unpacked, 'package', 'THIRD-PARTY-NOTICES'), 'utf8');
  check(
    notices.includes(`${pkg.name} ${pkg.version}`) && /elkjs@/.test(notices),
    'THIRD-PARTY-NOTICES is of this version and lists elkjs'
  );
  const size = (file: string): number => statSync(file).size;
  let unpackedBytes = 0;
  for (const file of files) {
    const full = path.join(unpacked, file);
    if (existsSync(full) && statSync(full).isFile()) unpackedBytes += size(full);
  }
  console.log(
    `  · ${files.length} files, ${(size(tarball) / 1e6).toFixed(2)} MB packed, ${(unpackedBytes / 1e6).toFixed(2)} MB unpacked`
  );
}

// ───────────── 3. a project that installs it ─────────────

function installProject(tarball: string): string {
  step('3. Install it in a copy of the demo fixture, with runnerty@next and its modules from npm');
  const fixture = path.join(REPO, 'test', 'fixtures', 'demo');
  const project = path.join(work, 'demo');
  cpSync(fixture, project, {
    recursive: true,
    filter: source => !path.relative(fixture, source).split(path.sep).includes('.runnerty')
  });
  copyFileSync(path.join(project, '.env.example'), path.join(project, '.env'));
  npm(['install', '--save-dev', tarball, 'runnerty@next', ...FIXTURE_MODULES.map(name => `${name}@next`)], project);
  const installed = JSON.parse(
    readFileSync(path.join(project, 'node_modules', 'runnerty', 'package.json'), 'utf8')
  ) as { version: string };
  ok(`installed ${pkg.name}@${pkg.version}, runnerty ${installed.version} and ${FIXTURE_MODULES.length} modules`);
  // Only the Studio's dependencies came with it: none of its devDependencies (the web app is bundled).
  const studioOnly = [
    'react',
    'vite',
    '@xyflow/react',
    'elkjs',
    'typescript',
    'tailwindcss',
    '@playwright/test',
    'vitest'
  ];
  const leaked = studioOnly.filter(name => existsSync(path.join(project, 'node_modules', ...name.split('/'))));
  check(!leaked.length, 'no devDependency of the Studio was installed', leaked.join(', '));
  return project;
}

// ───────────── 4. the Studio, from outside ─────────────

interface Session {
  base: string;
  cookie: string;
}

async function startStudio(
  project: string,
  port: number
): Promise<{ child: ChildProcess; output: () => string; url: string }> {
  let output = '';
  const child = spawn('npx', ['runnerty-studio', '--no-open', `--port=${port}`, '--offline'], {
    cwd: project,
    env: studioEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true
  });
  children.push(child);
  child.stdout?.on('data', chunk => (output += String(chunk)));
  child.stderr?.on('data', chunk => (output += String(chunk)));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && child.exitCode === null) {
    const printed = /Open (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/.exec(output);
    if (printed) return { child, output: () => output, url: printed[1] };
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`The Studio did not start:\n${output}`);
}

async function api<T>(
  session: Session,
  method: string,
  route: string,
  body?: unknown
): Promise<{ status: number; json: T }> {
  const res = await fetch(`${session.base}${route}`, {
    method,
    headers: {
      cookie: session.cookie,
      ...(method === 'GET' ? {} : { 'content-type': 'application/json', 'x-runnerty-studio': '1' })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : undefined) as T };
}

/** The status of GET / with another Host header (fetch does not let it be set). */
function statusWithHost(base: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get(`${base}/`, { headers: { host } }, res => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.once('error', reject);
  });
}

async function checkStudio(project: string, port: number): Promise<void> {
  step(`4. npx runnerty-studio --no-open --port=${port} --offline`);
  const version = sh('npx', ['runnerty-studio', '--version'], project, studioEnv()).trim();
  check(version === pkg.version, `--version prints ${version}`);
  const studio = await startStudio(project, port);
  const banner = studio.output();
  check(banner.includes(`Runnerty Studio ${pkg.version}`), `the banner names Runnerty Studio ${pkg.version}`);
  check(new URL(studio.url).port === String(port), `listens on 127.0.0.1:${port}`);
  const base = new URL(studio.url).origin;
  const token = new URL(studio.url).searchParams.get('token') ?? '';

  const page = await fetch(`${base}/`);
  const html = await page.text();
  check(
    page.status === 200 && /<script[^>]+src="\/assets\/[^"]+\.js"/.test(html),
    'GET / serves the app (index.html with its script)'
  );
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1] ?? '';
  const asset = await fetch(`${base}${script}`);
  check(
    asset.status === 200 && /javascript/.test(asset.headers.get('content-type') ?? ''),
    `GET ${script} serves JavaScript`
  );
  const csp = page.headers.get('content-security-policy') ?? '';
  check(csp.includes("default-src 'self'"), 'the app is served with its Content-Security-Policy');

  const noSession = await fetch(`${base}/api/project`);
  check(noSession.status === 401, 'GET /api/project without a session is 401');
  const otherHost = await statusWithHost(base, `example.com:${port}`);
  check(otherHost === 403, `a request with another Host is ${otherHost} (DNS rebinding)`);
  const noHeader = await fetch(`${base}/api/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token })
  });
  check(noHeader.status === 403, 'POST /api/session without the x-runnerty-studio header is 403');
  const wrong = await fetch(`${base}/api/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-runnerty-studio': '1' },
    body: JSON.stringify({ token: 'not-the-token' })
  });
  check(
    wrong.status >= 400 && wrong.status < 500 && !wrong.headers.get('set-cookie'),
    `a wrong token gets no cookie (${wrong.status})`
  );
  const exchange = await fetch(`${base}/api/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-runnerty-studio': '1' },
    body: JSON.stringify({ token })
  });
  const setCookie = exchange.headers.get('set-cookie') ?? '';
  check(
    exchange.status === 204 && /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie),
    'the token is exchanged for an HttpOnly, SameSite=Strict cookie',
    `${exchange.status} ${setCookie}`
  );
  const session: Session = { base, cookie: setCookie.split(';')[0] };

  const info = await api<{ studio: string; engine: { version: string; tested: boolean }; name: string }>(
    session,
    'GET',
    '/api/project'
  );
  check(
    info.status === 200 && info.json.studio === pkg.version,
    `GET /api/project: studio ${info.json?.studio}, runnerty ${info.json?.engine?.version} (tested: ${info.json?.engine?.tested})`
  );

  const docs = await api<{ files: { id: string; kind: string }[] }>(session, 'GET', '/api/documents');
  const chainFiles = (docs.json?.files ?? []).filter(file => file.kind === 'chain').map(file => file.id);
  check(
    docs.status === 200 && chainFiles.length > 0,
    `GET /api/documents: ${docs.json?.files?.length} files, chain files ${chainFiles.join(', ')}`
  );

  const inspect = await api<{ chains?: { id: string }[]; error?: string }>(session, 'POST', '/api/inspect', {});
  const chains = (inspect.json?.chains ?? []).map(chain => chain.id);
  check(
    inspect.status === 200 && chains.length >= 6,
    `POST /api/inspect lists the chains: ${chains.join(', ')}`,
    JSON.stringify(inspect.json).slice(0, 400)
  );

  const validate = await api<{ diagnostics?: { level: string; code: string; message: string }[]; error?: string }>(
    session,
    'POST',
    '/api/validate',
    {}
  );
  const diagnostics = validate.json?.diagnostics ?? [];
  const errors = diagnostics.filter(d => d.level === 'error');
  check(
    validate.status === 200 && Array.isArray(validate.json?.diagnostics) && !errors.length,
    `POST /api/validate: ${diagnostics.length} diagnostics, no errors`,
    JSON.stringify(validate.json).slice(0, 600)
  );

  const catalog = await api<{ source: string; major: number; modules: { name: string; installed: boolean }[] }>(
    session,
    'GET',
    '/api/modules/catalog'
  );
  const installed = (catalog.json?.modules ?? []).filter(m => m.installed).length;
  check(
    catalog.status === 200 && catalog.json.source === 'bundled' && catalog.json.modules.length > 0,
    `GET /api/modules/catalog with --offline: source "${catalog.json?.source}", ${catalog.json?.modules?.length} modules (${installed} installed), major ${catalog.json?.major}`
  );

  await stopChild(studio.child);
  check(
    studio.child.exitCode === 0 || studio.child.signalCode !== null,
    `SIGTERM stops it (exit ${studio.child.exitCode ?? studio.child.signalCode})`
  );
}

// ───────────── 5. refusals ─────────────

function checkRefusals(project: string, port: number): void {
  step('5. Refusals');
  const bin = path.join(project, 'node_modules', '.bin', 'runnerty-studio');
  // A PATH with this Node and the system tools only: no global runnerty (npm run puts this repository's
  // node_modules/.bin on the PATH, and the machine may have one installed with -g). The Studio also looks in the
  // global prefix of its Node: process.execPath's, which the rehearsal is run with.
  const nodeOnly = path.join(work, 'node-only-bin');
  mkdirSync(nodeOnly);
  symlinkSync(process.execPath, path.join(nodeOnly, 'node'));
  const cleanPath = [nodeOnly, '/usr/bin', '/bin'].join(path.delimiter);
  const run = (dir: string, PATH = cleanPath, timeout?: number): { code: number; output: string } =>
    attempt(bin, [dir, '--no-open', `--port=${port}`], work, { ...studioEnv(), PATH }, timeout);

  const empty = path.join(work, 'not-a-project');
  mkdirSync(empty);
  let result = run(empty);
  check(
    result.code === 1 && result.output.includes('No Runnerty config at'),
    'a folder without a Runnerty project',
    result.output.trim()
  );
  console.log(`      ${result.output.trim().split('\n').join('\n      ')}`);

  const bare = path.join(work, 'no-runnerty');
  mkdirSync(bare);
  writeFileSync(path.join(bare, 'config.json'), '{ "general": {} }\n');
  writeFileSync(path.join(bare, 'plan.json'), '{ "chains": [] }\n');
  writeFileSync(path.join(bare, 'package.json'), '{ "private": true }\n');
  result = run(bare);
  check(
    result.code === 1 && result.output.includes('runnerty is not installed in this project'),
    'a project without runnerty, and none global',
    result.output.trim()
  );
  console.log(`      ${result.output.trim().split('\n').join('\n      ')}`);

  // With a global Runnerty 4 (here: the one installed in the demo copy, put on the PATH), the Studio opens the
  // project with it and says so. It keeps running: the timeout of attempt() stops it.
  result = run(bare, [path.join(project, 'node_modules', '.bin'), cleanPath].join(path.delimiter), 15_000);
  check(
    /Runnerty\s+4\.\S+/.test(result.output) &&
      result.output.includes('global, at') &&
      result.output.includes('/?token='),
    'a project without runnerty, with a global Runnerty 4: it opens and says it is global',
    result.output.trim()
  );

  const old = path.join(work, 'runnerty-3');
  cpSync(bare, old, { recursive: true });
  npm(['install', 'runnerty@3'], old);
  const version = (
    JSON.parse(readFileSync(path.join(old, 'node_modules', 'runnerty', 'package.json'), 'utf8')) as { version: string }
  ).version;
  result = run(old);
  check(
    result.code === 1 && result.output.includes(`and this project has runnerty ${version}`),
    `a project with runnerty ${version}`,
    result.output.trim()
  );
  console.log(`      ${result.output.trim().split('\n').join('\n      ')}`);
}

// ───────────── main ─────────────

try {
  console.log(`Release rehearsal of ${pkg.name}@${pkg.version} in ${work}`);
  const tarball = args.tarball ? path.resolve(args.tarball) : pack();
  if (args.tarball) console.log(`\n1. Using ${tarball}`);
  checkTarball(tarball);
  const project = installProject(tarball);
  const port = args.port ? Number(args.port) : await freePort();
  if (port === 4400) throw new Error('Use another port than 4400.');
  await checkStudio(project, port);
  checkRefusals(project, port);
} catch (error) {
  fail(`stopped: ${(error as Error).stack ?? String(error)}`);
} finally {
  await cleanup();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed. Nothing was published.');
process.exitCode = failures ? 1 : 0;
