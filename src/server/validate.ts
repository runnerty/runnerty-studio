import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Diagnostic, DraftFile, FileDoc, ValidateResult } from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { isInside, toId } from './documents.ts';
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
  /** id → text, of the drafts kept. */
  byId: Map<string, string>;
}

export function resolveDrafts(docs: FileDoc[], drafts: DraftFile[] | undefined): ResolvedDrafts {
  const shadow: ShadowDrafts = { chains: new Map() };
  const byId = new Map<string, string>();
  if (drafts !== undefined && !Array.isArray(drafts))
    throw new HttpError(400, '`drafts` must be a list.', 'bad-request');
  for (const draft of drafts ?? []) {
    if (!draft || typeof draft.id !== 'string' || typeof draft.text !== 'string') {
      throw new HttpError(400, 'Every draft needs an `id` and a `text`.', 'bad-request');
    }
    const doc = docs.find(item => item.id === draft.id);
    if (!doc) throw new HttpError(404, `No file of the project has the id "${draft.id}".`, 'unknown-file');
    if (doc.text === draft.text) continue;
    if (doc.kind === 'test') continue;
    byId.set(doc.id, draft.text);
    if (doc.kind === 'config') shadow.config = draft.text;
    else if (doc.kind === 'plan') shadow.plan = draft.text;
    else shadow.chains.set(doc.path, draft.text);
  }
  return { shadow, byId };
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

  /**
   * Validates `drafts` (only the ones that differ from `docs`) over the disk. `live`: a ticket of `liveTicket()`;
   * the validation is dropped if a newer live one arrived before it starts. A save's validation has none.
   */
  async validate(
    docs: FileDoc[],
    drafts: DraftFile[] | undefined,
    options: { live?: number } = {}
  ): Promise<ValidateResult> {
    const resolved = resolveDrafts(docs, drafts);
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
    const shadow = drafts.byId.size ? await createShadow(project, drafts.shadow) : null;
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
