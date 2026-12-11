/**
 * Choosing the executor of a process among everything the project could use, without React:
 *
 *   1. the executors declared in config.json;
 *   2. executor modules installed in node_modules that config.json does not declare (choosing one declares it from
 *      the module's sample, secrets as `@ENV(...)`, and uses it);
 *   3. official executors of the list with a version for the project's Runnerty that are not installed (choosing
 *      one installs it with `runnerty add`, after the user confirms, then declares and uses it).
 *
 * `planExecutorUse` is the change of the project after 2 or 3: the declaration in config.json and the process
 * switched to it (or a new process added with it), as ONE multi-file operation (one undo entry, unsaved).
 */
import type { CatalogModule, ModuleCatalog, ModuleInfo } from '../../../shared/api.ts';
import { isObject, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import {
  addConfigDeclaration,
  configDocument,
  deriveChainGraph,
  findChain,
  indexChain,
  setField,
  type ChainDocument,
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

export interface ExecutorChoices {
  /** Declared in config.json, in its order. */
  declared: ModuleRef[];
  /** Installed executor modules whose type config.json does not declare, by name. */
  installed: ModuleInfo[];
  /**
   * Official executors with a version for the project's Runnerty, not installed and not deprecated, by title.
   * Empty while the list is not loaded.
   */
  official: CatalogModule[];
}

export function executorChoices(
  declared: readonly ModuleRef[],
  modules: readonly ModuleInfo[],
  catalog: ModuleCatalog | undefined
): ExecutorChoices {
  const declaredTypes = new Set(declared.map(item => item.type).filter((type): type is string => Boolean(type)));
  const installed = modules
    .filter(module => module.kind === 'executor' && !declaredTypes.has(module.type))
    .sort((a, b) => a.name.localeCompare(b.name));
  const names = new Set(modules.map(module => module.name));
  const official = (catalog?.modules ?? [])
    .filter(
      module =>
        module.kind === 'executor' &&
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

/** A new executor keeps the params that its schema also has (all of them when its schema is unknown). */
export function switchExecutor(
  exec: Record<string, unknown>,
  id: string,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!schema) return { ...exec, id };
  const shape = objectShape(schema);
  const next: Record<string, unknown> = { id };
  for (const [key, item] of Object.entries(exec)) if (key !== 'id' && key in shape.properties) next[key] = item;
  return next;
}

// ───────────── the change of the project ─────────────

/** What uses the executor once it is declared. */
export type ExecutorTarget =
  /** The process `processId` of the chain switches to it (its params kept where the new schema has them). */
  | { kind: 'switch'; chainId: string; processId: string }
  /** A new process with it, where the add-process menu said. */
  | { kind: 'add'; chainId: string; anchor: AddAnchor };

export type ExecutorUsePlan =
  | {
      ok: true;
      result: Extract<ProjectOperationResult, { ok: true }>;
      /** The id it is declared as. */
      executorId: string;
      /** `@ENV(...)` names its declaration reads (to fill in .env). */
      envNames: string[];
      /** The process switched or added. */
      processId: string;
      /** For `add`: the key of the new node. */
      key?: string;
    }
  | { ok: false; message: string };

/**
 * Declares an installed module as an executor (from its sample, with a free id) and makes the target use it: one
 * multi-file operation over the current texts of the project. Refused (with the model's message) when the config or
 * the chain cannot take it, or the process is not there any more.
 */
export function planExecutorUse(
  project: ProjectModel,
  module: ModuleInfo,
  target: ExecutorTarget,
  modules: readonly ModuleInfo[]
): ExecutorUsePlan {
  const t = getT('modules');
  const config = configDocument(project);
  if (!config) return { ok: false, message: t('useExecutor.noConfig') };
  const executorId = suggestId(
    module,
    project.config.executors.map(item => item.id)
  );
  const declaration = { id: executorId, type: module.type, ...sampleParams(module) };
  const declared = addConfigDeclaration(config, 'executor', declaration);
  if (!declared.ok) return { ok: false, message: declared.message };

  const chain = findChain(project, target.chainId);
  const document = chain ? project.documents.get(chain.fileId) : undefined;
  if (!chain || !chain.value || !document)
    return { ok: false, message: t('useExecutor.chainGone', { chain: target.chainId }) };
  const doc: ChainDocument = { fileId: chain.fileId, text: document.text, path: chain.path };

  let processId: string;
  let key: string | undefined;
  let chainResult;
  if (target.kind === 'switch') {
    const entry = [...indexChain(chain.value).byKey.values()].find(item => item.id === target.processId);
    if (!entry)
      return { ok: false, message: t('useExecutor.processGone', { process: target.processId, chain: target.chainId }) };
    const execPath: JsonPath = [...entry.path, 'exec'];
    const exec = valueAt(chain.value, execPath);
    const next = switchExecutor(isObject(exec) ? exec : {}, executorId, module.schema.params);
    chainResult = setField(doc, execPath, next);
    processId = target.processId;
  } else {
    const graph = deriveChainGraph(chain.value, { fileId: chain.fileId, path: chain.path, config: project.config });
    const exec = minimalExec(executorId, module.type, [...modules]);
    const added = addProcessAt(doc, chain.value, graph, target.anchor, exec);
    chainResult = added.result;
    processId = added.id;
    key = added.result.ok ? added.result.key : undefined;
  }
  if (!chainResult.ok) return { ok: false, message: chainResult.message };

  return {
    ok: true,
    executorId,
    envNames: envNamesIn(declaration),
    processId,
    ...(key ? { key } : {}),
    result: {
      ok: true,
      summary: `Declared the executor ${executorId} (${module.type}) and used it in ${processId}.`,
      // Paths, not offsets: the two lists apply one after the other, also when the chain is inline in config.json.
      changes: [
        { fileId: config.fileId, edits: declared.edits },
        { fileId: chain.fileId, edits: chainResult.edits }
      ],
      preview: [],
      chain: target.chainId,
      ...(key ? { key } : {})
    }
  };
}
