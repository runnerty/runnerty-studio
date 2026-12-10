import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { visit, printParseErrorCode, type ParseErrorCode } from 'jsonc-parser';
import * as prettier from 'prettier';
import type { FileDoc, FileKind } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { HttpError } from './router.ts';

/** The files of the project as FileDocs: config, plan, chain files and tests. */

export function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function isUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
}

export function isInside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** File id: the path relative to the root, with `/`. */
export function toId(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

function realOrNull(file: string): string | null {
  try {
    return realpathSync(file);
  } catch {
    return null;
  }
}

/**
 * The absolute path of a file id, refused (403) when it is not inside the root, also through a symlink.
 * The file does not need to exist; the folder it would be in must be inside the root.
 */
export function resolveId(root: string, id: unknown): string {
  if (typeof id !== 'string' || !id || id.includes('\0') || path.isAbsolute(id) || /^[a-z]:/i.test(id)) {
    throw new HttpError(400, 'Invalid file id.', 'bad-id');
  }
  const file = path.resolve(root, id);
  if (!isInside(root, file) || file === root)
    throw new HttpError(403, 'The file is outside the project.', 'outside-root');
  const real =
    realOrNull(file) ??
    (() => {
      const parent = realOrNull(path.dirname(file));
      return parent ? path.join(parent, path.basename(file)) : null;
    })();
  if (!real || !isInside(root, real)) throw new HttpError(403, 'The file is outside the project.', 'outside-root');
  return real;
}

export function detectEol(text: string): '\n' | '\r\n' {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/** Why a JSON text cannot be edited safely (invalid JSON, comments, duplicate keys), or null. */
export function readOnlyReasonOf(text: string): string | null {
  let error: string | null = null;
  let comments = false;
  const keys: Set<string>[] = [];
  let duplicate: string | null = null;
  visit(
    text,
    {
      onObjectBegin: () => {
        keys.push(new Set());
      },
      onObjectEnd: () => {
        keys.pop();
      },
      onObjectProperty: property => {
        const set = keys[keys.length - 1];
        if (!set) return;
        if (set.has(property) && duplicate === null) duplicate = property;
        set.add(property);
      },
      onComment: () => {
        comments = true;
      },
      onError: (code: ParseErrorCode, offset: number) => {
        if (error === null) error = `${printParseErrorCode(code)} at offset ${offset}`;
      }
    },
    { disallowComments: false, allowTrailingComma: false, allowEmptyContent: false }
  );
  if (error) return `Invalid JSON (${error}): open it in an editor to fix it.`;
  if (comments) return 'The file has comments, which JSON does not allow: the Studio does not write it.';
  if (duplicate !== null) return `The key "${duplicate}" is repeated in an object: the Studio does not write it.`;
  try {
    JSON.parse(text);
  } catch (err) {
    return `Invalid JSON (${(err as Error).message}).`;
  }
  return null;
}

// ───────────── Prettier ─────────────

const stableCache = new Map<string, boolean>();

export async function prettierOptionsFor(file: string): Promise<prettier.Options> {
  const config = (await prettier.resolveConfig(file, { editorconfig: true })) ?? {};
  return { ...config, filepath: file };
}

/** Whether Prettier, with the project's config for that file, leaves the text unchanged. */
export async function isPrettierStable(file: string, text: string): Promise<boolean> {
  const key = `${file}\0${hashText(text)}`;
  const cached = stableCache.get(key);
  if (cached !== undefined) return cached;
  let stable = false;
  try {
    stable = (await prettier.format(text, await prettierOptionsFor(file))) === text;
  } catch {
    stable = false;
  }
  if (stableCache.size > 500) stableCache.clear();
  stableCache.set(key, stable);
  return stable;
}

/** After a change of a Prettier config file. */
export async function clearPrettierCaches(): Promise<void> {
  stableCache.clear();
  await prettier.clearConfigCache();
}

// ───────────── Which files ─────────────

type JsonObject = Record<string, unknown>;

function parseObject(text: string): JsonObject | null {
  try {
    const json = JSON.parse(text) as unknown;
    return json && typeof json === 'object' && !Array.isArray(json) ? (json as JsonObject) : null;
  } catch {
    return null;
  }
}

function generalOf(configText: string): JsonObject {
  const json = parseObject(configText);
  if (!json) return {};
  const config =
    json.config && typeof json.config === 'object' && !Array.isArray(json.config) ? (json.config as JsonObject) : json;
  return config.general && typeof config.general === 'object' ? (config.general as JsonObject) : {};
}

/**
 * The plan file as the engine finds it: none when `general.plan` is inline; `general.planFilePath` (from the
 * working directory, which is the root); else `plan.json` next to the config. A URL is no file of the project.
 */
export function resolvePlanPath(root: string, configPath: string, configText?: string): string | null {
  let text = configText;
  if (text === undefined) {
    try {
      text = readFileSync(configPath, 'utf8');
    } catch {
      text = '';
    }
  }
  const general = generalOf(text);
  if (general.plan !== undefined && general.plan !== null) return null;
  const planFilePath = general.planFilePath;
  let plan: string;
  if (typeof planFilePath === 'string' && planFilePath) {
    if (isUrl(planFilePath) || planFilePath.includes('@')) return null;
    plan = path.resolve(root, planFilePath);
  } else {
    plan = path.join(path.dirname(configPath), 'plan.json');
  }
  return realOrNull(plan) ?? plan;
}

/** Whether a chain_path value is a plain local path (not a URL, not an expression). */
export function isPlainChainPath(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !isUrl(value) && !value.includes('@');
}

/** The file a chain_path names, as the engine looks for it: from the working directory (root), then from the plan's folder. */
export function findChainFile(root: string, planPath: string, reference: string): string | null {
  const candidates = [path.resolve(root, reference), path.resolve(path.dirname(planPath), reference)];
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return realpathSync(candidate);
    } catch {
      // next
    }
  }
  return null;
}

/** The chains array of a plan text (a plan file or an inline plan). */
export function chainEntriesOf(planText: string): unknown[] {
  const plan = parseObject(planText);
  return plan && Array.isArray(plan.chains) ? plan.chains : [];
}

function chainFilesOf(root: string, planPath: string, planText: string): string[] {
  const files: string[] = [];
  for (const entry of chainEntriesOf(planText)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const reference = (entry as JsonObject).chain_path;
    if (!isPlainChainPath(reference)) continue;
    const file = findChainFile(root, planPath, reference);
    if (file && isInside(root, file) && !files.includes(file)) files.push(file);
  }
  return files;
}

/** Every `*.test.json` under the root, skipping node_modules and dot-folders. */
export async function findTestFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 12) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file, depth + 1);
      else if (entry.isFile() && entry.name.endsWith('.test.json')) found.push(file);
    }
  };
  await walk(root, 0);
  return found.sort();
}

export interface DocumentPath {
  path: string;
  kind: FileKind;
}

/** Which files are documents of the project, from what is on disk now. */
export async function documentPaths(project: ProjectContext): Promise<DocumentPath[]> {
  const { root, configPath } = project;
  const list: DocumentPath[] = [{ path: configPath, kind: 'config' }];
  let configText = '';
  try {
    configText = await readFile(configPath, 'utf8');
  } catch {
    // missing config: only it
  }
  const planPath = resolvePlanPath(root, configPath, configText);
  if (planPath && isInside(root, planPath) && existsSync(planPath)) {
    list.push({ path: planPath, kind: 'plan' });
    let planText = '';
    try {
      planText = await readFile(planPath, 'utf8');
    } catch {
      // unreadable plan
    }
    for (const file of chainFilesOf(root, planPath, planText)) list.push({ path: file, kind: 'chain' });
  } else if (planPath === null) {
    // An inline plan: its chain_path entries are files of the project too.
    const plan = generalOf(configText).plan;
    if (plan && typeof plan === 'object') {
      for (const file of chainFilesOf(root, configPath, JSON.stringify(plan))) list.push({ path: file, kind: 'chain' });
    }
  }
  for (const file of await findTestFiles(root))
    list.push({ path: (await realpath(file).catch(() => file)) as string, kind: 'test' });
  const seen = new Set<string>();
  return list.filter(item => (seen.has(item.path) ? false : (seen.add(item.path), true)));
}

export async function readFileDoc(root: string, file: string, kind: FileKind): Promise<FileDoc> {
  const text = await readFile(file, 'utf8');
  let reason: string | null = kind === 'test' ? 'Tests are read only in this version of the Studio.' : null;
  const invalid = readOnlyReasonOf(text);
  if (invalid) reason = invalid;
  const doc: FileDoc = {
    id: toId(root, file),
    path: file,
    kind,
    writable: reason === null,
    text,
    hash: hashText(text),
    prettierStable: await isPrettierStable(file, text),
    eol: detectEol(text)
  };
  if (reason) doc.readOnlyReason = reason;
  return doc;
}

/** All documents of the project (a file that disappears meanwhile is left out). */
export async function loadDocuments(project: ProjectContext): Promise<FileDoc[]> {
  const docs: FileDoc[] = [];
  for (const item of await documentPaths(project)) {
    try {
      docs.push(await readFileDoc(project.root, item.path, item.kind));
    } catch {
      // gone
    }
  }
  return docs;
}
