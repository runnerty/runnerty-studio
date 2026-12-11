/**
 * The model of the values form of the Run dialog: custom values as one field per name the chain reads (plus "other
 * values"), and input values as a table of elements. The JSON text stays the source of truth: the form reads it and
 * writes it back, so the Form and JSON views are always the same values.
 */
import type { ChainRead } from '../../../shared/api.ts';

export type Values = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Values =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The values of a JSON text of custom values: `{}` for an empty text, `null` when it is not a JSON object. */
export function valuesOfText(text: string): Values | null {
  if (!text.trim()) return {};
  try {
    const value: unknown = JSON.parse(text);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** The JSON text of custom values, as the JSON view shows it. */
export function textOfValues(values: Values): string {
  return Object.keys(values).length ? JSON.stringify(values, null, 2) : '{\n  \n}';
}

/** The values with one name set (`undefined` removes it), keeping the order of the others. */
export function withValue(values: Values, name: string, value: unknown): Values {
  const next: Values = {};
  let placed = false;
  for (const [key, current] of Object.entries(values)) {
    if (key === name) {
      placed = true;
      if (value !== undefined) next[key] = value;
    } else next[key] = current;
  }
  if (!placed && value !== undefined) next[name] = value;
  return next;
}

/** The values the form has no field for ("Other values"). */
export function otherValues(values: Values, reads: readonly ChainRead[]): Values {
  const names = new Set(reads.map(read => read.name));
  return Object.fromEntries(Object.entries(values).filter(([key]) => !names.has(key)));
}

/** The values with every "other value" replaced by `others` (the fields of the form are kept). */
export function withOtherValues(values: Values, reads: readonly ChainRead[], others: Values): Values {
  const names = new Set(reads.map(read => read.name));
  const kept = Object.fromEntries(Object.entries(values).filter(([key]) => names.has(key)));
  return { ...kept, ...Object.fromEntries(Object.entries(others).filter(([key]) => !names.has(key))) };
}

/** Whether a value has no content (a required one is then missing). */
export const isEmptyValue = (value: unknown): boolean => value === undefined || value === null || value === '';

/** The required reads without a value. */
export function missingRequired(values: Values, reads: readonly ChainRead[]): string[] {
  return reads.filter(read => read.required && isEmptyValue(values[read.name])).map(read => read.name);
}

// ───────────── input values ─────────────

/** The elements of a JSON text of input values: `[]` for an empty text, `null` when it is not a list of objects. */
export function elementsOfText(text: string): Values[] | null {
  if (!text.trim()) return [];
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every(isPlainObject) ? value : null;
  } catch {
    return null;
  }
}

/** The JSON text of input values: empty when there are no elements (none are given). */
export function textOfElements(elements: Values[]): string {
  return elements.length ? JSON.stringify(elements, null, 2) : '';
}

/** The columns of the table: the fields the chain reads from each element, then any other key the elements have. */
export function columnsOf(fields: readonly string[], elements: readonly Values[]): string[] {
  const columns = [...fields];
  for (const element of elements) for (const key of Object.keys(element)) if (!columns.includes(key)) columns.push(key);
  return columns;
}

export function withCell(elements: Values[], index: number, field: string, value: unknown): Values[] {
  return elements.map((element, at) => (at === index ? withValue(element, field, value) : element));
}

// ───────────── one value as text ─────────────

/**
 * How a value is edited in a field: a text as it is; anything else (a number, a list, an object…) as JSON, so it
 * keeps its type. A field of text that is emptied removes the value.
 */
export function editAs(value: unknown): 'text' | 'json' {
  return value === undefined || typeof value === 'string' ? 'text' : 'json';
}

/** The value of a JSON field: `{ ok: false }` when its text is not JSON; an empty text removes the value. */
export function parseJsonValue(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text.trim()) return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}
