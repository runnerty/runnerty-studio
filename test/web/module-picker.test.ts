import { describe, expect, it, vi } from 'vitest';
import type { CatalogModule, ModuleAddJob, ModuleCatalog, ModuleInfo } from '../../src/shared/api.ts';
import { applyEdits, parseDocument } from '../../src/shared/jsonedit.ts';
import { buildProjectModel, type ModuleRef, type ProjectDocument } from '../../src/shared/model/index.ts';
import type { ProjectOperationResult } from '../../src/shared/model/changes.ts';
import { moduleChoices, planModuleUse, type ModuleTarget } from '../../src/web/features/modules/module-use.ts';
import {
  createInstallFlow,
  packageConfirmed,
  type InstallDeps
} from '../../src/web/features/modules/module-install.ts';

// The pickers of notifiers and triggers (the same flow as the executor picker, by kind), the HTTP server a server
// trigger needs, and a package outside the official list (installed only when confirmed, declared only when it is a
// module of the picker's kind).

const CONFIG = `{
  "triggers": [{ "id": "schedule_default", "type": "@runnerty-trigger-schedule" }],
  "executors": [{ "id": "shell_default", "type": "@runnerty-executor-shell" }],
  "notifiers": [{ "id": "console_default", "type": "@runnerty-notifier-console" }]
}
`;
const PLAN = `{ "chains": [{ "chain_path": "chains/orders.json" }] }
`;
const CHAIN = `{
  "id": "ORDERS",
  "triggers": [{ "id": "schedule_default", "schedule_interval": "0 6 * * *" }],
  "notifications": { "on_fail": [{ "id": "console_default", "mode": "error", "message": "failed" }] },
  "defaults_processes": { "notifications": { "on_end": [{ "id": "console_default", "message": "ok" }] } },
  "processes": [
    {
      "id": "FETCH",
      "exec": { "id": "shell_default", "command": "echo hi" },
      "notifications": { "on_fail": [{ "id": "console_default", "message": "FETCH failed", "mode": "error" }] }
    }
  ]
}
`;

function documents(config = CONFIG): ProjectDocument[] {
  return [
    { id: 'config.json', kind: 'config', text: config },
    { id: 'plan.json', kind: 'plan', text: PLAN },
    { id: 'chains/orders.json', kind: 'chain', text: CHAIN }
  ];
}

/** The values after a multi-file result (each list of edits applied in order to that file's text). */
function applyResult(docs: ProjectDocument[], result: ProjectOperationResult): Record<string, Record<string, unknown>> {
  if (!result.ok) throw new Error(result.message);
  const texts = Object.fromEntries(docs.map(doc => [doc.id, doc.text]));
  for (const change of result.changes)
    texts[change.fileId] = applyEdits(texts[change.fileId], change.edits, { prettierStable: true, eol: '\n' });
  return Object.fromEntries(
    Object.entries(texts).map(([id, text]) => [id, parseDocument(text).value as Record<string, unknown>])
  );
}

const MAIL: ModuleInfo = {
  name: '@runnerty/notifier-mail',
  type: '@runnerty-notifier-mail',
  kind: 'notifier',
  version: '4.0.0-alpha.0',
  schema: {
    config: { type: 'object', properties: { id: {}, type: {}, transport: {} } },
    params: { type: 'object', properties: { id: {}, to: {}, subject: {}, message: {} } }
  },
  sample: [{ id: 'mail_default', type: '@runnerty-notifier-mail', transport: '@ENV(MAIL_TRANSPORT)' }]
};
const CONSOLE: ModuleInfo = { ...MAIL, name: '@runnerty/notifier-console', type: '@runnerty-notifier-console' };
const SERVER: ModuleInfo = {
  name: '@runnerty/trigger-server',
  type: '@runnerty-trigger-server',
  kind: 'trigger',
  version: '4.0.0-alpha.0',
  schema: {
    config: { type: 'object', properties: { id: {}, type: {} } },
    params: { type: 'object', properties: { id: {}, server: {}, calendars: {} } }
  }
};
const IMMEDIATE: ModuleInfo = {
  ...SERVER,
  name: '@runnerty/trigger-immediate',
  type: '@runnerty-trigger-immediate',
  schema: { config: { type: 'object' }, params: { type: 'object', properties: { id: {} } } }
};
const SHELL: ModuleInfo = {
  ...MAIL,
  name: '@runnerty/executor-shell',
  type: '@runnerty-executor-shell',
  kind: 'executor'
};

function official(name: string, title: string, kind: CatalogModule['kind'], extra: Partial<CatalogModule> = {}) {
  return {
    name,
    kind,
    title,
    description: `${title} ${kind}`,
    repository: `https://github.com/runnerty/${name.split('/')[1]}`,
    tags: [],
    majors: [3, 4],
    support: { tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' },
    installed: false,
    ...extra
  } satisfies CatalogModule;
}

const CATALOG: ModuleCatalog = {
  major: 4,
  source: 'bundled',
  modules: [
    official('@runnerty/notifier-mail', 'Mail', 'notifier'),
    official('@runnerty/notifier-slack', 'Slack', 'notifier', { majors: [3], support: undefined }),
    official('@runnerty/notifier-console', 'Console', 'notifier', { installed: true }),
    official('@runnerty/trigger-server', 'Server', 'trigger'),
    official('@runnerty/trigger-immediate', 'Immediate', 'trigger'),
    official('@runnerty/executor-http', 'HTTP', 'executor')
  ]
};

describe('the groups of the notifier and trigger pickers', () => {
  const notifiers: ModuleRef[] = [{ id: 'console_default', type: '@runnerty-notifier-console', path: [] }];
  const triggers: ModuleRef[] = [{ id: 'schedule_default', type: '@runnerty-trigger-schedule', path: [] }];

  it('lists the declared notifiers, the installed ones not declared, then the official ones not installed', () => {
    const choices = moduleChoices('notifier', notifiers, [CONSOLE, MAIL, SHELL, SERVER], CATALOG);
    expect(choices.declared.map(item => item.id)).toEqual(['console_default']);
    expect(choices.installed.map(module => module.name)).toEqual(['@runnerty/notifier-mail']);
    // Mail is installed now; Slack has no version for Runnerty 4; Console is installed.
    expect(choices.official).toEqual([]);
    expect(moduleChoices('notifier', notifiers, [CONSOLE], CATALOG).official.map(module => module.title)).toEqual([
      'Mail'
    ]);
  });

  it('lists triggers of their own kind only', () => {
    const choices = moduleChoices('trigger', triggers, [CONSOLE, MAIL, SERVER], CATALOG);
    expect(choices.installed.map(module => module.name)).toEqual(['@runnerty/trigger-server']);
    expect(choices.official.map(module => module.title)).toEqual(['Immediate']);
  });
});

describe('declaring a notifier and using it in a notification', () => {
  const cases: [string, (string | number)[]][] = [
    ['of a process', ['processes', 0, 'notifications', 'on_fail', 0]],
    ['of the chain', ['notifications', 'on_fail', 0]],
    ['of the defaults of the processes', ['defaults_processes', 'notifications', 'on_end', 0]]
  ];
  for (const [what, path] of cases) {
    it(`a notification ${what}: declared from the sample, params kept where the schema has them`, () => {
      const docs = documents();
      const plan = planModuleUse(buildProjectModel(docs), MAIL, { kind: 'notification', chainId: 'ORDERS', path }, [
        MAIL
      ]);
      if (!plan.ok) throw new Error(plan.message);
      expect(plan.moduleId).toBe('mail_default');
      expect(plan.envNames).toEqual(['MAIL_TRANSPORT']);
      const after = applyResult(docs, plan.result);
      expect((after['config.json'].notifiers as unknown[]).at(-1)).toEqual({
        id: 'mail_default',
        type: '@runnerty-notifier-mail',
        transport: '@ENV(MAIL_TRANSPORT)'
      });
      let value: unknown = after['chains/orders.json'];
      for (const segment of path) value = (value as Record<string | number, unknown>)[segment];
      // `mode` is console's: mail's schema has no such param.
      expect(value).toEqual({ id: 'mail_default', message: expect.any(String) });
    });
  }

  it('refuses when the notification is not there any more', () => {
    const plan = planModuleUse(
      buildProjectModel(documents()),
      MAIL,
      { kind: 'notification', chainId: 'ORDERS', path: ['notifications', 'on_end', 0] },
      [MAIL]
    );
    expect(plan.ok).toBe(false);
  });
});

describe('declaring a trigger and using it in a chain', () => {
  it('switches a trigger, or adds one', () => {
    const docs = documents();
    const project = buildProjectModel(docs);
    const switched = planModuleUse(project, IMMEDIATE, { kind: 'trigger', chainId: 'ORDERS', index: 0 }, [IMMEDIATE]);
    if (!switched.ok) throw new Error(switched.message);
    expect(applyResult(docs, switched.result)['chains/orders.json'].triggers).toEqual([{ id: 'immediate_default' }]);
    const added = planModuleUse(project, IMMEDIATE, { kind: 'trigger', chainId: 'ORDERS', index: null }, [IMMEDIATE]);
    if (!added.ok) throw new Error(added.message);
    expect(applyResult(docs, added.result)['chains/orders.json'].triggers).toEqual([
      { id: 'schedule_default', schedule_interval: '0 6 * * *' },
      { id: 'immediate_default' }
    ]);
  });

  it('the server trigger: adds an HTTP server to general.servers when there is none, in the same change', () => {
    const docs = documents();
    const plan = planModuleUse(buildProjectModel(docs), SERVER, { kind: 'trigger', chainId: 'ORDERS', index: null }, [
      SERVER
    ]);
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.server).toBe('hooks');
    expect(plan.envNames).toEqual(['HOOKS_PORT', 'HOOKS_APIKEY']);
    // One undoable change: the declaration and the server in config.json, the trigger in the chain.
    expect(plan.result.changes.map(change => change.fileId)).toEqual([
      'config.json',
      'config.json',
      'chains/orders.json'
    ]);
    const after = applyResult(docs, plan.result);
    expect((after['config.json'].triggers as unknown[]).at(-1)).toEqual({
      id: 'server_default',
      type: '@runnerty-trigger-server'
    });
    expect(after['config.json'].general).toEqual({
      servers: [
        { id: 'hooks', host: '127.0.0.1', port: '@ENV(HOOKS_PORT)', endpoint: '/hooks', apikey: '@ENV(HOOKS_APIKEY)' }
      ]
    });
    expect((after['chains/orders.json'].triggers as unknown[]).at(-1)).toEqual({
      id: 'server_default',
      server: { id: 'hooks', path: '/', method: 'post' }
    });
  });

  it('the server trigger: uses the server the config has, and adds none', () => {
    const config = CONFIG.replace(
      '"triggers"',
      '"general": { "servers": [{ "id": "webhooks", "port": 8080, "endpoint": "/hooks" }] },\n  "triggers"'
    );
    const docs = documents(config);
    const plan = planModuleUse(buildProjectModel(docs), SERVER, { kind: 'trigger', chainId: 'ORDERS', index: 0 }, [
      SERVER
    ]);
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.server).toBeUndefined();
    expect(plan.result.changes).toHaveLength(2);
    const after = applyResult(docs, plan.result);
    expect((after['config.json'].general as { servers: unknown[] }).servers).toHaveLength(1);
    expect((after['chains/orders.json'].triggers as unknown[])[0]).toEqual({
      id: 'server_default',
      server: { id: 'webhooks', path: '/', method: 'post' }
    });
  });
});

// ── The install flow, with the module-add job faked ──

function setup(options: { pending?: number; modules?: ModuleInfo[]; jobName?: string } = {}) {
  const docs = documents();
  let endListener: ((job: ModuleAddJob) => void) | null = null;
  const name = options.jobName ?? '@acme/notifier-pager';
  const job = (status: ModuleAddJob['status']): ModuleAddJob => ({
    id: 'job1',
    name,
    spec: `${name}@1.0.0`,
    command: `runnerty add ${name}@1.0.0 --without_scaffold`,
    status,
    startedAt: '2026-12-11T10:00:00.000Z'
  });
  const deps = {
    addModule: vi.fn(async () => job('running')),
    addPackage: vi.fn(async () => job('running')),
    jobOf: () => undefined,
    onJobEnd: (listener: (job: ModuleAddJob) => void) => {
      endListener = listener;
      return () => (endListener = null);
    },
    loadModules: vi.fn(async () => options.modules ?? []),
    project: () => buildProjectModel(docs),
    pendingCount: () => options.pending ?? 0,
    apply: vi.fn((result: ProjectOperationResult) => result),
    label: (id: string, where: string) => `Use ${id} in ${where}`,
    notify: vi.fn(),
    wait: async () => undefined,
    listTries: 2
  } satisfies InstallDeps;
  const flow = createInstallFlow(deps);
  const end = (status: 'done' | 'failed') => endListener?.({ ...job(status), endedAt: '2026-12-11T10:01:00.000Z' });
  return { flow, deps, end, docs, state: () => flow.store.getState() };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const PAGER: ModuleInfo = {
  ...MAIL,
  name: '@acme/notifier-pager',
  type: '@acme-notifier-pager',
  sample: [{ id: 'pager_default', type: '@acme-notifier-pager', token: '@ENV(PAGER_TOKEN)' }]
};
const NOTIFICATION: ModuleTarget = {
  kind: 'notification',
  chainId: 'ORDERS',
  path: ['processes', 0, 'notifications', 'on_fail', 0]
};

describe('a package outside the official list', () => {
  it('is installable only once its metadata is shown for the spec written and its name is typed exactly', () => {
    const metadata = { name: '@acme/notifier-pager' };
    const base = { spec: '@acme/notifier-pager', shownSpec: '@acme/notifier-pager', metadata };
    expect(packageConfirmed({ ...base, typed: '@acme/notifier-pager' })).toBe(true);
    expect(packageConfirmed({ ...base, spec: ' @acme/notifier-pager ', typed: '@acme/notifier-pager' })).toBe(true);
    for (const typed of ['', '@acme/notifier-page', '@ACME/notifier-pager', ' @acme/notifier-pager', 'notifier-pager'])
      expect(packageConfirmed({ ...base, typed }), typed).toBe(false);
    expect(packageConfirmed({ ...base, metadata: undefined, typed: '@acme/notifier-pager' })).toBe(false);
    expect(packageConfirmed({ ...base, spec: '@acme/notifier-pager@2.0.0', typed: '@acme/notifier-pager' })).toBe(
      false
    );
  });

  it('asks first, never starts with unsaved changes, and sends the spec shown with the name typed', async () => {
    const pending = setup({ pending: 1 });
    pending.flow.requestPackage(NOTIFICATION);
    expect(pending.state()).toMatchObject({ phase: 'confirm', open: true, other: {}, module: null });
    await pending.flow.confirmPackage('@acme/notifier-pager', '@acme/notifier-pager');
    expect(pending.deps.addPackage).not.toHaveBeenCalled();

    const { flow, deps, end, docs, state } = setup({ modules: [PAGER] });
    flow.requestPackage(NOTIFICATION);
    await flow.confirmPackage('@acme/notifier-pager', '@acme/notifier-pager');
    expect(deps.addPackage).toHaveBeenCalledWith({ spec: '@acme/notifier-pager', confirm: '@acme/notifier-pager' });
    expect(deps.addModule).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'running', other: { spec: '@acme/notifier-pager' } });
    end('done');
    await settle();
    // A notifier module: declared from its sample and used in the notification.
    expect(state()).toMatchObject({ phase: 'done', outcome: { moduleId: 'pager_default', envNames: ['PAGER_TOKEN'] } });
    const [result, label] = deps.apply.mock.calls[0] as unknown as [ProjectOperationResult, string];
    expect(label).toBe('Use pager_default in ORDERS');
    const after = applyResult(docs, result);
    expect((after['config.json'].notifiers as { id: string }[]).map(item => item.id)).toEqual([
      'console_default',
      'pager_default'
    ]);
  });

  it('when it is not a Runnerty module, it stays installed and nothing is declared', async () => {
    const { flow, deps, end, state } = setup({ modules: [] });
    flow.requestPackage(NOTIFICATION);
    await flow.confirmPackage('@acme/notifier-pager', '@acme/notifier-pager');
    end('done');
    await settle();
    expect(deps.loadModules).toHaveBeenCalledTimes(2);
    expect(deps.apply).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'done', outcome: { unused: 'not-module' } });
  });

  it('a module of another kind is not used in the picker, and from the Modules page it is only installed', async () => {
    const executor: ModuleInfo = { ...PAGER, kind: 'executor' };
    const picker = setup({ modules: [executor] });
    picker.flow.requestPackage(NOTIFICATION);
    await picker.flow.confirmPackage('@acme/notifier-pager', '@acme/notifier-pager');
    picker.end('done');
    await settle();
    expect(picker.deps.apply).not.toHaveBeenCalled();
    expect(picker.state()).toMatchObject({ phase: 'done', outcome: { unused: 'other-kind', installed: executor } });

    const page = setup({ modules: [PAGER] });
    page.flow.requestPackage({ kind: 'none' });
    await page.flow.confirmPackage('@acme/notifier-pager', '@acme/notifier-pager');
    page.end('done');
    await settle();
    expect(page.deps.apply).not.toHaveBeenCalled();
    expect(page.state()).toMatchObject({ phase: 'done', outcome: { unused: 'no-target', installed: PAGER } });
  });

  it('an official notifier that the project does not list after installing it is not declared', async () => {
    const { flow, deps, end, state } = setup({ modules: [SHELL], jobName: '@runnerty/notifier-mail' });
    flow.request(CATALOG.modules[0], NOTIFICATION);
    await flow.confirm();
    expect(deps.addModule).toHaveBeenCalledWith({ name: '@runnerty/notifier-mail', scaffold: false });
    end('done');
    await settle();
    expect(deps.apply).not.toHaveBeenCalled();
    expect(state().phase).toBe('failed');
    expect(state().error).toContain('notifier');
  });

  it('an official module with nothing to use it in (the webhook wizard) is installed only', async () => {
    const { flow, deps, end, state } = setup({ modules: [SERVER], jobName: '@runnerty/trigger-server' });
    const server = official('@runnerty/trigger-server', 'Server', 'trigger');
    flow.request(server, { kind: 'none' });
    await flow.confirm();
    expect(deps.addModule).toHaveBeenCalledWith({ name: '@runnerty/trigger-server', scaffold: false });
    end('done');
    await settle();
    expect(deps.apply).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: 'done', outcome: { unused: 'no-target', installed: SERVER } });
  });
});
