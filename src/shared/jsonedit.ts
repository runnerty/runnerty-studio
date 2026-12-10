/**
 * Text-preserving JSON editing.
 *
 * The Studio never rewrites a project file from a value: every change is a small edit on the text, so the
 * properties it does not know keep their place and their format, and an unchanged file stays byte for byte
 * the same. Files are plain JSON: comments and trailing commas are errors.
 *
 * Two ways of writing a new value, chosen per file (`FileDoc.prettierStable`):
 *  - Prettier-stable files (the server formats them with Prettier on save): the new value is written compact
 *    (`{"$fail":"A"}`), with the separators copied from its neighbours, and Prettier gives it its final form.
 *    Written expanded, Prettier would keep an object expanded (its first-key-newline rule) and a one-line
 *    object such as `[{ "id": "x", "message": "y" }]` would end up on several lines.
 *  - Other files: jsonc-parser `modify` with formatting options built from the file's indentation and eol.
 * Removals, moves and key renames are the same in both: they only cut or copy text that is already there.
 *
 * Edits are applied in order, each one to the text that the previous one left (paths refer to that text).
 */
import {
  createScanner,
  findNodeAtLocation,
  getNodeValue,
  modify,
  parseTree,
  printParseErrorCode,
  type FormattingOptions,
  type Node as JsonNode,
  type ParseError
} from 'jsonc-parser';

export type JsonPath = (string | number)[];
export type { JsonNode };

// ───────────────────────────── Parsing ─────────────────────────────

export interface JsonSyntaxError {
  message: string;
  offset: number;
  length: number;
  line: number;
  column: number;
}

export interface DuplicateKey {
  /** Path of the object that has the key twice. */
  path: JsonPath;
  key: string;
  line: number;
  column: number;
}

export interface ParsedDocument {
  /** True when the text is valid JSON without duplicate keys: the Studio can edit it. */
  ok: boolean;
  /** The value (the last of a duplicated key wins, as in JSON.parse). Undefined when nothing could be read. */
  value: unknown;
  /** The syntax tree of jsonc-parser (offsets into the text). Undefined for an empty text. */
  tree: JsonNode | undefined;
  errors: JsonSyntaxError[];
  duplicateKeys: DuplicateKey[];
  hasComments: boolean;
}

/** Reads a JSON text strictly: comments and trailing commas are errors, duplicate keys are reported. */
export function parseDocument(text: string): ParsedDocument {
  const rawErrors: ParseError[] = [];
  const tree = parseTree(text, rawErrors, {
    disallowComments: true,
    allowTrailingComma: false,
    allowEmptyContent: false
  });
  const errors = rawErrors.map(error => ({
    message: printParseErrorCode(error.error),
    offset: error.offset,
    length: error.length,
    ...lineColumn(text, error.offset)
  }));
  const duplicateKeys: DuplicateKey[] = [];
  if (tree) collectDuplicates(text, tree, [], duplicateKeys);
  const hasComments = scanForComments(text);
  let value: unknown = undefined;
  if (tree) {
    try {
      value = getNodeValue(tree);
    } catch {
      value = undefined;
    }
  }
  return {
    ok: errors.length === 0 && duplicateKeys.length === 0 && tree !== undefined,
    value,
    tree,
    errors,
    duplicateKeys,
    hasComments
  };
}

function collectDuplicates(text: string, node: JsonNode, path: JsonPath, found: DuplicateKey[]): void {
  if (node.type === 'object') {
    const seen = new Set<string>();
    for (const property of node.children ?? []) {
      const keyNode = property.children?.[0];
      if (!keyNode) continue;
      const key = String(keyNode.value);
      if (seen.has(key)) found.push({ path, key, ...lineColumn(text, keyNode.offset) });
      seen.add(key);
      const valueNode = property.children?.[1];
      if (valueNode) collectDuplicates(text, valueNode, [...path, key], found);
    }
  } else if (node.type === 'array') {
    (node.children ?? []).forEach((child, index) => collectDuplicates(text, child, [...path, index], found));
  }
}

function scanForComments(text: string): boolean {
  if (!text.includes('/')) return false;
  const scanner = createScanner(text, false);
  for (let token = scanner.scan(); token !== 17 /* EOF */; token = scanner.scan()) {
    if (token === 12 /* LineCommentTrivia */ || token === 13 /* BlockCommentTrivia */) return true;
  }
  return false;
}

// ───────────────────────────── Paths ─────────────────────────────

/** `['processes', 1, 'exec', 'command']` → `processes[1].exec.command` (the style of `runnerty validate`). */
export function pathToString(path: JsonPath): string {
  let out = '';
  for (const segment of path) {
    if (typeof segment === 'number') out += `[${segment}]`;
    else if (/^[A-Za-z_$][\w$-]*$/.test(segment)) out += out === '' ? segment : `.${segment}`;
    else out += `[${JSON.stringify(segment)}]`;
  }
  return out;
}

/** `triggers[0].schedule_interval` → `['triggers', 0, 'schedule_interval']`. Also reads `["a.b"]` segments. */
export function parsePathString(text: string): JsonPath {
  const path: JsonPath = [];
  const pattern = /([^.[\]]+)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g;
  for (const match of text.matchAll(pattern)) {
    if (match[1] !== undefined) path.push(match[1]);
    else if (match[2] !== undefined) path.push(Number(match[2]));
    else if (match[3] !== undefined) path.push(JSON.parse(match[3]) as string);
  }
  return path;
}

export function pathsEqual(a: JsonPath, b: JsonPath): boolean {
  return a.length === b.length && a.every((segment, index) => segment === b[index]);
}

/** Whether `path` is `prefix` or inside it. */
export function pathStartsWith(path: JsonPath, prefix: JsonPath): boolean {
  return prefix.length <= path.length && prefix.every((segment, index) => segment === path[index]);
}

/** The value at a path of a parsed value, or undefined. */
export function valueAt(value: unknown, path: JsonPath): unknown {
  let current: unknown = value;
  for (const segment of path) {
    if (Array.isArray(current) && typeof segment === 'number') current = current[segment];
    else if (isObject(current) && typeof segment === 'string' && Object.hasOwn(current, segment))
      current = current[segment];
    else return undefined;
  }
  return current;
}

/** Whether a path exists in a parsed value. */
export function hasPath(value: unknown, path: JsonPath): boolean {
  let current: unknown = value;
  for (const segment of path) {
    if (Array.isArray(current) && typeof segment === 'number' && segment >= 0 && segment < current.length) {
      current = current[segment];
    } else if (isObject(current) && typeof segment === 'string' && Object.hasOwn(current, segment)) {
      current = current[segment];
    } else return false;
  }
  return true;
}

/** The node of a path in a tree (for a property: its value node). */
export function nodeAt(tree: JsonNode | undefined, path: JsonPath): JsonNode | undefined {
  return tree ? findNodeAtLocation(tree, path) : undefined;
}

export interface TextLocation {
  /** Offset of the element: the key of a property, or the value of an array item / the root. */
  offset: number;
  /** Length of the element (key and value of a property). */
  length: number;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
}

/** 1-based line and column of an offset. */
export function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let index = text.indexOf('\n'); index !== -1 && index < offset; index = text.indexOf('\n', index + 1)) {
    line++;
    lineStart = index + 1;
  }
  return { line, column: offset - lineStart + 1 };
}

/**
 * Where a path is in a text: the property (from its key) when the last segment is a key, else the value.
 * Undefined when the path does not exist.
 */
export function locationOf(
  text: string,
  path: JsonPath,
  tree: JsonNode | undefined = parseDocument(text).tree
): TextLocation | undefined {
  const node = nodeAt(tree, path);
  if (!node) return undefined;
  const element = node.parent?.type === 'property' ? node.parent : node;
  return { offset: element.offset, length: element.length, ...lineColumn(text, element.offset) };
}

/** The deepest prefix of `path` that exists in the tree. */
export function existingPrefix(tree: JsonNode | undefined, path: JsonPath): JsonPath {
  for (let length = path.length; length > 0; length--) {
    if (nodeAt(tree, path.slice(0, length))) return path.slice(0, length);
  }
  return [];
}

// ───────────────────────────── Key order ─────────────────────────────

/** Canonical order of the keys of a chain: a new key goes before the first existing key that comes after it. */
export const CHAIN_KEY_ORDER: readonly string[] = [
  'id',
  'name',
  'namespace',
  'queue',
  'priority',
  'ignore_on_concurrence',
  'disable',
  'execId',
  'custom_values',
  'triggers',
  'depends_chains',
  'deadlines',
  'defaults_processes',
  'retries',
  'retry_delay',
  'notifications',
  'meta',
  'sequence',
  'processes'
];

/** Canonical order of the keys of a process. */
export const PROCESS_KEY_ORDER: readonly string[] = [
  'id',
  'name',
  'depends_process',
  'for_each',
  'when',
  'queue',
  'priority',
  'retries',
  'retry_delay',
  'notificate_only_last_fail',
  'timeout',
  'chain_action_on_fail',
  'ignore_in_final_chain_status',
  'fail_on_child_fail',
  'files',
  'exec',
  'expect',
  'outputs',
  'output_share',
  'output_iterable',
  'output_filter',
  'output_order',
  'output',
  'notifications'
];

/** Canonical order of the keys of a `for_each`. */
export const FOR_EACH_KEY_ORDER: readonly string[] = [
  'from',
  'item_key',
  'alias',
  'max_parallel',
  'on_error',
  'processes'
];

/**
 * Where a new key goes among the existing ones, given a canonical order: right after the last existing key
 * that the order puts before it; when there is none, before the first one it puts after it; at the end when
 * the key is not in the order. Existing keys are never moved.
 */
export function insertionIndex(existing: readonly string[], key: string, order: readonly string[] | undefined): number {
  if (!order) return existing.length;
  const rank = order.indexOf(key);
  if (rank === -1) return existing.length;
  let after = -1;
  existing.forEach((name, index) => {
    const other = order.indexOf(name);
    if (other !== -1 && other < rank) after = index;
  });
  if (after !== -1) return after + 1;
  const before = existing.findIndex(name => order.indexOf(name) > rank);
  return before === -1 ? existing.length : before;
}

// ───────────────────────────── Edits ─────────────────────────────

export type JsonEdit =
  /**
   * Sets the value at a path. A missing key is created (missing parents too); `order` is the canonical order
   * of the keys of the object that receives a new key (CHAIN_KEY_ORDER, PROCESS_KEY_ORDER...).
   * An array index equal to the length appends.
   */
  | { op: 'set'; path: JsonPath; value: unknown; order?: readonly string[] }
  /** Removes a property, or an array item when the last segment is a number. Missing → nothing. */
  | { op: 'remove'; path: JsonPath }
  /** Inserts an item in the array at `path`; `index` -1 or past the end appends. */
  | { op: 'insert'; path: JsonPath; index: number; value: unknown }
  /** Removes the item `index` of the array at `path`. */
  | { op: 'removeItem'; path: JsonPath; index: number }
  /** Moves an item of the array at `path`, keeping its text as it is. `to` is its index after the move. */
  | { op: 'move'; path: JsonPath; from: number; to: number }
  /** Renames the key of the property at `path` in place (its value and position stay). */
  | { op: 'renameKey'; path: JsonPath; key: string }
  /** Replaces the value at `path` by a JSON text, as written (used to change a string without re-escaping it). */
  | { op: 'setText'; path: JsonPath; text: string };

export interface EditOptions {
  /** The file is stable under Prettier (the server formats it on save). */
  prettierStable: boolean;
  eol: '\n' | '\r\n';
}

export class JsonEditError extends Error {
  readonly edit: JsonEdit;
  constructor(message: string, edit: JsonEdit) {
    super(message);
    this.name = 'JsonEditError';
    this.edit = edit;
  }
}

/** A change of the text: `length` characters at `offset` replaced by `content`. */
export interface TextChange {
  offset: number;
  length: number;
  content: string;
}

/**
 * Applies the edits in order and returns the new text. No edits → the same text.
 * Throws JsonEditError when an edit does not fit the text (a path through a scalar, an item that does not
 * exist, a text that is not JSON) or would leave invalid JSON.
 */
export function applyEdits(text: string, edits: readonly JsonEdit[], options: EditOptions): string {
  let current = text;
  for (const edit of edits) {
    for (const change of editToChanges(current, edit, options)) current = applyChange(current, change);
  }
  if (edits.length > 0) {
    const check = parseDocument(current);
    if (check.errors.length > 0) {
      throw new JsonEditError(`The edits leave invalid JSON: ${check.errors[0].message}`, edits[edits.length - 1]);
    }
  }
  return current;
}

/** The text changes of one edit on a text (offsets into that text, not overlapping, in increasing order). */
export function editToChanges(text: string, edit: JsonEdit, options: EditOptions): TextChange[] {
  const parsed = parseDocument(text);
  if (parsed.errors.length > 0 || !parsed.tree) {
    throw new JsonEditError('The text is not valid JSON: it cannot be edited.', edit);
  }
  const tree = parsed.tree;
  switch (edit.op) {
    case 'set':
      return setChanges(text, tree, edit, options);
    case 'remove': {
      const last = edit.path[edit.path.length - 1];
      if (edit.path.length === 0) throw new JsonEditError('The root cannot be removed.', edit);
      const parent = nodeAt(tree, edit.path.slice(0, -1));
      if (!parent) return [];
      if (parent.type === 'array' && typeof last === 'number') {
        if (last < 0 || last >= (parent.children?.length ?? 0)) return [];
        return [removeChildChange(text, parent, last)];
      }
      if (parent.type === 'object' && typeof last === 'string') {
        const index = propertyIndex(parent, last);
        if (index === -1) return [];
        return [removeChildChange(text, parent, index)];
      }
      return [];
    }
    case 'insert': {
      const array = nodeAt(tree, edit.path);
      if (!array || array.type !== 'array') throw new JsonEditError(`No array at ${pathToString(edit.path)}.`, edit);
      const length = array.children?.length ?? 0;
      const index = edit.index < 0 || edit.index > length ? length : edit.index;
      if (!options.prettierStable) {
        return modifyChanges(text, [...edit.path, index], edit.value, { isArrayInsertion: true }, options, edit);
      }
      return [insertChildChange(text, array, index, JSON.stringify(edit.value))];
    }
    case 'removeItem': {
      const array = nodeAt(tree, edit.path);
      if (!array || array.type !== 'array') throw new JsonEditError(`No array at ${pathToString(edit.path)}.`, edit);
      if (edit.index < 0 || edit.index >= (array.children?.length ?? 0)) {
        throw new JsonEditError(`No item ${edit.index} in ${pathToString(edit.path)}.`, edit);
      }
      return [removeChildChange(text, array, edit.index)];
    }
    case 'move': {
      const array = nodeAt(tree, edit.path);
      if (!array || array.type !== 'array') throw new JsonEditError(`No array at ${pathToString(edit.path)}.`, edit);
      const length = array.children?.length ?? 0;
      if (edit.from < 0 || edit.from >= length || edit.to < 0 || edit.to >= length) {
        throw new JsonEditError(`Cannot move item ${edit.from} to ${edit.to} in an array of ${length}.`, edit);
      }
      if (edit.from === edit.to) return [];
      // Cut the item, then put its text back at its new place (two steps, on the intermediate text):
      const item = array.children![edit.from];
      const raw = text.slice(item.offset, item.offset + item.length);
      const without = applyChange(text, removeChildChange(text, array, edit.from));
      const afterTree = parseDocument(without).tree;
      const arrayAfter = nodeAt(afterTree, edit.path)!;
      const inserted = applyChange(without, insertChildChange(without, arrayAfter, edit.to, raw));
      // Only the array changes: one change over its text.
      const delta = inserted.length - text.length;
      return [
        {
          offset: array.offset,
          length: array.length,
          content: inserted.slice(array.offset, array.offset + array.length + delta)
        }
      ];
    }
    case 'renameKey': {
      const valueNode = nodeAt(tree, edit.path);
      const property = valueNode?.parent;
      if (!valueNode || property?.type !== 'property' || !property.children?.[0]) {
        throw new JsonEditError(`No property at ${pathToString(edit.path)}.`, edit);
      }
      const object = property.parent!;
      const current = String(property.children[0].value);
      if (current === edit.key) return [];
      if (propertyIndex(object, edit.key) !== -1) {
        throw new JsonEditError(`The object already has a key ${JSON.stringify(edit.key)}.`, edit);
      }
      const keyNode = property.children[0];
      return [{ offset: keyNode.offset, length: keyNode.length, content: JSON.stringify(edit.key) }];
    }
    case 'setText': {
      const node = nodeAt(tree, edit.path);
      if (!node) throw new JsonEditError(`Nothing at ${pathToString(edit.path)}.`, edit);
      try {
        JSON.parse(edit.text);
      } catch {
        throw new JsonEditError('setText needs a JSON text.', edit);
      }
      return [{ offset: node.offset, length: node.length, content: edit.text }];
    }
  }
}

function setChanges(
  text: string,
  tree: JsonNode,
  edit: Extract<JsonEdit, { op: 'set' }>,
  options: EditOptions
): TextChange[] {
  if (edit.value === undefined) return editToChanges(text, { op: 'remove', path: edit.path }, options);
  const existing = nodeAt(tree, edit.path);
  if (existing) {
    if (!options.prettierStable) return modifyChanges(text, edit.path, edit.value, {}, options, edit);
    return [{ offset: existing.offset, length: existing.length, content: JSON.stringify(edit.value) }];
  }
  // Create it: find the deepest parent that exists and wrap the value in what is missing.
  const prefix = existingPrefix(tree, edit.path.slice(0, -1));
  const parent = prefix.length === 0 ? tree : nodeAt(tree, prefix)!;
  const missing = edit.path.slice(prefix.length);
  let value = edit.value;
  for (let index = missing.length - 1; index >= 1; index--) {
    const segment = missing[index];
    value = typeof segment === 'string' ? { [segment]: value } : [value];
  }
  const first = missing[0];
  if (parent.type === 'object' && typeof first === 'string') {
    const keys = (parent.children ?? []).map(property => String(property.children?.[0]?.value));
    const order = missing.length === 1 ? edit.order : undefined;
    const index = insertionIndex(keys, first, order);
    if (!options.prettierStable) {
      return modifyChanges(text, [...prefix, first], value, { getInsertionIndex: () => index }, options, edit);
    }
    return [insertChildChange(text, parent, index, `${JSON.stringify(first)}: ${JSON.stringify(value)}`)];
  }
  if (parent.type === 'array' && typeof first === 'number') {
    const length = parent.children?.length ?? 0;
    if (first !== length && first !== -1) {
      throw new JsonEditError(`Index ${first} is past the end of ${pathToString(prefix)} (${length} items).`, edit);
    }
    if (!options.prettierStable) {
      return modifyChanges(text, [...prefix, length], value, { isArrayInsertion: true }, options, edit);
    }
    return [insertChildChange(text, parent, length, JSON.stringify(value))];
  }
  throw new JsonEditError(
    `Cannot create ${pathToString(edit.path)}: ${pathToString(prefix) || 'the root'} is a ${parent.type}.`,
    edit
  );
}

function modifyChanges(
  text: string,
  path: JsonPath,
  value: unknown,
  extra: { isArrayInsertion?: boolean; getInsertionIndex?: (properties: string[]) => number },
  options: EditOptions,
  edit: JsonEdit
): TextChange[] {
  try {
    return modify(text, path, value, { formattingOptions: formattingOf(text, options.eol), ...extra });
  } catch (error) {
    throw new JsonEditError((error as Error).message, edit);
  }
}

/** Indentation of a text: the smallest indentation of its lines (tabs or spaces), 2 spaces when flat. */
export function detectIndentation(text: string): { insertSpaces: boolean; tabSize: number } {
  let smallest = Infinity;
  for (const match of text.matchAll(/\n([ \t]+)\S/g)) {
    const indent = match[1];
    if (indent.startsWith('\t')) return { insertSpaces: false, tabSize: 1 };
    smallest = Math.min(smallest, indent.length);
  }
  return { insertSpaces: true, tabSize: Number.isFinite(smallest) ? smallest : 2 };
}

/** Line ending of a text: CRLF when its first line break is one. */
export function detectEol(text: string): '\n' | '\r\n' {
  const index = text.indexOf('\n');
  return index > 0 && text[index - 1] === '\r' ? '\r\n' : '\n';
}

function formattingOf(text: string, eol: '\n' | '\r\n'): FormattingOptions {
  return { ...detectIndentation(text), eol, insertFinalNewline: false, keepLines: false };
}

function applyChange(text: string, change: TextChange): string {
  return text.slice(0, change.offset) + change.content + text.slice(change.offset + change.length);
}

function propertyIndex(object: JsonNode, key: string): number {
  // (the last one, as JSON.parse reads a duplicated key)
  const children = object.children ?? [];
  for (let index = children.length - 1; index >= 0; index--) {
    if (children[index].children?.[0]?.value === key) return index;
  }
  return -1;
}

/** Whitespace between the items of a container: copied from the text, so one-line stays one-line. */
function separatorOf(text: string, container: JsonNode): string {
  const children = container.children ?? [];
  if (children.length >= 2) {
    const between = text.slice(children[0].offset + children[0].length, children[1].offset);
    return between.slice(between.indexOf(',') + 1);
  }
  if (children.length === 1) return text.slice(container.offset + 1, children[0].offset);
  return '';
}

/** Inserts the text of a child (an array item, or `"key": value`) at an index of an object or array. */
function insertChildChange(text: string, container: JsonNode, index: number, content: string): TextChange {
  const children = container.children ?? [];
  if (children.length === 0) return { offset: container.offset + 1, length: container.length - 2, content };
  const separator = separatorOf(text, container);
  if (index === 0) return { offset: children[0].offset, length: 0, content: `${content},${separator}` };
  const previous = children[Math.min(index, children.length) - 1];
  return { offset: previous.offset + previous.length, length: 0, content: `,${separator}${content}` };
}

/** Removes a child of an object or array with its separator, leaving the others as they were. */
function removeChildChange(text: string, container: JsonNode, index: number): TextChange {
  const children = container.children ?? [];
  const child = children[index];
  if (children.length === 1) return { offset: container.offset + 1, length: container.length - 2, content: '' };
  if (index === 0) return { offset: child.offset, length: children[1].offset - child.offset, content: '' };
  const previous = children[index - 1];
  const start = previous.offset + previous.length;
  return { offset: start, length: child.offset + child.length - start, content: '' };
}

// ───────────────────────────── Value diff ─────────────────────────────

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((item, index) => deepEqual(item, b[index]));
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

/**
 * The smallest edits that turn `oldValue` (found at `path`) into `newValue`: unchanged parts are not touched,
 * a key added to an object goes in its canonical place (`orderOf(path)` gives the order of the object at a
 * path), an item added to or removed from an array is inserted/removed alone.
 */
export function diffEdits(
  path: JsonPath,
  oldValue: unknown,
  newValue: unknown,
  orderOf: (path: JsonPath) => readonly string[] | undefined = () => undefined
): JsonEdit[] {
  if (deepEqual(oldValue, newValue)) return [];
  if (newValue === undefined) return [{ op: 'remove', path }];
  if (isObject(oldValue) && isObject(newValue)) {
    const oldKeys = Object.keys(oldValue);
    const newKeys = Object.keys(newValue);
    const shared = newKeys.filter(key => Object.hasOwn(oldValue, key));
    if (shared.length === 0 && oldKeys.length > 0) return [{ op: 'set', path, value: newValue }];
    const edits: JsonEdit[] = [];
    // Keys replaced in place (`command` → `command_file` where `command` was): renamed, so they keep their place.
    const replaced = replacedKeys(oldKeys, newKeys, oldValue, newValue);
    for (const [from, to] of replaced) {
      edits.push({ op: 'renameKey', path: [...path, from], key: to });
      edits.push(...diffEdits([...path, to], oldValue[from], newValue[to], orderOf));
    }
    for (const key of oldKeys) {
      if (!Object.hasOwn(newValue, key) && !replaced.has(key)) edits.push({ op: 'remove', path: [...path, key] });
    }
    for (const key of shared) edits.push(...diffEdits([...path, key], oldValue[key], newValue[key], orderOf));
    const order = orderOf(path);
    const renamedTo = new Set(replaced.values());
    for (const key of newKeys) {
      if (!Object.hasOwn(oldValue, key) && !renamedTo.has(key))
        edits.push({ op: 'set', path: [...path, key], value: newValue[key], ...(order ? { order } : {}) });
    }
    return edits;
  }
  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    if (oldValue.length === newValue.length) {
      return oldValue.flatMap((item, index) => diffEdits([...path, index], item, newValue[index], orderOf));
    }
    if (newValue.length === oldValue.length + 1) {
      const index = oneDifference(oldValue, newValue);
      if (index !== -1) return [{ op: 'insert', path, index, value: newValue[index] }];
    }
    if (newValue.length === oldValue.length - 1) {
      const index = oneDifference(newValue, oldValue);
      if (index !== -1) return [{ op: 'removeItem', path, index }];
    }
  }
  return [{ op: 'set', path, value: newValue }];
}

/**
 * Keys of `newValue` that take the place of removed keys of `oldValue`: same number of keys, and the key list of
 * the new object is the old one with each removed key replaced, in order, by an added key. Old → new.
 */
function replacedKeys(
  oldKeys: string[],
  newKeys: string[],
  oldValue: Record<string, unknown>,
  newValue: Record<string, unknown>
): Map<string, string> {
  const pairs = new Map<string, string>();
  if (oldKeys.length !== newKeys.length) return pairs;
  for (let index = 0; index < oldKeys.length; index++) {
    const from = oldKeys[index];
    const to = newKeys[index];
    if (from === to) continue;
    if (Object.hasOwn(newValue, from) || Object.hasOwn(oldValue, to)) return new Map();
    pairs.set(from, to);
  }
  return pairs;
}

/** The index of the item of `longer` that, removed, leaves `shorter`; -1 when there is none. */
function oneDifference(shorter: unknown[], longer: unknown[]): number {
  let index = 0;
  while (index < shorter.length && deepEqual(shorter[index], longer[index])) index++;
  for (let rest = index; rest < shorter.length; rest++) if (!deepEqual(shorter[rest], longer[rest + 1])) return -1;
  return index;
}
