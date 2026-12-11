import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISABLED_OCCURRENCE_REASON } from '../shared/api.ts';
import type {
  ChainOccurrences,
  DeadlineOccurrences,
  FileDoc,
  OccurrencesRequest,
  OccurrencesResult,
  ScheduleOccurrence,
  ScheduleOccurrences,
  ServerParams
} from '../shared/api.ts';
import { unwrapConfig } from './config-paths.ts';
import type { ProjectContext } from './context.ts';
import { findChainFile, isPlainChainPath, isUrl, resolvePlanPath } from './documents.ts';
import { runJson } from './engine.ts';
import { HttpError } from './router.ts';
import { errorFields, said, type Said } from './text.ts';
import { cliEnv, opt, projectArgs } from './runnerty-cli.ts';
import type { ChildItem, ChildResult } from './schedule-child.ts';
import { createShadow, hasShadowDrafts, type Shadow } from './shadow.ts';
import { draftSetOf, resolveDrafts, type ResolvedDrafts } from './validate.ts';

/**
 * POST /api/schedules/occurrences: the occurrences of every schedule of the chains in a period, computed with the
 * project's own engine (its schedule module, in a child process: engine code never runs in the Studio's process),
 * and the verdict of the calendars, asked to `runnerty explain --at` once per local day of the schedule's zone (the
 * calendars are all-day events) and cached.
 *
 * The chains are read from the documents with the drafts applied; no engine call is needed for that.
 */

/** Most occurrences returned for one schedule. */
export const MAX_OCCURRENCES = 5000;
/** Longest period asked for. */
export const MAX_PERIOD_DAYS = 400;
/** Most `explain` calls (days with calendars not in the cache) made for one request. */
export const MAX_CALENDAR_CHECKS = 400;

export const UNSUPPORTED_ENGINE =
  'This version of runnerty does not expose the schedule module the Studio uses: only the next occurrences (explain) are available.';

const DISABLED_REASON = DISABLED_OCCURRENCE_REASON;

/**
 * Why occurrences cannot be computed, in the Studio's own words (the web translates them: `error.<code>` of its
 * `schedules` namespace). What the engine's schedule module answers is shown as it comes.
 */
export const OccurrencesError = {
  unsupportedEngine: (): Said => said(UNSUPPORTED_ENGINE, 'unsupported-engine'),
  noInterval: (): Said => said('The trigger has no schedule_interval.', 'no-interval'),
  intervalExpression: (value: string): Said =>
    said(
      `"${value}" is an expression: its value is only known when the engine runs, so its occurrences cannot be computed here.`,
      'interval-expression',
      { value }
    ),
  recurrenceObject: (): Said =>
    said(
      'schedule_interval is a recurrence object: only the trigger module reads it, so its occurrences cannot be computed here.',
      'recurrence-object'
    ),
  ruleExpression: (rule: string): Said =>
    said(
      `"${rule}" uses an expression: its value is only known when the engine runs, so its occurrences cannot be computed here.`,
      'rule-expression',
      { rule }
    ),
  notASchedule: (value: string): Said =>
    said(`schedule_interval ${value} is not a schedule.`, 'not-a-schedule', { value }),
  deadlineNoAt: (): Said => said('The deadline has no "at".', 'deadline-no-at'),
  deadlineExpression: (at: string): Said =>
    said(`"${at}" uses an expression: its value is only known when the engine runs.`, 'deadline-expression', { at }),
  childTimeout: (signal: string): Said =>
    said(`The occurrences could not be computed in time (${signal}).`, 'compute-timeout', { signal }),
  childFailed: (code: number | null, detail: string): Said =>
    said(`The occurrences could not be computed (code ${code}): ${detail}`, 'compute-failed', {
      code: String(code),
      detail
    }),
  tooManyChecks: (max: number): Said =>
    said(
      `The calendars of more than ${max} days would have to be checked: ask for a shorter period.`,
      'too-many-checks',
      { max }
    ),
  calendarsFailed: (detail: string): Said =>
    said(`The calendars could not be checked: ${detail}`, 'calendars-failed', { detail }),
  calendarsIncomplete: (): Said =>
    said('The calendars could not be checked for every day: ask again.', 'calendars-incomplete'),
  calendarsUnchecked: (calendars: string): Said =>
    said(
      `Its calendars (${calendars}) are not checked by the Studio: the due times are shown without them.`,
      'calendars-unchecked',
      { calendars }
    )
};

/** An error of the Studio that carries its translatable form (the child that computes occurrences failed). */
class SaidError extends Error {
  readonly said: Said;
  constructor(value: Said) {
    super(value.text);
    this.said = value;
  }
}

/** Sets `error` (with its code and parameters) on an item: a `Said`, or a plain text (the engine's words). */
function setError(
  item: { error?: string; errorCode?: string; errorParams?: ServerParams },
  error: Said | string
): void {
  delete item.errorCode;
  delete item.errorParams;
  if (typeof error === 'string') item.error = error;
  else Object.assign(item, errorFields(error));
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function childScript(): string {
  // `.ts` when the Studio runs from the sources, `.js` from dist.
  const self = fileURLToPath(import.meta.url);
  return path.join(path.dirname(self), `schedule-child${path.extname(self)}`);
}

export function scheduleModulePath(project: ProjectContext): string {
  // runnertyBin: <runnerty>/dist/index.js
  return path.join(path.dirname(project.runnertyBin), 'lib', 'scheduler', 'schedule.js');
}

// ───────────── the chains, as drafted ─────────────

export interface EffectiveChain {
  chain: Json;
  /** The text it was read from (for the cache of the calendar verdicts). */
  text: string;
}

export interface EffectiveProject {
  configText: string;
  config: Json;
  chains: EffectiveChain[];
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The config and the chains of the plan as the draft set makes them (what is not drafted is read from disk). */
export function effectiveProject(project: ProjectContext, docs: FileDoc[], resolved: ResolvedDrafts): EffectiveProject {
  const { root, configPath } = project;
  const drafts = resolved.shadow;
  const byPath = new Map(docs.map(doc => [doc.path, doc]));
  const read = (file: string): string | undefined => {
    const drafted = drafts.chains.get(file) ?? drafts.created?.get(file);
    if (drafted !== undefined) return drafted;
    if (drafts.removed?.has(file)) return undefined;
    const doc = byPath.get(file);
    if (doc) return doc.text;
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
  };
  const exists = (file: string): boolean =>
    Boolean(drafts.created?.has(file)) || (!drafts.removed?.has(file) && isFile(file));

  const configText = drafts.config ?? byPath.get(configPath)?.text ?? read(configPath) ?? '';
  let config: Json = {};
  try {
    config = unwrapConfig(JSON.parse(configText)).config;
  } catch {
    config = {};
  }
  const general = isObject(config.general) ? config.general : {};
  const planPath = resolvePlanPath(root, configPath, configText);
  let plan: unknown;
  let planFile = configPath;
  if (planPath === null) {
    plan = general.plan;
  } else {
    planFile = planPath;
    const text = drafts.plan !== undefined && byPath.get(planPath)?.kind === 'plan' ? drafts.plan : read(planPath);
    plan = text === undefined ? undefined : parseJson(text);
  }
  const entries = isObject(plan) && Array.isArray(plan.chains) ? plan.chains : [];

  const chains: EffectiveChain[] = [];
  const resolve = (entry: unknown, text: string, depth: number): void => {
    if (!isObject(entry) || depth > 10) return;
    if (!Object.hasOwn(entry, 'chain_path')) {
      if (typeof entry.id === 'string') chains.push({ chain: entry, text });
      return;
    }
    if (!isPlainChainPath(entry.chain_path)) return;
    const file = findChainFile(root, planFile, entry.chain_path, exists);
    if (!file) return;
    const fileText = read(file);
    if (fileText === undefined) return;
    resolve(parseJson(fileText), fileText, depth + 1);
  };
  for (const entry of entries) resolve(entry, JSON.stringify(entry), 0);
  return { configText, config, chains };
}

// ───────────── what is computed ─────────────

/** Why a schedule_interval cannot be computed before asking the engine, or undefined. */
function precheck(interval: unknown): Said | undefined {
  if (interval === undefined || interval === null || interval === '') return OccurrencesError.noInterval();
  if (typeof interval === 'string') {
    if (interval.includes('@')) return OccurrencesError.intervalExpression(interval);
    return undefined;
  }
  if (isObject(interval)) {
    if (typeof interval.rule !== 'string') return OccurrencesError.recurrenceObject();
    if (interval.rule.includes('@') || (typeof interval.tz === 'string' && interval.tz.includes('@')))
      return OccurrencesError.ruleExpression(interval.rule);
    return undefined;
  }
  return OccurrencesError.notASchedule(JSON.stringify(interval));
}

function calendarText(calendars: unknown): string[] {
  if (!isObject(calendars)) return [];
  return ['allow', 'disallow'].filter(key => calendars[key]).map(key => `${key} ${String(calendars[key])}`);
}

/** As `runnerty explain` describes a schedule trigger. */
function describe(trigger: Json): string {
  const interval = trigger.schedule_interval;
  const expression = typeof interval === 'string' ? interval : isObject(interval) ? interval.rule : undefined;
  const tz = isObject(interval) && interval.tz ? ` (${String(interval.tz)})` : '';
  const schedule = typeof expression === 'string' ? `${expression}${tz}` : JSON.stringify(interval);
  const calendars = calendarText(trigger.calendars);
  const deadline = trigger.deadline ? `, deadline ${String(trigger.deadline)}` : '';
  return `schedule ${schedule}${calendars.length ? `, calendars: ${calendars.join(', ')}` : ''}${deadline}`;
}

function hasCalendars(calendars: unknown): boolean {
  return calendarText(calendars).length > 0;
}

function dateOf(value: unknown, name: string): Date {
  if (typeof value !== 'string' || value.length > 64 || Number.isNaN(Date.parse(value)))
    throw new HttpError(400, `\`${name}\` must be a date in ISO 8601.`, 'bad-request');
  return new Date(value);
}

/** The calendar files of the config (paths and modification times): a change of one forgets the verdicts. */
function calendarsStamp(project: ProjectContext, config: Json): string {
  const general = isObject(config.general) ? config.general : {};
  const parts: string[] = [];
  const stamp = (file: string): void => {
    try {
      parts.push(`${file}:${statSync(file).mtimeMs}`);
    } catch {
      parts.push(`${file}:-`);
    }
  };
  if (isObject(general.calendars)) {
    for (const value of Object.values(general.calendars)) {
      if (typeof value !== 'string') continue;
      if (isUrl(value) || value.includes('@')) {
        parts.push(value);
        continue;
      }
      // From the working directory (the root), then from the config's folder: as the engine looks for it.
      stamp(path.resolve(project.root, value));
      stamp(path.resolve(path.dirname(project.configPath), value));
    }
  }
  if (typeof general.calendarsFolder === 'string' && !general.calendarsFolder.includes('@')) {
    for (const base of [project.root, path.dirname(project.configPath)]) {
      const folder = path.resolve(base, general.calendarsFolder);
      try {
        for (const name of readdirSync(folder).sort()) if (name.endsWith('.ics')) stamp(path.join(folder, name));
      } catch {
        parts.push(`${folder}:-`);
      }
    }
  }
  return parts.join('\n');
}

interface Verdict {
  runs: boolean;
  reasons: string[];
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

export interface OccurrencesOptions {
  /** Concurrent `explain` calls (default 3). */
  concurrency?: number;
  /** Time limit of the child process (default 30 s). */
  childTimeoutMs?: number;
  /** Override of the engine's schedule module (tests). */
  modulePath?: string;
}

export class ScheduleOccurrencesService {
  readonly project: ProjectContext;
  readonly options: OccurrencesOptions;
  /** Calendar verdicts by (chain text, config text, calendar files, trigger, day). */
  readonly cache = new Map<string, Verdict>();
  /** Number of `explain` calls made (tests). */
  explainCalls = 0;

  constructor(project: ProjectContext, options: OccurrencesOptions = {}) {
    this.project = project;
    this.options = options;
  }

  /** Runs the child with the engine's schedule module. */
  runChild(items: ChildItem[]): Promise<{ results?: ChildResult[]; unsupported?: string }> {
    const project = this.project;
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [childScript()], {
        cwd: project.root,
        env: cliEnv(),
        stdio: ['pipe', 'pipe', 'pipe']
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', chunk => (stdout += chunk));
      child.stderr.setEncoding('utf8').on('data', chunk => (stderr += chunk));
      const timer = setTimeout(() => child.kill('SIGKILL'), this.options.childTimeoutMs ?? 30_000);
      child.on('error', error => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        try {
          resolve(JSON.parse(stdout) as { results?: ChildResult[]; unsupported?: string });
        } catch {
          reject(
            new SaidError(
              signal
                ? OccurrencesError.childTimeout(signal)
                : OccurrencesError.childFailed(code, stderr.trim().slice(0, 500))
            )
          );
        }
      });
      child.stdin.on('error', () => undefined);
      child.stdin.end(JSON.stringify({ module: this.options.modulePath ?? scheduleModulePath(project), items }));
    });
  }

  async occurrences(docs: FileDoc[], request: OccurrencesRequest): Promise<OccurrencesResult> {
    if (!isObject(request)) throw new HttpError(400, 'The body must be a JSON object.', 'bad-request');
    const from = dateOf(request.from, 'from');
    const to = dateOf(request.to, 'to');
    if (to.getTime() <= from.getTime()) throw new HttpError(400, '`to` must be after `from`.', 'bad-request');
    if (to.getTime() - from.getTime() > MAX_PERIOD_DAYS * 86_400_000)
      throw new HttpError(400, `The period can have at most ${MAX_PERIOD_DAYS} days.`, 'bad-request');
    let only: Set<string> | undefined;
    if (request.chains !== undefined && request.chains !== null) {
      if (!Array.isArray(request.chains) || request.chains.some(item => typeof item !== 'string'))
        throw new HttpError(400, '`chains` must be a list of chain ids.', 'bad-request');
      only = new Set(request.chains);
    }
    const resolved = resolveDrafts(this.project.root, docs, draftSetOf(request));
    const effective = effectiveProject(this.project, docs, resolved);
    const base: OccurrencesResult = { from: from.toISOString(), to: to.toISOString(), chains: [], source: 'engine' };

    const triggers = Array.isArray(effective.config.triggers) ? effective.config.triggers : [];
    const scheduleIds = new Set(
      triggers
        .filter(isObject)
        .filter(item => typeof item.type === 'string' && item.type.includes('trigger-schedule'))
        .map(item => item.id)
    );

    // `from` is exclusive for the engine: one millisecond before it, so that an occurrence at `from` is given.
    const span = { from: new Date(from.getTime() - 1).toISOString(), to: to.toISOString(), max: MAX_OCCURRENCES };
    const items: ChildItem[] = [];
    const chains: {
      result: ChainOccurrences;
      source: EffectiveChain;
      calendarTriggers: number[];
      deadlineMeta: { index: number; calendars: unknown }[];
    }[] = [];
    for (const source of effective.chains) {
      const chain = source.chain;
      const id = chain.id as string;
      if (only && !only.has(id)) continue;
      const result: ChainOccurrences = { chain: id, schedules: [], deadlines: [] };
      if (chain.disable) result.disabled = true;
      const calendarTriggers: number[] = [];
      const deadlineMeta: { index: number; calendars: unknown }[] = [];
      (Array.isArray(chain.triggers) ? chain.triggers : []).forEach((trigger, index) => {
        if (!isObject(trigger) || !scheduleIds.has(trigger.id)) return;
        const interval = trigger.schedule_interval;
        const schedule: ScheduleOccurrences = {
          trigger: index,
          id: String(trigger.id),
          rule:
            typeof interval === 'string'
              ? interval
              : isObject(interval) && typeof interval.rule === 'string'
                ? interval.rule
                : JSON.stringify(interval ?? null),
          description: describe(trigger),
          occurrences: []
        };
        if (isObject(interval) && typeof interval.tz === 'string' && interval.tz) schedule.tz = interval.tz;
        if (trigger.deadline !== undefined && trigger.deadline !== null && trigger.deadline !== '')
          schedule.deadline = String(trigger.deadline);
        const problem = precheck(interval);
        if (problem) setError(schedule, problem);
        else {
          const days = hasCalendars(trigger.calendars) && !chain.disable;
          if (days) calendarTriggers.push(index);
          items.push({
            key: `${id}\0t\0${index}`,
            params: { schedule_interval: interval, start_date: trigger.start_date, end_date: trigger.end_date },
            ...span,
            days
          });
        }
        result.schedules.push(schedule);
      });
      (Array.isArray(chain.deadlines) ? chain.deadlines : []).forEach((deadline, index) => {
        if (!isObject(deadline)) return;
        const item: DeadlineOccurrences = {
          id: typeof deadline.id === 'string' && deadline.id !== '' ? deadline.id : String(index),
          at: typeof deadline.at === 'string' ? deadline.at : JSON.stringify(deadline.at ?? null),
          due: []
        };
        if (typeof deadline.tz === 'string' && deadline.tz) item.tz = deadline.tz;
        if (deadline.within !== undefined && deadline.within !== null) item.within = String(deadline.within);
        if (typeof deadline.at !== 'string' || !deadline.at.trim()) setError(item, OccurrencesError.deadlineNoAt());
        else if (deadline.at.includes('@') || (typeof deadline.tz === 'string' && deadline.tz.includes('@')))
          setError(item, OccurrencesError.deadlineExpression(deadline.at));
        else
          items.push({
            key: `${id}\0d\0${index}`,
            params: { schedule_interval: { rule: deadline.at, tz: deadline.tz } },
            ...span
          });
        result.deadlines.push(item);
        deadlineMeta.push({ index, calendars: deadline.calendars });
      });
      if (!only && !result.schedules.length && !result.deadlines.length) continue;
      chains.push({ result, source, calendarTriggers, deadlineMeta });
    }
    for (const id of only ?? []) {
      if (!chains.some(item => item.result.chain === id))
        throw new HttpError(404, `The chain ${id} is not in the plan.`, 'unknown-chain');
    }

    let answer: { results?: ChildResult[]; unsupported?: string };
    try {
      answer = items.length ? await this.runChild(items) : { results: [] };
    } catch (error) {
      return error instanceof SaidError
        ? { ...base, ...errorFields(error.said) }
        : { ...base, error: (error as Error).message };
    }
    if (answer.unsupported !== undefined || !Array.isArray(answer.results))
      return { ...base, ...errorFields(OccurrencesError.unsupportedEngine()) };
    const results = new Map(answer.results.map(item => [item.key, item]));

    // Calendar verdicts: one explain per (chain, trigger, local day) that is not in the cache.
    const stamp = calendarsStamp(this.project, effective.config);
    const configHash = sha(effective.configText);
    interface Check {
      chain: string;
      trigger: number;
      day: string;
      at: string;
      key: string;
    }
    const checks = new Map<string, Check>();
    const verdictKey = (chainText: string, trigger: number, day: string): string =>
      sha([chainText, configHash, stamp, trigger, day].join('\0'));
    for (const { result, source, calendarTriggers } of chains) {
      if (!calendarTriggers.length) continue;
      for (const schedule of result.schedules) {
        const found = results.get(`${result.chain}\0t\0${schedule.trigger}`);
        if (!found?.days) continue;
        found.days.forEach((day, position) => {
          const key = verdictKey(source.text, schedule.trigger, day);
          if (this.cache.has(key) || checks.has(key)) return;
          checks.set(key, {
            chain: result.chain,
            trigger: schedule.trigger,
            day,
            at: found.occurrences[position],
            key
          });
        });
      }
    }
    const failed = new Map<string, Said>();
    const pending = [...checks.values()];
    const tooMany = pending.length > MAX_CALENDAR_CHECKS ? pending.slice(MAX_CALENDAR_CHECKS) : [];
    for (const check of tooMany) {
      failed.set(`${check.chain}\0${check.trigger}`, OccurrencesError.tooManyChecks(MAX_CALENDAR_CHECKS));
    }
    const toRun = pending.slice(0, MAX_CALENDAR_CHECKS);
    if (toRun.length) {
      const shadowDrafts = { ...resolved.shadow, tests: new Map<string, string>() };
      let shadow: Shadow | null = null;
      try {
        shadow = hasShadowDrafts(shadowDrafts) ? await createShadow(this.project, shadowDrafts) : null;
        const files = shadow ? { configPath: shadow.configPath, planPath: shadow.planPath } : {};
        // One call per (chain, day) gives the verdict of every trigger of the chain at that date.
        await pool(toRun, this.options.concurrency ?? 3, async check => {
          if (this.cache.has(check.key)) return;
          this.explainCalls++;
          const { data, error } = await runJson<{ triggers?: Json[] }>(
            this.project,
            ['explain', ...projectArgs(this.project, files), opt('--at', check.at)],
            [check.chain],
            { timeoutMs: 30_000 }
          );
          const entry = (data?.triggers ?? [])[check.trigger];
          if (
            error !== undefined ||
            !isObject(entry) ||
            entry.is_occurrence !== true ||
            typeof entry.runs !== 'boolean'
          ) {
            const why = error ?? (isObject(entry) && typeof entry.note === 'string' ? entry.note : 'no verdict');
            failed.set(
              `${check.chain}\0${check.trigger}`,
              OccurrencesError.calendarsFailed(shadow ? shadow.mapText(why) : why)
            );
            return;
          }
          const reasons = Array.isArray(entry.reasons) ? entry.reasons.map(String) : [];
          if (this.cache.size >= 20_000) this.cache.delete(this.cache.keys().next().value as string);
          this.cache.set(check.key, { runs: entry.runs, reasons });
        });
      } finally {
        await shadow?.cleanup();
      }
    }

    for (const { result, source, calendarTriggers, deadlineMeta } of chains) {
      const disabled: ScheduleOccurrence = { at: '', runs: false, reasons: [DISABLED_REASON] };
      for (const schedule of result.schedules) {
        if (schedule.error) continue;
        const found = results.get(`${result.chain}\0t\0${schedule.trigger}`);
        if (!found) continue;
        if (found.error) {
          schedule.error = found.error;
          continue;
        }
        const problem = failed.get(`${result.chain}\0${schedule.trigger}`);
        if (problem) {
          setError(schedule, problem);
          continue;
        }
        if (found.truncatedAt) schedule.truncatedAt = found.truncatedAt;
        const withCalendars = calendarTriggers.includes(schedule.trigger);
        const verdicts = withCalendars
          ? found.occurrences.map((_at, position) =>
              this.cache.get(verdictKey(source.text, schedule.trigger, found.days![position]))
            )
          : [];
        if (withCalendars && !result.disabled && verdicts.some(verdict => !verdict)) {
          setError(schedule, OccurrencesError.calendarsIncomplete());
          continue;
        }
        schedule.occurrences = found.occurrences.map((at, position) => {
          if (result.disabled) return { ...disabled, at, reasons: [...disabled.reasons] };
          const verdict = verdicts[position];
          if (!verdict) return { at, runs: true, reasons: [] };
          return { at, runs: verdict.runs, reasons: [...verdict.reasons] };
        });
      }
      result.deadlines.forEach((deadline, position) => {
        if (deadline.error) return;
        const meta = deadlineMeta[position];
        const found = results.get(`${result.chain}\0d\0${meta.index}`);
        if (!found) return;
        if (found.error) {
          deadline.error = found.error;
          return;
        }
        if (found.truncatedAt) deadline.truncatedAt = found.truncatedAt;
        deadline.due = found.occurrences.map(at =>
          result.disabled ? { at, runs: false, reasons: [DISABLED_REASON] } : { at, runs: true, reasons: [] }
        );
        const calendars = calendarText(meta.calendars);
        if (calendars.length && !result.disabled) {
          setError(deadline, OccurrencesError.calendarsUnchecked(calendars.join(', ')));
        }
      });
    }
    return { ...base, chains: chains.map(item => item.result) };
  }
}
