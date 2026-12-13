/**
 * The building blocks of the Config sections: a card per group of settings, and fields bound to a path of the
 * config (relative to the config object). Every field writes through `useConfig().set`, shows the diagnostics of
 * validate at its path (FieldFrame) and leaves keys it does not know as they are.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Copy, Lock } from 'lucide-react';
import { isObject, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { Badge, Card, CardHeader, IconButton, InfoTip, Switch, cn } from '../../ui/index.ts';
import {
  BooleanWidget,
  EnumWidget,
  FieldFrame,
  FxToggle,
  JsonWidget,
  NumberWidget,
  OtherProperties,
  PlainInput,
  ResetButton,
  SecretWidget,
  TextWidget,
  useFormEnv
} from '../forms/index.ts';
import { useConfig } from './model.tsx';
import { useT } from '../../i18n/index.ts';

// ───────────────────────────── Layout ─────────────────────────────

/** A card of settings: a title (its description behind an ⓘ), then its fields. */
export function SettingsCard({
  title,
  description,
  icon,
  actions,
  children,
  className,
  path
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Focus target of the card (a path of the config). */
  path?: string;
}) {
  return (
    <Card className={className} data-field-path={path}>
      <CardHeader as="h3" title={title} description={description} icon={icon} actions={actions} />
      {children !== undefined && <div className="flex flex-col gap-4 px-4 pb-4">{children}</div>}
    </Card>
  );
}

/** Fields side by side (two columns from md). */
export function FieldGrid({ children, columns = 2 }: { children: ReactNode; columns?: 2 | 3 }) {
  return (
    <div className={cn('grid grid-cols-1 gap-x-4 gap-y-3.5', columns === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
      {children}
    </div>
  );
}

/** The header of a section: its title, what it is for (behind an ⓘ), and its actions. */
export function SectionHeader({
  title,
  description,
  actions
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
        {description && <InfoTip about={title}>{description}</InfoTip>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Why nothing can be edited. */
export function ReadOnlyBanner({ reason }: { reason: string }) {
  return (
    <div className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs text-fg-2">
      <Lock className="mt-0.5 size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
      <span>{reason}</span>
    </div>
  );
}

/** `@GV(name)`, `@ENV(NAME)`… with a copy button. */
export function CopyText({ text, className }: { text: string; className?: string }) {
  const t = useT('config');
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-0.5', className)}>
      <code className="truncate rounded-[4px] bg-tile-hover px-1.5 font-mono text-[11px] leading-5 text-fg-2">
        {text}
      </code>
      <IconButton
        size="sm"
        label={copied ? t('copy.copied') : t('copy.label', { text })}
        icon={copied ? <Check /> : <Copy />}
        className="size-6 text-fg-3 [&_svg]:size-3"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(
            () => {
              setCopied(true);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => setCopied(false), 1200);
            },
            () => undefined
          );
        }}
      />
    </span>
  );
}

// ───────────────────────────── Fields ─────────────────────────────

interface FieldProps {
  path: JsonPath;
  label: string;
  help?: ReactNode;
  placeholder?: string;
  required?: boolean;
  note?: ReactNode;
  noteTone?: 'info' | 'warning';
  className?: string;
}

/** A value of another type than the field expects: shown and edited as JSON, never changed by the form. */
function AsJson({ path, label, help, className }: FieldProps) {
  const { set, config } = useConfig();
  return (
    <FieldFrame label={label} path={path} help={help} deep className={className}>
      {() => <JsonWidget value={valueAt(config, path)} label={label} onChange={next => set(path, next)} />}
    </FieldFrame>
  );
}

/** A text that may hold expressions (`@ENV(NAME)`, `@GV(…)`). */
export function TextField(props: FieldProps & { multiline?: boolean; rows?: number }) {
  const { set, config } = useConfig();
  const { path, label, help, placeholder, required, note, noteTone, className, multiline, rows } = props;
  const value = valueAt(config, path);
  if (value !== undefined && typeof value !== 'string') return <AsJson {...props} />;
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      required={required}
      missing={value === undefined || value === ''}
      note={note}
      noteTone={noteTone}
      className={className}
    >
      {ids => (
        <TextWidget
          value={value}
          onChange={next => set(path, next)}
          label={label}
          labelledBy={ids.labelId}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          required={ids.required}
          placeholder={placeholder}
          multiline={multiline}
          rows={rows}
          removeWhenEmpty={!required}
        />
      )}
    </FieldFrame>
  );
}

/** A plain mono text (a path, an address): no expression highlighting. */
export function PlainField(props: FieldProps) {
  const { set, config } = useConfig();
  const { path, label, help, placeholder, required, note, noteTone, className } = props;
  const value = valueAt(config, path);
  if (value !== undefined && typeof value !== 'string') return <AsJson {...props} />;
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      required={required}
      missing={value === undefined}
      note={note}
      noteTone={noteTone}
      className={className}
    >
      {ids => (
        <PlainInput
          id={ids.id}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          required={ids.required}
          value={value}
          placeholder={placeholder}
          onChange={next => set(path, next)}
        />
      )}
    </FieldFrame>
  );
}

/** A time: a text with a unit (`10m`, `1d`) or a number of milliseconds. Digits only are written as a number. */
export function TimeField(props: FieldProps) {
  const { set, config } = useConfig();
  const { path, label, help, placeholder, required, note, noteTone, className } = props;
  const value = valueAt(config, path);
  if (value !== undefined && typeof value !== 'string' && typeof value !== 'number') return <AsJson {...props} />;
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      required={required}
      missing={value === undefined}
      note={note}
      noteTone={noteTone}
      className={className}
    >
      {ids => (
        <PlainInput
          id={ids.id}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          required={ids.required}
          value={value === undefined ? undefined : String(value)}
          placeholder={placeholder}
          onChange={next =>
            set(path, next === undefined ? undefined : /^\d+$/.test(next.trim()) ? Number(next.trim()) : next)
          }
        />
      )}
    </FieldFrame>
  );
}

/** A number; with `text`, an expression is accepted too (fx). */
export function NumberField(props: FieldProps & { integer?: boolean; text?: boolean }) {
  const { set, config } = useConfig();
  const { path, label, help, placeholder, required, note, noteTone, className, integer, text } = props;
  const value = valueAt(config, path);
  const [fx, setFx] = useState(typeof value === 'string');
  const { disabled } = useFormEnv();
  if (value !== undefined && typeof value !== 'number' && typeof value !== 'string') return <AsJson {...props} />;
  const canFx = Boolean(text) || typeof value === 'string';
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      required={required}
      missing={value === undefined}
      note={note}
      noteTone={noteTone}
      className={className}
      actions={
        canFx ? (
          <FxToggle
            on={fx || typeof value === 'string'}
            disabled={disabled || (typeof value === 'string' && value !== '' && !/^-?\d+(\.\d+)?$/.test(value))}
            onChange={on => {
              if (!on && typeof value === 'string') set(path, value === '' ? undefined : Number(value));
              setFx(on);
            }}
          />
        ) : undefined
      }
    >
      {ids => (
        <NumberWidget
          id={ids.id}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          required={ids.required}
          label={label}
          value={value}
          integer={integer}
          placeholder={placeholder}
          allowExpression={canFx}
          fx={canFx && (fx || typeof value === 'string')}
          onFxChange={setFx}
          onChange={next => set(path, next)}
        />
      )}
    </FieldFrame>
  );
}

/** true / false / not set; an expression (`@ENV(DURABLE)`) stays an expression. */
export function SwitchField(props: FieldProps & { defaultOn?: boolean }) {
  const common = useT('common');
  const { set, config } = useConfig();
  const { disabled } = useFormEnv();
  const { path, label, help, note, noteTone, className, defaultOn } = props;
  const value = valueAt(config, path);
  if (value !== undefined && typeof value !== 'boolean' && typeof value !== 'string') return <AsJson {...props} />;
  if (typeof value === 'string')
    return (
      <FieldFrame
        label={label}
        path={path}
        help={help}
        note={note}
        noteTone={noteTone}
        className={className}
        actions={
          <FxToggle
            on
            disabled={disabled || (value !== 'true' && value !== 'false')}
            onChange={() => set(path, value === 'true')}
          />
        }
      >
        {ids => (
          <TextWidget
            value={value}
            onChange={next => set(path, next)}
            label={label}
            labelledBy={ids.labelId}
            describedBy={ids.describedBy}
            invalid={ids.invalid}
          />
        )}
      </FieldFrame>
    );
  if (defaultOn && value === undefined)
    // On by default: the switch shows what the engine does; turning it off writes false.
    return (
      <FieldFrame label={label} path={path} help={help} note={note} noteTone={noteTone} className={className} inline>
        {ids => (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-2xs text-fg-3">{common('word.default')}</span>
            <Switch
              id={ids.id}
              aria-label={label}
              aria-describedby={ids.describedBy}
              checked
              disabled={disabled}
              onCheckedChange={checked => set(path, checked)}
            />
          </span>
        )}
      </FieldFrame>
    );
  return (
    <FieldFrame label={label} path={path} help={help} note={note} noteTone={noteTone} className={className} inline>
      {ids => (
        <BooleanWidget
          id={ids.id}
          label={label}
          describedBy={ids.describedBy}
          value={value}
          onChange={next => set(path, next)}
        />
      )}
    </FieldFrame>
  );
}

/** One of a few values; another text (an expression, a legacy value) is shown as a text (fx). */
export function ChoiceField(props: FieldProps & { options: { value: string; label?: string }[] }) {
  const t = useT('config');
  const { set, config } = useConfig();
  const { disabled } = useFormEnv();
  const { path, label, help, note, noteTone, className, options } = props;
  const value = valueAt(config, path);
  const known = typeof value !== 'string' || options.some(option => option.value === value);
  const [fx, setFx] = useState(!known);
  if (value !== undefined && typeof value !== 'string') return <AsJson {...props} />;
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      note={note}
      noteTone={noteTone}
      className={className}
      actions={
        <>
          {value !== undefined && !fx && (
            <ResetButton
              label={t('field.remove', { label })}
              onClick={() => set(path, undefined)}
              disabled={disabled}
            />
          )}
          <FxToggle on={fx || !known} onChange={setFx} disabled={disabled || !known} />
        </>
      }
    >
      {ids => (
        <EnumWidget
          id={ids.id}
          label={label}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          value={value}
          options={options}
          fx={fx || !known}
          segmented
          onChange={next => set(path, next)}
        />
      )}
    </FieldFrame>
  );
}

/** A password, a key, a token: `@ENV(NAME)` proposed from the names of .env. */
export function SecretField(props: FieldProps) {
  const { set, config } = useConfig();
  const { path, label, help, placeholder, required, note, noteTone, className } = props;
  const value = valueAt(config, path);
  if (value !== undefined && typeof value !== 'string') return <AsJson {...props} />;
  return (
    <FieldFrame
      label={label}
      path={path}
      help={help}
      required={required}
      missing={value === undefined || value === ''}
      note={note}
      noteTone={noteTone}
      className={className}
    >
      {ids => (
        <SecretWidget
          value={value}
          onChange={next => set(path, next)}
          label={label}
          labelledBy={ids.labelId}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          required={ids.required}
          placeholder={placeholder ?? '@ENV(NAME)'}
          removeWhenEmpty={!required}
        />
      )}
    </FieldFrame>
  );
}

/** A value edited as JSON (objects and lists without a form of their own). */
export function JsonField(props: FieldProps & { lines?: number; template?: unknown }) {
  const t = useT('config');
  const common = useT('common');
  const { set, config } = useConfig();
  const { disabled } = useFormEnv();
  const { path, label, help, note, noteTone, className, lines, template } = props;
  const value = valueAt(config, path);
  const [editing, setEditing] = useState(false);
  return (
    <FieldFrame label={label} path={path} help={help} note={note} noteTone={noteTone} deep className={className}>
      {ids =>
        value === undefined && !editing ? (
          <div className="flex h-8 items-center gap-2 rounded-control border border-dashed border-line px-2.5">
            <span className="flex-1 text-xs text-fg-3">{t('field.notSet')}</span>
            <button
              type="button"
              disabled={disabled}
              aria-label={
                template !== undefined ? t('field.addLabel', { label }) : t('field.writeJsonLabel', { label })
              }
              aria-describedby={ids.describedBy}
              className="text-2xs font-medium text-fg-2 hover:text-fg disabled:opacity-40"
              onClick={() => {
                if (template !== undefined) set(path, template);
                else setEditing(true);
              }}
            >
              {template !== undefined ? common('action.add') : t('field.writeJson')}
            </button>
          </div>
        ) : (
          <JsonWidget value={value} label={label} lines={lines} onChange={next => set(path, next)} />
        )
      }
    </FieldFrame>
  );
}

/** The keys of the object at `path` that the section does not show, as JSON (kept as written). */
export function OtherKeys({ path, known, label }: { path: JsonPath; known: string[]; label?: string }) {
  const { set, config } = useConfig();
  const value = valueAt(config, path);
  if (!isObject(value)) return null;
  const keys = Object.keys(value).filter(key => !known.includes(key));
  if (keys.length === 0) return null;
  return (
    <div data-field-path={pathToString(path)}>
      <OtherProperties value={value} keys={keys} path={path} label={label} onSet={(at, next) => set(at, next)} />
    </div>
  );
}

/** A small count badge in a header. */
export function Count({ value }: { value: number }) {
  return <Badge>{value}</Badge>;
}

/** A line of explanation under a group of fields. */
export function Explain({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-2xs leading-[15px] text-fg-3', className)}>{children}</p>;
}
