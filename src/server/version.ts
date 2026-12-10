import { readFileSync } from 'node:fs';
import { TESTED_ENGINE_VERSION } from '../shared/api.ts';

/**
 * Engine version rules. The first version the Studio was tested with is a prerelease (4.0.0-alpha.0), so a
 * plain `>=4.0.0` would refuse it: under SemVer a prerelease is lower than its release. The check is
 * `>= TESTED_ENGINE_VERSION` with prereleases counted.
 */

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: (string | number)[];
}

const SEMVER =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

export function parseVersion(version: string): SemVer | null {
  const match = SEMVER.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.').map(part => (/^\d+$/.test(part) ? Number(part) : part)) : []
  };
}

function compareIdentifiers(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : a < b ? -1 : 1;
  // Numeric identifiers have lower precedence than alphanumeric ones.
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** SemVer 2.0.0 precedence: -1, 0 or 1. Build metadata is ignored. */
export function compareVersions(a: SemVer, b: SemVer): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  if (!a.prerelease.length && !b.prerelease.length) return 0;
  // A version without prerelease is higher than the same one with it.
  if (!a.prerelease.length) return 1;
  if (!b.prerelease.length) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index++) {
    if (index >= a.prerelease.length) return -1;
    if (index >= b.prerelease.length) return 1;
    const result = compareIdentifiers(a.prerelease[index], b.prerelease[index]);
    if (result !== 0) return result;
  }
  return 0;
}

export interface EngineVersionCheck {
  ok: boolean;
  /** True when it is exactly the tested version. */
  tested: boolean;
  version: string;
  testedVersion: string;
  /** Why it is refused, or the notice for a version newer than the tested one. */
  message?: string;
}

export function checkEngineVersion(version: string, testedVersion: string = TESTED_ENGINE_VERSION): EngineVersionCheck {
  const base = { version, testedVersion };
  const parsed = parseVersion(version);
  const tested = parseVersion(testedVersion);
  if (!tested) throw new Error(`Invalid tested version: ${testedVersion}`);
  if (!parsed) {
    return {
      ...base,
      ok: false,
      tested: false,
      message: `The installed runnerty has a version that is not valid SemVer: "${version}".`
    };
  }
  const order = compareVersions(parsed, tested);
  if (order < 0) {
    return {
      ...base,
      ok: false,
      tested: false,
      message:
        `Runnerty Studio needs runnerty ${testedVersion} or newer, and this project has runnerty ${version}. ` +
        `The Studio relies on commands of Runnerty 4 (validate, inspect, explain and expr with --json). ` +
        `Install it in the project with: npm i runnerty@next`
    };
  }
  if (order === 0) return { ...base, ok: true, tested: true };
  return {
    ...base,
    ok: true,
    tested: false,
    message: `Tested with runnerty ${testedVersion}; this project has ${version}.`
  };
}

/** The `version` of a package.json. */
export function readPackageVersion(packageJsonPath: string): string {
  const json = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: unknown };
  if (typeof json.version !== 'string') throw new Error(`No version in ${packageJsonPath}`);
  return json.version;
}
