/**
 * The webhook wizard's model, without React: the HTTP server a chain is started from (an entry of `general.servers`,
 * existing or new), the route (path and method) of its server trigger, the change of the project that adds it (one
 * multi-file operation: the server trigger declared when it is not, the new server, the trigger of the chain), and
 * the ready-to-copy call: a `curl` whose secrets are shell variables named after the env file (never a value), with
 * a body made of the values the chain reads.
 *
 * What a request becomes is approximated for a forced run ("Try it now"): `@runnerty/trigger-server` gives the
 * fields of a JSON body (and of the query) to the chain as custom values; the Studio gives the same object as
 * `--custom_values`, without going through the server (engine proposal P38 would make it exact).
 */
import type { ModuleInfo } from '../../../../shared/api.ts';
import { applyEdits, isObject, parseDocument, valueAt, type JsonEdit } from '../../../../shared/jsonedit.ts';
import {
  addConfigDeclaration,
  configDocument,
  findChain,
  setConfigField,
  setField,
  type ProjectModel
} from '../../../../shared/model/index.ts';
import type { ProjectOperationResult } from '../../../../shared/model/changes.ts';
import { envNamesIn } from '../../config/model.tsx';
import { SERVER_TRIGGER, newServer, sampleParams, suggestId } from '../../modules/module-use.ts';

/** The npm package of the server trigger. */
export const SERVER_TRIGGER_PACKAGE = '@runnerty/trigger-server';

/**
 * The methods of a route, as `@runnerty/trigger-server` documents them in its schema ("get, post, put, patch,
 * delete..., in any case, or all for every method"). POST first: a webhook sends a body.
 */
export const WEBHOOK_METHODS = ['post', 'put', 'patch', 'get', 'delete', 'all'] as const;
export type WebhookMethod = (typeof WEBHOOK_METHODS)[number];

// ───────────── the route ─────────────

export type RoutePathProblem = 'empty' | 'slash' | 'query' | 'parameter' | 'chars' | 'doubleSlash';

/**
 * Why a route path cannot be used by the wizard, or null. The wizard writes plain routes: a `/` and segments of
 * letters, digits and `- . _ ~`; no query or fragment (the query of a request is a value of the chain, not part of
 * the route) and no parameters or wildcards of Express (`:id`, `*path`, `{…}`): those are written in the trigger's
 * form afterwards.
 */
export function routePathProblem(path: string): RoutePathProblem | null {
  if (path.trim() === '') return 'empty';
  if (!path.startsWith('/')) return 'slash';
  if (/[?#]/.test(path)) return 'query';
  if (/[:*{}()]/.test(path)) return 'parameter';
  if (!/^[A-Za-z0-9/._~-]*$/.test(path)) return 'chars';
  if (path.includes('//')) return 'doubleSlash';
  return null;
}

/** A path typed by the user as the route will be written: trimmed, without a trailing `/` (except `/` itself). */
export function normalizeRoutePath(path: string): string {
  const trimmed = path.trim();
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
}

/** A path for a chain: its id in kebab case (`WEBHOOK_NEW_ORDER` → `/webhook-new-order`). */
export function suggestRoutePath(chainId: string): string {
  const kebab = chainId
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `/${kebab || 'hook'}`;
}

/** The ids of the server triggers declared in config.json. */
export function serverTriggerIds(project: ProjectModel): string[] {
  return project.config.triggers.filter(item => item.type === SERVER_TRIGGER).map(item => item.id);
}

/**
 * The chain that already listens on this route of a server (same path, and the same method or `all` on either
 * side), or null: trigger-server refuses the second one (also two triggers of one chain).
 */
export function routeTakenBy(
  project: ProjectModel,
  route: { server: string; path: string; method: string }
): string | null {
  const serverTriggers = new Set(serverTriggerIds(project));
  const path = normalizeRoutePath(route.path);
  const method = route.method.toLowerCase();
  for (const chain of project.chains) {
    const triggers = chain.value?.triggers;
    if (!Array.isArray(triggers)) continue;
    for (const trigger of triggers) {
      if (!isObject(trigger) || typeof trigger.id !== 'string' || !serverTriggers.has(trigger.id)) continue;
      const server = isObject(trigger.server) ? trigger.server : null;
      if (!server || server.id !== route.server || typeof server.path !== 'string') continue;
      const other = typeof server.method === 'string' ? server.method.toLowerCase() : '';
      if (normalizeRoutePath(server.path) !== path) continue;
      if (other !== method && other !== 'all' && method !== 'all') continue;
      return chain.id ?? '';
    }
  }
  return null;
}

// ───────────── the server ─────────────

/** An entry of `general.servers` as it is written. */
export interface ServerEntry {
  id: string;
  value: Record<string, unknown>;
}

/** Every entry of `general.servers`, as written (the model keeps only some of their keys). */
export function serverEntries(project: ProjectModel): ServerEntry[] {
  const config = configDocument(project);
  if (!config) return [];
  const root = parseDocument(config.text).value;
  return project.config.servers.flatMap(server => {
    const value = valueAt(root, server.path);
    return isObject(value) ? [{ id: server.id, value }] : [];
  });
}

/** The server the wizard adds when the user asks for a new one: `hooks`, port and api key from the env file. */
export function newServerEntry(project: ProjectModel): Record<string, unknown> & { id: string } {
  return newServer(project.config.servers.map(server => server.id));
}

/** How a request to a server proves who it is. */
export type ServerAuth =
  /** `apikey: "@ENV(NAME)"`: the header reads the shell variable NAME. */
  | { kind: 'apikey-env'; name: string }
  /** An api key written in config.json: the call shows a placeholder, never the key. */
  | { kind: 'apikey-literal' }
  /** Basic auth with the users of the server: the call shows a placeholder. */
  | { kind: 'users' }
  /** Neither: anyone who reaches the port can start the chain. */
  | { kind: 'none' };

const ENV_ONLY = /^@G?ENV\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)$/i;

export function serverAuth(server: Record<string, unknown>): ServerAuth {
  const apikey = server.apikey;
  if (typeof apikey === 'string' && apikey !== '') {
    const env = ENV_ONLY.exec(apikey.trim());
    return env ? { kind: 'apikey-env', name: env[1] } : { kind: 'apikey-literal' };
  }
  if (Array.isArray(server.users) && server.users.length > 0) return { kind: 'users' };
  return { kind: 'none' };
}

/** The `@ENV` names a server reads (port, host, api key…): the wizard asks for those the env file does not set. */
export function serverEnvNames(server: Record<string, unknown>): string[] {
  return envNamesIn(server);
}

// ───────────── the change of the project ─────────────

export interface WebhookRequest {
  chainId: string;
  /** An existing server, by id, or a new one (`newServerEntry`). */
  server: { kind: 'existing'; id: string } | { kind: 'new' };
  path: string;
  method: WebhookMethod;
  /** The server trigger to use (a declared id); absent: it is declared from `module`. */
  triggerId?: string;
  /** The installed `@runnerty/trigger-server`, to declare it when config.json does not. */
  module?: ModuleInfo;
}

export type WebhookPlan =
  | {
      ok: true;
      result: Extract<ProjectOperationResult, { ok: true }>;
      /** The trigger added to the chain. */
      trigger: { id: string; server: { id: string; path: string; method: string } };
      /** The server trigger declared in config.json (when it was not). */
      declared?: Record<string, unknown>;
      /** The entry added to `general.servers` (a new server). */
      server?: Record<string, unknown> & { id: string };
      /** The server the trigger listens on, as written (the new one, or the existing one). */
      serverEntry: Record<string, unknown>;
      /** `@ENV` names of what was added and of the server used. */
      envNames: string[];
    }
  | { ok: false; reason: WebhookRefusal; message?: string; chain?: string };

export type WebhookRefusal =
  'path' | 'taken' | 'no-config' | 'no-chain' | 'triggers-not-list' | 'no-server' | 'no-trigger-module' | 'model';

/**
 * The webhook as one change of the project (one undo entry, unsaved): the server trigger declared when it is not,
 * the new server when asked, and the trigger appended to the chain's `triggers`.
 */
export function planWebhook(project: ProjectModel, request: WebhookRequest): WebhookPlan {
  const path = normalizeRoutePath(request.path);
  if (routePathProblem(path)) return { ok: false, reason: 'path' };
  const config = configDocument(project);
  if (!config) return { ok: false, reason: 'no-config' };
  const changes: { fileId: string; edits: JsonEdit[] }[] = [];
  let text = config.text;
  const step = (edits: JsonEdit[]) => {
    changes.push({ fileId: config.fileId, edits });
    text = applyEdits(text, edits, { prettierStable: true, eol: '\n' });
  };

  // The server trigger.
  let triggerId = request.triggerId;
  let declared: Record<string, unknown> | undefined;
  if (!triggerId || !serverTriggerIds(project).includes(triggerId)) {
    const existing = serverTriggerIds(project)[0];
    if (existing) triggerId = existing;
    else {
      if (!request.module) return { ok: false, reason: 'no-trigger-module' };
      const id = suggestId(
        request.module,
        project.config.triggers.map(item => item.id)
      );
      declared = { id, type: SERVER_TRIGGER, ...sampleParams(request.module) };
      // (a server of the sample would be the sample's: the route is the chain's)
      delete declared.server;
      const added = addConfigDeclaration({ ...config, text }, 'trigger', declared);
      if (!added.ok) return { ok: false, reason: 'model', message: added.message };
      step(added.edits);
      triggerId = id;
    }
  }

  // The server.
  let serverId: string;
  let server: (Record<string, unknown> & { id: string }) | undefined;
  let serverEntry: Record<string, unknown>;
  if (request.server.kind === 'new') {
    server = newServerEntry(project);
    const count = project.config.servers.length;
    const written = valueAt(parseDocument(text).value, [...config.path, 'general', 'servers']);
    const added =
      written === undefined || (Array.isArray(written) && written.length === 0)
        ? setConfigField({ ...config, text }, ['general', 'servers'], [server])
        : Array.isArray(written) && written.length === count
          ? setConfigField({ ...config, text }, ['general', 'servers', count], server)
          : null;
    if (!added) return { ok: false, reason: 'no-server' };
    if (!added.ok) return { ok: false, reason: 'model', message: added.message };
    step(added.edits);
    serverId = server.id;
    serverEntry = server;
  } else {
    const id = request.server.id;
    const entry = serverEntries(project).find(item => item.id === id);
    if (!entry) return { ok: false, reason: 'no-server' };
    serverId = id;
    serverEntry = entry.value;
  }

  const route = { server: serverId, path, method: request.method };
  const taken = request.server.kind === 'existing' ? routeTakenBy(project, route) : null;
  if (taken !== null) return { ok: false, reason: 'taken', chain: taken };

  // The trigger of the chain.
  const chain = findChain(project, request.chainId);
  const document = chain ? project.documents.get(chain.fileId) : undefined;
  if (!chain || !chain.value || !document) return { ok: false, reason: 'no-chain' };
  const triggers = chain.value.triggers;
  if (triggers !== undefined && !Array.isArray(triggers)) return { ok: false, reason: 'triggers-not-list' };
  const trigger = { id: triggerId, server: { id: serverId, path, method: request.method } };
  const chainResult = setField(
    { fileId: chain.fileId, text: document.text, path: chain.path },
    ['triggers'],
    [...(triggers ?? []), trigger]
  );
  if (!chainResult.ok) return { ok: false, reason: 'model', message: chainResult.message };

  const envNames = [...new Set([...(declared ? envNamesIn(declared) : []), ...envNamesIn(serverEntry)])];
  return {
    ok: true,
    trigger,
    ...(declared ? { declared } : {}),
    ...(server ? { server } : {}),
    serverEntry,
    envNames,
    result: {
      ok: true,
      summary: `Added a webhook (${request.method.toUpperCase()} ${path} on ${serverId}) to ${request.chainId}.`,
      // Paths, not offsets: the lists apply one after the other, also when the chain is inline in config.json.
      changes: [...changes, { fileId: chain.fileId, edits: chainResult.edits }],
      preview: [],
      chain: request.chainId
    }
  };
}

// ───────────── the call ─────────────

/** A value of the config as it goes inside double quotes of a shell: `@ENV(NAME)` is `${NAME}`. */
function shellPart(value: unknown, placeholder: string, names: Set<string>): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string' || value.trim() === '') return placeholder;
  const env = ENV_ONLY.exec(value.trim());
  if (env) {
    names.add(env[1]);
    return `\${${env[1]}}`;
  }
  // Another expression is resolved by the engine only: the call cannot know it.
  if (value.includes('@')) return placeholder;
  return value.replace(/[\\"$`]/g, char => `\\${char}`);
}

/** The path of a request: the server's endpoint, then the route (`/hooks` + `/orders`). */
export function requestPath(endpoint: unknown, route: string): string {
  const base = typeof endpoint === 'string' ? endpoint.trim().replace(/\/+$/, '') : '';
  const head = base === '' || base.startsWith('/') ? base : `/${base}`;
  const tail = route === '/' ? '' : route;
  return `${head}${tail}` || '/';
}

/** A text inside single quotes of a shell (a `'` closes, is escaped, and opens again). */
export const singleQuoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

export interface WebhookCall {
  /** The command to copy, one option per line. */
  text: string;
  /** Shell variables the command reads (names of the env file): never their values. */
  envNames: string[];
  auth: ServerAuth;
  /** The address of the server is not a plain value (another expression than `@ENV`, or missing). */
  unknownAddress: boolean;
}

/** Hosts that listen on every interface: the call goes to this machine. */
const ANY_HOST = new Set(['', '0.0.0.0', '::', '[::]', 'localhost']);

/**
 * The `curl` that sends a request to the webhook: the URL from the server (host, port or unix socket, endpoint) and
 * the route, the api key from its env name, and the body as JSON (POST, PUT, PATCH, DELETE, `all`) or as the query
 * (GET).
 */
export function webhookCall(
  server: Record<string, unknown>,
  route: { path: string; method: string },
  body: Record<string, unknown>
): WebhookCall {
  const names = new Set<string>();
  const path = requestPath(server.endpoint, normalizeRoutePath(route.path));
  const lines: string[] = [];
  const method = route.method.toLowerCase();
  const get = method === 'get';
  const verb = method === 'all' ? 'POST' : method.toUpperCase();
  let unknownAddress = false;
  let url: string;
  const socket = server.unix_socket;
  if (socket !== undefined) {
    const part = shellPart(socket, '<unix socket>', names);
    unknownAddress = part === '<unix socket>';
    url = `http://localhost${path}`;
    lines.push(`curl ${get ? '-G' : `-X ${verb}`} --unix-socket "${part}" "${url}"`);
  } else {
    const rawHost = typeof server.host === 'string' ? server.host.trim() : '';
    const host = ANY_HOST.has(rawHost) ? '127.0.0.1' : shellPart(rawHost, '<host>', names);
    const port = shellPart(server.port, '<port>', names);
    unknownAddress = host === '<host>' || port === '<port>';
    const bracketed = host.includes(':') && !host.startsWith('${') ? `[${host}]` : host;
    url = `http://${bracketed}:${port}${path}`;
    lines.push(`curl ${get ? '-G' : `-X ${verb}`} "${url}"`);
  }
  const auth = serverAuth(server);
  if (auth.kind === 'apikey-env') {
    names.add(auth.name);
    lines.push(`-H "x-api-key: $${auth.name}"`);
  } else if (auth.kind === 'apikey-literal') lines.push(`-H "x-api-key: <api key>"`);
  else if (auth.kind === 'users') lines.push(`-u "<user>:<password>"`);
  if (get) {
    for (const [name, value] of Object.entries(body))
      lines.push(
        `--data-urlencode ${singleQuoted(`${name}=${typeof value === 'string' ? value : JSON.stringify(value)}`)}`
      );
  } else {
    lines.push(`-H 'content-type: application/json'`);
    lines.push(`-d ${singleQuoted(JSON.stringify(body))}`);
  }
  return { text: lines.join(' \\\n  '), envNames: [...names], auth, unknownAddress };
}

// ───────────── the body ─────────────

/** Names a request cannot give: Runnerty's own values (the engine leaves them out). */
const ENGINE_VALUE = /^(CHAIN|PROCESS)_/;

/**
 * The example body of the call: one field per value the chain reads that nothing defines (M5's reads), empty, in
 * the order they are read. A value given before (the wizard's form) is kept.
 */
export function exampleBody(
  reads: readonly { name: string }[],
  current: Record<string, unknown> = {}
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const read of reads) if (!ENGINE_VALUE.test(read.name)) body[read.name] = current[read.name] ?? '';
  for (const [name, value] of Object.entries(current)) if (!(name in body)) body[name] = value;
  return body;
}

/**
 * What the chain would get from that request, as custom values (approximated: P38 would make it exact). The fields
 * of the body; for GET the query, whose values are texts. Runnerty's own names are left out, as the engine does.
 */
export function valuesOfRequest(body: Record<string, unknown>, method: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(body)) {
    if (ENGINE_VALUE.test(name)) continue;
    values[name] =
      method.toLowerCase() === 'get' && (typeof value === 'number' || typeof value === 'boolean')
        ? String(value)
        : value;
  }
  return values;
}
