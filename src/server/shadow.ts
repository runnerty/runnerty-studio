import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { absolutizeConfigPaths, unwrapConfig, type ConfigObject } from './config-paths.ts';
import type { ProjectContext } from './context.ts';
import { findChainFile, isPlainChainPath, resolvePlanPath } from './documents.ts';

/**
 * Shadow files: a copy of the project with the drafts applied, under `<root>/.runnerty/studio/draft/<random>/`,
 * that runnerty can read as if it were the project.
 *
 *   - The shadow plan names every chain file by its ABSOLUTE path: a changed or new chain by its shadow copy, any
 *     other by the real file, and a removed one by a path that does not exist (so a plan that still names it says
 *     so). The working directory stays the root, so `.env` and relative paths resolve as always.
 *   - A shadow config is written only when the config changed (or holds an inline plan whose chains changed),
 *     with the values that runnerty resolves from the config's folder made absolute.
 *   - Test files with drafts get a shadow copy too (`testPaths`); the others are read where they are.
 *   - The folder is 0700, the files 0600; `cleanup()` removes it. The project's own files are never written.
 *   - `mapText` turns every shadow path back into the real one: for a new chain, where it will be created.
 */

export interface ShadowDrafts {
  /** Text of the config, when it differs from disk. */
  config?: string;
  /** Text of the plan file, when it differs from disk. */
  plan?: string;
  /** Real absolute path of a chain file → its draft text. */
  chains: Map<string, string>;
  /** Absolute path of a NEW chain file (where it will be) → its text. */
  created?: Map<string, string>;
  /** Real absolute paths of chain files the draft deletes. */
  removed?: Set<string>;
  /** Real absolute path of a test file → its draft text. */
  tests?: Map<string, string>;
}

export interface Shadow {
  dir: string;
  /** What to give runnerty as `--config` and `--plan` (null: no `--plan`). */
  configPath: string;
  planPath: string | null;
  /** Shadow file → real file. */
  files: Map<string, string>;
  /** Real test file → its shadow copy. */
  testPaths: Map<string, string>;
  /** The text with every shadow path replaced by the real one. */
  mapText(text: string): string;
  cleanup(): Promise<void>;
}

export function draftsRoot(project: ProjectContext): string {
  return path.join(project.studioDir, 'draft');
}

/** Whether a draft set changes anything (a shadow is needed). */
export function hasShadowDrafts(drafts: ShadowDrafts): boolean {
  return (
    drafts.config !== undefined ||
    drafts.plan !== undefined ||
    drafts.chains.size > 0 ||
    (drafts.created?.size ?? 0) > 0 ||
    (drafts.removed?.size ?? 0) > 0 ||
    (drafts.tests?.size ?? 0) > 0
  );
}

async function writePrivate(file: string, text: string): Promise<void> {
  await writeFile(file, text, { mode: 0o600, flag: 'wx' });
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

interface Overlay {
  /** Real chain file (or new one) → the path the shadow plan gives it. */
  target: Map<string, string>;
  /** Files that exist only in the draft. */
  created: Set<string>;
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Rewrites the chain_path entries of a chains array to absolute paths (shadow copies for changed and new chains). */
function absolutizeChains(chains: unknown, root: string, planFolderFile: string, overlay: Overlay): unknown {
  if (!Array.isArray(chains)) return chains;
  const exists = (file: string): boolean => overlay.created.has(file) || isFile(file);
  return chains.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const reference = (entry as ConfigObject).chain_path;
    if (!isPlainChainPath(reference)) return entry;
    const real = findChainFile(root, planFolderFile, reference, exists);
    if (!real) return entry;
    return { ...(entry as ConfigObject), chain_path: overlay.target.get(real) ?? real };
  });
}

export async function createShadow(project: ProjectContext, drafts: ShadowDrafts): Promise<Shadow> {
  const { root, configPath } = project;
  await mkdir(draftsRoot(project), { recursive: true, mode: 0o700 });
  const dir = path.join(draftsRoot(project), randomBytes(8).toString('hex'));
  await mkdir(dir, { mode: 0o700 });
  const files = new Map<string, string>();
  const testPaths = new Map<string, string>();
  const cleanup = async (): Promise<void> => {
    await rm(dir, { recursive: true, force: true });
  };

  try {
    const configText = drafts.config ?? (await readFile(configPath, 'utf8').catch(() => ''));
    const realPlan = resolvePlanPath(root, configPath, configText);

    // Chains: changed, new and removed.
    const overlay: Overlay = { target: new Map(), created: new Set() };
    let index = 0;
    for (const [real, text] of [...drafts.chains, ...(drafts.created ?? new Map<string, string>())]) {
      const shadow = path.join(dir, `chain-${index++}-${path.basename(real)}`);
      await writePrivate(shadow, text);
      overlay.target.set(real, shadow);
      files.set(shadow, real);
    }
    for (const real of drafts.created?.keys() ?? []) overlay.created.add(real);
    for (const real of drafts.removed ?? []) {
      // Never written: a plan that still names the file finds nothing there, as it will be after the save.
      const ghost = path.join(dir, `removed-${index++}-${path.basename(real)}`);
      overlay.target.set(real, ghost);
      files.set(ghost, real);
    }
    const chainsChanged = overlay.target.size > 0;

    // Test files
    for (const [real, text] of drafts.tests ?? []) {
      const shadow = path.join(dir, `test-${index++}-${path.basename(real)}`);
      await writePrivate(shadow, text);
      testPaths.set(real, shadow);
      files.set(shadow, real);
    }

    // Plan file
    let planPath: string | null = realPlan;
    if (realPlan && (drafts.plan !== undefined || chainsChanged)) {
      const text = drafts.plan ?? (await readFile(realPlan, 'utf8').catch(() => ''));
      const json = parse(text);
      let shadowText = text;
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        const plan = json as ConfigObject;
        shadowText = JSON.stringify(
          { ...plan, chains: absolutizeChains(plan.chains, root, realPlan, overlay) },
          null,
          2
        );
      }
      planPath = path.join(dir, path.basename(realPlan));
      await writePrivate(planPath, shadowText);
      files.set(planPath, realPlan);
    }

    // Config
    let shadowConfig = configPath;
    const inlinePlanChanged = realPlan === null && chainsChanged;
    if (drafts.config !== undefined || inlinePlanChanged) {
      const json = parse(configText);
      let text = configText;
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        const { config, wrap } = unwrapConfig(json);
        const copy = absolutizeConfigPaths(config, path.dirname(configPath));
        const general = copy.general as ConfigObject;
        if (general.plan && typeof general.plan === 'object' && !Array.isArray(general.plan)) {
          const plan = general.plan as ConfigObject;
          general.plan = { ...plan, chains: absolutizeChains(plan.chains, root, configPath, overlay) };
        }
        text = JSON.stringify(wrap(copy), null, 2);
      }
      shadowConfig = path.join(dir, path.basename(configPath));
      if (files.has(shadowConfig)) shadowConfig = path.join(dir, `config-${path.basename(configPath)}`);
      await writePrivate(shadowConfig, text);
      files.set(shadowConfig, configPath);
    }

    const pairs = [...files].sort((a, b) => b[0].length - a[0].length);
    const planFolder = realPlan ? path.dirname(realPlan) : path.dirname(configPath);
    const mapText = (text: string): string => {
      let result = text;
      for (const [shadow, real] of pairs) result = result.split(shadow).join(real);
      // Anything else under the shadow folder (a file looked for next to the shadow plan) is of the plan's folder.
      return result
        .split(dir + path.sep)
        .join(planFolder + path.sep)
        .split(dir)
        .join(planFolder);
    };
    return { dir, configPath: shadowConfig, planPath, files, testPaths, mapText, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** At start: shadow folders left by a Studio that died (older than `maxAgeMs`). */
export async function removeStaleShadows(project: ProjectContext, maxAgeMs = 10 * 60_000): Promise<void> {
  const base = draftsRoot(project);
  let entries: string[];
  try {
    entries = await readdir(base);
  } catch {
    return;
  }
  for (const name of entries) {
    const dir = path.join(base, name);
    try {
      if (Date.now() - (await stat(dir)).mtimeMs > maxAgeMs) await rm(dir, { recursive: true, force: true });
    } catch {
      // gone meanwhile
    }
  }
}
