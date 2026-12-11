import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import {
  cronFieldProblemText,
  cronRule,
  presetOf,
  ruleOf,
  validateCron,
  type CronFields,
  type SchedulePreset
} from '../../../../../shared/model/index.ts';
import { modelField, modelText, useT } from '../../../../i18n/index.ts';
import { Checkbox, Input, Select, ToggleGrid, cn } from '../../../../ui/index.ts';

/** The problem of a field of a cron rule, in the active language (null: none). */
const fieldProblem = (name: keyof CronFields, text: string): string | null => {
  const problem = cronFieldProblemText(name, text);
  return problem ? modelText(problem) : null;
};

export type CronMode = SchedulePreset['kind'] | 'custom';

const MODES = [
  { value: 'every-minutes', label: 'cron.mode.everyMinutes' },
  { value: 'hourly', label: 'cron.mode.hourly' },
  { value: 'daily', label: 'cron.mode.daily' },
  { value: 'weekdays', label: 'cron.mode.weekdays' },
  { value: 'weekly', label: 'cron.mode.weekly' },
  { value: 'monthly', label: 'cron.mode.monthly' },
  { value: 'custom', label: 'cron.mode.custom' }
] as const satisfies readonly { value: CronMode; label: string }[];

const WEEK = [
  { value: 1, label: 'cron.day.1' },
  { value: 2, label: 'cron.day.2' },
  { value: 3, label: 'cron.day.3' },
  { value: 4, label: 'cron.day.4' },
  { value: 5, label: 'cron.day.5' },
  { value: 6, label: 'cron.day.6' },
  { value: 0, label: 'cron.day.0' }
] as const;

/** The short name of a field (its column) and its name in a sentence (its accessible name). */
const FIELD_LABELS = {
  second: ['cron.field.second', 'cron.fieldName.second'],
  minute: ['cron.field.minute', 'cron.fieldName.minute'],
  hour: ['cron.field.hour', 'cron.fieldName.hour'],
  dayOfMonth: ['cron.field.dayOfMonth', 'cron.fieldName.dayOfMonth'],
  month: ['cron.field.month', 'cron.fieldName.month'],
  dayOfWeek: ['cron.field.dayOfWeek', 'cron.fieldName.dayOfWeek']
} as const satisfies Record<keyof CronFields, readonly [string, string]>;

const FIELD_HINTS: Record<keyof CronFields, string> = {
  second: '0-59',
  minute: '0-59',
  hour: '0-23',
  dayOfMonth: '1-31',
  month: '1-12',
  dayOfWeek: '0-7 / MON'
};

/** Hour and minute of a rule, when they are plain numbers (to carry them to another preset). */
function timeOf(rule: string): { hour: number; minute: number } | null {
  const preset = presetOf(rule);
  if (preset && 'hour' in preset) return { hour: preset.hour, minute: preset.minute };
  const fields = validateCron(rule).fields;
  if (!fields) return null;
  const hour = /^\d+$/.test(fields.hour) ? Number(fields.hour) : NaN;
  const minute = /^\d+$/.test(fields.minute) ? Number(fields.minute) : NaN;
  return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

/** A preset of a kind, made from what the current rule already says (its time, its days). */
export function presetFor(kind: SchedulePreset['kind'], rule: string): SchedulePreset {
  const current = presetOf(rule);
  const time = timeOf(rule) ?? { hour: 7, minute: 0 };
  switch (kind) {
    case 'every-minutes':
      return { kind, minutes: current?.kind === 'every-minutes' ? current.minutes : 10 };
    case 'hourly':
      return { kind, minute: current?.kind === 'hourly' ? current.minute : time.minute };
    case 'daily':
    case 'weekdays':
      return { kind, ...time };
    case 'weekly':
      return { kind, days: current?.kind === 'weekly' ? current.days : [1], ...time };
    case 'monthly':
      return { kind, day: current?.kind === 'monthly' ? current.day : 1, ...time };
  }
}

const two = (value: number) => String(value).padStart(2, '0');

/**
 * A cron rule, built from presets (every N minutes, hourly at :MM, daily / weekdays at HH:MM, weekly on days,
 * monthly on day D) or field by field (Custom, each field checked as the engine reads it). Switching keeps the
 * rule when it is that preset. `compact`: the mode as a select (deadlines).
 */
export function CronBuilder({
  rule,
  onChange,
  disabled,
  compact,
  label
}: {
  rule: string;
  onChange: (rule: string) => void;
  disabled?: boolean;
  compact?: boolean;
  /** What the rule is for ("Schedule", "Deadline 1"): names the controls. */
  label: string;
}) {
  const t = useT('inspector');
  const [forcedCustom, setForcedCustom] = useState(false);
  const preset = presetOf(rule);
  const mode: CronMode = forcedCustom || !preset ? 'custom' : preset.kind;
  const choose = (next: CronMode) => {
    if (next === 'custom') return setForcedCustom(true);
    setForcedCustom(false);
    if (preset?.kind !== next) onChange(ruleOf(presetFor(next, rule)));
  };
  const write = (next: SchedulePreset) => onChange(ruleOf(next));

  return (
    <div className="flex flex-col gap-2.5">
      {compact ? (
        <Select
          size="sm"
          label={t('cron.part', { label, part: t('cron.part.kind') })}
          value={mode}
          disabled={disabled}
          onValueChange={value => choose(value as CronMode)}
          options={MODES.map(item => ({ value: item.value, label: t(item.label) }))}
          className="w-full"
        />
      ) : (
        <ToggleGrid
          type="single"
          label={t('cron.part', { label, part: t('cron.part.kind') })}
          columns={4}
          value={mode}
          onValueChange={value => choose(value as CronMode)}
          options={MODES.map(item => ({ value: item.value, label: t(item.label), disabled }))}
          className="[&>button]:h-7 [&>button]:justify-center [&>button]:px-1.5 [&>button]:text-2xs"
        />
      )}
      {mode !== 'custom' && preset && (
        <PresetInputs preset={preset} onChange={write} disabled={disabled} label={label} />
      )}
      {mode === 'custom' && (
        <CustomFields rule={rule} onChange={onChange} disabled={disabled} compact={compact} label={label} />
      )}
    </div>
  );
}

function PresetInputs({
  preset,
  onChange,
  disabled,
  label
}: {
  preset: SchedulePreset;
  onChange: (preset: SchedulePreset) => void;
  disabled?: boolean;
  label: string;
}) {
  const t = useT('inspector');
  type Part = 'cron.part.time' | 'cron.part.minutes' | 'cron.part.minute' | 'cron.part.days' | 'cron.part.dayOfMonth';
  const part = (name: Part) => t('cron.part', { label, part: t(name) });
  const time =
    'hour' in preset ? (
      <TimeInput
        label={part('cron.part.time')}
        hour={preset.hour}
        minute={preset.minute}
        disabled={disabled}
        onChange={(hour, minute) => onChange({ ...preset, hour, minute })}
      />
    ) : null;
  switch (preset.kind) {
    case 'every-minutes':
      return (
        <Row text={t('cron.every')}>
          <NumberBox
            label={part('cron.part.minutes')}
            value={preset.minutes}
            min={1}
            max={59}
            disabled={disabled}
            onChange={minutes => onChange({ kind: 'every-minutes', minutes })}
          />
          <span>{t('cron.minutes', { count: preset.minutes })}</span>
          {60 % preset.minutes !== 0 && <span className="basis-full text-2xs text-warning">{t('cron.uneven')}</span>}
        </Row>
      );
    case 'hourly':
      return (
        <Row text={t('cron.atMinute')}>
          <NumberBox
            label={part('cron.part.minute')}
            value={preset.minute}
            min={0}
            max={59}
            disabled={disabled}
            onChange={minute => onChange({ kind: 'hourly', minute })}
          />
          <span>{t('cron.ofEveryHour')}</span>
        </Row>
      );
    case 'daily':
      return <Row text={t('cron.everyDayAt')}>{time}</Row>;
    case 'weekdays':
      return <Row text={t('cron.weekdaysAt')}>{time}</Row>;
    case 'weekly':
      return (
        <div className="flex flex-col gap-2">
          <ToggleGrid
            type="multiple"
            label={part('cron.part.days')}
            columns={7}
            value={preset.days.map(String)}
            onValueChange={values => {
              const days = values.map(Number);
              if (days.length > 0) onChange({ ...preset, days });
            }}
            options={WEEK.map(day => ({ value: String(day.value), label: t(day.label), disabled }))}
            className="[&>button]:h-7 [&>button]:justify-center [&>button]:px-0 [&>button]:text-2xs"
          />
          <Row text={t('cron.at')}>{time}</Row>
        </div>
      );
    case 'monthly':
      return (
        <Row text={t('cron.onDay')}>
          <NumberBox
            label={part('cron.part.dayOfMonth')}
            value={preset.day}
            min={1}
            max={31}
            disabled={disabled}
            onChange={day => onChange({ ...preset, day })}
          />
          <span>{t('cron.atTime')}</span>
          {time}
          {preset.day > 28 && (
            <span className="basis-full text-2xs text-warning">{t('cron.noDay', { day: preset.day })}</span>
          )}
        </Row>
      );
  }
}

function Row({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-2">
      <span>{text}</span>
      {children}
    </div>
  );
}

/** A whole number, committed when it is in range (the text stays while it is not). */
function NumberBox({
  value,
  onChange,
  min,
  max,
  label,
  disabled
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  label: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(String(value));
  }
  const number = /^\d+$/.test(text) ? Number(text) : NaN;
  const invalid = !(number >= min && number <= max);
  return (
    <Input
      size="sm"
      mono
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      aria-label={label}
      aria-invalid={invalid}
      disabled={disabled}
      value={text}
      className="w-16"
      onChange={event => {
        setText(event.target.value);
        const next = Number(event.target.value);
        if (/^\d+$/.test(event.target.value) && next >= min && next <= max) onChange(next);
      }}
    />
  );
}

function TimeInput({
  hour,
  minute,
  onChange,
  label,
  disabled
}: {
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Input
      size="sm"
      mono
      type="time"
      aria-label={label}
      disabled={disabled}
      value={`${two(hour)}:${two(minute)}`}
      className="w-28 [&_input]:[color-scheme:dark]"
      onChange={event => {
        const match = /^(\d{2}):(\d{2})/.exec(event.target.value);
        if (match) onChange(Number(match[1]), Number(match[2]));
      }}
    />
  );
}

const ORDER: (keyof CronFields)[] = ['second', 'minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'];

/** The rule field by field (each checked), with seconds or not, and the whole text. */
function CustomFields({
  rule,
  onChange,
  disabled,
  compact,
  label
}: {
  rule: string;
  onChange: (rule: string) => void;
  disabled?: boolean;
  compact?: boolean;
  label: string;
}) {
  const t = useT('inspector');
  const id = useId();
  const checked = validateCron(rule);
  const [fields, setFields] = useState<CronFields | undefined>(checked.fields);
  const [last, setLast] = useState(rule);
  if (rule !== last) {
    setLast(rule);
    if (!checked.fields) setFields(undefined);
    else if (!fields || cronRule(fields) !== rule) setFields(checked.fields);
  }
  const names = ORDER.filter(name => fields && fields[name] !== undefined);
  const update = (name: keyof CronFields, text: string) => {
    if (!fields) return;
    const next = { ...fields, [name]: text.trim() };
    setFields(next);
    if (ORDER.every(key => next[key] === undefined || next[key] !== '')) onChange(cronRule(next));
  };
  const fieldProblems = names
    .map(name => ({ name, problem: fields ? fieldProblem(name, fields[name]!) : null }))
    .filter(item => item.problem);
  const ruleProblems = checked.problems.filter(problem => problem.field === 'rule');
  const showProblems = fieldProblems.length > 0 || ruleProblems.length > 0 || (!fields && checked.problems.length > 0);
  const problemsId = `${id}-problems`;

  return (
    <div className="flex flex-col gap-2">
      {fields && !compact && (
        <>
          <div
            className="grid gap-1.5"
            style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}
            role="group"
            aria-label={t('cron.part', { label, part: t('cron.part.fields') })}
          >
            {names.map(name => {
              const problem = fieldProblem(name, fields[name]!);
              return (
                <label key={name} className="flex min-w-0 flex-col gap-1">
                  <span className="truncate text-2xs text-fg-3">{t(FIELD_LABELS[name][0])}</span>
                  <input
                    aria-label={t('cron.part', { label, part: t(FIELD_LABELS[name][1]) })}
                    aria-invalid={Boolean(problem)}
                    aria-describedby={[`${id}-${name}-hint`, problem ? problemsId : undefined]
                      .filter(Boolean)
                      .join(' ')}
                    disabled={disabled}
                    spellCheck={false}
                    value={fields[name]}
                    onChange={event => update(name, event.target.value)}
                    className={cn(
                      'h-7 w-full min-w-0 rounded-control border border-line bg-tile px-1.5 text-center font-mono text-xs text-fg',
                      'hover:border-line-strong focus-visible:border-line-focus focus-visible:outline-none',
                      problem && 'border-error'
                    )}
                  />
                  <span id={`${id}-${name}-hint`} className="truncate text-center text-[10px] text-fg-3">
                    {FIELD_HINTS[name]}
                  </span>
                </label>
              );
            })}
          </div>
          <Checkbox
            label={t('cron.withSeconds')}
            checked={fields.second !== undefined}
            disabled={disabled}
            onCheckedChange={on => {
              const next = { ...fields };
              if (on) next.second = '0';
              else delete next.second;
              setFields(next);
              onChange(cronRule(next));
            }}
          />
        </>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-rule`} className="text-2xs text-fg-3">
          {t('cron.ruleAsWritten')}
        </label>
        <Input
          id={`${id}-rule`}
          size="sm"
          mono
          spellCheck={false}
          disabled={disabled}
          aria-invalid={checked.problems.length > 0}
          aria-describedby={showProblems ? problemsId : undefined}
          value={rule}
          placeholder="*/10 * * * *"
          onChange={event => onChange(event.target.value)}
        />
      </div>
      {showProblems && (
        <ul
          id={problemsId}
          className="flex flex-col gap-0.5"
          aria-label={t('cron.part', { label, part: t('cron.part.problems') })}
        >
          {ruleProblems.map(problem => (
            <li key={problem.message} className="text-2xs text-error">
              {modelField(problem, 'message')}
            </li>
          ))}
          {(fields
            ? fieldProblems.map(item => item.problem!)
            : checked.problems.filter(p => p.field !== 'rule').map(p => modelField(p, 'message'))
          ).map(message => (
            <li key={message} className="text-2xs text-error">
              {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
