/**
 * The field widgets of the forms. Each one shows a value as written and reports changes; none writes text
 * itself (the caller turns a change into an operation of the model).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import { deepEqual, isObject } from '../../../shared/jsonedit.ts';
import { useT } from '../../i18n/index.ts';
import { useDocuments } from '../../store/documents.ts';
import { CodeEditor, IconButton, Input, SegmentedControl, Select, Switch, cn } from '../../ui/index.ts';
import { ExpressionField, useEnvNames } from '../expr/index.ts';
import type { FieldLanguage } from '../expr/index.ts';
import { Note, useFormEnv } from './FieldFrame.tsx';

// ───────────────────────────── Small pieces ─────────────────────────────

/** The "fx" toggle: type an expression instead of picking a value. */
export function FxToggle({
  on,
  onChange,
  disabled,
  title
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  title?: string;
}) {
  const t = useT('forms');
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={t('fx.label')}
      title={title ?? (on ? t('fx.on') : t('fx.off'))}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'h-5 rounded-[5px] border px-1.5 font-mono text-[10px] font-semibold italic transition-colors',
        on
          ? 'border-accent-line bg-accent-soft text-accent-text'
          : 'border-line text-fg-3 hover:border-line-strong hover:text-fg',
        'disabled:opacity-40'
      )}
    >
      fx
    </button>
  );
}

/** "Reset": removes the key (back to the default or to what is inherited). */
export function ResetButton({ onClick, label, disabled }: { onClick: () => void; label?: string; disabled?: boolean }) {
  const common = useT('common');
  return (
    <IconButton
      size="sm"
      label={label ?? common('action.reset')}
      icon={<RotateCcw />}
      onClick={onClick}
      disabled={disabled}
      className="size-5 [&_svg]:size-3"
    />
  );
}

export function AddButton({
  children,
  onClick,
  disabled
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-7 items-center gap-1.5 self-start rounded-control px-2 text-xs font-medium text-fg-2 hover:bg-tile hover:text-fg disabled:opacity-40 [&_svg]:size-3.5"
    >
      <Plus />
      {children}
    </button>
  );
}

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <IconButton
      size="sm"
      label={label}
      icon={<X />}
      onClick={onClick}
      disabled={disabled}
      className="mt-0.5 size-6 shrink-0 text-fg-3 [&_svg]:size-3.5"
    />
  );
}

// ───────────────────────────── Text ─────────────────────────────

export interface TextWidgetProps {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  labelledBy?: string;
  label: string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  multiline?: boolean;
  rows?: number;
  language?: FieldLanguage;
  placeholder?: string;
  /** Optional fields: left empty, the key is removed when the field loses focus. */
  removeWhenEmpty?: boolean;
  noPreview?: boolean;
}

export function TextWidget({ value, onChange, removeWhenEmpty, ...rest }: TextWidgetProps) {
  const { disabled } = useFormEnv();
  return (
    <ExpressionField
      {...rest}
      value={value ?? ''}
      disabled={disabled}
      onChange={next => onChange(next)}
      onBlur={() => {
        if (removeWhenEmpty && value === '') onChange(undefined);
      }}
    />
  );
}

/** A password, token or key: shown only as written; `@ENV(NAME)` proposed with the names of `.env`. */
export function SecretWidget(props: TextWidgetProps) {
  const envNames = useEnvNames();
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const literal = typeof props.value === 'string' && props.value !== '' && !/@ENV\(/i.test(props.value);
  return (
    <div className="flex flex-col gap-1.5">
      <TextWidget {...props} noPreview />
      {literal && <Note tone="warning">{t('secret.literal')}</Note>}
      <Select
        key={props.value ?? ''}
        size="sm"
        label={t('secret.useVariable')}
        placeholder={envNames.length ? t('secret.useVariablePlaceholder') : t('secret.noVariables')}
        disabled={disabled || envNames.length === 0}
        value={undefined}
        options={envNames.map(name => ({ value: name, label: `@ENV(${name})` }))}
        onValueChange={name => props.onChange(`@ENV(${name})`)}
      />
    </div>
  );
}

// ───────────────────────────── Number ─────────────────────────────

const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i;

export function NumberWidget({
  value,
  onChange,
  id,
  describedBy,
  invalid,
  required,
  label,
  allowExpression,
  integer,
  placeholder,
  fx,
  onFxChange
}: {
  value: unknown;
  onChange: (value: number | string | undefined) => void;
  id?: string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  label: string;
  allowExpression?: boolean;
  integer?: boolean;
  placeholder?: string;
  /** Expression mode, owned by the caller (its toggle sits next to the label). */
  fx: boolean;
  onFxChange?: (fx: boolean) => void;
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const errorId = useId();
  const shown = typeof value === 'number' ? String(value) : '';
  const [text, setText] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Outside change (undo, JSON tab): show it unless the field already says the same number.
    if (typeof value !== 'number' || Number(text) !== value) {
      setText(shown);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  if (fx && allowExpression) {
    return (
      <ExpressionField
        value={typeof value === 'string' ? value : value === undefined ? '' : String(value)}
        label={label}
        describedBy={describedBy}
        invalid={invalid}
        required={required}
        disabled={disabled}
        placeholder="@GV(NAME)"
        onChange={next => onChange(next)}
        onBlur={() => {
          if (value === '') {
            onChange(undefined);
            onFxChange?.(false);
          }
        }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id}
        size="sm"
        mono
        inputMode={integer ? 'numeric' : 'decimal'}
        aria-describedby={[describedBy, error ? errorId : undefined].filter(Boolean).join(' ') || undefined}
        aria-invalid={invalid || Boolean(error)}
        aria-required={required || undefined}
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={event => {
          const next = event.target.value;
          setText(next);
          const trimmed = next.trim();
          if (trimmed === '') {
            setError(null);
            onChange(undefined);
          } else if (NUMBER.test(trimmed) && (!integer || Number.isInteger(Number(trimmed)))) {
            setError(null);
            onChange(Number(trimmed));
          } else setError(integer ? t('number.whole') : t('number.any'));
        }}
      />
      {error && (
        <p id={errorId} className="text-2xs text-error">
          {error}
        </p>
      )}
    </div>
  );
}

// ───────────────────────────── Boolean ─────────────────────────────

export function BooleanWidget({
  value,
  onChange,
  id,
  label,
  describedBy
}: {
  value: unknown;
  onChange: (value: boolean | undefined) => void;
  id?: string;
  label: string;
  describedBy?: string;
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  return (
    <span className="inline-flex items-center gap-1.5">
      {value === undefined && <span className="text-2xs text-fg-3">{t('boolean.notSet')}</span>}
      {value !== undefined && (
        <ResetButton
          label={t('field.remove', { name: label })}
          onClick={() => onChange(undefined)}
          disabled={disabled}
        />
      )}
      <Switch
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        checked={value === true}
        disabled={disabled}
        onCheckedChange={checked => onChange(checked)}
      />
    </span>
  );
}

// ───────────────────────────── Choice ─────────────────────────────

export function EnumWidget({
  value,
  options,
  onChange,
  id,
  label,
  describedBy,
  invalid,
  required,
  fx,
  segmented
}: {
  value: unknown;
  options: { value: string; label?: string }[];
  onChange: (value: string | undefined) => void;
  id?: string;
  label: string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  /** Expression mode (the toggle is the caller's). */
  fx: boolean;
  /** Force a segmented control (few, short options). */
  segmented?: boolean;
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const text = typeof value === 'string' ? value : value === undefined ? undefined : String(value);
  if (fx) {
    return (
      <ExpressionField
        value={text ?? ''}
        label={label}
        describedBy={describedBy}
        invalid={invalid}
        required={required}
        disabled={disabled}
        onChange={next => onChange(next)}
        onBlur={() => {
          if (text === '') onChange(undefined);
        }}
      />
    );
  }
  const useSegments =
    segmented ??
    (options.length <= 4 && options.reduce((sum, option) => sum + (option.label ?? option.value).length, 0) <= 26);
  if (useSegments) {
    return (
      <SegmentedControl
        label={label}
        size="sm"
        fill
        value={(text ?? '') as string}
        onValueChange={next => onChange(next)}
        options={options.map(option => ({ value: option.value, label: option.label ?? option.value, disabled }))}
      />
    );
  }
  return (
    <Select
      id={id}
      size="sm"
      label={label}
      disabled={disabled}
      value={text}
      placeholder={t('enum.notSet')}
      onValueChange={next => onChange(next)}
      options={options.map(option => ({ value: option.value, label: option.label ?? option.value }))}
      className="w-full"
    />
  );
}

// ───────────────────────────── JSON ─────────────────────────────

/** A small JSON editor: valid JSON is reported, invalid JSON shows the error and reports nothing. */
export function JsonWidget({
  value,
  onChange,
  label,
  lines,
  className
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  /** Height in lines (default: the value's, 2 to 12). */
  lines?: number;
  className?: string;
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const errorId = useId();
  const canonical = value === undefined ? '' : JSON.stringify(value, null, 2);
  const [text, setText] = useState(canonical);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => {
    let same = false;
    try {
      same = textRef.current.trim() === '' ? value === undefined : deepEqual(JSON.parse(textRef.current), value);
    } catch {
      same = false;
    }
    if (!same) {
      setText(canonical);
      setError(null);
    }
  }, [canonical, value]);
  const height = (lines ?? Math.min(12, Math.max(1, text.split('\n').length))) * 19 + 22;
  const store = () => useDocuments.getState();
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <div
        className={cn(
          'overflow-hidden rounded-control border bg-tile [&_.cm-gutters]:hidden! [&_.cm-line]:pl-2.5',
          error ? 'border-error' : 'border-line hover:border-line-strong focus-within:border-line-focus'
        )}
        style={{ height }}
      >
        <CodeEditor
          value={text}
          label={label}
          readOnly={disabled}
          onUndo={() => store().undo()}
          onRedo={() => store().redo()}
          onChange={next => {
            setText(next);
            if (next.trim() === '') {
              setError(null);
              onChange(undefined);
              return;
            }
            try {
              const parsed = JSON.parse(next) as unknown;
              setError(null);
              onChange(parsed);
            } catch (failure) {
              setError((failure as Error).message);
            }
          }}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-2xs text-error">
          {t('json.invalid', { error })}
        </p>
      )}
    </div>
  );
}

/** One JSON value in one line (a number, true, a small list): for cells of tables. */
function InlineJson({ value, onChange, label }: { value: unknown; onChange: (value: unknown) => void; label: string }) {
  const { disabled } = useFormEnv();
  const canonical = JSON.stringify(value);
  const [text, setText] = useState(canonical);
  const [error, setError] = useState(false);
  useEffect(() => {
    setText(canonical);
    setError(false);
  }, [canonical]);
  return (
    <Input
      size="sm"
      mono
      aria-label={label}
      aria-invalid={error}
      disabled={disabled}
      value={text}
      onChange={event => {
        setText(event.target.value);
        try {
          onChange(JSON.parse(event.target.value));
          setError(false);
        } catch {
          setError(true);
        }
      }}
    />
  );
}

// ───────────────────────────── Tables and lists ─────────────────────────────

/** A value of a table or list: an expression field for texts, one-line JSON for the rest. */
function CellValue({ value, onChange, label }: { value: unknown; onChange: (value: unknown) => void; label: string }) {
  const { disabled } = useFormEnv();
  if (typeof value === 'string' || value === undefined)
    return <ExpressionField value={value ?? ''} label={label} disabled={disabled} onChange={onChange} compact />;
  return <InlineJson value={value} onChange={onChange} label={label} />;
}

function uniqueKey(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`;
}

/** The key of a row: edited locally, renamed on blur / Enter (so typing does not move it at every key). */
function KeyCell({
  value,
  onRename,
  label,
  pattern,
  taken
}: {
  value: string;
  onRename: (key: string) => void;
  label: string;
  pattern?: RegExp;
  taken: string[];
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const problemId = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const problem =
    text === ''
      ? t('key.needed')
      : text !== value && taken.includes(text)
        ? t('key.taken')
        : pattern && !pattern.test(text)
          ? t('key.pattern')
          : null;
  const commit = () => {
    if (text === value) return;
    if (problem) setText(value);
    else onRename(text);
  };
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <Input
        size="sm"
        mono
        aria-label={label}
        aria-invalid={Boolean(problem)}
        aria-describedby={problem && text !== value ? problemId : undefined}
        disabled={disabled}
        value={text}
        onChange={event => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setText(value);
        }}
      />
      {problem && text !== value && (
        <p id={problemId} className="text-2xs text-error">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * A name → value table (env, custom values, outputs, args). `onSet(key, value)` changes one value;
 * `onReplace(object)` renames, adds or removes (undefined when it is left empty).
 */
export function KeyValueWidget({
  value,
  onSet,
  onReplace,
  keyLabel: keyLabelProp,
  valueLabel: valueLabelProp,
  addLabel,
  newKey = 'NAME',
  keyPattern,
  empty
}: {
  value: Record<string, unknown> | undefined;
  onSet: (key: string, value: unknown) => void;
  onReplace: (value: Record<string, unknown> | undefined) => void;
  keyLabel?: string;
  valueLabel?: string;
  addLabel?: string;
  newKey?: string;
  keyPattern?: RegExp;
  empty?: ReactNode;
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const common = useT('common');
  const keyLabel = keyLabelProp ?? t('kv.name');
  const valueLabel = valueLabelProp ?? t('kv.value');
  const entries = Object.entries(value ?? {});
  const keys = entries.map(([key]) => key);
  const rename = (from: string, to: string) =>
    onReplace(Object.fromEntries(entries.map(([key, item]) => [key === from ? to : key, item])));
  return (
    <div className="flex flex-col gap-1.5">
      {entries.length === 0 && empty && <p className="text-2xs text-fg-3">{empty}</p>}
      {entries.length > 0 && (
        <div className="grid grid-cols-[minmax(0,34%)_minmax(0,1fr)_auto] items-center gap-x-1.5 px-0.5 text-2xs text-fg-3">
          <span aria-hidden="true">{keyLabel}</span>
          <span aria-hidden="true">{valueLabel}</span>
          <span className="w-6" />
        </div>
      )}
      {entries.map(([key, item]) => (
        <div key={key} className="grid grid-cols-[minmax(0,34%)_minmax(0,1fr)_auto] items-start gap-x-1.5">
          <KeyCell
            value={key}
            label={t('kv.cellOf', { column: keyLabel, key })}
            pattern={keyPattern}
            taken={keys}
            onRename={next => rename(key, next)}
          />
          <CellValue
            value={item}
            label={t('kv.cellOf', { column: valueLabel, key })}
            onChange={next => onSet(key, next)}
          />
          <RemoveButton
            label={t('field.remove', { name: key })}
            disabled={disabled}
            onClick={() => {
              const rest = entries.filter(([other]) => other !== key);
              onReplace(rest.length ? Object.fromEntries(rest) : undefined);
            }}
          />
        </div>
      ))}
      <AddButton disabled={disabled} onClick={() => onReplace({ ...(value ?? {}), [uniqueKey(newKey, keys)]: '' })}>
        {addLabel ?? common('action.add')}
      </AddButton>
    </div>
  );
}

/** An ordered list of values (`values` with ?1, ?2…, `args`, `output_order`). */
export function ListWidget({
  value,
  onSetItem,
  onReplace,
  itemLabel: itemLabelProp,
  marker,
  addLabel,
  expected,
  empty
}: {
  value: unknown[] | undefined;
  onSetItem: (index: number, value: unknown) => void;
  onReplace: (value: unknown[] | undefined) => void;
  itemLabel?: (index: number) => string;
  /** A short mono marker before each item (`?1`). */
  marker?: (index: number) => string;
  addLabel?: string;
  /** How many items are expected (the `?` of a query): a mismatch is pointed out. */
  expected?: number;
  empty?: ReactNode;
}) {
  const { disabled } = useFormEnv();
  const t = useT('forms');
  const common = useT('common');
  const itemLabel = itemLabelProp ?? ((index: number) => t('list.item', { number: String(index + 1) }));
  const items = value ?? [];
  return (
    <div className="flex flex-col gap-1.5">
      {items.length === 0 && empty && <p className="text-2xs text-fg-3">{empty}</p>}
      {items.map((item, index) => (
        <div key={index} className="flex items-start gap-1.5" data-field-index={index}>
          {marker && (
            <span
              className={cn(
                'mt-[5px] w-6 shrink-0 text-right font-mono text-[11px]',
                expected !== undefined && index >= expected ? 'text-warning' : 'text-cyan-text'
              )}
            >
              {marker(index)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <CellValue value={item} label={itemLabel(index)} onChange={next => onSetItem(index, next)} />
          </div>
          <RemoveButton
            label={t('field.remove', { name: itemLabel(index) })}
            disabled={disabled}
            onClick={() => {
              const rest = items.filter((_, other) => other !== index);
              onReplace(rest.length ? rest : undefined);
            }}
          />
        </div>
      ))}
      {expected !== undefined && expected !== items.length && (
        <p className="text-2xs text-warning">
          {t('values.mismatch', {
            placeholders: t('values.placeholders', { count: expected }),
            values: t('values.values', { count: items.length })
          })}
        </p>
      )}
      <AddButton disabled={disabled} onClick={() => onReplace([...items, ''])}>
        {addLabel ?? common('action.add')}
      </AddButton>
    </div>
  );
}

/** `parameters` of a script: a table when it is an object of plain values, JSON otherwise. */
export function KvOrJsonWidget({
  value,
  onSet,
  onReplace,
  label
}: {
  value: unknown;
  onSet: (key: string, value: unknown) => void;
  onReplace: (value: unknown) => void;
  label: string;
}) {
  const t = useT('forms');
  const tabular =
    value === undefined ||
    (isObject(value) && Object.values(value).every(item => item === null || typeof item !== 'object'));
  const [asJson, setAsJson] = useState(!tabular);
  const mode = !tabular ? 'json' : asJson ? 'json' : 'table';
  return (
    <div className="flex flex-col gap-1.5">
      <SegmentedControl
        label={t('kvOrJson.editAs', { name: label })}
        size="sm"
        value={mode}
        onValueChange={next => setAsJson(next === 'json')}
        options={[
          { value: 'table', label: t('kvOrJson.table'), disabled: !tabular },
          { value: 'json', label: t('kvOrJson.json') }
        ]}
        className="self-start"
      />
      {mode === 'table' ? (
        <KeyValueWidget
          value={value as Record<string, unknown> | undefined}
          onSet={onSet}
          onReplace={onReplace}
          keyLabel={t('kv.name')}
          addLabel={t('kv.addParameter')}
          newKey="name"
        />
      ) : (
        <JsonWidget value={value} onChange={onReplace} label={label} />
      )}
    </div>
  );
}

/** Text of a cron rule/time zone/date…: a plain mono input committed as typed. */
export function PlainInput({
  value,
  onChange,
  id,
  describedBy,
  placeholder,
  list,
  label,
  invalid,
  required
}: {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  id?: string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  placeholder?: string;
  /** Id of a <datalist> of suggestions. */
  list?: string;
  label?: string;
}) {
  const { disabled } = useFormEnv();
  return (
    <Input
      id={id}
      size="sm"
      mono
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      aria-required={required || undefined}
      list={list}
      placeholder={placeholder}
      disabled={disabled}
      value={value ?? ''}
      onChange={event => onChange(event.target.value === '' ? undefined : event.target.value)}
    />
  );
}

/** A <datalist> of suggestions for a PlainInput. */
export function Suggestions({ id, values }: { id: string; values: string[] }) {
  const unique = useMemo(() => [...new Set(values)], [values]);
  return (
    <datalist id={id}>
      {unique.map(item => (
        <option key={item} value={item} />
      ))}
    </datalist>
  );
}
