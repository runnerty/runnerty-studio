import { describe, expect, it } from 'vitest';
import type { ModuleInfo } from '../../src/shared/api.ts';
import { applyEdits, parseDocument } from '../../src/shared/jsonedit.ts';
import { buildProjectModel, type ProjectDocument } from '../../src/shared/model/index.ts';
import type { ProjectOperationResult } from '../../src/shared/model/changes.ts';
import {
  exampleBody,
  normalizeRoutePath,
  planWebhook,
  requestPath,
  routePathProblem,
  routeTakenBy,
  serverAuth,
  serverEntries,
  suggestRoutePath,
  valuesOfRequest,
  webhookCall
} from '../../src/web/features/inspector/chain/webhook.ts';

// The webhook wizard's model: the route, the server entry, the change of the project (trigger, server, declaration),
// the call to copy (env names, never values) and the body made of what the chain reads.

const CONFIG = `{
  "general": {
    "servers": [
      {
        "id": "webhooks",
        "host": "127.0.0.1",
        "port": "@ENV(WEBHOOK_PORT)",
        "endpoint": "/hooks",
        "apikey": "@ENV(WEBHOOK_APIKEY)"
      }
    ]
  },
  "triggers": [{ "id": "server_default", "type": "@runnerty-trigger-server" }],
  "executors": [{ "id": "shell_default", "type": "@runnerty-executor-shell" }]
}
`;
const BARE = `{
  "triggers": [{ "id": "schedule_default", "type": "@runnerty-trigger-schedule" }],
  "executors": [{ "id": "shell_default", "type": "@runnerty-executor-shell" }]
}
`;
const PLAN = `{ "chains": [{ "chain_path": "chains/orders.json" }, { "chain_path": "chains/hello.json" }] }
`;
const ORDERS = `{
  "id": "ORDERS",
  "triggers": [{ "id": "server_default", "server": { "id": "webhooks", "path": "/orders", "method": "post" } }],
  "processes": [{ "id": "SAVE", "exec": { "id": "shell_default", "command": "echo \\"$ID\\"", "env": { "ID": "@GV(order_id)" } } }]
}
`;
const HELLO = `{
  "id": "HELLO",
  "processes": [{ "id": "SAY", "exec": { "id": "shell_default", "command": "echo hi" } }]
}
`;

function documents(config = CONFIG): ProjectDocument[] {
  return [
    { id: 'config.json', kind: 'config', text: config },
    { id: 'plan.json', kind: 'plan', text: PLAN },
    { id: 'chains/orders.json', kind: 'chain', text: ORDERS },
    { id: 'chains/hello.json', kind: 'chain', text: HELLO }
  ];
}

function applyResult(docs: ProjectDocument[], result: ProjectOperationResult): Record<string, Record<string, unknown>> {
  if (!result.ok) throw new Error(result.message);
  const texts = Object.fromEntries(docs.map(doc => [doc.id, doc.text]));
  for (const change of result.changes)
    texts[change.fileId] = applyEdits(texts[change.fileId], change.edits, { prettierStable: true, eol: '\n' });
  return Object.fromEntries(
    Object.entries(texts).map(([id, text]) => [id, parseDocument(text).value as Record<string, unknown>])
  );
}

const SERVER_MODULE: ModuleInfo = {
  name: '@runnerty/trigger-server',
  type: '@runnerty-trigger-server',
  kind: 'trigger',
  version: '4.0.0-alpha.0',
  schema: { config: { type: 'object' }, params: { type: 'object' } },
  sample: [{ id: 'server_default', type: '@runnerty-trigger-server' }]
};

describe('the route', () => {
  it('takes a plain path: no query, no parameters, no odd characters', () => {
    expect(routePathProblem('/orders')).toBeNull();
    expect(routePathProblem('/orders/new-v2.json')).toBeNull();
    expect(routePathProblem('/')).toBeNull();
    expect(routePathProblem('')).toBe('empty');
    expect(routePathProblem('   ')).toBe('empty');
    expect(routePathProblem('orders')).toBe('slash');
    expect(routePathProblem('/orders?x=1')).toBe('query');
    expect(routePathProblem('/orders#top')).toBe('query');
    expect(routePathProblem('/orders/:id')).toBe('parameter');
    expect(routePathProblem('/files/*path')).toBe('parameter');
    expect(routePathProblem('/a b')).toBe('chars');
    expect(routePathProblem('/a$(id)')).toBe('parameter');
    expect(routePathProblem('/a;rm')).toBe('chars');
    expect(routePathProblem('/a//b')).toBe('doubleSlash');
  });

  it('is written without a trailing slash, and suggested from the chain id', () => {
    expect(normalizeRoutePath(' /orders/ ')).toBe('/orders');
    expect(normalizeRoutePath('/')).toBe('/');
    expect(suggestRoutePath('WEBHOOK_NEW_ORDER')).toBe('/webhook-new-order');
    expect(suggestRoutePath('newOrder')).toBe('/new-order');
    expect(requestPath('/hooks', '/orders')).toBe('/hooks/orders');
    expect(requestPath('/hooks/', '/')).toBe('/hooks');
    expect(requestPath(undefined, '/')).toBe('/');
    expect(requestPath('hooks', '/a')).toBe('/hooks/a');
  });

  it('is taken by another chain on the same server, path and method (or all)', () => {
    const project = buildProjectModel(documents());
    expect(routeTakenBy(project, { server: 'webhooks', path: '/orders', method: 'post' })).toBe('ORDERS');
    expect(routeTakenBy(project, { server: 'webhooks', path: '/orders/', method: 'all' })).toBe('ORDERS');
    expect(routeTakenBy(project, { server: 'webhooks', path: '/orders', method: 'get' })).toBeNull();
    expect(routeTakenBy(project, { server: 'webhooks', path: '/hello', method: 'post' })).toBeNull();
    expect(routeTakenBy(project, { server: 'other', path: '/orders', method: 'post' })).toBeNull();
  });
});

describe('the change of the project', () => {
  it('adds the trigger to the chain on an existing server: one change, nothing else', () => {
    const docs = documents();
    const project = buildProjectModel(docs);
    const plan = planWebhook(project, {
      chainId: 'HELLO',
      server: { kind: 'existing', id: 'webhooks' },
      path: '/hello/',
      method: 'post'
    });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.trigger).toEqual({ id: 'server_default', server: { id: 'webhooks', path: '/hello', method: 'post' } });
    expect(plan.server).toBeUndefined();
    expect(plan.declared).toBeUndefined();
    expect(plan.envNames).toEqual(['WEBHOOK_PORT', 'WEBHOOK_APIKEY']);
    expect(plan.result.changes.map(change => change.fileId)).toEqual(['chains/hello.json']);
    const after = applyResult(docs, plan.result);
    expect(after['chains/hello.json'].triggers).toEqual([plan.trigger]);
    expect(after['config.json']).toEqual(parseDocument(CONFIG).value);
  });

  it('appends a new server with its port and api key from the env file', () => {
    const docs = documents();
    const plan = planWebhook(buildProjectModel(docs), {
      chainId: 'HELLO',
      server: { kind: 'new' },
      path: '/hello',
      method: 'put'
    });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.server).toEqual({
      id: 'hooks',
      host: '127.0.0.1',
      port: '@ENV(HOOKS_PORT)',
      endpoint: '/hooks',
      apikey: '@ENV(HOOKS_APIKEY)'
    });
    expect(plan.envNames).toEqual(['HOOKS_PORT', 'HOOKS_APIKEY']);
    const after = applyResult(docs, plan.result);
    const servers = (after['config.json'].general as { servers: { id: string }[] }).servers;
    expect(servers.map(server => server.id)).toEqual(['webhooks', 'hooks']);
    expect(after['chains/hello.json'].triggers).toEqual([
      { id: 'server_default', server: { id: 'hooks', path: '/hello', method: 'put' } }
    ]);
    // A new server has no route yet: no chain can take it.
    expect(serverEntries(buildProjectModel(docs)).map(entry => entry.id)).toEqual(['webhooks']);
  });

  it('declares the server trigger when config.json does not, and adds general.servers when there is none', () => {
    const docs = documents(BARE);
    const project = buildProjectModel(docs);
    const refused = planWebhook(project, { chainId: 'HELLO', server: { kind: 'new' }, path: '/hello', method: 'post' });
    expect(refused).toMatchObject({ ok: false, reason: 'no-trigger-module' });
    const plan = planWebhook(project, {
      chainId: 'HELLO',
      server: { kind: 'new' },
      path: '/hello',
      method: 'post',
      module: SERVER_MODULE
    });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.declared).toEqual({ id: 'server_default', type: '@runnerty-trigger-server' });
    const after = applyResult(docs, plan.result);
    expect((after['config.json'].triggers as { id: string }[]).map(item => item.id)).toEqual([
      'schedule_default',
      'server_default'
    ]);
    expect((after['config.json'].general as { servers: { id: string }[] }).servers.map(item => item.id)).toEqual([
      'hooks'
    ]);
    expect(after['chains/hello.json'].triggers).toEqual([
      { id: 'server_default', server: { id: 'hooks', path: '/hello', method: 'post' } }
    ]);
  });

  it('refuses a route another chain listens on, a bad path and a server that is not there', () => {
    const project = buildProjectModel(documents());
    expect(
      planWebhook(project, {
        chainId: 'HELLO',
        server: { kind: 'existing', id: 'webhooks' },
        path: '/orders',
        method: 'post'
      })
    ).toMatchObject({ ok: false, reason: 'taken', chain: 'ORDERS' });
    expect(
      planWebhook(project, { chainId: 'HELLO', server: { kind: 'new' }, path: '/orders?x', method: 'post' })
    ).toMatchObject({ ok: false, reason: 'path' });
    expect(
      planWebhook(project, { chainId: 'HELLO', server: { kind: 'existing', id: 'nope' }, path: '/a', method: 'post' })
    ).toMatchObject({ ok: false, reason: 'no-server' });
  });
});

describe('the call', () => {
  const server = parseDocument(CONFIG).value as { general: { servers: Record<string, unknown>[] } };
  const webhooks = server.general.servers[0];

  it('names the env variables of the port and the api key, never a value', () => {
    const call = webhookCall(webhooks, { path: '/orders', method: 'post' }, { order_id: "A-1 'x'", quantity: 2 });
    expect(call.text).toBe(
      [
        `curl -X POST "http://127.0.0.1:\${WEBHOOK_PORT}/hooks/orders"`,
        `-H "x-api-key: $WEBHOOK_APIKEY"`,
        `-H 'content-type: application/json'`,
        `-d '{"order_id":"A-1 '\\''x'\\''","quantity":2}'`
      ].join(' \\\n  ')
    );
    expect(call.envNames).toEqual(['WEBHOOK_PORT', 'WEBHOOK_APIKEY']);
    expect(call.auth).toEqual({ kind: 'apikey-env', name: 'WEBHOOK_APIKEY' });
    expect(call.unknownAddress).toBe(false);
  });

  it('shows a placeholder for an api key written in config.json, and says when there is no key', () => {
    const literal = { id: 's', port: 8080, endpoint: '/e', apikey: 'super-secret-key' };
    const call = webhookCall(literal, { path: '/', method: 'all' }, {});
    expect(call.text).not.toContain('super-secret-key');
    expect(call.text).toContain('-H "x-api-key: <api key>"');
    expect(call.text).toContain('curl -X POST "http://127.0.0.1:8080/e"');
    expect(serverAuth({ id: 's', users: [{ user: 'a', password: 'b' }] })).toEqual({ kind: 'users' });
    expect(webhookCall({ id: 's', port: 1, users: [{ user: 'a' }] }, { path: '/', method: 'post' }, {}).text).toContain(
      '-u "<user>:<password>"'
    );
    expect(serverAuth({ id: 's', port: 1 })).toEqual({ kind: 'none' });
  });

  it('sends GET values in the query, and handles hosts, sockets and expressions', () => {
    const get = webhookCall(webhooks, { path: '/orders', method: 'get' }, { id: 'a&b', n: 3 });
    expect(get.text).toContain(`curl -G "http://127.0.0.1:\${WEBHOOK_PORT}/hooks/orders"`);
    expect(get.text).toContain(`--data-urlencode 'id=a&b'`);
    expect(get.text).toContain(`--data-urlencode 'n=3'`);
    expect(get.text).not.toContain('content-type');
    const any = webhookCall(
      { id: 's', host: '0.0.0.0', port: 9000, endpoint: '/' },
      { path: '/x', method: 'post' },
      {}
    );
    expect(any.text).toContain('"http://127.0.0.1:9000/x"');
    const odd = webhookCall({ id: 's', host: 'my$host', port: '@GV(port)' }, { path: '/x', method: 'post' }, {});
    expect(odd.text).toContain('"http://my\\$host:<port>/x"');
    expect(odd.unknownAddress).toBe(true);
    const envHost = webhookCall({ id: 's', host: '@ENV(HOOK_HOST)', port: 1 }, { path: '/x', method: 'post' }, {});
    expect(envHost.text).toContain('"http://${HOOK_HOST}:1/x"');
    expect(envHost.envNames).toEqual(['HOOK_HOST']);
    const socket = webhookCall(
      { id: 's', unix_socket: '/tmp/hooks.sock', endpoint: '/hooks' },
      { path: '/x', method: 'patch' },
      { a: 1 }
    );
    expect(socket.text).toContain('curl -X PATCH --unix-socket "/tmp/hooks.sock" "http://localhost/hooks/x"');
  });
});

describe('the body', () => {
  it('has a field per value the chain reads, keeps what was typed, and leaves out the engine values', () => {
    const reads = [{ name: 'order_id' }, { name: 'quantity' }, { name: 'CHAIN_ID' }];
    expect(exampleBody(reads)).toEqual({ order_id: '', quantity: '' });
    expect(exampleBody(reads, { quantity: 3, extra: 'x' })).toEqual({ order_id: '', quantity: 3, extra: 'x' });
  });

  it('becomes the custom values of a forced run (approximated: the query is text)', () => {
    expect(valuesOfRequest({ a: 1, b: true, c: { d: 1 }, PROCESS_ID: 'x' }, 'post')).toEqual({
      a: 1,
      b: true,
      c: { d: 1 }
    });
    expect(valuesOfRequest({ a: 1, b: true, c: 'x' }, 'GET')).toEqual({ a: '1', b: 'true', c: 'x' });
  });
});
