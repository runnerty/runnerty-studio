/**
 * What the web app reads from the text of config.json (as written: `@ENV(NAME)` stays `@ENV(NAME)`; the client
 * never sees an env value).
 */

export interface DeclaredModule {
  id: string;
  type: string;
  /** Other properties of the declaration, as written. */
  props: Record<string, unknown>;
}

export interface ConfigSummary {
  executors: DeclaredModule[];
  notifiers: DeclaredModule[];
  triggers: DeclaredModule[];
  /** `global_values` flattened to `group.key` → value as written. */
  globalValues: { key: string; value: unknown }[];
  queues: { name: string; limit: unknown }[];
  servers: Record<string, unknown>[];
  /** Top-level keys of `general`, for the summary. */
  general: string[];
  parseError?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function modules(list: unknown): DeclaredModule[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter(isObject)
    .map(({ id, type, ...props }) => ({ id: String(id ?? ''), type: String(type ?? ''), props }));
}

function flattenGlobals(value: unknown): { key: string; value: unknown }[] {
  const out: { key: string; value: unknown }[] = [];
  const walk = (v: unknown, prefix: string) => {
    if (isObject(v)) {
      for (const [k, inner] of Object.entries(v)) walk(inner, prefix ? `${prefix}.${k}` : k);
    } else out.push({ key: prefix, value: v });
  };
  if (Array.isArray(value)) value.forEach(item => walk(item, ''));
  else walk(value, '');
  return out;
}

export function readConfig(text: string | undefined): ConfigSummary {
  const empty: ConfigSummary = {
    executors: [],
    notifiers: [],
    triggers: [],
    globalValues: [],
    queues: [],
    servers: [],
    general: []
  };
  if (text === undefined) return empty;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ...empty, parseError: (error as Error).message };
  }
  if (!isObject(data)) return empty;
  const root = isObject(data.config) ? data.config : data; // the `{ "config": … }` wrapper
  const general = isObject(root.general) ? root.general : {};
  const queues = isObject(general.queues) && isObject(general.queues.concurrency) ? general.queues.concurrency : {};
  return {
    executors: modules(root.executors),
    notifiers: modules(root.notifiers),
    triggers: modules(root.triggers),
    globalValues: flattenGlobals(root.global_values),
    queues: Object.entries(queues).map(([name, limit]) => ({ name, limit })),
    servers: Array.isArray(general.servers) ? general.servers.filter(isObject) : [],
    general: Object.keys(general)
  };
}

/** `@runnerty-executor-shell` → `@runnerty/executor-shell` (the package that config.json's `type` names). */
export function packageOfType(type: string): string {
  const match = /^@([^/-]+)-(.+)$/.exec(type);
  return match ? `@${match[1]}/${match[2]}` : type;
}

/** A short name for a module type: `@runnerty-executor-mysql` → `mysql`. */
export function shortType(type: string): string {
  return type.replace(/^@runnerty-(executor|notifier|trigger)-/, '');
}

/** Values as written, for display: strings as they are, the rest as JSON. Never resolves @ENV. */
export function writtenValue(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}
