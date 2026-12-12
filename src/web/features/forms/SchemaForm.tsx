import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { isObject, pathToString, type JsonPath } from '../../../shared/jsonedit.ts';
import { useT } from '../../i18n/index.ts';
import { InfoTip, SegmentedControl, cn } from '../../ui/index.ts';
import { sqlPlaceholders } from '../expr/index.ts';
import { FieldFrame, useFormEnv } from './FieldFrame.tsx';
import {
  activeAlternative,
  enumOf,
  humanize,
  objectShape,
  SECRET_KEY,
  switchAlternative,
  typesOf,
  widgetFor
} from './schema.ts';
import type { FieldHint, ObjectHints, Schema } from './types.ts';
import {
  BooleanWidget,
  EnumWidget,
  FxToggle,
  JsonWidget,
  KeyValueWidget,
  KvOrJsonWidget,
  ListWidget,
  NumberWidget,
  ResetButton,
  SecretWidget,
  TextWidget
} from './widgets.tsx';

/** Sets (or removes, with `undefined`) the value at a path relative to the element being edited. */
export type SetValue = (path: JsonPath, value: unknown) => void;

export interface SchemaFormProps {
  /** The object schema (a module's `definitions.params`). Undefined: only the keys of the value are shown. */
  schema: Schema | undefined;
  hints?: ObjectHints;
  /** The object as written. */
  value: Record<string, unknown>;
  /** Where the object is inside the element (`['exec']`). */
  path: JsonPath;
  onSet: SetValue;
  /** Keys edited elsewhere (the executor `id`). */
  omit?: string[];
  /** Show the keys the form does not describe under "Other properties (JSON)" (default true). */
  others?: boolean;
}

/**
 * A form generated from a JSON schema and improved by hints. Every key of the value that the form does not
 * show appears under "Other properties (JSON)", editable: nothing is hidden or dropped.
 */
export function SchemaForm({ schema, hints, value, path, onSet, omit = [], others = true }: SchemaFormProps) {
  const { scope } = useFormEnv();
  const t = useT('forms');
  // Values of the alternatives that are not shown, for when the user comes back to them (per form when the
  // element is unknown).
  const localStash = useRef(new Map<string, Record<string, unknown>>());
  const shape = objectShape(schema, hints);
  const alternative = shape.alternatives.length ? activeAlternative(shape, value) : -1;
  const inactiveKeys = new Set(shape.alternatives.flatMap((alt, index) => (index === alternative ? [] : alt.keys)));
  const required = new Set([...shape.required, ...(alternative >= 0 ? shape.alternatives[alternative].required : [])]);
  const order = hints?.order ?? [];
  const keys = Object.keys(shape.properties)
    .filter(key => !omit.includes(key))
    .filter(key => !inactiveKeys.has(key) || value[key] !== undefined)
    .sort((a, b) => rank(order, a) - rank(order, b));
  const fieldHints = hints?.fields ?? {};
  const common = keys.filter(
    key => fieldHints[key]?.group !== 'advanced' || value[key] !== undefined || required.has(key)
  );
  const advanced = keys.filter(key => !common.includes(key));
  const otherKeys = Object.keys(value).filter(key => !(key in shape.properties) && !omit.includes(key));

  const renderField = (key: string) => (
    <SchemaField
      key={key}
      name={key}
      schema={shape.properties[key]}
      hint={fieldHints[key]}
      value={value[key]}
      required={required.has(key)}
      path={[...path, key]}
      onSet={onSet}
      siblings={value}
    />
  );

  return (
    <div className="flex flex-col gap-3.5">
      {shape.alternatives.length > 1 && (
        <AlternativeChoice
          label={hints?.alternativesLabel ?? t('form.alternatives')}
          options={shape.alternatives.map(alt => alt.label)}
          active={alternative}
          onChange={index => {
            const where = pathToString(path);
            const stash = scope ? alternativeStash : localStash.current;
            const keyOf = (alt: number) => `${scope ?? ''}|${where}|${shape.alternatives[alt].keys.join('+')}`;
            onSet(path, switchAlternative(shape.alternatives, alternative, index, value, stash, keyOf));
          }}
        />
      )}
      {common.map(renderField)}
      {advanced.length > 0 && (
        <Disclosure label={t('form.moreOptions')} count={advanced.length}>
          {advanced.map(renderField)}
        </Disclosure>
      )}
      {others && otherKeys.length > 0 && <OtherProperties value={value} keys={otherKeys} path={path} onSet={onSet} />}
    </div>
  );
}

/** What the inspector took out of the file when switching alternatives, by element, path and alternative. */
const alternativeStash = new Map<string, Record<string, unknown>>();

function rank(order: string[], key: string): number {
  const index = order.indexOf(key);
  return index === -1 ? order.length : index;
}

function AlternativeChoice({
  label,
  options,
  active,
  onChange
}: {
  label: string;
  options: string[];
  active: number;
  onChange: (index: number) => void;
}) {
  const { disabled } = useFormEnv();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-fg-2">{label}</span>
      <SegmentedControl
        label={label}
        size="sm"
        fill
        value={String(active)}
        onValueChange={next => onChange(Number(next))}
        options={options.map((option, index) => ({ value: String(index), label: option, disabled }))}
      />
    </div>
  );
}

/** A collapsible group of fields. */
export function Disclosure({
  label,
  count,
  children,
  defaultOpen = false,
  className
}: {
  label: ReactNode;
  count?: number;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cn('flex flex-col', className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-1 flex h-7 items-center gap-1.5 rounded-[6px] px-1 text-left text-xs font-medium text-fg-3 hover:text-fg"
      >
        <ChevronRight className={cn('size-3.5 transition-transform duration-(--rs-fast)', open && 'rotate-90')} />
        {label}
        {count !== undefined && <span className="tabular text-2xs text-fg-3">{count}</span>}
      </button>
      {open && <div className="mt-2 flex flex-col gap-3.5 border-l border-line pl-3">{children}</div>}
    </div>
  );
}

/** The keys a form does not describe, as one JSON object; a change rewrites only those keys. */
export function OtherProperties({
  value,
  keys,
  path,
  onSet,
  label: labelProp
}: {
  value: Record<string, unknown>;
  keys: string[];
  path: JsonPath;
  onSet: SetValue;
  label?: string;
}) {
  const t = useT('forms');
  const label = labelProp ?? t('form.others');
  const picked = Object.fromEntries(keys.map(key => [key, value[key]]));
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-xs font-medium text-fg-2">
        {label}
        <InfoTip label={t('field.about', { name: label })}>{t('form.othersHelp')}</InfoTip>
      </span>
      <JsonWidget
        value={picked}
        label={label}
        onChange={next => {
          if (!isObject(next)) return;
          const merged: Record<string, unknown> = {};
          for (const [key, item] of Object.entries(value)) {
            if (!keys.includes(key)) merged[key] = item;
            else if (key in next) merged[key] = next[key];
          }
          for (const [key, item] of Object.entries(next)) if (!(key in merged)) merged[key] = item;
          onSet(path, merged);
        }}
      />
    </div>
  );
}

// ───────────────────────────── One field ─────────────────────────────

export interface SchemaFieldProps {
  name: string;
  schema: Schema | undefined;
  hint?: FieldHint;
  value: unknown;
  required?: boolean;
  path: JsonPath;
  onSet: SetValue;
  /** The object the field is in (the `command` that `values` counts `?` in). */
  siblings?: Record<string, unknown>;
  /** Label override. */
  label?: string;
}

export function SchemaField({ name, schema, hint, value, required, path, onSet, siblings, label }: SchemaFieldProps) {
  const { disabled, renderNudge } = useFormEnv();
  const t = useT('forms');
  const words = useT('common');
  const secret = SECRET_KEY.test(name);
  const widget =
    secret && (value === undefined || typeof value === 'string') ? 'secret' : widgetFor(schema, hint, value);
  const types = typesOf(schema);
  const choices = enumOf(schema);
  // An enum of the schema takes an expression only with the "enum or @" idiom; options of a hint are suggestions.
  const allowsExpression = choices
    ? choices.expression
    : types.includes('string') || types.length === 0 || Boolean(hint?.options);
  const [fx, setFx] = useState(
    typeof value === 'string' &&
      (widget === 'number' ||
        widget === 'boolean' ||
        (widget === 'enum' && !(choices?.values ?? hint?.options?.map(o => o.value) ?? []).includes(value)))
  );
  const title = label ?? hint?.label ?? humanize(name);
  const set = (next: unknown) => onSet(path, next);
  const missing = value === undefined || value === '';
  const common = {
    label: title,
    path,
    required,
    missing,
    help: hint?.help ?? (typeof schema?.description === 'string' ? schema.description : undefined),
    note: hint?.note,
    noteTone: hint?.noteTone
  };

  switch (widget) {
    case 'text':
    case 'multiline':
    case 'shell':
    case 'sql':
      return (
        <FieldFrame {...common}>
          {ids => (
            <>
              <TextWidget
                value={value as string | undefined}
                onChange={set}
                label={title}
                labelledBy={ids.labelId}
                describedBy={ids.describedBy}
                invalid={ids.invalid}
                required={ids.required}
                multiline={widget !== 'text'}
                rows={hint?.rows ?? (widget === 'multiline' ? 2 : 3)}
                language={widget === 'shell' ? 'shell' : widget === 'sql' ? 'sql' : 'text'}
                placeholder={hint?.placeholder}
                removeWhenEmpty={!required}
              />
              {(widget === 'shell' || widget === 'sql') &&
                typeof value === 'string' &&
                renderNudge?.(path, value, widget)}
            </>
          )}
        </FieldFrame>
      );
    case 'secret':
      return (
        <FieldFrame {...common}>
          {ids => (
            <SecretWidget
              value={value as string | undefined}
              onChange={set}
              label={title}
              labelledBy={ids.labelId}
              describedBy={ids.describedBy}
              invalid={ids.invalid}
              required={ids.required}
              placeholder={hint?.placeholder ?? '@ENV(NAME)'}
              removeWhenEmpty={!required}
            />
          )}
        </FieldFrame>
      );
    case 'number': {
      const canFx = types.includes('string') || types.length === 0;
      return (
        <FieldFrame
          {...common}
          actions={
            <>
              {canFx && (
                <FxToggle
                  on={fx}
                  disabled={
                    disabled || (fx && typeof value === 'string' && value !== '' && !/^-?\d+(\.\d+)?$/.test(value))
                  }
                  onChange={on => {
                    if (!on && typeof value === 'string') set(value === '' ? undefined : Number(value));
                    setFx(on);
                  }}
                />
              )}
            </>
          }
        >
          {ids => (
            <NumberWidget
              id={ids.id}
              describedBy={ids.describedBy}
              invalid={ids.invalid}
              required={ids.required}
              label={title}
              value={value}
              onChange={set}
              allowExpression={canFx}
              integer={types.includes('integer')}
              placeholder={hint?.placeholder}
              fx={fx || (typeof value === 'string' && canFx)}
              onFxChange={setFx}
            />
          )}
        </FieldFrame>
      );
    }
    case 'boolean':
      if (typeof value === 'string')
        return (
          <FieldFrame
            {...common}
            actions={
              <FxToggle
                on
                disabled={disabled || (value !== 'true' && value !== 'false')}
                onChange={() => set(value === 'true')}
              />
            }
          >
            {ids => (
              <TextWidget
                value={value}
                onChange={set}
                label={title}
                labelledBy={ids.labelId}
                describedBy={ids.describedBy}
                invalid={ids.invalid}
                required={ids.required}
              />
            )}
          </FieldFrame>
        );
      return (
        <FieldFrame {...common} inline>
          {ids => (
            <BooleanWidget id={ids.id} label={title} describedBy={ids.describedBy} value={value} onChange={set} />
          )}
        </FieldFrame>
      );
    case 'enum': {
      const options = hint?.options ?? (choices?.values ?? []).map(item => ({ value: item }));
      const optional = !required && value !== undefined;
      return (
        <FieldFrame
          {...common}
          actions={
            <>
              {optional && !fx && (
                <ResetButton
                  label={t('field.remove', { name: title })}
                  onClick={() => set(undefined)}
                  disabled={disabled}
                />
              )}
              {allowsExpression && <FxToggle on={fx} onChange={setFx} disabled={disabled} />}
            </>
          }
        >
          {ids => (
            <EnumWidget
              id={ids.id}
              label={title}
              describedBy={ids.describedBy}
              invalid={ids.invalid}
              required={ids.required}
              value={value}
              options={options}
              onChange={set}
              fx={fx}
            />
          )}
        </FieldFrame>
      );
    }
    case 'env':
    case 'kv':
      return (
        <FieldFrame {...common} deep>
          {() => (
            <KeyValueWidget
              value={value as Record<string, unknown> | undefined}
              onSet={(key, next) => onSet([...path, key], next)}
              onReplace={set}
              keyLabel={widget === 'env' ? t('kv.variable') : t('kv.name')}
              addLabel={widget === 'env' ? t('kv.addVariable') : words('action.add')}
              newKey={widget === 'env' ? 'NAME' : 'name'}
              keyPattern={widget === 'env' ? /^[A-Za-z_][A-Za-z0-9_]*$/ : undefined}
              empty={widget === 'env' ? t('kv.noVariables') : undefined}
            />
          )}
        </FieldFrame>
      );
    case 'values': {
      const command = siblings && typeof siblings.command === 'string' ? siblings.command : undefined;
      const expected = command !== undefined ? sqlPlaceholders(command).length : undefined;
      return (
        <FieldFrame {...common} deep>
          {() => (
            <ListWidget
              value={Array.isArray(value) ? value : undefined}
              onSetItem={(index, next) => onSet([...path, index], next)}
              onReplace={set}
              marker={index => `?${index + 1}`}
              itemLabel={index => t('values.item', { number: String(index + 1) })}
              addLabel={t('values.add')}
              expected={expected}
              empty={expected ? undefined : t('values.none')}
            />
          )}
        </FieldFrame>
      );
    }
    case 'args':
    case 'list':
      return (
        <FieldFrame {...common} deep>
          {() => (
            <ListWidget
              value={Array.isArray(value) ? value : undefined}
              onSetItem={(index, next) => onSet([...path, index], next)}
              onReplace={set}
              itemLabel={index => t('field.item', { name: title, number: String(index + 1) })}
              addLabel={widget === 'args' ? t('list.addArgument') : words('action.add')}
            />
          )}
        </FieldFrame>
      );
    case 'kv-or-json':
      return (
        <FieldFrame {...common} deep>
          {() => (
            <KvOrJsonWidget
              value={value}
              label={title}
              onSet={(key, next) => onSet([...path, key], next)}
              onReplace={set}
            />
          )}
        </FieldFrame>
      );
    case 'object':
      return (
        <div data-field-path={pathToString(path)} className="flex flex-col">
          <Disclosure
            label={title}
            count={isObject(value) ? Object.keys(value).length : 0}
            defaultOpen={isObject(value) && Object.keys(value).length > 0}
          >
            <SchemaForm
              schema={schema}
              hints={{ order: hint?.order, fields: hint?.fields }}
              value={isObject(value) ? value : {}}
              path={path}
              onSet={onSet}
            />
          </Disclosure>
        </div>
      );
    case 'json':
    default:
      return (
        <FieldFrame {...common} deep>
          {() => <JsonWidget value={value} onChange={set} label={title} />}
        </FieldFrame>
      );
  }
}
