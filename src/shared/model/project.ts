/**
 * The project as the Studio reads it from its files: where each chain of the plan lives (file and JSON path)
 * and what the config declares. Problems are reported, never thrown.
 */
import type { FileKind } from '../api.ts';
import { isObject, parseDocument, type JsonPath, type ParsedDocument } from '../jsonedit.ts';
import { say, withText, type Texted } from './messages.ts';

export interface ProjectDocument {
  /** Path relative to the project root, with `/`. */
  id: string;
  kind: FileKind;
  text: string;
  /** Absolute path, when known (to match an absolute `chain_path`). */
  path?: string;
  /**
   * False when the Studio must not change the file (remote, read only on disk…): operations that would change it
   * refuse with `read-only`. Undefined = writable (when it is valid JSON).
   */
  writable?: boolean;
}

export interface LoadedDocument extends ProjectDocument {
  parsed: ParsedDocument;
}

export interface ModelProblem extends Texted {
  level: 'error' | 'warning' | 'info';
  code:
    | 'unreadable-file'
    | 'duplicate-keys'
    | 'no-config'
    | 'no-plan'
    | 'remote-plan'
    | 'invalid-plan'
    | 'missing-chain-file'
    | 'chain-path-expression'
    | 'invalid-chain'
    | 'duplicate-chain-id';
  message: string;
  fileId?: string;
  path?: JsonPath;
  chain?: string;
}

export interface ProjectChain {
  /** The chain id (null when the chain has none). */
  id: string | null;
  name?: string;
  /** File that holds it. */
  fileId: string;
  /** Its path in that file: [] for a `chain_path` file, ['chains', i] for an inline chain of the plan. */
  path: JsonPath;
  /** Position in the plan's `chains`. */
  planIndex: number;
  /** The `chain_path` as written, for a chain in its own file. */
  chainPath?: string;
  /** The chain object as read (null when it could not be read). */
  value: Record<string, unknown> | null;
  /** False when the Studio must not edit it (invalid JSON, duplicate keys). */
  writable: boolean;
}

export interface ModuleRef {
  id: string;
  type: string | null;
  /** Path in the config file. */
  path: JsonPath;
}

export interface GlobalValue {
  /** How a chain reads it: `@GV(shop_currency)`. */
  name: string;
  group: string;
  key: string;
  value: unknown;
  path: JsonPath;
}

export interface QueueInfo {
  name: string;
  /** `general.queues.concurrency` (unlisted queues run one at a time). */
  concurrency?: number;
  /** Chains and processes (`CHAIN › PROCESS`) that use it. */
  usedBy: string[];
  path?: JsonPath;
}

export interface ServerInfo {
  id: string;
  endpoint?: string;
  port?: unknown;
  path: JsonPath;
}

export interface CalendarInfo {
  name: string;
  source: string;
  path: JsonPath;
}

export interface ConfigSummary {
  fileId: string | null;
  /** Path of the config object in its file: [] or ['config'] (a `{ "config": … }` file). */
  path: JsonPath;
  executors: ModuleRef[];
  notifiers: ModuleRef[];
  triggers: ModuleRef[];
  globalValues: GlobalValue[];
  queues: QueueInfo[];
  servers: ServerInfo[];
  calendars: CalendarInfo[];
  calendarsFolder?: string;
  defaults: { chain?: unknown; process?: unknown; path: JsonPath };
}

export interface ProjectModel {
  documents: Map<string, LoadedDocument>;
  config: ConfigSummary;
  /** Where the plan is: its own file, or inline in the config (`general.plan`). */
  plan: { fileId: string | null; path: JsonPath; source: 'file' | 'config' | 'none' };
  chains: ProjectChain[];
  /** `*.test.json` files and the chain each one tests (`CHAIN` of `CHAIN/PROCESS`). */
  tests: { fileId: string; chains: string[] }[];
  problems: ModelProblem[];
}

/** Builds the project model from its documents. Never throws. */
export function buildProjectModel(input: readonly ProjectDocument[]): ProjectModel {
  const documents = new Map<string, LoadedDocument>();
  const problems: ModelProblem[] = [];
  for (const document of input) {
    const parsed = parseDocument(document.text);
    documents.set(document.id, { ...document, parsed });
    if (parsed.errors.length > 0 || parsed.tree === undefined) {
      const first = parsed.errors[0];
      problems.push(
        withText(
          { level: 'error' as const, code: 'unreadable-file' as const, fileId: document.id },
          {
            message: first
              ? say('project.invalidJson', {
                  line: String(first.line),
                  column: String(first.column),
                  error: first.message
                })
              : say('project.emptyFile')
          }
        )
      );
    } else if (parsed.duplicateKeys.length > 0) {
      const first = parsed.duplicateKeys[0];
      problems.push(
        withText(
          { level: 'error' as const, code: 'duplicate-keys' as const, fileId: document.id, path: first.path },
          { message: say('project.duplicateKey', { key: first.key, line: String(first.line) }) }
        )
      );
    }
  }

  const configDocument = [...documents.values()].find(document => document.kind === 'config');
  const config = summarizeConfig(configDocument);
  if (!configDocument)
    problems.push(
      withText({ level: 'error' as const, code: 'no-config' as const }, { message: say('project.noConfig') })
    );

  // The plan: its own file, or general.plan in the config.
  let plan: ProjectModel['plan'] = { fileId: null, path: [], source: 'none' };
  let planValue: unknown;
  const planDocument = [...documents.values()].find(document => document.kind === 'plan');
  const configValue = configDocument ? configObject(configDocument.parsed.value) : undefined;
  const general = isObject(configValue?.general) ? configValue.general : undefined;
  if (planDocument) {
    plan = { fileId: planDocument.id, path: [], source: 'file' };
    planValue = planDocument.parsed.value;
  } else if (configDocument && general && isObject(general.plan)) {
    plan = { fileId: configDocument.id, path: [...config.path, 'general', 'plan'], source: 'config' };
    planValue = general.plan;
  } else if (typeof general?.planFilePath === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(general.planFilePath)) {
    problems.push(
      withText(
        { level: 'warning' as const, code: 'remote-plan' as const },
        { message: say('project.remotePlan', { path: general.planFilePath }) }
      )
    );
  } else {
    problems.push(withText({ level: 'error' as const, code: 'no-plan' as const }, { message: say('project.noPlan') }));
  }

  const chains: ProjectChain[] = [];
  const planChains = isObject(planValue) ? planValue.chains : undefined;
  if (plan.source !== 'none' && !Array.isArray(planChains)) {
    problems.push(
      withText(
        { level: 'error' as const, code: 'invalid-plan' as const, fileId: plan.fileId ?? undefined, path: plan.path },
        { message: say('project.planNeedsChains') }
      )
    );
  }
  const planDir = plan.fileId && plan.source === 'file' ? folderOf(plan.fileId) : '';
  (Array.isArray(planChains) ? planChains : []).forEach((item, planIndex) => {
    const itemPath = [...plan.path, 'chains', planIndex];
    if (isObject(item) && typeof item.chain_path === 'string') {
      const chainPath = item.chain_path;
      if (chainPath.includes('@') || /^[a-z][a-z0-9+.-]*:\/\//i.test(chainPath)) {
        problems.push(
          withText(
            {
              level: 'warning' as const,
              code: 'chain-path-expression' as const,
              fileId: plan.fileId ?? undefined,
              path: [...itemPath, 'chain_path']
            },
            { message: say('project.chainPathExpression', { path: chainPath }) }
          )
        );
        return;
      }
      const document = findChainDocument(documents, chainPath, planDir);
      if (!document) {
        problems.push(
          withText(
            {
              level: 'error' as const,
              code: 'missing-chain-file' as const,
              fileId: plan.fileId ?? undefined,
              path: [...itemPath, 'chain_path']
            },
            { message: say('project.missingChainFile', { path: chainPath }) }
          )
        );
        return;
      }
      chains.push(chainOf(document, [], planIndex, chainPath, problems));
      return;
    }
    if (plan.fileId) chains.push(chainOf(documents.get(plan.fileId)!, itemPath, planIndex, undefined, problems));
  });

  const seen = new Map<string, ProjectChain>();
  for (const chain of chains) {
    if (!chain.id) continue;
    if (seen.has(chain.id)) {
      problems.push(
        withText(
          {
            level: 'error' as const,
            code: 'duplicate-chain-id' as const,
            fileId: chain.fileId,
            path: [...chain.path, 'id'],
            chain: chain.id
          },
          { message: say('project.duplicateChainId', { id: chain.id, file: seen.get(chain.id)!.fileId }) }
        )
      );
    } else seen.set(chain.id, chain);
  }

  config.queues = queuesOf(configValue, chains, config.path);

  const tests = [...documents.values()]
    .filter(document => document.kind === 'test')
    .map(document => ({ fileId: document.id, chains: testedChains(document.parsed.value) }));

  return { documents, config, plan, chains, tests, problems };
}

/** The chain of a project by id. */
export function findChain(project: ProjectModel, id: string): ProjectChain | undefined {
  return project.chains.find(chain => chain.id === id);
}

/** Whether the Studio may change a document: it exists, is valid JSON without duplicate keys, and is writable. */
export function isWritable(project: ProjectModel, fileId: string): boolean {
  const document = project.documents.get(fileId);
  return document !== undefined && document.parsed.ok && document.writable !== false;
}

/** The folder of a project path (`chains/a.json` → `chains`; `a.json` → ''). */
export function folderOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function chainOf(
  document: LoadedDocument,
  path: JsonPath,
  planIndex: number,
  chainPath: string | undefined,
  problems: ModelProblem[]
): ProjectChain {
  let value: unknown = document.parsed.value;
  for (const segment of path)
    value = isObject(value) || Array.isArray(value) ? (value as Record<string | number, unknown>)[segment] : undefined;
  const object = isObject(value) ? value : null;
  if (!object && document.parsed.tree) {
    problems.push(
      withText(
        { level: 'error' as const, code: 'invalid-chain' as const, fileId: document.id, path },
        { message: say('project.chainNotObject') }
      )
    );
  }
  return {
    id: object && typeof object.id === 'string' ? object.id : null,
    name: object && typeof object.name === 'string' ? object.name : undefined,
    fileId: document.id,
    path,
    planIndex,
    ...(chainPath !== undefined ? { chainPath } : {}),
    value: object,
    writable: document.parsed.ok && document.writable !== false
  };
}

/** The document of a chain_path: looked for from the project root (the working directory), then the plan's folder. */
function findChainDocument(
  documents: Map<string, LoadedDocument>,
  chainPath: string,
  planDir: string
): LoadedDocument | undefined {
  if (chainPath.startsWith('/')) {
    return [...documents.values()].find(
      document => document.path !== undefined && normalize(document.path) === normalize(chainPath)
    );
  }
  for (const candidate of [normalize(chainPath), normalize(planDir ? `${planDir}/${chainPath}` : chainPath)]) {
    const document = documents.get(candidate);
    if (document) return document;
  }
  return undefined;
}

/** A relative path without `.`, `..` and repeated `/` (POSIX). */
export function normalize(path: string): string {
  const absolute = path.startsWith('/');
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..' && parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
    else parts.push(part);
  }
  return (absolute ? '/' : '') + parts.join('/');
}

function configObject(value: unknown): Record<string, unknown> | undefined {
  if (!isObject(value)) return undefined;
  return isObject(value.config) ? value.config : value;
}

function summarizeConfig(document: LoadedDocument | undefined): ConfigSummary {
  const raw = document?.parsed.value;
  const wrapped = isObject(raw) && isObject(raw.config);
  const base: JsonPath = wrapped ? ['config'] : [];
  const config = configObject(raw) ?? {};
  const general = isObject(config.general) ? config.general : {};
  const modules = (name: string): ModuleRef[] =>
    (Array.isArray(config[name]) ? (config[name] as unknown[]) : []).flatMap((item, index) =>
      isObject(item) && typeof item.id === 'string'
        ? [{ id: item.id, type: typeof item.type === 'string' ? item.type : null, path: [...base, name, index] }]
        : []
    );

  const globalValues: GlobalValue[] = [];
  const groups = Array.isArray(config.global_values)
    ? config.global_values
    : isObject(config.global_values)
      ? [config.global_values]
      : [];
  groups.forEach((group, groupIndex) => {
    if (!isObject(group)) return;
    const groupPath = Array.isArray(config.global_values)
      ? [...base, 'global_values', groupIndex]
      : [...base, 'global_values'];
    for (const [groupName, values] of Object.entries(group)) {
      if (isObject(values)) {
        for (const [key, value] of Object.entries(values)) {
          globalValues.push({
            name: `${groupName}_${key}`,
            group: groupName,
            key,
            value,
            path: [...groupPath, groupName, key]
          });
        }
      } else {
        globalValues.push({
          name: groupName,
          group: groupName,
          key: '',
          value: values,
          path: [...groupPath, groupName]
        });
      }
    }
  });

  const servers: ServerInfo[] = (Array.isArray(general.servers) ? general.servers : []).flatMap((item, index) =>
    isObject(item) && typeof item.id === 'string'
      ? [
          {
            id: item.id,
            ...(typeof item.endpoint === 'string' ? { endpoint: item.endpoint } : {}),
            ...(item.port !== undefined ? { port: item.port } : {}),
            path: [...base, 'general', 'servers', index]
          }
        ]
      : []
  );

  const calendars: CalendarInfo[] = isObject(general.calendars)
    ? Object.entries(general.calendars).map(([name, source]) => ({
        name,
        source: String(source),
        path: [...base, 'general', 'calendars', name]
      }))
    : [];

  const defaults = isObject(config.defaults) ? config.defaults : {};
  return {
    fileId: document?.id ?? null,
    path: base,
    executors: modules('executors'),
    notifiers: modules('notifiers'),
    triggers: modules('triggers'),
    globalValues,
    queues: [],
    servers,
    calendars,
    ...(typeof general.calendarsFolder === 'string' ? { calendarsFolder: general.calendarsFolder } : {}),
    defaults: { chain: defaults.chain, process: defaults.process, path: [...base, 'defaults'] }
  };
}

function queuesOf(config: Record<string, unknown> | undefined, chains: ProjectChain[], base: JsonPath): QueueInfo[] {
  const queues = new Map<string, QueueInfo>();
  const general = isObject(config?.general) ? config.general : {};
  const settings = isObject(general.queues) ? general.queues : {};
  const concurrency = isObject(settings.concurrency) ? settings.concurrency : {};
  for (const [name, limit] of Object.entries(concurrency)) {
    queues.set(name, {
      name,
      ...(typeof limit === 'number' ? { concurrency: limit } : {}),
      usedBy: [],
      path: [...base, 'general', 'queues', 'concurrency', name]
    });
  }
  const use = (name: unknown, by: string): void => {
    if (typeof name !== 'string' || name === '') return;
    if (!queues.has(name)) queues.set(name, { name, usedBy: [] });
    queues.get(name)!.usedBy.push(by);
  };
  for (const chain of chains) {
    if (!chain.value) continue;
    const id = chain.id ?? `#${chain.planIndex}`;
    use(chain.value.queue, id);
    const visit = (list: unknown, prefix: string): void => {
      for (const process of Array.isArray(list) ? list : []) {
        if (!isObject(process)) continue;
        use(process.queue, `${prefix} › ${String(process.id)}`);
        if (isObject(process.for_each)) visit(process.for_each.processes, `${prefix} › ${String(process.id)}`);
      }
    };
    visit(chain.value.sequence, id);
    visit(chain.value.processes, id);
  }
  return [...queues.values()];
}

function testedChains(value: unknown): string[] {
  if (!isObject(value)) return [];
  const names = new Set<string>();
  const add = (chain: unknown): void => {
    if (typeof chain === 'string' && chain !== '') names.add(chain.split('/')[0]);
  };
  add(value.chain);
  for (const test of Array.isArray(value.tests) ? value.tests : []) if (isObject(test)) add(test.chain);
  return [...names];
}
