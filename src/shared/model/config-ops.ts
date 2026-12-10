/**
 * Operations on the config: module declarations (executors, notifiers, triggers), any other field, and the
 * global values. Edits of the config file alone return an `OperationResult` (apply its edits to the config's
 * text); a rename that also changes chains and tests returns a `ProjectOperationResult`.
 *
 * Every function takes the config as a `ConfigDocument` (`configDocument(project)` gives it): its file, its text
 * and the path of the config object in it ([] or ['config'] for a `{ "config": { … } }` file). Paths given to
 * `setConfigField` are relative to the config object.
 */
import {
  applyEdits,
  deepEqual,
  diffEdits,
  existingPrefix,
  hasPath,
  isObject,
  lineColumn,
  nodeAt,
  parseDocument,
  pathToString,
  valueAt,
  type JsonEdit,
  type JsonPath
} from '../jsonedit.ts';
import { indexChain } from './chain.ts';
import type { ProjectOperationResult } from './changes.ts';
import { refuse, STABLE, type Done, type OperationResult, type Refusal } from './kit.ts';
import {
  addEdits,
  changeSet,
  finishProject,
  previewAt,
  refuseProject,
  stringChangeEdits,
  textMentions,
  type StringChange
} from './project-kit.ts';
import type { ProjectModel } from './project.ts';
import type { ProcessReference } from './refs.ts';

export type ConfigKind = 'executor' | 'notifier' | 'trigger';

const SECTION: Record<ConfigKind, 'executors' | 'notifiers' | 'triggers'> = {
  executor: 'executors',
  notifier: 'notifiers',
  trigger: 'triggers'
};

/** Canonical order of the top level of a config (a new key goes in its place; existing keys never move). */
export const CONFIG_KEY_ORDER: readonly string[] = [
  'general',
  'triggers',
  'executors',
  'notifiers',
  'global_values',
  'defaults'
];

/** Canonical order of `general`. */
export const GENERAL_KEY_ORDER: readonly string[] = [
  'planFilePath',
  'plan',
  'modulesPath',
  'executorsPath',
  'notifiersPath',
  'triggersPath',
  'queues',
  'scheduler',
  'files',
  'executorIsolation',
  'pluginIsolation',
  'pluginQuarantineWebhook',
  'supervisor',
  'shutdown_timeout',
  'calendars',
  'calendarsFolder',
  'servers',
  'api',
  'interpreter_max_size',
  'runnerty.io'
];

/** Canonical order of a module declaration: `id`, `type`, then its params. */
export const DECLARATION_KEY_ORDER: readonly string[] = ['id', 'type'];

/** The config as an operation takes it. */
export interface ConfigDocument {
  fileId: string;
  text: string;
  /** Path of the config object in its file: [] or ['config']. */
  path: JsonPath;
}

/** The config document of a project (undefined when it has none). */
export function configDocument(project: ProjectModel): ConfigDocument | undefined {
  const fileId = project.config.fileId;
  const document = fileId ? project.documents.get(fileId) : undefined;
  return document ? { fileId: document.id, text: document.text, path: project.config.path } : undefined;
}

/** Something of the project that names a declaration of the config. */
export interface ConfigUsage {
  kind: ConfigKind;
  id: string;
  fileId: string;
  /** Path of the id (a value) in its file. */
  path: JsonPath;
  line: number;
  column: number;
  /** Where, in words: `exec.id`, `notifications.on_end[0]`, `triggers[0]`, `defaults.process.notifications.on_fail[0]`, `expect.notifications[1].notifier`. */
  what: string;
  chain?: string;
  /** Key of the process (as in the graph), when it is in one. */
  process?: string;
}

// ───────────────────────────── Loading ─────────────────────────────

interface LoadedConfig {
  doc: ConfigDocument;
  config: Record<string, unknown>;
  at: (path: JsonPath) => JsonPath;
}

function loadConfig(doc: ConfigDocument): LoadedConfig | Refusal {
  const parsed = parseDocument(doc.text);
  if (!parsed.ok)
    return refuse('invalid-document', 'The config is not valid JSON (or has duplicate keys): edit it as text first.');
  const config = valueAt(parsed.value, doc.path);
  if (!isObject(config)) return refuse('invalid-document', 'There is no config object at that place of the file.');
  return { doc, config, at: path => [...doc.path, ...path] };
}

const isRefusal = (value: unknown): value is Refusal => isObject(value) && value.ok === false;

/** The canonical order of the object at a path relative to the config. */
function configOrderAt(path: JsonPath): readonly string[] | undefined {
  if (path.length === 0) return CONFIG_KEY_ORDER;
  if (path.length === 1 && path[0] === 'general') return GENERAL_KEY_ORDER;
  if (
    path.length === 2 &&
    ['executors', 'notifiers', 'triggers'].includes(String(path[0])) &&
    typeof path[1] === 'number'
  )
    return DECLARATION_KEY_ORDER;
  return undefined;
}

/** Edits that set (or remove, with undefined) a value at a path relative to the config. */
function configSetEdits(loaded: LoadedConfig, path: JsonPath, value: unknown): JsonEdit[] {
  const base = loaded.doc.path;
  const orderOf = (full: JsonPath): readonly string[] | undefined =>
    full.length >= base.length && base.every((segment, index) => full[index] === segment)
      ? configOrderAt(full.slice(base.length))
      : undefined;
  const full = loaded.at(path);
  if (value === undefined) return hasPath(loaded.config, path) ? [{ op: 'remove', path: full }] : [];
  if (hasPath(loaded.config, path)) return diffEdits(full, valueAt(loaded.config, path), value, orderOf);
  const tree = parseDocument(loaded.doc.text).tree;
  const existing = existingPrefix(tree, full.slice(0, -1));
  const missing = full.slice(existing.length);
  let wrapped = value;
  for (let position = missing.length - 1; position >= 1; position--) {
    const segment = missing[position];
    wrapped = typeof segment === 'string' ? { [segment]: wrapped } : [wrapped];
  }
  const order = orderOf(existing);
  return [{ op: 'set', path: [...existing, missing[0]], value: wrapped, ...(order ? { order } : {}) }];
}

function finishConfig(
  loaded: LoadedConfig,
  edits: JsonEdit[],
  summary: string,
  extra: { remaining?: ProcessReference[]; key?: string } = {}
): OperationResult {
  if (edits.length > 0) {
    try {
      if (!parseDocument(applyEdits(loaded.doc.text, edits, STABLE)).ok)
        throw new Error('the result is not valid JSON');
    } catch (error) {
      return refuse('invalid-value', `The edit does not fit the config: ${(error as Error).message}`);
    }
  }
  const result: Done = { ok: true, edits, summary, ...extra };
  return result;
}

/** Ids cannot have spaces, quotes or `@` (they are written as they are in the plan). */
const CONFIG_ID = /^[^\s"'\\@()]+$/;

function declarations(loaded: LoadedConfig, kind: ConfigKind): { id: unknown; index: number }[] {
  const list = loaded.config[SECTION[kind]];
  return (Array.isArray(list) ? list : []).map((item, index) => ({ id: isObject(item) ? item.id : undefined, index }));
}

/** `{ id, type, ...params }` with `id` and `type` first. */
function canonical(declaration: Record<string, unknown>): Record<string, unknown> {
  const { id, type, ...rest } = declaration;
  return { ...(id !== undefined ? { id } : {}), ...(type !== undefined ? { type } : {}), ...rest };
}

// ───────────────────────────── Declarations ─────────────────────────────

/**
 * Adds a declaration `{ id, type, ...params }` at the end of its section (`executors`, `notifiers`, `triggers`;
 * created in its canonical place when missing). Refuses `invalid-id`, `duplicate-id`, `invalid-value` (no type).
 */
export function addConfigDeclaration(
  doc: ConfigDocument,
  kind: ConfigKind,
  declaration: Record<string, unknown>
): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  if (!isObject(declaration)) return refuse('invalid-value', 'A declaration must be an object.');
  const { id, type } = declaration;
  if (typeof id !== 'string' || !CONFIG_ID.test(id))
    return refuse('invalid-id', `An ${kind} needs an "id" without spaces, quotes, "(", ")" or "@".`);
  if (declarations(loaded, kind).some(item => item.id === id))
    return refuse('duplicate-id', `The config already declares the ${kind} "${id}".`);
  if (typeof type !== 'string' || type === '')
    return refuse('invalid-value', `An ${kind} needs its "type" (the module: @runnerty-${kind}-<name>).`);
  const list = loaded.config[SECTION[kind]];
  if (list !== undefined && !Array.isArray(list))
    return refuse('invalid-value', `"${SECTION[kind]}" of the config is not a list.`);
  const value = canonical(declaration);
  const edits: JsonEdit[] = Array.isArray(list)
    ? [{ op: 'insert', path: loaded.at([SECTION[kind]]), index: list.length, value }]
    : configSetEdits(loaded, [SECTION[kind]], [value]);
  return finishConfig(loaded, edits, `Declared the ${kind} ${id} (${type}).`, { key: id });
}

/**
 * Replaces the params of a declaration (what is not given is removed; unchanged parts are not touched). The id is
 * changed with `renameConfigId`: a different `id` is refused (`protected-field`).
 */
export function updateConfigDeclaration(
  doc: ConfigDocument,
  kind: ConfigKind,
  id: string,
  declaration: Record<string, unknown>
): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  const found = declarations(loaded, kind).find(item => item.id === id);
  if (!found) return refuse('not-found', `The config does not declare the ${kind} "${id}".`);
  if (!isObject(declaration)) return refuse('invalid-value', 'A declaration must be an object.');
  if (declaration.id !== undefined && declaration.id !== id)
    return refuse('protected-field', `The id of ${id} is changed with Rename: it updates every chain that uses it.`);
  if (typeof declaration.type !== 'string' || declaration.type === '')
    return refuse('invalid-value', `An ${kind} needs its "type".`);
  const edits = configSetEdits(loaded, [SECTION[kind], found.index], canonical({ ...declaration, id }));
  return finishConfig(loaded, edits, `Changed the ${kind} ${id}.`, { key: id });
}

/**
 * Removes a declaration. Refused with `in-use` (and `uses`: every place, with file and line) while a chain, the
 * defaults or a test uses its id.
 */
export function removeConfigDeclaration(project: ProjectModel, kind: ConfigKind, id: string): OperationResult {
  const doc = configDocument(project);
  if (!doc) return refuse('not-found', 'The project has no config file.');
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  const found = declarations(loaded, kind).find(item => item.id === id);
  if (!found) return refuse('not-found', `The config does not declare the ${kind} "${id}".`);
  const uses = configReferences(project, kind, id);
  if (uses.length > 0) {
    const list = uses
      .slice(0, 5)
      .map(use => `${use.chain ? `${use.chain}${use.process ? ` › ${use.process}` : ''}` : use.fileId} (${use.what})`)
      .join(', ');
    return refuse(
      'in-use',
      `${id} is used in ${uses.length} place${uses.length > 1 ? 's' : ''}: ${list}${uses.length > 5 ? '…' : ''}. Change them first.`,
      { uses }
    );
  }
  return finishConfig(
    loaded,
    [{ op: 'removeItem', path: loaded.at([SECTION[kind]]), index: found.index }],
    `Removed the ${kind} ${id}.`
  );
}

/** Every place of the project that names a declaration of the config, with file and line. */
export function configReferences(project: ProjectModel, kind: ConfigKind, id: string): ConfigUsage[] {
  const found: ConfigUsage[] = [];
  const push = (
    fileId: string,
    path: JsonPath,
    what: string,
    extra: { chain?: string; process?: string } = {}
  ): void => {
    const document = project.documents.get(fileId);
    const node = nodeAt(document?.parsed.tree, path);
    const element = node?.parent?.type === 'property' ? node.parent : node;
    const { line, column } = element && document ? lineColumn(document.text, element.offset) : { line: 0, column: 0 };
    found.push({ kind, id, fileId, path, line, column, what, ...extra });
  };
  // Notifications: { on_end: [{ id }] }
  const notifications = (value: unknown, path: JsonPath, prefix: string, fileId: string, extra = {}): void => {
    if (!isObject(value)) return;
    for (const [event, list] of Object.entries(value)) {
      (Array.isArray(list) ? list : []).forEach((item, position) => {
        if (isObject(item) && item.id === id)
          push(fileId, [...path, event, position, 'id'], `${prefix}${event}[${position}]`, extra);
      });
    }
  };
  for (const chain of project.chains) {
    if (!chain.value) continue;
    const at = (path: JsonPath): JsonPath => [...chain.path, ...path];
    const where = chain.id ? { chain: chain.id } : {};
    if (kind === 'trigger') {
      (Array.isArray(chain.value.triggers) ? chain.value.triggers : []).forEach((trigger, position) => {
        if (isObject(trigger) && trigger.id === id)
          push(chain.fileId, at(['triggers', position, 'id']), `triggers[${position}]`, where);
      });
      continue;
    }
    const index = indexChain(chain.value);
    if (kind === 'notifier') {
      notifications(chain.value.notifications, at(['notifications']), 'notifications.', chain.fileId, where);
      const defaults = chain.value.defaults_processes;
      if (isObject(defaults))
        notifications(
          defaults.notifications,
          at(['defaults_processes', 'notifications']),
          'defaults_processes.notifications.',
          chain.fileId,
          where
        );
    }
    for (const entry of index.byKey.values()) {
      const extra = { ...where, process: entry.key };
      if (kind === 'executor') {
        const exec = entry.value.exec;
        if (isObject(exec) && exec.id === id) push(chain.fileId, at([...entry.path, 'exec', 'id']), 'exec.id', extra);
      } else {
        notifications(
          entry.value.notifications,
          at([...entry.path, 'notifications']),
          'notifications.',
          chain.fileId,
          extra
        );
      }
    }
  }
  if (kind === 'notifier') {
    const doc = configDocument(project);
    const config = doc ? valueAt(project.documents.get(doc.fileId)?.parsed.value, doc.path) : undefined;
    if (doc && isObject(config) && isObject(config.defaults)) {
      for (const level of ['chain', 'process']) {
        const defaults = config.defaults[level];
        if (isObject(defaults))
          notifications(
            defaults.notifications,
            [...doc.path, 'defaults', level, 'notifications'],
            `defaults.${level}.notifications.`,
            doc.fileId
          );
      }
    }
    for (const test of project.tests) {
      const root = project.documents.get(test.fileId)?.parsed.value;
      if (!isObject(root)) continue;
      const cases: [unknown, JsonPath][] = [[root, []]];
      (Array.isArray(root.tests) ? root.tests : []).forEach((item, position) =>
        cases.push([item, ['tests', position]])
      );
      for (const [item, path] of cases) {
        const expect = isObject(item) && isObject(item.expect) ? item.expect : undefined;
        (Array.isArray(expect?.notifications) ? expect.notifications : []).forEach((notification, position) => {
          if (isObject(notification) && notification.notifier === id)
            push(
              test.fileId,
              [...path, 'expect', 'notifications', position, 'notifier'],
              `expect.notifications[${position}].notifier`
            );
        });
      }
    }
  }
  return found;
}

/**
 * Renames the id of a declaration and every use of it: `exec.id` of processes and rows (executors);
 * `notifications.*[].id` of chains, processes, `defaults_processes` and the config's `defaults`, and the
 * `notifier` of `expect.notifications` in tests (notifiers); `triggers[].id` of chains (triggers).
 *
 * Refuses `not-found`, `invalid-id`, `duplicate-id`, `invalid-document`, `read-only`.
 */
export function renameConfigId(
  project: ProjectModel,
  kind: ConfigKind,
  oldId: string,
  newId: string
): ProjectOperationResult {
  const doc = configDocument(project);
  if (!doc) return refuseProject('not-found', 'The project has no config file.');
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return refuseProject('invalid-document', loaded.message);
  const found = declarations(loaded, kind).filter(item => item.id === oldId);
  if (found.length === 0) return refuseProject('not-found', `The config does not declare the ${kind} "${oldId}".`);
  if (newId === oldId) return { ok: true, summary: 'Nothing to rename.', changes: [], preview: [], key: oldId };
  if (!CONFIG_ID.test(newId))
    return refuseProject('invalid-id', `"${newId}" cannot be an id: no spaces, quotes, "(", ")" or "@".`);
  if (declarations(loaded, kind).some(item => item.id === newId))
    return refuseProject('duplicate-id', `The config already declares the ${kind} "${newId}".`);

  const set = changeSet(project);
  const strings = new Map<string, StringChange[]>();
  const changed = new Set<string>();
  const change = (fileId: string, path: JsonPath, what: string): void => {
    strings.set(fileId, [...(strings.get(fileId) ?? []), { path, inKey: false, value: newId }]);
    addEdits(set, fileId, [], [previewAt(project, fileId, path, what, oldId, newId)]);
    changed.add(JSON.stringify([fileId, path]));
  };
  for (const item of found)
    change(doc.fileId, loaded.at([SECTION[kind], item.index, 'id']), `${SECTION[kind]}[${item.index}].id`);
  const uses = configReferences(project, kind, oldId);
  for (const use of uses)
    change(
      use.fileId,
      use.path,
      use.chain ? `${use.chain}${use.process ? ` › ${use.process}` : ''}: ${use.what}` : use.what
    );
  for (const [fileId, list] of strings)
    addEdits(set, fileId, stringChangeEdits(project.documents.get(fileId)!.text, list));
  const files = [...project.documents.values()]
    .filter(document => document.kind !== 'plan')
    .map(document => document.id);
  const remaining = textMentions(project, oldId, files, (fileId, path) => changed.has(JSON.stringify([fileId, path])));
  return finishProject(
    set,
    `Renamed the ${kind} ${oldId} to ${newId}${uses.length ? ` and its ${uses.length} use${uses.length > 1 ? 's' : ''}` : ''}.`,
    { remaining, key: newId }
  );
}

// ───────────────────────────── Any field ─────────────────────────────

/**
 * Sets (or removes, with `undefined`) any value of the config by its path relative to the config object:
 * `['general', 'queues', 'concurrency', 'erp']`, `['general', 'scheduler']`, `['defaults', 'process', 'retries']`…
 * New keys go in their canonical place (top level: general, triggers, executors, notifiers, global_values,
 * defaults; `general` by GENERAL_KEY_ORDER; declarations id, type first). The ids of declarations are changed
 * with `renameConfigId` and declarations removed with `removeConfigDeclaration` (`protected-field`).
 */
export function setConfigField(doc: ConfigDocument, path: JsonPath, value: unknown): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  for (const kind of ['executor', 'notifier', 'trigger'] as ConfigKind[]) {
    const section = SECTION[kind];
    if (path.length > 0 && path[0] !== section) continue;
    // (the declarations that exist keep their ids, in their order)
    const before = declarations(loaded, kind).map(item => item.id);
    const updated = path.length === 0 ? value : setIn(loaded.config, path, value);
    const list = isObject(updated) ? updated[section] : undefined;
    const after = (Array.isArray(list) ? list : []).map(item => (isObject(item) ? item.id : undefined));
    if (!deepEqual(before, after.slice(0, before.length)) || after.length < before.length) {
      return refuse(
        'protected-field',
        `The declarations of "${section}" are renamed with Rename and removed with Remove: they update or check what uses them.`
      );
    }
  }
  const edits =
    path.length === 0
      ? diffEdits(doc.path, loaded.config, value, full => configOrderAt(full.slice(doc.path.length)))
      : configSetEdits(loaded, path, value);
  return finishConfig(
    loaded,
    edits,
    value === undefined ? `Removed ${pathToString(path)}.` : `Changed ${pathToString(path) || 'the config'}.`
  );
}

/** A copy of a value with another value at a path (undefined removes it). */
function setIn(root: unknown, path: JsonPath, value: unknown): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (Array.isArray(root) && typeof head === 'number') {
    const copy = [...root];
    const inner = setIn(root[head], rest, value);
    if (inner === undefined && rest.length === 0) copy.splice(head, 1);
    else copy[head] = inner;
    return copy;
  }
  const object = isObject(root) ? { ...root } : {};
  const inner = setIn(object[head as string], rest, value);
  if (inner === undefined) delete object[head as string];
  else object[head as string] = inner;
  return object;
}

// ───────────────────────────── Global values ─────────────────────────────

/** A global value as a chain reads it: `@GV(<group>_<key>)`. */
export interface GlobalValueEntry {
  /** `group_key` (what `@GV` reads). */
  name: string;
  group: string;
  key: string;
  value: unknown;
  /** Path of the value in the config file. */
  path: JsonPath;
}

/** The groups of `global_values` (a list of objects of groups, or one object): each group with its path. */
function groupsOf(loaded: LoadedConfig): { group: string; path: JsonPath; value: unknown }[] {
  const raw = loaded.config.global_values;
  const items = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : [];
  const found: { group: string; path: JsonPath; value: unknown }[] = [];
  items.forEach((item, index) => {
    if (!isObject(item)) return;
    const base = Array.isArray(raw) ? ['global_values', index] : ['global_values'];
    for (const [group, value] of Object.entries(item)) found.push({ group, path: [...base, group], value });
  });
  return found;
}

/** The global values of the config, flat: `group_key` → value, with the path of each one in the file. */
export function globalValues(doc: ConfigDocument): GlobalValueEntry[] {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return [];
  return groupsOf(loaded).flatMap(({ group, path, value }) =>
    isObject(value)
      ? Object.entries(value).map(([key, inner]) => ({
          name: `${group}_${key}`,
          group,
          key,
          value: inner,
          path: loaded.at([...path, key])
        }))
      : [{ name: group, group, key: '', value, path: loaded.at(path) }]
  );
}

const GROUP_NAME = /^[A-Za-z0-9_-]+$/;

/** Where chains read a global value (`@GV(name)`, `@GVQ(name…)`…): for `remaining` after a rename or removal. */
function globalValueUses(project: ProjectModel | undefined, name: string): ProcessReference[] {
  if (!project) return [];
  const pattern = new RegExp(
    `@(?:GVQ|GVESCAPE|GVUNESCAPE|GV|GETVALUEQUOTED|GETVALUEESCAPE|GETVALUEUNESCAPE|GETVALUE)\\(\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,)]`,
    'i'
  );
  const files = [...project.documents.values()].filter(
    document => document.kind === 'chain' || document.kind === 'config' || document.kind === 'plan'
  );
  const found: ProcessReference[] = [];
  for (const document of files) {
    const walk = (value: unknown, path: JsonPath): void => {
      if (typeof value === 'string') {
        if (pattern.test(value)) {
          const node = nodeAt(document.parsed.tree, path);
          const element = node?.parent?.type === 'property' ? node.parent : node;
          found.push({
            kind: 'expression',
            fileId: document.id,
            path,
            inKey: false,
            ...(element ? lineColumn(document.text, element.offset) : { line: 0, column: 0 }),
            text: value
          });
        }
      } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...path, index]));
      else if (isObject(value))
        for (const [key, inner] of Object.entries(value)) {
          if (pattern.test(key)) {
            const node = nodeAt(document.parsed.tree, [...path, key]);
            const element = node?.parent ?? node;
            found.push({
              kind: 'expression',
              fileId: document.id,
              path: [...path, key],
              inKey: true,
              ...(element ? lineColumn(document.text, element.offset) : { line: 0, column: 0 }),
              text: key
            });
          }
          walk(inner, [...path, key]);
        }
    };
    walk(document.parsed.value, []);
  }
  return found;
}

/**
 * Sets a global value (adds it when new). A new group goes in the first item of `global_values` (the list is
 * created when the config has none).
 */
export function setGlobalValue(doc: ConfigDocument, group: string, key: string, value: unknown): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  if (!GROUP_NAME.test(group) || !GROUP_NAME.test(key))
    return refuse(
      'invalid-id',
      'A group and a value are named with letters, digits, "_" and "-" (read as @GV(group_key)).'
    );
  const found = groupsOf(loaded).find(item => item.group === group);
  if (found && !isObject(found.value))
    return refuse('invalid-value', `"${group}" is a value, not a group: it has no values inside.`);
  if (found)
    return finishConfig(loaded, configSetEdits(loaded, [...found.path, key], value), `Set @GV(${group}_${key}).`, {
      key: `${group}_${key}`
    });
  return addGroup(loaded, group, { [key]: value }, `Set @GV(${group}_${key}).`);
}

function addGroup(
  loaded: LoadedConfig,
  group: string,
  values: Record<string, unknown>,
  summary: string
): OperationResult {
  const raw = loaded.config.global_values;
  if (raw === undefined)
    return finishConfig(loaded, configSetEdits(loaded, ['global_values'], [{ [group]: values }]), summary);
  if (Array.isArray(raw)) {
    if (raw.length === 0 || !isObject(raw[0]))
      return finishConfig(
        loaded,
        [{ op: 'insert', path: loaded.at(['global_values']), index: 0, value: { [group]: values } }],
        summary
      );
    return finishConfig(loaded, configSetEdits(loaded, ['global_values', 0, group], values), summary);
  }
  if (isObject(raw)) return finishConfig(loaded, configSetEdits(loaded, ['global_values', group], values), summary);
  return refuse('invalid-value', '"global_values" of the config is neither a list nor an object.');
}

/** Adds an empty group of global values. */
export function addGlobalGroup(doc: ConfigDocument, group: string): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  if (!GROUP_NAME.test(group)) return refuse('invalid-id', 'A group is named with letters, digits, "_" and "-".');
  if (groupsOf(loaded).some(item => item.group === group))
    return refuse('duplicate-id', `There is already a group "${group}".`);
  return addGroup(loaded, group, {}, `Added the group ${group}.`);
}

/**
 * Renames a global value in place. With the project, the chains that read the old name are listed in
 * `remaining` (they are not rewritten: an expression may build the name).
 */
export function renameGlobalValue(
  doc: ConfigDocument,
  group: string,
  key: string,
  newKey: string,
  project?: ProjectModel
): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  const found = groupsOf(loaded).find(item => item.group === group);
  if (!found || !isObject(found.value) || !Object.hasOwn(found.value, key))
    return refuse('not-found', `There is no global value ${group}_${key}.`);
  if (!GROUP_NAME.test(newKey)) return refuse('invalid-id', 'A value is named with letters, digits, "_" and "-".');
  if (newKey !== key && Object.hasOwn(found.value, newKey))
    return refuse('duplicate-id', `The group ${group} already has "${newKey}".`);
  return finishConfig(
    loaded,
    newKey === key ? [] : [{ op: 'renameKey', path: loaded.at([...found.path, key]), key: newKey }],
    `Renamed @GV(${group}_${key}) to @GV(${group}_${newKey}).`,
    { remaining: globalValueUses(project, `${group}_${key}`), key: `${group}_${newKey}` }
  );
}

/** Removes a global value (with the project, what reads it is listed in `remaining`). */
export function removeGlobalValue(
  doc: ConfigDocument,
  group: string,
  key: string,
  project?: ProjectModel
): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  const found = groupsOf(loaded).find(item => item.group === group);
  if (!found || !isObject(found.value) || !Object.hasOwn(found.value, key))
    return refuse('not-found', `There is no global value ${group}_${key}.`);
  return finishConfig(
    loaded,
    [{ op: 'remove', path: loaded.at([...found.path, key]) }],
    `Removed @GV(${group}_${key}).`,
    {
      remaining: globalValueUses(project, `${group}_${key}`)
    }
  );
}

/** Renames a group (its values become `@GV(<newGroup>_<key>)`; with the project, readers are in `remaining`). */
export function renameGlobalGroup(
  doc: ConfigDocument,
  group: string,
  newGroup: string,
  project?: ProjectModel
): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  const groups = groupsOf(loaded);
  const found = groups.find(item => item.group === group);
  if (!found) return refuse('not-found', `There is no group "${group}".`);
  if (!GROUP_NAME.test(newGroup)) return refuse('invalid-id', 'A group is named with letters, digits, "_" and "-".');
  if (newGroup !== group && groups.some(item => item.group === newGroup))
    return refuse('duplicate-id', `There is already a group "${newGroup}".`);
  const names = isObject(found.value) ? Object.keys(found.value).map(key => `${group}_${key}`) : [group];
  return finishConfig(
    loaded,
    newGroup === group ? [] : [{ op: 'renameKey', path: loaded.at(found.path), key: newGroup }],
    `Renamed the group ${group} to ${newGroup}.`,
    { remaining: names.flatMap(name => globalValueUses(project, name)) }
  );
}

/** Removes a group and its values (with the project, readers are in `remaining`). */
export function removeGlobalGroup(doc: ConfigDocument, group: string, project?: ProjectModel): OperationResult {
  const loaded = loadConfig(doc);
  if (isRefusal(loaded)) return loaded;
  const found = groupsOf(loaded).find(item => item.group === group);
  if (!found) return refuse('not-found', `There is no group "${group}".`);
  const names = isObject(found.value) ? Object.keys(found.value).map(key => `${group}_${key}`) : [group];
  return finishConfig(loaded, [{ op: 'remove', path: loaded.at(found.path) }], `Removed the group ${group}.`, {
    remaining: names.flatMap(name => globalValueUses(project, name))
  });
}
