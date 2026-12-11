/**
 * Choosing a module for a place of a chain among everything the project could use, without React. The same three
 * groups for the executor of a process, the notifier of a notification and the trigger of a chain:
 *
 *   1. the declarations of that kind in config.json;
 *   2. modules of that kind installed in node_modules that config.json does not declare (choosing one declares it
 *      from the module's sample, secrets as `@ENV(...)`, and uses it);
 *   3. official modules of that kind with a version for the project's Runnerty that are not installed (choosing one
 *      installs it with `runnerty add`, after the user confirms, then declares and uses it).
 *
 * `planModuleUse` is the change of the project after 2 or 3: the declaration in config.json and the place switched
 * to it (or a new process or trigger added with it), as ONE multi-file operation (one undo entry, unsaved). For the
 * server trigger it also adds an HTTP server to `general.servers` when the config has none.
 */
import type { CatalogModule, ModuleCatalog, ModuleInfo } from '../../../shared/api.ts';
import {
  applyEdits,
  isObject,
  parseDocument,
  valueAt,
  type JsonEdit,
  type JsonPath
} from '../../../shared/jsonedit.ts';
import {
  addConfigDeclaration,
  configDocument,
  deriveChainGraph,
  findChain,
  indexChain,
  setConfigField,
  setField,
  type ChainDocument,
  type ConfigKind,
  type ModuleRef,
  type ProjectModel
} from '../../../shared/model/index.ts';
import type { ProjectOperationResult } from '../../../shared/model/changes.ts';
import { objectShape } from '../forms/schema.ts';
import { addProcessAt } from '../canvas/add-process.ts';
import { minimalExec } from '../canvas/executors.ts';
import type { AddAnchor } from '../canvas/state.ts';
import { DECLARATION_ID, envNamesIn, shortModuleName } from '../config/model.tsx';
import { getT } from '../../i18n/index.ts';

// ───────────── the three groups ─────────────

export interface ModuleChoices {
  /** Declared in config.json, in its order. */
  declared: ModuleRef[];
  /** Installed modules of the kind whose type config.json does not declare, by name. */
  installed: ModuleInfo[];
  /**
   * Official modules of the kind with a version for the project's Runnerty, not installed and not deprecated, by
   * title. Empty while the list is not loaded.
   */
  official: CatalogModule[];
}

export function moduleChoices(
  kind: ConfigKind,
  declared: readonly ModuleRef[],
  modules: readonly ModuleInfo[],
  catalog: ModuleCatalog | undefined
): ModuleChoices {
  const declaredTypes = new Set(declared.map(item => item.type).filter((type): type is string => Boolean(type)));
  const installed = modules
    .filter(module => module.kind === kind && !declaredTypes.has(module.type))
    .sort((a, b) => a.name.localeCompare(b.name));
  const names = new Set(modules.map(module => module.name));
  const official = (catalog?.modules ?? [])
    .filter(
      module =>
        module.kind === kind &&
        module.support !== undefined &&
        !module.deprecated &&
        !module.installed &&
        !names.has(module.name)
    )
    .sort((a, b) => a.title.localeCompare(b.title));
  return { declared: [...declared], installed, official };
}

// ───────────── declaring a module from its sample ─────────────

/** A free id for a new declaration of a module: the sample's, else `<name>_default`, else `<name>_2`… */
export function suggestId(module: ModuleInfo, taken: readonly string[]): string {
  const sampleId = module.sample?.[0]?.id;
  if (typeof sampleId === 'string' && DECLARATION_ID.test(sampleId) && !taken.includes(sampleId)) return sampleId;
  const base = shortModuleName(module.name).replace(/[^A-Za-z0-9]+/g, '_');
  if (!taken.includes(`${base}_default`)) return `${base}_default`;
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`;
}

/** The sample of a module without id and type: what a new declaration starts from. */
export function sampleParams(module: ModuleInfo | undefined): Record<string, unknown> {
  const sample = module?.sample?.[0];
  if (!sample) return {};
  const { id: _id, type: _type, ...rest } = sample;
  return rest;
}

/**
 * Another module in the same place (an `exec`, a notification, a trigger) keeps the params that its schema also has
 * (all of them when its schema is unknown).
 */
export function switchModule(
  params: Record<string, unknown>,
  id: string,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!schema) return { ...params, id };
  const shape = objectShape(schema);
  const next: Record<string, unknown> = { id };
  for (const [key, item] of Object.entries(params)) if (key !== 'id' && key in shape.properties) next[key] = item;
  return next;
}

// ───────────── triggers ─────────────

export const SCHEDULE_TRIGGER = '@runnerty-trigger-schedule';
export const SERVER_TRIGGER = '@runnerty-trigger-server';

/**
 * The HTTP server that a server trigger needs when the config has none: on this machine, with its port and its api
 * key read from .env.
 */
export function newServer(taken: readonly string[]): Record<string, unknown> & { id: string } {
  let id = 'hooks';
  for (let n = 2; taken.includes(id); n++) id = `hooks_${n}`;
  const env = id.toUpperCase();
  return { id, host: '127.0.0.1', port: `@ENV(${env}_PORT)`, endpoint: `/${id}`, apikey: `@ENV(${env}_APIKEY)` };
}

/** A new trigger of a chain for a declaration: what each kind needs to be valid. */
export function newTrigger(id: string, type: string | undefined, serverId: string): Record<string, unknown> {
  if (type === SCHEDULE_TRIGGER) return { id, schedule_interval: '0 6 * * *' };
  if (type === SERVER_TRIGGER) return { id, server: { id: serverId, path: '/', method: 'post' } };
  return { id };
}

// ───────────── the change of the project ─────────────

/** What uses the module once it is declared. */
export type ModuleTarget =
  /** The process `processId` of the chain switches its executor to it (its params kept where the schema has them). */
  | { kind: 'switch'; chainId: string; processId: string }
  /** A new process with it (an executor), where the add-process menu said. */
  | { kind: 'add'; chainId: string; anchor: AddAnchor }
  /** The notification at `path` (relative to the chain) switches its notifier to it. */
  | { kind: 'notification'; chainId: string; path: JsonPath }
  /** The trigger `index` of the chain switches to it; `null`: a new trigger with it. */
  | { kind: 'trigger'; chainId: string; index: number | null }
  /** Nothing: it is only installed (from the Modules page). */
  | { kind: 'none' };

/** The kind of module a target takes (null: any). */
export function targetKind(target: ModuleTarget): ConfigKind | null {
  if (target.kind === 'switch' || target.kind === 'add') return 'executor';
  if (target.kind === 'notification') return 'notifier';
  if (target.kind === 'trigger') return 'trigger';
  return null;
}

export type ModuleUsePlan =
  | {
      ok: true;
      result: Extract<ProjectOperationResult, { ok: true }>;
      /** The id it is declared as. */
      moduleId: string;
      /** `@ENV(...)` names of what was added to config.json (to fill in .env). */
      envNames: string[];
      /** The process switched or added (executor targets). */
      processId?: string;
      /** For `add`: the key of the new node. */
      key?: string;
      /** The id of the HTTP server added to `general.servers` (server trigger). */
      server?: string;
    }
  | { ok: false; message: string };

const SECTION = { executor: 'executors', notifier: 'notifiers', trigger: 'triggers' } as const;

/**
 * Declares an installed module (from its sample, with a free id) and makes the target use it: one multi-file
 * operation over the current texts of the project. Refused (with the model's message) when the config or the chain
 * cannot take it, or the place is not there any more.
 */
export function planModuleUse(
  project: ProjectModel,
  module: ModuleInfo,
  target: ModuleTarget,
  modules: readonly ModuleInfo[]
): ModuleUsePlan {
  const t = getT('modules');
  const kind = targetKind(target);
  if (!kind || target.kind === 'none') return { ok: false, message: t('useModule.noTarget') };
  const config = configDocument(project);
  if (!config) return { ok: false, message: t('useExecutor.noConfig') };
  const moduleId = suggestId(
    module,
    project.config[SECTION[kind]].map(item => item.id)
  );
  const declaration = { id: moduleId, type: module.type, ...sampleParams(module) };
  const declared = addConfigDeclaration(config, kind, declaration);
  if (!declared.ok) return { ok: false, message: declared.message };
  const configChanges: { fileId: string; edits: JsonEdit[] }[] = [{ fileId: config.fileId, edits: declared.edits }];
  const envNames = envNamesIn(declaration);

  // The server trigger listens on a server of `general.servers`: one is added when there is none.
  let serverId = project.config.servers[0]?.id ?? '';
  let server: string | undefined;
  if (kind === 'trigger' && module.type === SERVER_TRIGGER && project.config.servers.length === 0) {
    const existing = valueAt(parseDocument(config.text).value, [...config.path, 'general', 'servers']);
    if (existing === undefined || (Array.isArray(existing) && existing.length === 0)) {
      const entry = newServer([]);
      const text = applyEdits(config.text, declared.edits, { prettierStable: true, eol: '\n' });
      const added = setConfigField({ ...config, text }, ['general', 'servers'], [entry]);
      if (!added.ok) return { ok: false, message: added.message };
      configChanges.push({ fileId: config.fileId, edits: added.edits });
      envNames.push(...envNamesIn(entry));
      serverId = entry.id;
      server = entry.id;
    }
  }

  const chain = findChain(project, target.chainId);
  const document = chain ? project.documents.get(chain.fileId) : undefined;
  if (!chain || !chain.value || !document)
    return { ok: false, message: t('useExecutor.chainGone', { chain: target.chainId }) };
  const doc: ChainDocument = { fileId: chain.fileId, text: document.text, path: chain.path };

  let processId: string | undefined;
  let key: string | undefined;
  let chainResult;
  if (target.kind === 'switch') {
    const entry = [...indexChain(chain.value).byKey.values()].find(item => item.id === target.processId);
    if (!entry)
      return { ok: false, message: t('useExecutor.processGone', { process: target.processId, chain: target.chainId }) };
    const execPath: JsonPath = [...entry.path, 'exec'];
    const exec = valueAt(chain.value, execPath);
    chainResult = setField(doc, execPath, switchModule(isObject(exec) ? exec : {}, moduleId, module.schema.params));
    processId = target.processId;
  } else if (target.kind === 'add') {
    const graph = deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config });
    const exec = minimalExec(moduleId, module.type, [...modules]);
    const added = addProcessAt(doc, chain.value, graph, target.anchor, exec);
    chainResult = added.result;
    processId = added.id;
    key = added.result.ok ? added.result.key : undefined;
  } else if (target.kind === 'notification') {
    const current = valueAt(chain.value, target.path);
    if (!isObject(current)) return { ok: false, message: t('useModule.notificationGone', { chain: target.chainId }) };
    chainResult = setField(doc, target.path, switchModule(current, moduleId, module.schema.params));
  } else {
    const triggers = chain.value.triggers;
    if (triggers !== undefined && !Array.isArray(triggers))
      return { ok: false, message: t('useModule.triggersNotList', { chain: target.chainId }) };
    const list: unknown[] = triggers ?? [];
    if (target.index === null) {
      chainResult = setField(doc, ['triggers'], [...list, newTrigger(moduleId, module.type, serverId)]);
    } else {
      const current = list[target.index];
      if (!isObject(current)) return { ok: false, message: t('useModule.triggerGone', { chain: target.chainId }) };
      const kept = switchModule(current, moduleId, module.schema.params);
      chainResult = setField(doc, ['triggers', target.index], {
        ...newTrigger(moduleId, module.type, serverId),
        ...kept
      });
    }
  }
  if (!chainResult.ok) return { ok: false, message: chainResult.message };

  const where = processId ?? target.chainId;
  return {
    ok: true,
    moduleId,
    envNames,
    ...(processId ? { processId } : {}),
    ...(key ? { key } : {}),
    ...(server ? { server } : {}),
    result: {
      ok: true,
      summary: `Declared the ${kind} ${moduleId} (${module.type}) and used it in ${where}.`,
      // Paths, not offsets: the lists apply one after the other, also when the chain is inline in config.json.
      changes: [...configChanges, { fileId: chain.fileId, edits: chainResult.edits }],
      preview: [],
      chain: target.chainId,
      ...(key ? { key } : {})
    }
  };
}
