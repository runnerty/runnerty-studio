import type { Diagnostic, JsonSchema } from '../../../shared/api.ts';

export type Schema = JsonSchema;

/** How a field is edited. Inferred from the schema when a hint does not say. */
export type Widget =
  /** One line of text (an expression field). */
  | 'text'
  /** Several lines of text (a message, a body). */
  | 'multiline'
  /** A shell command: multi-line, mono, `$VAR` highlighted. */
  | 'shell'
  /** A SQL query: multi-line, keywords and `?` highlighted. */
  | 'sql'
  | 'number'
  | 'boolean'
  | 'enum'
  /** Environment variables: name → expression, with the rule about data from outside the plan. */
  | 'env'
  /** Query parameters: an ordered list labelled ?1, ?2… against the `?` of the query. */
  | 'values'
  /** Arguments appended to a command, unquoted (with a warning). */
  | 'args'
  /** A list of texts. */
  | 'list'
  /** Name → value table. */
  | 'kv'
  /** A small JSON editor (free objects, unknown shapes). */
  | 'json'
  /** A table when the value is an object of texts, JSON otherwise (the `parameters` of a script). */
  | 'kv-or-json'
  /** A nested object, as a collapsible group. */
  | 'object'
  /** A password, token or key: shown as written, `@ENV(NAME)` proposed. */
  | 'secret';

export interface FieldHint {
  label?: string;
  /** One or two lines, from the module's README. */
  help?: string;
  widget?: Widget;
  /** `advanced` fields without a value are collapsed under "More options". */
  group?: 'advanced';
  placeholder?: string;
  /** Choices of a text with known values (`mode` of the console notifier). Free text stays possible with fx. */
  options?: { value: string; label?: string }[];
  /**
   * A note of the field. `info` (default) joins the help behind the ⓘ; `safety` is a rule about where data goes
   * (never hidden: a quiet line under the control); `warning` is a warning box under the control.
   */
  note?: string;
  noteTone?: 'info' | 'safety' | 'warning';
  rows?: number;
  /** Hints of a nested object. */
  fields?: Record<string, FieldHint>;
  order?: string[];
}

export interface ObjectHints {
  /** Fields first in this order; the rest after, in the order of the schema. */
  order?: string[];
  fields?: Record<string, FieldHint>;
  /** Labels of the alternatives of a top `oneOf` (by the key that tells them apart). */
  alternatives?: { key: string; label: string }[];
  alternativesLabel?: string;
}

export interface ModuleHints extends ObjectHints {
  /** `@runnerty-executor-shell`. */
  type: string;
  /** A short name for the module. */
  title: string;
}

/** A diagnostic of the element, with its path relative to the element (`exec.command`). */
export interface FieldDiagnostic {
  path: string;
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  suggestion?: string;
  /** The diagnostic of validate it comes from (its quick fixes); none for problems of the graph. */
  source?: Diagnostic;
}
