import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ModuleAddJob, PackageMetadata } from '../../src/shared/api.ts';
import type { SpawnFn } from '../../src/server/module-add.ts';
import {
  checkRegistryUrl,
  describePackage,
  editDistance,
  parsePackageSpec,
  registryFor,
  registryInNpmrc,
  similarOfficial,
  type FetchFn
} from '../../src/server/npm-package.ts';
import { copyDemo, REPO, snapshotFiles, startStudio, type Studio } from './helpers.ts';

// A package outside the official list: the spec, what the registry says of it, and the routes that show it and
// install it. The registry is always a fake here (an injected fetch): nothing reaches the network.

let demo: ReturnType<typeof copyDemo>;
let studio: Studio | undefined;

beforeEach(() => {
  demo = copyDemo();
});

afterEach(async () => {
  await studio?.close();
  studio = undefined;
  demo?.remove();
});

const ACCEPTED: [string, { name: string; version?: string; tag?: string }][] = [
  ['left-pad', { name: 'left-pad' }],
  ['own-executor', { name: 'own-executor' }],
  ['a.b_c', { name: 'a.b_c' }],
  ['@scope/x', { name: '@scope/x' }],
  ['@acme/executor-sftp', { name: '@acme/executor-sftp' }],
  ['x@1.2.3', { name: 'x', version: '1.2.3' }],
  ['@acme/executor-sftp@0.0.1', { name: '@acme/executor-sftp', version: '0.0.1' }],
  ['x@4.0.0-alpha.0', { name: 'x', version: '4.0.0-alpha.0' }],
  ['x@1.0.0-rc.1', { name: 'x', version: '1.0.0-rc.1' }],
  ['x@next', { name: 'x', tag: 'next' }],
  ['x@latest', { name: 'x', tag: 'latest' }],
  ['@scope/x@beta-2', { name: '@scope/x', tag: 'beta-2' }]
];

const REFUSED: unknown[] = [
  '',
  'X',
  'Left-Pad',
  '../x',
  './folder',
  '/abs/path',
  '~/x',
  'file:x',
  'file:../x.tgz',
  'x.tgz/../y',
  'https://example.com/x.tgz',
  'http://example.com/x',
  'git+https://example.com/x.git',
  'git://example.com/x.git',
  'github:user/repo',
  'user/repo',
  'npm:x',
  'alias@npm:x@1.0.0',
  'x@^1.2.3',
  'x@~1.2.3',
  'x@>=1.0.0',
  'x@1.x',
  'x@1',
  'x@1.2',
  'x@*',
  'x@x',
  'x@v1',
  'x@v1.2.3',
  'x@01.2.3',
  'x@1.2.3+build.5',
  'x@1.2.3 || 2.0.0',
  'x@1.0.0 - 2.0.0',
  'x@',
  'x@@next',
  'x@next@1.0.0',
  'x@Next',
  '@scope',
  '@scope/',
  '@/x',
  '@scope/x/y',
  '-g',
  '--prefix=/tmp',
  'x --save-dev',
  'a b',
  'x;rm -rf',
  'x&&y',
  'x|y',
  '$(x)',
  '`x`',
  'x\ny',
  '.hidden',
  '_private',
  'a'.repeat(215),
  42,
  null,
  undefined,
  { name: 'x' },
  ['x']
];

describe('the spec of a package outside the list', () => {
  it('accepts a name, with an exact version or a dist-tag', () => {
    for (const [spec, expected] of ACCEPTED) expect(parsePackageSpec(spec), spec).toEqual({ spec, ...expected });
  });

  it('refuses anything else: ranges, paths, URLs, git, aliases, options, shell text', () => {
    for (const spec of REFUSED)
      expect(() => parsePackageSpec(spec), JSON.stringify(spec)).toThrow(/no range, path, URL, git, tarball/);
  });

  it('agrees with npm on what each accepted spec is (a version or a tag of a registry package)', () => {
    const npa = createRequire(path.join(REPO, 'package.json'))('npm-package-arg') as (spec: string) => {
      name: string;
      type: string;
      registry: boolean;
    };
    for (const [spec, expected] of ACCEPTED) {
      const parsed = npa(spec);
      expect(parsed.registry, spec).toBe(true);
      expect(parsed.name, spec).toBe(expected.name);
      expect(parsed.type, spec).toBe(expected.version ? 'version' : expected.tag ? 'tag' : 'range');
    }
  });
});

describe('the typosquatting check', () => {
  const official = ['@runnerty/executor-mysql', '@runnerty/notifier-mail', '@runnerty/executor-http'];

  it('measures edits', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('abc', 'abd', 2)).toBe(1);
    expect(editDistance('abcdef', 'x', 2)).toBe(3);
  });

  it('flags names at most two edits from an official one, and the same name in another scope', () => {
    expect(similarOfficial('@runnerty/executor-mysq1', official)).toEqual([
      { name: '@runnerty/executor-mysql', why: 'distance' }
    ]);
    expect(similarOfficial('@runerty/executor-mysql', official)).toEqual([
      { name: '@runnerty/executor-mysql', why: 'scope' }
    ]);
    expect(similarOfficial('@runnerty/executor-mysqll', official)).toEqual([
      { name: '@runnerty/executor-mysql', why: 'distance' }
    ]);
    expect(similarOfficial('runnerty-executor-mysql', official)).toEqual([
      { name: '@runnerty/executor-mysql', why: 'distance' }
    ]);
    expect(similarOfficial('@acme/notifier-mail', official)).toEqual([
      { name: '@runnerty/notifier-mail', why: 'scope' }
    ]);
    expect(similarOfficial('executor-http', official)).toEqual([{ name: '@runnerty/executor-http', why: 'scope' }]);
    expect(similarOfficial('@acme/executor-sftp', official)).toEqual([]);
    expect(similarOfficial('left-pad', official)).toEqual([]);
    expect(similarOfficial('@runnerty/executor-mysql', official)).toEqual([]);
  });
});

describe('the registry', () => {
  it('reads https, or http on this machine only, never with credentials', () => {
    expect(checkRegistryUrl('https://registry.npmjs.org')?.href).toBe('https://registry.npmjs.org/');
    expect(checkRegistryUrl('http://127.0.0.1:4873/')?.href).toBe('http://127.0.0.1:4873/');
    expect(checkRegistryUrl('http://localhost:4873')?.href).toBe('http://localhost:4873/');
    for (const bad of ['http://registry.example.com/', 'https://user:pass@example.com/', 'ftp://x/', 'nope', ''])
      expect(checkRegistryUrl(bad), bad).toBeNull();
  });

  it('is the one npm uses: npm_config_registry, else the project .npmrc (scoped first), else the public one', async () => {
    expect((await registryFor(demo.dir, 'x', {})).href).toBe('https://registry.npmjs.org/');
    writeFileSync(
      path.join(demo.dir, '.npmrc'),
      '# mirror\nregistry = "https://npm.example.com/repo"\n@acme:registry=https://acme.example.com/${PART}/\n'
    );
    expect((await registryFor(demo.dir, 'x', {})).href).toBe('https://npm.example.com/repo/');
    expect((await registryFor(demo.dir, '@acme/x', { PART: 'npm' })).href).toBe('https://acme.example.com/npm/');
    expect((await registryFor(demo.dir, 'x', { npm_config_registry: 'http://127.0.0.1:9/' })).href).toBe(
      'http://127.0.0.1:9/'
    );
    await expect(registryFor(demo.dir, 'x', { npm_config_registry: 'http://npm.example.com/' })).rejects.toThrow(
      /not one the Studio reads/
    );
    expect(registryInNpmrc('registry=https://a.example.com/', '@x', {})).toBe('https://a.example.com/');
  });
});

/** A registry document of a package, as npm serves it. */
function packument(name: string, extra: Record<string, unknown> = {}, versionExtra: Record<string, unknown> = {}) {
  return {
    name,
    'dist-tags': { latest: '1.2.0', next: '2.0.0-beta.1' },
    time: { '1.2.0': '2026-11-02T10:00:00.000Z', '2.0.0-beta.1': '2026-12-01T09:30:00.000Z' },
    versions: {
      '1.2.0': {
        name,
        version: '1.2.0',
        description: 'Runs SFTP transfers\u0007 for Runnerty',
        license: 'MIT',
        author: { name: 'Ada Example', email: 'ada@example.com' },
        maintainers: [{ name: 'ada', email: 'ada@example.com' }, 'bob <bob@example.com>'],
        repository: { type: 'git', url: 'git+https://example.com/acme/executor-sftp.git' },
        keywords: ['runnerty', 'executor'],
        dependencies: { '@runnerty/module-core': '^4.0.0' },
        scripts: { test: 'jest', postinstall: 'node ./setup.js' },
        ...versionExtra
      },
      '2.0.0-beta.1': { name, version: '2.0.0-beta.1' }
    },
    ...extra
  };
}

describe('what is shown of a package', () => {
  const extra = { registry: 'https://registry.npmjs.org', official: ['@runnerty/executor-ftp'] };

  it('resolves the spec to an exact version, with who publishes it, when, its install scripts and signs', () => {
    const meta = describePackage(packument('@acme/executor-sftp'), parsePackageSpec('@acme/executor-sftp'), extra);
    expect(meta).toEqual({
      spec: '@acme/executor-sftp',
      name: '@acme/executor-sftp',
      version: '1.2.0',
      tag: 'latest',
      description: 'Runs SFTP transfers for Runnerty',
      license: 'MIT',
      author: 'Ada Example',
      maintainers: ['ada', 'bob'],
      repository: 'https://example.com/acme/executor-sftp',
      publishedAt: '2026-11-02T10:00:00.000Z',
      installScripts: [{ name: 'postinstall', command: 'node ./setup.js' }],
      runnerty: { likely: true, signs: ['keyword', 'module-core', 'name'] },
      kind: 'executor',
      similar: [],
      registry: 'https://registry.npmjs.org',
      command: 'runnerty add @acme/executor-sftp@1.2.0 --without_scaffold'
    } satisfies PackageMetadata);
    // No e-mail is kept.
    expect(JSON.stringify(meta)).not.toContain('@example.com');
  });

  it('follows a tag or an exact version, and says when there is none', () => {
    const doc = packument('x');
    expect(describePackage(doc, parsePackageSpec('x@next'), extra)).toMatchObject({
      version: '2.0.0-beta.1',
      tag: 'next',
      installScripts: [],
      runnerty: { likely: false, signs: [] },
      kind: 'unknown',
      maintainers: []
    });
    expect(describePackage(doc, parsePackageSpec('x@1.2.0'), extra).tag).toBeUndefined();
    expect(() => describePackage(doc, parsePackageSpec('x@9.9.9'), extra)).toThrow(/no version 9\.9\.9/);
    expect(() => describePackage(doc, parsePackageSpec('x@canary'), extra)).toThrow(/tag "canary"/);
    expect(() => describePackage({}, parsePackageSpec('x'), extra)).toThrow(/tag "latest"/);
  });

  it('counts a native build and an install script npm only flags', () => {
    const gyp = describePackage(packument('x', {}, { scripts: {}, gypfile: true }), parsePackageSpec('x'), extra);
    expect(gyp.installScripts).toEqual([{ name: 'install', command: 'node-gyp rebuild' }]);
    const flagged = describePackage(
      packument('x', {}, { scripts: {}, hasInstallScript: true }),
      parsePackageSpec('x'),
      extra
    );
    expect(flagged.installScripts).toEqual([{ name: 'install', command: '?' }]);
  });
});

// ───────────── the routes ─────────────

class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  pid = undefined;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill(): boolean {
    this.exit(null, 'SIGTERM');
    return true;
  }
  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) return;
    this.exitCode = code;
    this.signalCode = signal;
    this.stdout.end();
    this.stderr.end();
    setTimeout(() => this.emit('close', code, signal), 5);
  }
}

function fakeSpawn(): { spawn: SpawnFn; children: FakeChild[]; calls: string[][] } {
  const children: FakeChild[] = [];
  const calls: string[][] = [];
  const spawn: SpawnFn = (_project, args) => {
    calls.push(args);
    const child = new FakeChild();
    children.push(child);
    return child as unknown as ChildProcess;
  };
  return { spawn, children, calls };
}

/** A registry of documents by package name; it records what is asked and with which headers. */
function fakeRegistry(docs: Record<string, unknown>) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetch: FetchFn = async (input, init) => {
    asked.push({ url: input, headers: { ...(init?.headers as Record<string, string>) } });
    const name = decodeURIComponent(new URL(input).pathname.slice(1));
    const doc = docs[name];
    return doc
      ? new Response(JSON.stringify(doc), { status: 200, headers: { 'content-type': 'application/json' } })
      : new Response('{"error":"Not found"}', { status: 404 });
  };
  return { fetch, asked };
}

const ONLINE = { offline: false, cacheDir: null, source: path.join(REPO, 'catalog', 'modules.json') };
const REGISTRY_ENV = { npm_config_registry: 'http://127.0.0.1:9/' };

describe('the routes of a package outside the list', () => {
  it('shows the metadata, then installs that exact version once its name is typed', async () => {
    const fake = fakeSpawn();
    const registry = fakeRegistry({ '@acme/executor-sftp': packument('@acme/executor-sftp') });
    studio = await startStudio(demo.project, {
      catalog: ONLINE,
      registry: { fetch: registry.fetch },
      moduleAdd: { spawn: fake.spawn, env: REGISTRY_ENV }
    });
    const before = snapshotFiles(demo.dir);
    const shown = await studio.api('POST', '/api/modules/package', { spec: '@acme/executor-sftp' });
    expect(shown.status).toBe(200);
    expect(shown.json).toMatchObject({ name: '@acme/executor-sftp', version: '1.2.0', registry: 'http://127.0.0.1:9' });
    // One plain GET of the registry npm uses, with nothing of the project or the session.
    expect(registry.asked).toHaveLength(1);
    expect(registry.asked[0].url).toBe('http://127.0.0.1:9/@acme%2fexecutor-sftp');
    expect(Object.keys(registry.asked[0].headers).sort()).toEqual(['accept', 'user-agent']);
    expect(fake.calls).toEqual([]);
    expect(snapshotFiles(demo.dir)).toEqual(before);

    // The name must be typed as it is.
    const typo = await studio.api('POST', '/api/modules/add-package', {
      spec: '@acme/executor-sftp',
      confirm: '@acme/executor-sft'
    });
    expect(typo.status).toBe(400);
    expect(typo.json.code).toBe('confirm-mismatch');
    expect(fake.calls).toEqual([]);

    const started = await studio.api('POST', '/api/modules/add-package', {
      spec: '@acme/executor-sftp',
      confirm: '@acme/executor-sftp'
    });
    expect(started.status).toBe(200);
    expect(started.json as ModuleAddJob).toMatchObject({
      name: '@acme/executor-sftp',
      spec: '@acme/executor-sftp@1.2.0',
      command: 'runnerty add @acme/executor-sftp@1.2.0 --without_scaffold',
      status: 'running'
    });
    // The project's runnerty, the exact version as a positional after `--`, never the sample.
    expect(fake.calls[0]).toEqual([
      'add',
      `--config=${demo.project.configPath}`,
      '--without_scaffold',
      '--',
      '@acme/executor-sftp@1.2.0'
    ]);
    // One job at a time, as for the official ones.
    const busy = await studio.api('POST', '/api/modules/add', { name: '@runnerty/executor-http' });
    expect(busy.status).toBe(409);
    fake.children[0].exit(0);
  });

  it('refuses bad specs, the engine itself, official modules, offline, and an install whose metadata was not read', async () => {
    const fake = fakeSpawn();
    const registry = fakeRegistry({ 'left-pad': packument('left-pad') });
    studio = await startStudio(demo.project, {
      catalog: ONLINE,
      registry: { fetch: registry.fetch },
      moduleAdd: { spawn: fake.spawn, env: REGISTRY_ENV }
    });
    for (const spec of ['../x', 'x@^1.0.0', 'https://example.com/x.tgz', 'npm:x', '-g', 'git+ssh://x', '']) {
      for (const route of ['/api/modules/package', '/api/modules/add-package']) {
        const res = await studio.api('POST', route, { spec, confirm: spec });
        expect(res.status, `${route} ${spec}`).toBe(400);
        expect(res.json.code).toBe('bad-package-spec');
      }
    }
    for (const spec of ['runnerty', 'runnerty@3.4.0', '@runnerty/studio', '@runnerty/module-core']) {
      const res = await studio.api('POST', '/api/modules/package', { spec });
      expect(res.status, spec).toBe(403);
      expect(res.json.code).toBe('protected-package');
    }
    const official = await studio.api('POST', '/api/modules/package', { spec: '@runnerty/executor-http' });
    expect(official.status).toBe(409);
    expect(official.json.code).toBe('official-module');
    const missing = await studio.api('POST', '/api/modules/package', { spec: 'not-there' });
    expect(missing.status).toBe(404);
    expect(missing.json.code).toBe('package-not-found');
    const noVersion = await studio.api('POST', '/api/modules/package', { spec: 'left-pad@9.0.0' });
    expect(noVersion.status).toBe(404);
    expect(noVersion.json.code).toBe('version-not-found');
    // Installing without having read its metadata (or another spec than the one read).
    const first = await studio.api('POST', '/api/modules/add-package', { spec: 'left-pad', confirm: 'left-pad' });
    expect(first.status).toBe(409);
    expect(first.json.code).toBe('metadata-first');
    expect((await studio.api('POST', '/api/modules/package', { spec: 'left-pad' })).status).toBe(200);
    const other = await studio.api('POST', '/api/modules/add-package', { spec: 'left-pad@next', confirm: 'left-pad' });
    expect(other.json.code).toBe('metadata-first');
    // Without the header of the Studio, nothing is read nor installed.
    const noHeader = await studio.api(
      'POST',
      '/api/modules/package',
      { spec: 'left-pad' },
      { 'x-runnerty-studio': '' }
    );
    expect(noHeader.status).toBe(403);
    expect(fake.calls).toEqual([]);
    await studio.close();

    // Offline: the registry is never read.
    const offline = fakeRegistry({ 'left-pad': packument('left-pad') });
    studio = await startStudio(demo.project, {
      registry: { fetch: offline.fetch },
      moduleAdd: { spawn: fake.spawn, env: REGISTRY_ENV }
    });
    for (const route of ['/api/modules/package', '/api/modules/add-package']) {
      const res = await studio.api('POST', route, { spec: 'left-pad', confirm: 'left-pad' });
      expect(res.status, route).toBe(409);
      expect(res.json.code).toBe('offline');
      expect(res.json.error).toMatch(/--offline/);
    }
    expect(offline.asked).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('a registry that fails or answers too much is reported, and nothing is installed', async () => {
    const fake = fakeSpawn();
    const fetch: FetchFn = async input =>
      input.includes('huge')
        ? new Response('x', { status: 200, headers: { 'content-length': String(64 * 1024 * 1024) } })
        : input.includes('moved')
          ? new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.com/x' } })
          : new Response('nope', { status: 500 });
    studio = await startStudio(demo.project, {
      catalog: ONLINE,
      registry: { fetch },
      moduleAdd: { spawn: fake.spawn, env: REGISTRY_ENV }
    });
    for (const [spec, why] of [
      ['huge', /larger than/],
      ['moved', /redirect/],
      ['broken', /HTTP 500/]
    ] as const) {
      const res = await studio.api('POST', '/api/modules/package', { spec });
      expect(res.status, spec).toBe(502);
      expect(res.json.code).toBe('registry-failed');
      expect(res.json.error).toMatch(why);
    }
    expect(fake.calls).toEqual([]);
  });
});
