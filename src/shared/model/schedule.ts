/**
 * `schedule_interval` of a schedule trigger, for the schedule builder: read it, check each cron field, recognise
 * the common shapes (presets), describe a rule in plain English, and write it back in the form it was written
 * (a text, or `{ "rule", "tz", "start", "end" }`). Pure: no cron is evaluated here (the server computes the
 * occurrences with `runnerty explain`).
 *
 * Forms (plan.md): a cron text of 5 fields (6 with seconds first) in the machine's time zone; an object with a
 * text `rule` and `tz` / `start` / `end`; a date text (once, at that date); a recurrence object of node-schedule
 * (`{ "hour": 6, "minute": 0 }`, not recovered by the durable scheduler); an expression (`@ENV(…)`), only known
 * when the trigger starts.
 */
import { isObject } from '../jsonedit.ts';
import {
  capitalized,
  englishText,
  list,
  literal,
  say,
  withText,
  type ModelParam,
  type ModelText,
  type Texted
} from './messages.ts';

export type ScheduleKind = 'cron' | 'object' | 'date' | 'recurrence' | 'expression' | 'invalid';

export interface CronFields {
  /** Only with 6 fields. */
  second?: string;
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
}

export interface FieldProblem extends Texted {
  field: keyof CronFields | 'rule';
  message: string;
}

const fieldProblem = (field: FieldProblem['field'], message: ModelText): FieldProblem =>
  withText({ field }, { message });

export interface ParsedSchedule {
  /** `cron`: a text; `object`: `{ rule, tz… }` (its rule may be an expression); the rest as said above. */
  kind: ScheduleKind;
  /** The cron rule (of a text or of `rule`). */
  rule?: string;
  tz?: string;
  start?: string;
  end?: string;
  /** The fields of the rule, when it is a cron expression of 5 or 6 fields. */
  fields?: CronFields;
  /** The rule has a seconds field (6 fields). */
  seconds: boolean;
  /** What is wrong with the rule, field by field (empty: it is fine). */
  problems: FieldProblem[];
}

const RECURRENCE_FIELDS = ['year', 'month', 'date', 'dayOfWeek', 'hour', 'minute', 'second'];

/** A date text with its year that is not a cron expression (as the engine tells them apart). */
function isDateText(text: string): boolean {
  if (/[*?/]/.test(text) || !/\d{4}/.test(text) || Number.isNaN(new Date(text).getTime())) return false;
  return text.trim().split(/\s+/).length < 5 || /[-:T]/.test(text);
}

/** Reads a `schedule_interval` value. Never throws. */
export function parseSchedule(value: unknown): ParsedSchedule {
  if (typeof value === 'string') {
    if (value.includes('@')) return { kind: 'expression', rule: value, seconds: false, problems: [] };
    if (isDateText(value)) return { kind: 'date', start: value, seconds: false, problems: [] };
    return { kind: 'cron', ...readRule(value) };
  }
  if (isObject(value)) {
    if (typeof value.rule === 'string') {
      const parsed: ParsedSchedule = value.rule.includes('@')
        ? { kind: 'object', rule: value.rule, seconds: false, problems: [] }
        : { kind: 'object', ...readRule(value.rule) };
      if (typeof value.tz === 'string' && value.tz !== '') parsed.tz = value.tz;
      if (typeof value.start === 'string') parsed.start = value.start;
      if (typeof value.end === 'string') parsed.end = value.end;
      return parsed;
    }
    if (RECURRENCE_FIELDS.some(field => value[field] !== undefined && value[field] !== '')) {
      return {
        kind: 'recurrence',
        ...(typeof value.tz === 'string' ? { tz: value.tz } : {}),
        seconds: false,
        problems: []
      };
    }
    return {
      kind: 'invalid',
      seconds: false,
      problems: [fieldProblem('rule', say('schedule.noRule'))]
    };
  }
  return {
    kind: 'invalid',
    seconds: false,
    problems: [
      fieldProblem('rule', say('schedule.notSchedule', { shape: '{ "rule": "<cron>", "tz": "<time zone>" }' }))
    ]
  };
}

function readRule(rule: string): Omit<ParsedSchedule, 'kind'> {
  const checked = validateCron(rule);
  return {
    rule,
    seconds: checked.seconds,
    ...(checked.fields ? { fields: checked.fields } : {}),
    problems: checked.problems
  };
}

export interface ScheduleParts {
  rule: string;
  /** null removes it. */
  tz?: string | null;
  start?: string | null;
  end?: string | null;
}

/**
 * Writes a `schedule_interval` keeping the form it had: a text stays a text while it needs no `tz`, `start` or
 * `end`; an object keeps its other keys. Without an original: a text, or an object when it has a tz/start/end.
 */
export function buildSchedule(parts: ScheduleParts, original?: unknown): unknown {
  const extra = (['tz', 'start', 'end'] as const).filter(
    key => parts[key] !== undefined && parts[key] !== null && parts[key] !== ''
  );
  if (isObject(original)) {
    const result: Record<string, unknown> = { ...original, rule: parts.rule };
    for (const key of ['tz', 'start', 'end'] as const) {
      if (parts[key] === null || parts[key] === '') delete result[key];
      else if (parts[key] !== undefined) result[key] = parts[key];
    }
    return result;
  }
  if (extra.length === 0) return parts.rule;
  const result: Record<string, unknown> = { rule: parts.rule };
  for (const key of extra) result[key] = parts[key];
  return result;
}

// ───────────────────────────── Cron fields ─────────────────────────────

interface FieldSpec {
  name: keyof CronFields;
  /** `minute`; `labels`: `minutes`. */
  label: ModelText;
  labels: ModelText;
  min: number;
  max: number;
  names?: string[];
  /** `?` is allowed (days). */
  question?: boolean;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const SPECS: Record<keyof CronFields, FieldSpec> = {
  second: { name: 'second', label: say('cron.label.second'), labels: say('cron.labels.second'), min: 0, max: 59 },
  minute: { name: 'minute', label: say('cron.label.minute'), labels: say('cron.labels.minute'), min: 0, max: 59 },
  hour: { name: 'hour', label: say('cron.label.hour'), labels: say('cron.labels.hour'), min: 0, max: 23 },
  dayOfMonth: {
    name: 'dayOfMonth',
    label: say('cron.label.dayOfMonth'),
    labels: say('cron.labels.dayOfMonth'),
    min: 1,
    max: 31,
    question: true
  },
  month: {
    name: 'month',
    label: say('cron.label.month'),
    labels: say('cron.labels.month'),
    min: 1,
    max: 12,
    names: MONTHS
  },
  dayOfWeek: {
    name: 'dayOfWeek',
    label: say('cron.label.dayOfWeek'),
    labels: say('cron.labels.dayOfWeek'),
    min: 0,
    max: 7,
    names: DAYS,
    question: true
  }
};

/** The number of a value of a field (a number or a name: `MON`, `jan`), or null. */
function valueOf(text: string, spec: FieldSpec): number | null {
  if (/^\d+$/.test(text)) return Number(text);
  const index = spec.names?.indexOf(text.toUpperCase()) ?? -1;
  if (index === -1) return null;
  return spec.name === 'month' ? index + 1 : index;
}

/** The problem of one field (`*`, `*\/5`, `1-5`, `MON-FRI`, `1,15`, `0-30/10`, `L`, `5L`, `1#2`), or null. */
export function cronFieldProblem(name: keyof CronFields, text: string): string | null {
  const problem = cronFieldProblemText(name, text);
  return problem ? englishText(problem) : null;
}

/** `cronFieldProblem`, as a text of the model. */
export function cronFieldProblemText(name: keyof CronFields, text: string): ModelText | null {
  const spec = SPECS[name];
  const label = spec.label;
  if (text === '') return say('cron.empty', { label });
  for (const part of text.split(',')) {
    if (part === '') return say('cron.emptyItem', { label, text });
    if (part === '*' || (part === '?' && spec.question)) continue;
    if (name === 'dayOfMonth' && /^LW?$/i.test(part)) continue;
    // The day before W, L or # needs the same name and range checks as a plain day.
    let value = part;
    if (name === 'dayOfMonth' && /^\d{1,2}W$/i.test(part)) value = part.slice(0, -1);
    if (name === 'dayOfWeek') value = part.replace(/^([0-9]|[A-Za-z]{3})(?:L|#[1-5])$/, '$1');
    const match = /^(\*|[^/-]+)(?:-([^/-]+))?(?:\/(.+))?$/.exec(value);
    if (!match) return say('cron.notValue', { part, label });
    const [, from, to, step] = match;
    if (step !== undefined && !(/^\d+$/.test(step) && Number(step) >= 1)) return say('cron.badStep', { step, label });
    if (from === '*') {
      if (to !== undefined) return say('cron.rangeFromStar', { part });
      continue;
    }
    const start = valueOf(from, spec);
    if (start === null)
      return spec.names
        ? say('cron.notANamed', { value: from, label, first: spec.names[0], last: spec.names[spec.names.length - 1] })
        : say('cron.notA', { value: from, label });
    if (start < spec.min || start > spec.max)
      return say('cron.outOfRange', { label, min: spec.min, max: spec.max, value: from });
    if (to !== undefined) {
      const end = valueOf(to, spec);
      if (end === null) return say('cron.notA', { value: to, label });
      if (end < spec.min || end > spec.max)
        return say('cron.outOfRange', { label, min: spec.min, max: spec.max, value: to });
      if (end < start) return say('cron.backwards', { from, to, label });
    }
  }
  return null;
}

/** Checks a cron rule field by field. 5 fields, or 6 with the seconds first. */
export function validateCron(rule: string): { fields?: CronFields; seconds: boolean; problems: FieldProblem[] } {
  const parts = rule.trim().split(/\s+/).filter(Boolean);
  if (parts.length !== 5 && parts.length !== 6) {
    return {
      seconds: false,
      problems: [
        fieldProblem(
          'rule',
          parts.length === 0 ? say('cron.emptyRule') : say('cron.fieldCount', { fields: String(parts.length) })
        )
      ]
    };
  }
  const seconds = parts.length === 6;
  const [second, minute, hour, dayOfMonth, month, dayOfWeek] = seconds ? parts : [undefined, ...parts];
  const fields: CronFields = {
    ...(seconds ? { second } : {}),
    minute: minute!,
    hour: hour!,
    dayOfMonth: dayOfMonth!,
    month: month!,
    dayOfWeek: dayOfWeek!
  };
  const problems: FieldProblem[] = [];
  for (const name of Object.keys(fields) as (keyof CronFields)[]) {
    const problem = cronFieldProblemText(name, fields[name]!);
    if (problem) problems.push(fieldProblem(name, problem));
  }
  return { fields, seconds, problems };
}

/** A rule from its fields. */
export function cronRule(fields: CronFields): string {
  return [fields.second, fields.minute, fields.hour, fields.dayOfMonth, fields.month, fields.dayOfWeek]
    .filter(value => value !== undefined)
    .join(' ');
}

// ───────────────────────────── Presets ─────────────────────────────

export type SchedulePreset =
  | { kind: 'every-minutes'; minutes: number }
  | { kind: 'hourly'; minute: number }
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekdays'; hour: number; minute: number }
  | { kind: 'weekly'; days: number[]; hour: number; minute: number }
  | { kind: 'monthly'; day: number; hour: number; minute: number };

/** The cron rule of a preset (5 fields). */
export function ruleOf(preset: SchedulePreset): string {
  switch (preset.kind) {
    case 'every-minutes':
      return preset.minutes === 1 ? '* * * * *' : `*/${preset.minutes} * * * *`;
    case 'hourly':
      return `${preset.minute} * * * *`;
    case 'daily':
      return `${preset.minute} ${preset.hour} * * *`;
    case 'weekdays':
      return `${preset.minute} ${preset.hour} * * 1-5`;
    case 'weekly':
      return `${preset.minute} ${preset.hour} * * ${[...preset.days].sort((a, b) => a - b).join(',')}`;
    case 'monthly':
      return `${preset.minute} ${preset.hour} ${preset.day} * *`;
  }
}

const number = (text: string, min: number, max: number): number | null =>
  /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max ? Number(text) : null;

/** The days of a day-of-week field as numbers 0-6 (Sunday 0; 7 is Sunday too), or null when it is not a plain list/range. */
function weekDays(text: string): number[] | null {
  const days = new Set<number>();
  for (const part of text.split(',')) {
    const match = /^([^-]+)(?:-([^-]+))?$/.exec(part);
    if (!match) return null;
    const from = valueOf(match[1], SPECS.dayOfWeek);
    const to = match[2] === undefined ? from : valueOf(match[2], SPECS.dayOfWeek);
    if (from === null || to === null || to < from) return null;
    for (let day = from; day <= to; day++) days.add(day % 7);
  }
  return [...days].sort((a, b) => a - b);
}

/** The preset a rule is (`0 7 * * MON-FRI` is weekdays at 07:00), or null. */
export function presetOf(rule: string): SchedulePreset | null {
  const { fields, problems, seconds } = validateCron(rule);
  if (!fields || problems.length > 0 || (seconds && fields.second !== '0')) return null;
  const { minute, hour, dayOfMonth, month, dayOfWeek } = fields;
  if (month !== '*') return null;
  const dom = dayOfMonth === '?' ? '*' : dayOfMonth;
  const dow = dayOfWeek === '?' ? '*' : dayOfWeek;
  if (hour === '*' && dom === '*' && dow === '*') {
    if (minute === '*') return { kind: 'every-minutes', minutes: 1 };
    const step = /^\*\/(\d+)$/.exec(minute);
    if (step && Number(step[1]) >= 1 && Number(step[1]) <= 59)
      return { kind: 'every-minutes', minutes: Number(step[1]) };
    const at = number(minute, 0, 59);
    return at === null ? null : { kind: 'hourly', minute: at };
  }
  const m = number(minute, 0, 59);
  const h = number(hour, 0, 23);
  if (m === null || h === null) return null;
  if (dom === '*' && dow === '*') return { kind: 'daily', hour: h, minute: m };
  if (dom === '*') {
    const days = weekDays(dow);
    if (!days || days.length === 0) return null;
    if (days.length === 7) return { kind: 'daily', hour: h, minute: m };
    if (days.join(',') === '1,2,3,4,5') return { kind: 'weekdays', hour: h, minute: m };
    return { kind: 'weekly', days, hour: h, minute: m };
  }
  const day = number(dom, 1, 31);
  if (day !== null && dow === '*') return { kind: 'monthly', day, hour: h, minute: m };
  return null;
}

// ───────────────────────────── In words ─────────────────────────────

const dayName = (day: number): ModelText =>
  say(`schedule.day.${day % 7}` as `schedule.day.${0 | 1 | 2 | 3 | 4 | 5 | 6}`);
const monthName = (month: number): ModelText | string =>
  month >= 1 && month <= 12
    ? say(`schedule.month.${month}` as `schedule.month.${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`)
    : String(month);

const two = (value: number): string => String(value).padStart(2, '0');
const time = (hour: number, minute: number): string => `${two(hour)}:${two(minute)}`;
const ordinal = (value: number): ModelText => {
  const suffix = value % 100 >= 11 && value % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][value % 10] ?? 'th');
  return say(`schedule.ordinal.${suffix as 'st' | 'nd' | 'rd' | 'th'}`, { n: value });
};

/** Days of the week in words: `Monday to Friday`, `Monday, Wednesday and Friday`. */
function daysInWords(days: number[]): ModelText {
  const sorted = [...days].sort((a, b) => a - b);
  const consecutive = sorted.length >= 3 && sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
  if (consecutive)
    return say('schedule.dayRange', { from: dayName(sorted[0]), to: dayName(sorted[sorted.length - 1]) });
  return say('common.text', { text: list(sorted.map(dayName), 'series') });
}

/** A field in words, for the general case: `every 15 minutes`, `9 to 17`, `1, 15`. */
function fieldInWords(text: string, spec: FieldSpec, word: (value: number) => ModelParam): ModelText {
  return say('common.text', {
    text: list(
      text.split(',').map(part => {
        if (part === '*' || part === '?') return say('schedule.field.every', { label: spec.label });
        const step = /^(\*|[^/-]+)(?:-([^/]+))?\/(\d+)$/.exec(part);
        if (step) {
          if (step[1] === '*') return say('schedule.field.step', { step: step[3], labels: spec.labels });
          const from = word(valueOf(step[1], spec)!);
          return step[2]
            ? say('schedule.field.stepFromTo', {
                step: step[3],
                labels: spec.labels,
                from,
                to: word(valueOf(step[2], spec)!)
              })
            : say('schedule.field.stepFrom', { step: step[3], labels: spec.labels, from });
        }
        const range = /^([^-]+)-(.+)$/.exec(part);
        if (range)
          return say('schedule.field.range', {
            from: word(valueOf(range[1], spec) ?? 0),
            to: word(valueOf(range[2], spec) ?? 0)
          });
        const value = valueOf(part, spec);
        return value === null ? literal(part) : asText(word(value));
      }),
      'series'
    )
  });
}

const asText = (param: ModelParam): ModelText =>
  typeof param === 'object' && 'key' in param ? param : say('common.text', { text: param });

/**
 * A rule in plain English: `At 06:00, Monday to Friday`, `Every 10 minutes`, `At minute 5 of every hour`,
 * `At 08:30, on the 1st of the month`. A rule with problems gives the first one.
 */
export function describeSchedule(rule: string): string {
  return englishText(describeScheduleText(rule));
}

/** `describeSchedule`, as a text of the model. */
export function describeScheduleText(rule: string): ModelText {
  const preset = presetOf(rule);
  if (preset) {
    switch (preset.kind) {
      case 'every-minutes':
        return say('schedule.everyMinutes', { count: preset.minutes });
      case 'hourly':
        return say('schedule.hourly', { minute: preset.minute });
      case 'daily':
        return say('schedule.daily', { time: time(preset.hour, preset.minute) });
      case 'weekdays':
        return say('schedule.weekdays', { time: time(preset.hour, preset.minute) });
      case 'weekly':
        return preset.days.length === 1
          ? say('schedule.weeklyOne', { time: time(preset.hour, preset.minute), day: daysInWords(preset.days) })
          : say('schedule.weekly', { time: time(preset.hour, preset.minute), days: daysInWords(preset.days) });
      case 'monthly':
        return say('schedule.monthly', { time: time(preset.hour, preset.minute), day: ordinal(preset.day) });
    }
  }
  const { fields, problems } = validateCron(rule);
  if (!fields || problems.length > 0) return problems[0]?.texts?.message ?? say('schedule.notCron');
  const parts: ModelText[] = [];
  const everySeconds = /^\*\/(\d+)$/.exec(fields.second ?? '');
  if (
    everySeconds &&
    [fields.minute, fields.hour, fields.dayOfMonth, fields.month, fields.dayOfWeek].every(field => field === '*')
  )
    return say('schedule.everySeconds', { seconds: everySeconds[1] });
  const m = number(fields.minute, 0, 59);
  const h = number(fields.hour, 0, 23);
  const sec = fields.second === undefined ? 0 : number(fields.second, 0, 59);
  if (m !== null && h !== null && sec !== null)
    parts.push(say('schedule.at', { time: `${time(h, m)}${sec ? `:${two(sec)}` : ''}` }));
  else if (m !== null)
    parts.push(
      say('schedule.atMinuteOf', { minute: m, hours: fieldInWords(fields.hour, SPECS.hour, value => `${two(value)}h`) })
    );
  else {
    const minutes = capitalized(fieldInWords(fields.minute, SPECS.minute, value => value));
    parts.push(
      fields.hour === '*'
        ? minutes
        : say('schedule.minutesOfHours', { minutes, hours: fieldInWords(fields.hour, SPECS.hour, value => value) })
    );
  }
  if (fields.second !== undefined && fields.second !== '0' && (sec === null || m === null || h === null))
    parts.push(say('schedule.atSecond', { seconds: fieldInWords(fields.second, SPECS.second, value => value) }));
  const days = fields.dayOfMonth !== '*' && fields.dayOfMonth !== '?';
  if (days) parts.push(say('schedule.onDays', { days: fieldInWords(fields.dayOfMonth, SPECS.dayOfMonth, ordinal) }));
  if (fields.dayOfWeek !== '*' && fields.dayOfWeek !== '?') {
    const week = weekDays(fields.dayOfWeek);
    parts.push(
      week
        ? days
          ? say('schedule.andOn', { days: daysInWords(week) })
          : daysInWords(week)
        : say('schedule.weekField', { field: fields.dayOfWeek })
    );
  } else if (!days && fields.month === '*' && m !== null && h !== null) parts.push(say('schedule.everyDay'));
  if (fields.month !== '*')
    parts.push(say('schedule.inMonths', { months: fieldInWords(fields.month, SPECS.month, monthName) }));
  return say('common.text', { text: list(parts, 'comma') });
}
