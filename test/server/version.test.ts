import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TESTED_ENGINE_VERSION } from '../../src/shared/api.ts';
import { checkEngineVersion, compareVersions, parseVersion, readPackageVersion } from '../../src/server/version.ts';
import { findRunnerty, StartError } from '../../src/server/project.ts';
import { REPO } from './helpers.ts';

const cmp = (a: string, b: string): number => compareVersions(parseVersion(a)!, parseVersion(b)!);

describe('engine version', () => {
  it('the tested version is 4.0.0-alpha.0', () => {
    expect(TESTED_ENGINE_VERSION).toBe('4.0.0-alpha.0');
  });

  it('orders versions as SemVer, prereleases included', () => {
    const ordered = [
      '3.9.9',
      '4.0.0-alpha',
      '4.0.0-alpha.0',
      '4.0.0-alpha.1',
      '4.0.0-alpha.beta',
      '4.0.0-beta',
      '4.0.0-beta.2',
      '4.0.0-beta.11',
      '4.0.0-rc.1',
      '4.0.0',
      '4.0.1',
      '4.1.0',
      '5.0.0-alpha.0'
    ];
    for (let i = 0; i < ordered.length; i++) {
      for (let j = 0; j < ordered.length; j++) {
        expect(Math.sign(cmp(ordered[i], ordered[j])), `${ordered[i]} vs ${ordered[j]}`).toBe(Math.sign(i - j));
      }
    }
    expect(cmp('4.0.0+build.1', '4.0.0')).toBe(0);
    expect(parseVersion('4.0')).toBeNull();
    expect(parseVersion('04.0.0')).toBeNull();
  });

  it('accepts the tested prerelease (a plain >=4.0.0 would not)', () => {
    expect(checkEngineVersion('4.0.0-alpha.0')).toMatchObject({ ok: true, tested: true });
  });

  it('accepts newer versions flagged as not tested', () => {
    for (const version of ['4.0.0-alpha.1', '4.0.0-beta.0', '4.0.0', '4.2.3', '5.0.0']) {
      const check = checkEngineVersion(version);
      expect(check, version).toMatchObject({ ok: true, tested: false });
      expect(check.message).toContain('4.0.0-alpha.0');
    }
  });

  it('refuses 3.x and older prereleases with an explanation', () => {
    for (const version of ['3.4.0', '3.99.99', '4.0.0-alpha', '2.0.0']) {
      const check = checkEngineVersion(version);
      expect(check.ok, version).toBe(false);
      expect(check.message).toContain('npm i runnerty@next');
    }
    expect(checkEngineVersion('not-a-version').ok).toBe(false);
  });

  it("reads the version of this repo's installed runnerty and accepts it", () => {
    const version = readPackageVersion(path.join(REPO, 'node_modules', 'runnerty', 'package.json'));
    expect(parseVersion(version)).not.toBeNull();
    expect(checkEngineVersion(version).ok).toBe(true);
    const found = findRunnerty(path.join(REPO, 'test', 'fixtures', 'demo'));
    expect(found.version).toBe(version);
    expect(found.bin).toBe(path.join(REPO, 'node_modules', 'runnerty', 'dist', 'index.js'));
  });
});

describe('a global runnerty when the project has none', () => {
  /** A project without runnerty and a global prefix `<prefix>/bin/runnerty -> ../lib/node_modules/runnerty/...`. */
  function setup(globalVersion: string | null): {
    root: string;
    env: NodeJS.ProcessEnv;
    execPath: string;
    pkg: string;
  } {
    const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'studio-global-')));
    const root = path.join(base, 'project');
    mkdirSync(root);
    writeFileSync(path.join(root, 'config.json'), '{}');
    const prefix = path.join(base, 'prefix');
    const pkg = path.join(prefix, 'lib', 'node_modules', 'runnerty');
    mkdirSync(path.join(prefix, 'bin'), { recursive: true });
    if (globalVersion) {
      mkdirSync(path.join(pkg, 'dist'), { recursive: true });
      writeFileSync(path.join(pkg, 'dist', 'index.js'), '#!/usr/bin/env node\n');
      writeFileSync(
        path.join(pkg, 'package.json'),
        JSON.stringify({ name: 'runnerty', version: globalVersion, bin: { runnerty: 'dist/index.js' } })
      );
      symlinkSync('../lib/node_modules/runnerty/dist/index.js', path.join(prefix, 'bin', 'runnerty'));
    }
    // A Node of another prefix with nothing installed, so the real global of this machine never counts.
    const execPath = path.join(base, 'other-node', 'bin', 'node');
    return { root, env: { PATH: path.join(prefix, 'bin') }, execPath, pkg };
  }

  it('uses a global Runnerty 4 found on the PATH, and says it is the global one', () => {
    const { root, env, execPath, pkg } = setup('4.0.0-alpha.0');
    const found = findRunnerty(root, { env, execPath });
    expect(found).toEqual({
      packageDir: pkg,
      bin: path.join(pkg, 'dist', 'index.js'),
      version: '4.0.0-alpha.0',
      source: 'global'
    });
  });

  it('finds it in the global prefix of the Node that runs the Studio when it is not on the PATH', () => {
    const { root, pkg } = setup('4.0.0-alpha.0');
    const execPath = path.join(pkg, '..', '..', '..', 'bin', 'node');
    expect(findRunnerty(root, { env: { PATH: '' }, execPath }).packageDir).toBe(pkg);
  });

  it('refuses a global Runnerty 3, naming its version', () => {
    const { root, env, execPath } = setup('3.5.0');
    expect(() => findRunnerty(root, { env, execPath })).toThrow(StartError);
    expect(() => findRunnerty(root, { env, execPath })).toThrow(
      /global one .* is 3\.5\.0: Runnerty Studio needs Runnerty 4/
    );
  });

  it('says it is neither in the project nor global when there is none', () => {
    const { root, env, execPath } = setup(null);
    expect(() => findRunnerty(root, { env, execPath })).toThrow(/not installed in this project .*nor globally/);
  });

  it("prefers the project's own runnerty to a global one", () => {
    const { env, execPath } = setup('4.9.9');
    const found = findRunnerty(path.join(REPO, 'test', 'fixtures', 'demo'), { env, execPath });
    expect(found.source).toBe('project');
    expect(found.packageDir).toBe(path.join(REPO, 'node_modules', 'runnerty'));
  });
});
