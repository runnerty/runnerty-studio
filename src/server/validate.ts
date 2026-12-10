import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Diagnostic, DraftFile, DraftSet, FileDoc, ValidateResult } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { isInside, isTestFileId, resolveNewChainPath, resolveNewTestPath, toId } from './documents.ts';
import { HttpError } from './router.ts';
import { projectArgs, runRunnertyJson } from './runnerty-cli.ts';
import { createShadow, type Shadow, type ShadowDrafts } from './shadow.ts';

/**
 * `runnerty validate --json` of the disk or of drafts (through shadow files), one call at a time, with the
 * result cached by the content it was computed from. A live validation that is still waiting when a newer one
 * arrives is dropped (409 `superseded`); a save's validation never is.
 */

interface RawDiagnostic {
  level?: string;
  code?: string;
  file?: string;
  chain?: string;
  process?: string;
  path?: string;
  message?: string;
  suggestion?: string;
}

interface RawValidate {
  diagnostics?: RawDiagnostic[];
  chains?: number;
  processes?: number;
  planFile?: string;
}

/** Drafts resolved against the documents: only the ones that differ from disk. */
export interface ResolvedDrafts {
  shadow: ShadowDrafts;
  /** id → text, of the drafts kept that change what runnerty validates (config, plan, chains, new chains). */
  byId: Map<string, string>;
  /** Ids of the chain files the draft deletes. */
  removed: string[];
  /** id → text of the test files that differ from disk, new ones included (they do not change what validate says). */
  tests: Map<string, string>;
  /** id → absolute path where it will be, of the NEW test files of the draft set (in the order given). */
  createdTests: Map<string, string>;
  /** Ids of the test files the draft deletes (no shadow copy, no test run). */
  removedTests: string[];
}

/** A DraftSet as a route gets it (phase 1 sent a bare list of drafts). */
export function draftSetOf(value: unknown): DraftSet {
  if (value === undefined || value === null) return {};
  if (Array.isArray(value)) return { drafts: value as DraftFile[] };
  if (typeof value !== 'object') throw new HttpError(400, 'Invalid draft set.', 'bad-request');
  const set = value as DraftSet;
  if (set.drafts !== undefined && set.drafts !== null && !Array.isArray(set.drafts))
    throw new HttpError(400, '`drafts` must be a list.', 'bad-request');
  if (set.removed !== undefined && set.removed !== null && !Array.isArray(set.removed))
    throw new HttpError(400, '`removed` must be a list.', 'bad-request');
  return { drafts: set.drafts ?? undefined, removed: set.removed ?? undefined };
}

/**
 * Resolves a draft set against the documents on disk:
 *   - a draft of a document that differs from it is kept (config, plan, chain; a test apart, in `tests`);
 *   - a draft whose id is no document is a NEW test file when the id ends in `.test.json` (`resolveNewTestPath`;
 *     a shadow copy named by where it will be, in `shadow.tests`, as for a test with a draft), else a NEW chain
 *     file (`resolveNewChainPath`: a plain `.json` path inside the root, not under node_modules or a dot-folder,
 *     not an existing file). Whether the drafted plan names a new chain is not checked here: a live draft can be
 *     half done; one that is not named is simply not read;
 *   - `removed` are ids of chain or test files of the project. A removed test file is only recorded
 *     (`removedTests`): validate does not read test files, and a test run leaves it out.
 */
export function resolveDrafts(root: string, docs: FileDoc[], set: DraftSet | DraftFile[] | undefined): ResolvedDrafts {
  const { drafts, removed } = draftSetOf(set);
  const shadow: ShadowDrafts = { chains: new Map(), created: new Map(), removed: new Set(), tests: new Map() };
  const byId = new Map<string, string>();
  const tests = new Map<string, string>();
  const createdTests = new Map<string, string>();
  const seen = new Set<string>();
  for (const draft of drafts ?? []) {
    if (!draft || typeof draft.id !== 'string' || typeof draft.text !== 'string') {
      throw new HttpError(400, 'Every draft needs an `id` and a `text`.', 'bad-request');
    }
    if (seen.has(draft.id)) throw new HttpError(400, `The draft "${draft.id}" is given twice.`, 'bad-request');
    seen.add(draft.id);
    const doc = docs.find(item => item.id === draft.id);
    if (!doc && isTestFileId(draft.id)) {
      const file = resolveNewTestPath(root, docs, draft.id);
      tests.set(draft.id, draft.text);
      createdTests.set(draft.id, file);
      shadow.tests?.set(file, draft.text);
      continue;
    }
    if (!doc) {
      const file = resolveNewChainPath(root, docs, draft.id);
      byId.set(draft.id, draft.text);
      shadow.created?.set(file, draft.text);
      continue;
    }
    if (doc.text === draft.text) continue;
    if (doc.kind === 'test') {
      tests.set(doc.id, draft.text);
      shadow.tests?.set(doc.path, draft.text);
      continue;
    }
    byId.set(doc.id, draft.text);
    if (doc.kind === 'config') shadow.config = draft.text;
    else if (doc.kind === 'plan') shadow.plan = draft.text;
    else shadow.chains.set(doc.path, draft.text);
  }
  const removedIds: string[] = [];
  const removedTests: string[] = [];
  for (const id of removed ?? []) {
    if (typeof id !== 'string') throw new HttpError(400, '`removed` must be a list of file ids.', 'bad-request');
    if (seen.has(id)) throw new HttpError(400, `"${id}" is both drafted and removed.`, 'bad-request');
    seen.add(id);
    const doc = docs.find(item => item.id === id);
    if (!doc) throw new HttpError(404, `No file of the project has the id "${id}".`, 'unknown-file');
    if (doc.kind === 'test') {
      removedTests.push(id);
      continue;
    }
    if (doc.kind !== 'chain') {
      throw new HttpError(
        403,
        `Only chain and test files can be removed: ${id} is the ${doc.kind} file.`,
        'not-removable'
      );
    }
    removedIds.push(id);
    shadow.removed?.add(doc.path);
  }
  return { shadow, byId, removed: removedIds.sort(), tests, createdTests, removedTests };
}

function mapDiagnostic(root: string, raw: RawDiagnostic, shadow: Shadow | null): Diagnostic {
  const map = (text: string): string => (shadow ? shadow.mapText(text) : text);
  const level = raw.level === 'error' || raw.level === 'warning' || raw.level === 'info' ? raw.level : 'error';
  const diagnostic: Diagnostic = {
    level,
    code: String(raw.code ?? 'unknown'),
    message: map(String(raw.message ?? ''))
  };
  if (typeof raw.file === 'string') {
    diagnostic.file = map(raw.file);
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(diagnostic.file) && isInside(root, diagnostic.file)) {
      diagnostic.fileId = toId(root, diagnostic.file);
    }
  }
  if (typeof raw.chain === 'string') diagnostic.chain = raw.chain;
  if (typeof raw.process === 'string') diagnostic.process = raw.process;
  if (typeof raw.path === 'string') diagnostic.path = raw.path;
  if (typeof raw.suggestion === 'string') diagnostic.suggestion = map(raw.suggestion);
  return diagnostic;
}

/** What makes two errors "the same" when the draft is compared with the disk. */
export function diagnosticKey(diagnostic: Diagnostic): string {
  return JSON.stringify([
    diagnostic.code,
    diagnostic.fileId ?? diagnostic.file ?? '',
    diagnostic.chain ?? '',
    diagnostic.process ?? '',
    diagnostic.path ?? '',
    diagnostic.message
  ]);
}

/** Errors of `after` that `before` does not have. */
export function newErrors(before: Diagnostic[], after: Diagnostic[]): Diagnostic[] {
  const known = new Set(before.filter(item => item.level === 'error').map(diagnosticKey));
  return after.filter(item => item.level === 'error' && !known.has(diagnosticKey(item)));
}

export class Validator {
  private readonly project: ProjectContext;
  private readonly cache = new Map<string, ValidateResult>();
  private tail: Promise<void> = Promise.resolve();
  private latestLive = 0;
  private generation = 0;
  /** Number of runnerty calls made (for tests). */
  calls = 0;

  constructor(project: ProjectContext) {
    this.project = project;
  }

  /** Modules, env or something else that is not a document changed: forget every result. */
  invalidate(): void {
    this.generation++;
    this.cache.clear();
  }

  private async cacheKey(docs: FileDoc[], drafts: ResolvedDrafts): Promise<string> {
    const hash = createHash('sha256');
    hash.update(String(this.generation));
    for (const doc of docs) if (doc.kind !== 'test') hash.update(`\0${doc.id}\0${doc.hash}`);
    const env = this.project.envFile ?? `${this.project.root}/.env`;
    hash.update(`\0env\0${await readFile(env, 'utf8').catch(() => '')}`);
    for (const [id, text] of [...drafts.byId].sort((a, b) => a[0].localeCompare(b[0]))) {
      hash.update(`\0draft\0${id}\0${text}`);
    }
    for (const id of drafts.removed) hash.update(`\0removed\0${id}`);
    return hash.digest('hex');
  }

  /**
   * A number for a live validation, taken as soon as its request arrives: when it is its turn, a live validation
   * that is not the newest one is dropped.
   */
  liveTicket(): number {
    return ++this.latestLive;
  }

  private serialize<T>(task: () => Promise<T>, live: number | undefined): Promise<T> {
    const result = this.tail.then(async () => {
      if (live !== undefined && live !== this.latestLive) {
        throw new HttpError(409, 'Superseded by a newer validation.', 'superseded');
      }
      return task();
    });
    this.tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  /** Runs another runnerty command in the same queue (one CLI at a time): `runnerty test`. */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    return this.serialize(task, undefined);
  }

  /**
   * Validates a draft set (only the drafts that differ from `docs`, new chain files and removed ones) over the
   * disk. `live`: a ticket of `liveTicket()`; the validation is dropped if a newer live one arrived before it
   * starts. A save's validation has none.
   */
  async validate(
    docs: FileDoc[],
    drafts: DraftSet | DraftFile[] | undefined,
    options: { live?: number } = {}
  ): Promise<ValidateResult> {
    const resolved = resolveDrafts(this.project.root, docs, drafts);
    const key = await this.cacheKey(docs, resolved);
    const cached = this.cache.get(key);
    if (cached) return structuredClone(cached);
    return this.serialize(async () => {
      const again = this.cache.get(key);
      if (again) return structuredClone(again);
      const result = await this.run(resolved);
      if (!result.error) {
        if (this.cache.size >= 50) this.cache.delete(this.cache.keys().next().value as string);
        this.cache.set(key, result);
      }
      return structuredClone(result);
    }, options.live);
  }

  private async run(drafts: ResolvedDrafts): Promise<ValidateResult> {
    const project = this.project;
    // Test drafts do not change what validate says: no shadow for them alone.
    const shadow =
      drafts.byId.size || drafts.removed.length
        ? await createShadow(project, { ...drafts.shadow, tests: new Map() })
        : null;
    try {
      this.calls++;
      const args = [
        'validate',
        ...projectArgs(project, shadow ? { configPath: shadow.configPath, planPath: shadow.planPath } : {})
      ];
      const { data, error } = await runRunnertyJson<RawValidate>(project, args);
      if (error !== undefined || !data) {
        return {
          diagnostics: [],
          chains: 0,
          processes: 0,
          error: shadow ? shadow.mapText(error ?? 'No output') : (error ?? 'No output')
        };
      }
      return {
        diagnostics: (data.diagnostics ?? []).map(item => mapDiagnostic(project.root, item, shadow)),
        chains: Number(data.chains ?? 0),
        processes: Number(data.processes ?? 0)
      };
    } finally {
      await shadow?.cleanup();
    }
  }
}

export { mapDiagnostic };
