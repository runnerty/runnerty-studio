/**
 * Runs in a child process of the Studio (never in the Studio's own process): computes occurrences of schedules with
 * the schedule module of the project's own engine (`<runnerty>/dist/lib/scheduler/schedule.js`).
 *
 * stdin:  { module: string, items: ChildItem[] }
 * stdout: { results: ChildResult[] }, or { unsupported: string } when the module is missing or has another shape.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

export interface ChildItem {
  key: string;
  /** The params of the trigger as the schedule module reads them: `schedule_interval`, `start_date`, `end_date`. */
  params: Record<string, unknown>;
  /** Exclusive, as for the engine. */
  from: string;
  to: string;
  max: number;
  /** Also the local day (YYYY-MM-DD in the schedule's zone) of every occurrence. */
  days?: boolean;
}

export interface ChildResult {
  key: string;
  occurrences: string[];
  days?: string[];
  truncatedAt?: string;
  error?: string;
}

interface ScheduleModule {
  parseSchedule: (params: Record<string, unknown>) => { tz?: string } | undefined;
  occurrencesBetween: (
    schedule: unknown,
    from: Date,
    to: Date,
    max: number
  ) => { occurrences: unknown[]; truncatedAt?: unknown };
  isDateText?: (text: string) => boolean;
}

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => (text += chunk));
    process.stdin.on('end', () => resolve(text));
    process.stdin.on('error', reject);
  });
}

function dayFormatter(tz: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
}

function dayOf(formatter: Intl.DateTimeFormat, date: Date): string {
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function compute(module: ScheduleModule, item: ChildItem): ChildResult {
  const result: ChildResult = { key: item.key, occurrences: [] };
  const interval = item.params.schedule_interval;
  if (typeof interval === 'string' && typeof module.isDateText === 'function' && module.isDateText(interval)) {
    result.error = `"${interval}" is a date: the chain runs once, at that date, and only the trigger module reads it.`;
    return result;
  }
  let schedule: { tz?: string } | undefined;
  try {
    schedule = module.parseSchedule(item.params);
  } catch (error) {
    result.error = `Invalid schedule: ${(error as Error).message}`;
    return result;
  }
  if (!schedule) {
    result.error = 'This form of schedule_interval is evaluated by the trigger module: it cannot be computed.';
    return result;
  }
  const answer = module.occurrencesBetween(schedule, new Date(item.from), new Date(item.to), item.max);
  if (!answer || !Array.isArray(answer.occurrences) || answer.occurrences.some(date => !(date instanceof Date))) {
    throw new Error('unexpected answer of occurrencesBetween');
  }
  const dates = answer.occurrences as Date[];
  result.occurrences = dates.map(date => date.toISOString());
  if (answer.truncatedAt instanceof Date) result.truncatedAt = answer.truncatedAt.toISOString();
  if (item.days) {
    const formatter = dayFormatter(schedule.tz);
    result.days = dates.map(date => dayOf(formatter, date));
  }
  return result;
}

async function main(): Promise<void> {
  const input = JSON.parse(await readStdin()) as { module: string; items: ChildItem[] };
  if (!existsSync(input.module)) {
    process.stdout.write(JSON.stringify({ unsupported: `${input.module} does not exist` }));
    return;
  }
  const require = createRequire(input.module);
  let module: ScheduleModule;
  try {
    module = require(input.module) as ScheduleModule;
  } catch (error) {
    process.stdout.write(JSON.stringify({ unsupported: `it cannot be loaded: ${(error as Error).message}` }));
    return;
  }
  if (typeof module?.parseSchedule !== 'function' || typeof module?.occurrencesBetween !== 'function') {
    process.stdout.write(JSON.stringify({ unsupported: 'it has no parseSchedule / occurrencesBetween' }));
    return;
  }
  const results: ChildResult[] = [];
  try {
    for (const item of input.items) results.push(compute(module, item));
  } catch (error) {
    process.stdout.write(JSON.stringify({ unsupported: (error as Error).message }));
    return;
  }
  process.stdout.write(JSON.stringify({ results }));
}

main().catch((error: unknown) => {
  process.stderr.write(String((error as Error)?.stack ?? error));
  process.exitCode = 1;
});
