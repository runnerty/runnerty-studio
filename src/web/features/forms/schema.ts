/**
 * Reading the (thin) JSON schemas of Runnerty modules: types that are unions, a top `oneOf`/`anyOf` of
 * alternatives (`command` | `command_file`), and the `anyOf: [{ enum }, { type: 'string', pattern: '@' }]`
 * idiom that means "one of these values, or an expression".
 */
import { isObject } from '../../../shared/jsonedit.ts';
import type { FieldHint, ObjectHints, Schema, Widget } from './types.ts';

export function typesOf(schema: Schema | undefined): string[] {
  if (!schema) return [];
  const type = schema.type;
  if (typeof type === 'string') return [type];
  if (Array.isArray(type)) return type.filter((item): item is string => typeof item === 'string');
  return [];
}

/** The enum of a schema, also inside the "enum or expression" idiom. */
export function enumOf(schema: Schema | undefined): { values: string[]; expression: boolean } | null {
  if (!schema) return null;
  if (Array.isArray(schema.enum)) return { values: schema.enum.map(String), expression: false };
  const options = Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : null;
  if (!options) return null;
  const withEnum = options.find(option => isObject(option) && Array.isArray(option.enum)) as Schema | undefined;
  const expression = options.some(
    option => isObject(option) && option.type === 'string' && typeof option.pattern === 'string'
  );
  if (!withEnum) return null;
  return { values: (withEnum.enum as unknown[]).map(String), expression };
}

export function propertiesOf(schema: Schema | undefined): Record<string, Schema> {
  return schema && isObject(schema.properties) ? (schema.properties as Record<string, Schema>) : {};
}

export function requiredOf(schema: Schema | undefined): string[] {
  return schema && Array.isArray(schema.required) ? schema.required.filter(item => typeof item === 'string') : [];
}

export interface Alternative {
  /** The key(s) only this alternative requires. */
  keys: string[];
  label: string;
  required: string[];
  properties: Record<string, Schema>;
}

export interface ObjectShape {
  /** Every property the schema describes (alternatives merged), in schema order. */
  properties: Record<string, Schema>;
  /** Required in every case. */
  required: string[];
  alternatives: Alternative[];
}

/** The properties of an object schema, with the alternatives of a top `oneOf`/`anyOf`. */
export function objectShape(schema: Schema | undefined, hints?: ObjectHints): ObjectShape {
  const properties: Record<string, Schema> = { ...propertiesOf(schema) };
  const required = requiredOf(schema);
  const list = schema
    ? Array.isArray(schema.oneOf)
      ? schema.oneOf
      : Array.isArray(schema.anyOf)
        ? schema.anyOf
        : []
    : [];
  const branches = list.filter(isObject) as Schema[];
  const alternatives: Alternative[] = [];
  if (branches.length > 1 && branches.every(branch => requiredOf(branch).length > 0)) {
    const sets = branches.map(branch => requiredOf(branch));
    const common = sets.reduce((acc, set) => acc.filter(key => set.includes(key)));
    branches.forEach((branch, index) => {
      for (const [key, value] of Object.entries(propertiesOf(branch)))
        if (!(key in properties)) properties[key] = value;
      const keys = sets[index].filter(key => !common.includes(key));
      const label = hints?.alternatives?.find(item => keys.includes(item.key))?.label ?? keys.join(' + ');
      alternatives.push({ keys, label, required: sets[index], properties: propertiesOf(branch) });
    });
    for (const key of common) if (!required.includes(key)) required.push(key);
  }
  return { properties, required, alternatives };
}

/** The alternative a value is written in (by its keys), or the first. */
export function activeAlternative(shape: ObjectShape, value: Record<string, unknown>): number {
  const found = shape.alternatives.findIndex(alt => alt.keys.every(key => value[key] !== undefined));
  return found === -1 ? 0 : found;
}

/** Whether a value is a list or object of plain texts only (a table can edit it). */
export function isTextRecord(value: unknown): value is Record<string, string> {
  return isObject(value) && Object.values(value).every(item => typeof item === 'string');
}

/** The widget of a field: the hint, else the schema, and always one that can show the value as written. */
export function widgetFor(schema: Schema | undefined, hint: FieldHint | undefined, value: unknown): Widget {
  const wanted = hint?.widget ?? inferWidget(schema, value);
  return fits(wanted, value) ? wanted : fallbackWidget(value);
}

function inferWidget(schema: Schema | undefined, value: unknown): Widget {
  if (enumOf(schema)) return 'enum';
  const types = typesOf(schema);
  if (types.length === 0) return fallbackWidget(value);
  const has = (type: string) => types.includes(type);
  if (types.length === 1) {
    switch (types[0]) {
      case 'boolean':
        return 'boolean';
      case 'number':
      case 'integer':
        return 'number';
      case 'string':
        return 'text';
      case 'object':
        return Object.keys(propertiesOf(schema)).length > 0 ? 'object' : 'kv';
      case 'array': {
        const items = isObject(schema?.items) ? (schema.items as Schema) : undefined;
        const itemTypes = typesOf(items);
        return itemTypes.length === 0 || itemTypes.every(type => ['string', 'number'].includes(type)) ? 'list' : 'json';
      }
      default:
        return 'json';
    }
  }
  if ((has('number') || has('integer')) && has('string') && types.length === 2) return 'number';
  if (has('boolean') && has('string') && types.length === 2) return 'boolean';
  if (has('string') && typeof value === 'string') return 'text';
  if (has('array') && types.length === 2 && has('string')) return 'list';
  return fallbackWidget(value);
}

function fallbackWidget(value: unknown): Widget {
  if (typeof value === 'string' || value === undefined) return 'text';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'json';
}

/** Whether a widget can show the value as it is written (else the value would be hidden or changed). */
function fits(widget: Widget, value: unknown): boolean {
  if (value === undefined) return true;
  const isText = typeof value === 'string';
  switch (widget) {
    case 'text':
    case 'multiline':
    case 'shell':
    case 'sql':
    case 'secret':
      return isText;
    case 'number':
      return typeof value === 'number' || isText;
    case 'boolean':
      return typeof value === 'boolean' || (isText && value.includes('@'));
    case 'enum':
      return isText || typeof value === 'number' || typeof value === 'boolean';
    case 'env':
    case 'kv':
      return isObject(value) && Object.values(value).every(item => item === null || typeof item !== 'object');
    case 'values':
    case 'args':
    case 'list':
      return Array.isArray(value);
    case 'kv-or-json':
    case 'json':
      return true;
    case 'object':
      return isObject(value);
  }
}

/** Secrets by the name of their key. */
export const SECRET_KEY = /pass(word|phrase)?$|passphrase|token|api_?key|secret|private_?key/i;

/** `exec.command` → `Command`; `csvFileExport` → `Csv file export`. */
export function humanize(key: string): string {
  const words = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The value written in alternative `to` instead of `from`: the keys of `from` are taken out (and kept in
 * `stash`), the keys of `to` come back with what they had the last time it was shown, or empty.
 */
export function switchAlternative(
  alternatives: { keys: string[] }[],
  from: number,
  to: number,
  value: Record<string, unknown>,
  stash: Map<string, Record<string, unknown>>,
  keyOf: (alternative: number) => string
): Record<string, unknown> {
  const drop = new Set(alternatives[from].keys);
  const kept: Record<string, unknown> = {};
  for (const key of drop) if (value[key] !== undefined) kept[key] = value[key];
  stash.set(keyOf(from), kept);
  const back = stash.get(keyOf(to)) ?? {};
  // The keys of `to` go where the keys of `from` were, so the file keeps its order.
  const incoming = alternatives[to].keys.filter(key => value[key] === undefined || drop.has(key));
  const next: Record<string, unknown> = {};
  let placed = false;
  for (const [key, item] of Object.entries(value)) {
    if (!drop.has(key)) {
      next[key] = item;
      continue;
    }
    if (placed) continue;
    placed = true;
    for (const add of incoming) next[add] = back[add] ?? '';
  }
  for (const add of incoming) if (!(add in next)) next[add] = back[add] ?? '';
  return next;
}
