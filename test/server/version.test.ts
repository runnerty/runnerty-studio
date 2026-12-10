import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TESTED_ENGINE_VERSION } from '../../src/shared/api.ts';
import { checkEngineVersion, compareVersions, parseVersion, readPackageVersion } from '../../src/server/version.ts';
import { findRunnerty } from '../../src/server/project.ts';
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
