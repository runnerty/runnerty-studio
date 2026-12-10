import type {
  DraftFile,
  DraftSet,
  ExplainResult,
  ExprRequest,
  ExprResult,
  FileDoc,
  FunctionEntry,
  InspectResult,
  InspectedChain
} from '../shared/api.ts';
import type { ProjectContext } from './context.ts';
import { isInside, toId } from './documents.ts';
import { HttpError } from './router.ts';
import { opt, positional, projectArgs, runRunnerty, type CliOptions } from './runnerty-cli.ts';
import { createShadow, hasShadowDrafts, type Shadow } from './shadow.ts';
import { mapDiagnostic, resolveDrafts } from './validate.ts';

/**
 * inspect, explain, expr and the function catalog, asked to the project's runnerty. Arguments always follow the
 * same template: subcommand, options as `--name=value`, `--json`, and `--` before positionals, so no value can be
 * read as an option (an expression that is literally `--reveal` stays an expression). `--reveal` is never given.
 */

export const EXPLAIN_LIMIT = 100;

/**
 * Runs a command that prints JSON. `--json` goes before the positionals (after `--` it would be a positional
 * itself). A `{ "error": "..." }` answer comes back as `{ error }`.
 */
export async function runJson<T>(
  project: ProjectContext,
  args: string[],
  positionals: string[] = [],
  options: CliOptions = {}
): Promise<{ data?: T; error?: string }> {
  const full = [...args, '--json', ...(positionals.length ? positional(...positionals) : [])];
  const result = await runRunnerty(project, full, options);
  const text = result.stdout.trim();
  if (!text) return { error: result.stderr.trim() || `runnerty exited with code ${result.code} and no output` };
  try {
    const data = JSON.parse(text) as T & { error?: unknown };
    if (
      data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      typeof data.error === 'string' &&
      Object.keys(data).length === 1
    ) {
      return { error: data.error };
    }
    return { data };
  } catch {
    return { error: `runnerty did not print JSON: ${text.slice(0, 300)}` };
  }
}

function fileIdOf(root: string, file: unknown): string | undefined {
  if (typeof file !== 'string' || /^[a-z][a-z0-9+.-]*:\/\//i.test(file) || !isInside(root, file)) return undefined;
  return toId(root, file);
}

// ───────────── inspect ─────────────

interface RawInspect {
  planFile?: string;
  diagnostics?: unknown[];
  chains?: (InspectedChain & Record<string, unknown>)[];
  queues?: InspectResult['queues'];
}

/** A shadow of the draft set when it changes what runnerty reads (test drafts aside), else null. */
async function shadowOf(
  project: ProjectContext,
  docs: FileDoc[],
  drafts?: DraftSet | DraftFile[]
): Promise<Shadow | null> {
  const resolved = resolveDrafts(project.root, docs, drafts);
  const shadowDrafts = { ...resolved.shadow, tests: new Map<string, string>() };
  return hasShadowDrafts(shadowDrafts) ? createShadow(project, shadowDrafts) : null;
}

export async function inspect(
  project: ProjectContext,
  docs: FileDoc[],
  drafts?: DraftSet | DraftFile[]
): Promise<InspectResult> {
  const shadow = await shadowOf(project, docs, drafts);
  try {
    const map = (text: string): string => (shadow ? shadow.mapText(text) : text);
    const args = [
      'inspect',
      ...projectArgs(project, shadow ? { configPath: shadow.configPath, planPath: shadow.planPath } : {})
    ];
    const { data, error } = await runJson<RawInspect>(project, args);
    if (error !== undefined || !data) return { diagnostics: [], chains: [], error: map(error ?? 'No output') };
    const result: InspectResult = {
      diagnostics: (data.diagnostics ?? []).map(item => mapDiagnostic(project.root, item as never, shadow)),
      chains: (data.chains ?? []).map(chain => {
        const copy = { ...chain } as InspectedChain;
        if (typeof chain.file === 'string') {
          copy.file = map(chain.file);
          const id = fileIdOf(project.root, copy.file);
          if (id) copy.fileId = id;
        }
        return copy;
      })
    };
    if (typeof data.planFile === 'string') result.planFile = map(data.planFile);
    if (data.queues) result.queues = data.queues;
    return result;
  } finally {
    await shadow?.cleanup();
  }
}

// ───────────── explain ─────────────

function checkDate(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 64 || Number.isNaN(Date.parse(value))) {
    throw new HttpError(400, `\`${name}\` must be a date in ISO 8601.`, 'bad-request');
  }
  return value;
}

/** `next` clamped to 1..100 (the most the CLI gives); 20 when it is not given. */
export function clampNext(value: unknown): number {
  const number = value === undefined || value === null || value === '' ? 20 : Math.trunc(Number(value));
  if (!Number.isFinite(number)) return 20;
  return Math.min(EXPLAIN_LIMIT, Math.max(1, number));
}

/**
 * `runnerty explain CHAIN --next N --json`: of what is on disk, or of a draft set (through the shadow) when `docs`
 * and a non-empty `drafts` are given.
 */
export async function explain(
  project: ProjectContext,
  query: { chain?: unknown; next?: unknown; at?: unknown },
  draft?: { docs: FileDoc[]; drafts: DraftSet }
): Promise<ExplainResult> {
  if (typeof query.chain !== 'string' || !query.chain) throw new HttpError(400, '`chain` is required.', 'bad-request');
  const chain = query.chain;
  const next = clampNext(query.next);
  const at = checkDate(query.at, 'at');
  const shadow = draft ? await shadowOf(project, draft.docs, draft.drafts) : null;
  try {
    const map = (text: string): string => (shadow ? shadow.mapText(text) : text);
    const args = [
      'explain',
      ...projectArgs(project, shadow ? { configPath: shadow.configPath, planPath: shadow.planPath } : {}),
      opt('--next', next)
    ];
    if (at) args.push(opt('--at', at));
    const { data, error } = await runJson<Omit<ExplainResult, 'requested' | 'limit'>>(project, args, [chain]);
    const base = { requested: next, limit: EXPLAIN_LIMIT };
    if (error !== undefined || !data) {
      return { chain, diagnostics: [], depends_chains: [], triggers: [], ...base, error: map(error ?? 'No output') };
    }
    const result: ExplainResult = {
      ...data,
      chain: data.chain ?? chain,
      diagnostics: (data.diagnostics ?? []).map(item => mapDiagnostic(project.root, item as never, shadow)),
      depends_chains: data.depends_chains ?? [],
      triggers: data.triggers ?? [],
      ...base
    };
    if (typeof data.file === 'string') result.file = map(data.file);
    return result;
  } finally {
    await shadow?.cleanup();
  }
}

// ───────────── expr ─────────────

function checkName(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 500)
    throw new HttpError(400, `\`${name}\` must be a text.`, 'bad-request');
  return value;
}

export async function expr(project: ProjectContext, request: ExprRequest): Promise<ExprResult> {
  if (!request || typeof request !== 'object') throw new HttpError(400, 'Invalid request.', 'bad-request');
  const chain = checkName(request.chain, 'chain');
  const process = checkName(request.process, 'process');
  const field = checkName(request.field, 'field');
  const at = checkDate(request.at, 'at');
  const expression = request.expression;
  if (expression !== undefined && typeof expression !== 'string') {
    throw new HttpError(400, '`expression` must be a text.', 'bad-request');
  }
  if (expression === undefined && !chain)
    throw new HttpError(400, 'Give an `expression`, or a `chain`.', 'bad-request');
  if ((process || field) && !chain) throw new HttpError(400, '`process` and `field` need a `chain`.', 'bad-request');
  const values = request.values;
  if (values !== undefined && (values === null || typeof values !== 'object' || Array.isArray(values))) {
    throw new HttpError(400, '`values` must be an object.', 'bad-request');
  }

  const args = ['expr', ...projectArgs(project)];
  if (chain) args.push(opt('--chain', chain));
  if (process) args.push(opt('--process', process));
  if (field) args.push(opt('--field', field));
  if (values) args.push(opt('--values', JSON.stringify(values)));
  if (at) args.push(opt('--at', at));
  // Never `--reveal`: env values and secrets stay hidden.
  const { data, error } = await runJson<ExprResult>(project, args, expression !== undefined ? [expression] : []);
  if (error !== undefined || !data) return { items: [], error: error ?? 'No output' };
  return { items: Array.isArray(data.items) ? data.items : [] };
}

// ───────────── functions ─────────────

export class FunctionCatalog {
  private readonly project: ProjectContext;
  private cached: Promise<{ functions: FunctionEntry[] }> | null = null;

  constructor(project: ProjectContext) {
    this.project = project;
  }

  invalidate(): void {
    this.cached = null;
  }

  get(): Promise<{ functions: FunctionEntry[] }> {
    // A fixed flag without a value: the whole catalog.
    this.cached ??= runJson<{ functions?: FunctionEntry[] }>(this.project, ['expr', '--functions']).then(
      ({ data, error }) => {
        if (error !== undefined || !data) {
          this.cached = null;
          throw new HttpError(502, `runnerty expr --functions failed: ${error ?? 'no output'}`, 'cli-failed');
        }
        return { functions: Array.isArray(data.functions) ? data.functions : [] };
      }
    );
    return this.cached;
  }
}
