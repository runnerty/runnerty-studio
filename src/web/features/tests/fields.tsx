/**
 * Small controls of the case editor. Simulated data and expected values are literal data (never expressions), so
 * they get plain inputs: a value input reads JSON when it is JSON (`3`, `true`, `"3"`, `[1]`) and text otherwise.
 */
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import type { TestLevel } from '../../../shared/model/index.ts';
import { Button, IconButton, Input, SegmentedControl, Select, Textarea, Tooltip, cn } from '../../ui/index.ts';
import { JsonWidget } from '../forms/index.ts';

/** A text committed on blur or Enter (a name, a path): typing does not rewrite the file at every key. */
export function CommitInput({
  value,
  onCommit,
  label,
  mono,
  placeholder,
  disabled,
  className,
  describedBy,
  invalid
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  mono?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  describedBy?: string;
  invalid?: boolean;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    if (text !== value) onCommit(text);
  };
  return (
    <Input
      size="sm"
      mono={mono}
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      className={className}
      onChange={event => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setText(value);
      }}
    />
  );
}

/** The text of a value: a string as itself unless it would read as other JSON (`"3"`), the rest as JSON. */
export function valueText(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') {
    try {
      JSON.parse(value);
      return JSON.stringify(value);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value);
}

/** What a typed text means: JSON when it parses, else the text. */
export function parseValue(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** One literal value (text, number, true, a small list), committed on blur / Enter. */
export function ValueInput({
  value,
  onCommit,
  label,
  disabled,
  placeholder
}: {
  value: unknown;
  onCommit: (value: unknown) => void;
  label: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const typeId = useId();
  const shown = valueText(value);
  const parsed =
    typeof value === 'string' ? 'text' : value === undefined ? '' : Array.isArray(value) ? 'list' : typeof value;
  return (
    <div className="relative min-w-0">
      <CommitInput
        value={shown}
        label={label}
        mono
        disabled={disabled}
        placeholder={placeholder}
        describedBy={parsed ? typeId : undefined}
        onCommit={text => onCommit(parseValue(text))}
        className="[&_input]:pr-12"
      />
      {parsed && (
        <span
          id={typeId}
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-fg-3"
        >
          {parsed === 'object' && value === null ? 'null' : parsed}
        </span>
      )}
    </div>
  );
}

/** A name → literal value table (custom_values, extra_output, outputs). `onChange(undefined)` when emptied. */
export function KvEditor({
  value,
  onChange,
  onSet,
  disabled,
  addLabel = 'Add',
  newKey = 'NAME',
  empty
}: {
  value: Record<string, unknown> | undefined;
  /** The whole object (add, rename, remove). */
  onChange: (value: Record<string, unknown> | undefined) => void;
  /** One value (a minimal edit). */
  onSet: (key: string, value: unknown) => void;
  disabled?: boolean;
  addLabel?: string;
  newKey?: string;
  empty?: ReactNode;
}) {
  const entries = Object.entries(value ?? {});
  const keys = entries.map(([key]) => key);
  const unique = (base: string) => {
    if (!keys.includes(base)) return base;
    for (let n = 2; ; n++) if (!keys.includes(`${base}_${n}`)) return `${base}_${n}`;
  };
  return (
    <div className="flex flex-col gap-1.5">
      {entries.length === 0 && empty && <p className="text-2xs text-fg-3">{empty}</p>}
      {entries.map(([key, item]) => (
        <div key={key} className="grid grid-cols-[minmax(0,38%)_minmax(0,1fr)_auto] items-center gap-1.5">
          <CommitInput
            value={key}
            label={`Name of ${key}`}
            mono
            disabled={disabled}
            onCommit={next => {
              const clean = next.trim();
              if (!clean || (clean !== key && keys.includes(clean))) return;
              onChange(Object.fromEntries(entries.map(([k, v]) => [k === key ? clean : k, v])));
            }}
          />
          <ValueInput value={item} label={`Value of ${key}`} disabled={disabled} onCommit={next => onSet(key, next)} />
          <IconButton
            size="sm"
            variant="ghost"
            label={`Remove ${key}`}
            icon={<X />}
            disabled={disabled}
            onClick={() => {
              const rest = entries.filter(([k]) => k !== key);
              onChange(rest.length ? Object.fromEntries(rest) : undefined);
            }}
          />
        </div>
      ))}
      <Button
        size="sm"
        variant="subtle"
        icon={<Plus />}
        disabled={disabled}
        className="self-start"
        onClick={() => onChange({ ...(value ?? {}), [unique(newKey)]: '' })}
      >
        {addLabel}
      </Button>
    </div>
  );
}

/** A text area committed as typed (one undo entry per burst, through the caller's coalesce key). */
export function TextValue({
  value,
  onChange,
  label,
  disabled,
  rows = 2,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <Textarea
      aria-label={label}
      mono
      rows={rows}
      disabled={disabled}
      placeholder={placeholder}
      value={value}
      className="min-h-0"
      onChange={event => onChange(event.target.value)}
    />
  );
}

/** A labelled row of the editor: label left (with what it is), control below, actions right. */
export function Row({
  label,
  help,
  actions,
  children,
  className
}: {
  label: ReactNode;
  help?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  // A group named by the label and described by the help: the controls inside have their own names.
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={help ? `${id}-help` : undefined}
      className={cn('flex min-w-0 flex-col gap-1.5', className)}
    >
      <div className="flex min-h-6 items-center gap-2">
        <span id={`${id}-label`} className="min-w-0 truncate text-xs font-medium text-fg-2">
          {label}
        </span>
        {actions && <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      {children}
      {help && (
        <p id={`${id}-help`} className="text-2xs text-fg-3">
          {help}
        </p>
      )}
    </div>
  );
}

/** Where a property of a case is written: the shared part of the file (every case) or this case. */
export function LevelToggle({
  value,
  onChange,
  shared
}: {
  value: TestLevel;
  onChange: (level: TestLevel) => void;
  /** Whether the value comes from the shared part now. */
  shared: boolean;
}) {
  return (
    <Tooltip
      content={
        shared
          ? 'This value comes from the part of the file every case shares (outside tests). Edit it there, for every case, or give this case its own.'
          : 'Write the change in this case, or in the part every case shares.'
      }
    >
      <span className="inline-flex">
        <SegmentedControl<TestLevel>
          size="sm"
          label="Where to write it"
          value={value}
          onValueChange={onChange}
          options={[
            { value: 'shared', label: 'Every case' },
            { value: 'case', label: 'Only this case' }
          ]}
        />
      </span>
    </Tooltip>
  );
}

// ───────────────────────────── at ─────────────────────────────

const ISO = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const OFFSETS = (() => {
  const out = ['Z'];
  for (let minutes = -12 * 60; minutes <= 14 * 60; minutes += 30) {
    if (minutes === 0) continue;
    const sign = minutes < 0 ? '-' : '+';
    const abs = Math.abs(minutes);
    out.push(`${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`);
  }
  return out;
})();

function localOffset(date = new Date()): string {
  const minutes = -date.getTimezoneOffset();
  if (minutes === 0) return 'Z';
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/**
 * `at`: the date the run is scheduled for (`@SCHEDULED_AT`), as ISO 8601 with its zone. Date, time and offset;
 * a value this form cannot read (no offset, another shape) is edited as text.
 */
export function AtField({
  value,
  onChange,
  disabled
}: {
  value: unknown;
  onChange: (value: string | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const text = typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value);
  const match = ISO.exec(text);
  const invalid = text !== '' && Number.isNaN(new Date(text).getTime());
  if (value === undefined)
    return (
      <div className="flex items-center gap-2">
        <span className="text-2xs text-fg-3">Not set: @SCHEDULED_AT is the moment the case runs.</span>
        <Button
          size="sm"
          variant="subtle"
          icon={<Plus />}
          disabled={disabled}
          className="ml-auto"
          onClick={() => {
            const now = new Date();
            const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            onChange(`${day}T06:00:00${localOffset(now)}`);
          }}
        >
          Set a date
        </Button>
      </div>
    );
  if (!match)
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <CommitInput
            value={text}
            label="at"
            mono
            disabled={disabled}
            describedBy={`${id}-note`}
            invalid={invalid}
            onCommit={next => onChange(next.trim() || undefined)}
            className="flex-1"
          />
          <IconButton
            size="sm"
            label="Remove at"
            icon={<X />}
            disabled={disabled}
            onClick={() => onChange(undefined)}
          />
        </div>
        <p id={`${id}-note`} className={cn('text-2xs', invalid ? 'text-error' : 'text-fg-3')}>
          {invalid ? 'Not a date in ISO 8601: the case fails.' : 'Without an offset the zone of the machine applies.'}
        </p>
      </div>
    );
  const [, day, clock, offset] = match;
  const offsets = OFFSETS.includes(offset) ? OFFSETS : [...OFFSETS, offset];
  const seconds = clock.length === 5 ? `${clock}:00` : clock;
  const compose = (d: string, t: string, o: string) => `${d}T${t.length === 5 ? `${t}:00` : t}${o}`;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="date"
          aria-label="Day of at"
          disabled={disabled}
          value={day}
          onChange={event => event.target.value && onChange(compose(event.target.value, seconds, offset))}
          className="h-7 min-w-0 flex-1 rounded-control border border-line bg-tile px-2 font-mono text-xs text-fg [color-scheme:dark] hover:border-line-strong"
        />
        <input
          type="time"
          step={1}
          aria-label="Time of at"
          disabled={disabled}
          value={seconds}
          onChange={event => event.target.value && onChange(compose(day, event.target.value, offset))}
          className="h-7 w-[104px] rounded-control border border-line bg-tile px-2 font-mono text-xs text-fg [color-scheme:dark] hover:border-line-strong"
        />
        <Select
          size="sm"
          label="Offset of at"
          value={offset}
          disabled={disabled}
          onValueChange={next => onChange(compose(day, seconds, next))}
          options={offsets.map(o => ({ value: o, label: o === 'Z' ? 'UTC' : o }))}
          className="w-[86px] font-mono"
        />
        <IconButton size="sm" label="Remove at" icon={<X />} disabled={disabled} onClick={() => onChange(undefined)} />
      </div>
      <p className="font-mono text-2xs text-fg-3">{text}</p>
    </div>
  );
}

/** The JSON editor of the forms, compact: no gutters in a narrow panel. */
export function JsonField(props: Parameters<typeof JsonWidget>[0]) {
  return (
    <div className="min-w-0 [&_.cm-gutters]:hidden! [&_.cm-line]:pl-2.5">
      <JsonWidget {...props} />
    </div>
  );
}
