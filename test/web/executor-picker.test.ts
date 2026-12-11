import { describe, expect, it, vi } from 'vitest';
import type { CatalogModule, ModuleAddJob, ModuleCatalog, ModuleInfo } from '../../src/shared/api.ts';
import { applyEdits, parseDocument } from '../../src/shared/jsonedit.ts';
import { buildProjectModel, type ModuleRef, type ProjectDocument } from '../../src/shared/model/index.ts';
import type { ProjectOperationResult } from '../../src/shared/model/changes.ts';
import { moduleChoices, planModuleUse, suggestId } from '../../src/web/features/modules/module-use.ts';
import { createInstallFlow, type InstallDeps } from '../../src/web/features/modules/module-install.ts';

// ── A small project: config.json, plan.json and one chain file ──

const CONFIG = `{
  "executors": [
    { "id": "shell_default", "type": "@runnerty-executor-shell" },
    { "id": "http_default", "type": "@runnerty-executor-shell" }
  ],
  "notifiers": []
}
`;
const PLAN = `{ "chains": [{ "chain_path": "chains/orders.json" }] }
`;
const CHAIN = `{
  "id": "ORDERS",
  "processes": [
    { "id": "FETCH", "exec": { "id": "shell_default", "command": "curl -s https://example.com", "url": "kept" } },
    { "id": "REPORT", "depends_process": ["FETCH"], "exec": { "id": "shell_default", "command": "echo done" } }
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

/** The texts after a multi-file result (each list of edits applied in order to that file's text). */
function applyResult(docs: ProjectDocument[], result: ProjectOperationResult): Record<string, unknown> {
  if (!result.ok) throw new Error(result.message);
  const texts = Object.fromEntries(docs.map(doc => [doc.id, doc.text]));
  for (const change of result.changes)
    texts[change.fileId] = applyEdits(texts[change.fileId], change.edits, { prettierStable: true, eol: '\n' });
  return Object.fromEntries(Object.entries(texts).map(([id, text]) => [id, parseDocument(text).value]));
}

const HTTP: ModuleInfo = {
  name: '@runnerty/executor-http',
  type: '@runnerty-executor-http',
  kind: 'executor',
  version: '4.0.0-alpha.0',
  schema: {
    config: { type: 'object', properties: { id: {}, type: {}, token: {} } },
    params: { type: 'object', properties: { id: {}, url: {}, method: {} } }
  },
  sample: [{ id: 'http_default', type: '@runnerty-executor-http', token: '@ENV(HTTP_TOKEN)', timeout: 5000 }]
};
const SHELL: ModuleInfo = { ...HTTP, name: '@runnerty/executor-shell', type: '@runnerty-executor-shell', sample: [] };
const CONSOLE: ModuleInfo = {
  ...HTTP,
  name: '@runnerty/notifier-console',
  type: '@runnerty-notifier-console',
  kind: 'notifier',
  sample: []
};
const WAIT: ModuleInfo = { ...HTTP, name: '@runnerty/executor-wait', type: '@runnerty-executor-wait', sample: [] };

function official(name: string, title: string, extra: Partial<CatalogModule> = {}): CatalogModule {
  return {
    name,
    kind: 'executor',
    title,
    description: `${title} executor`,
    repository: `https://github.com/runnerty/${name.split('/')[1]}`,
    tags: [],
    majors: [3, 4],
    support: { tag: 'next', range: '^4.0.0-alpha.0', status: 'alpha' },
    installed: false,
    ...extra
  };
}

const CATALOG: ModuleCatalog = {
  major: 4,
  source: 'bundled',
  modules: [
    official('@runnerty/executor-s3', 'Amazon S3'),
    official('@runnerty/executor-http', 'HTTP'),
    official('@runnerty/executor-shell', 'Shell', { installed: true, installedVersion: '4.0.0-alpha.0' }),
    official('@runnerty/executor-postgres', 'PostgreSQL', { majors: [3], support: undefined }),
    official('@runnerty/executor-old', 'Old', { deprecated: 'Use another one.' }),
    official('@runnerty/notifier-mail', 'Mail', { kind: 'notifier' }),
    official('@runnerty/executor-wait', 'Wait')
  ]
};

const declared: ModuleRef[] = [
  { id: 'shell_default', type: '@runnerty-executor-shell', path: ['executors', 0] },
  { id: 'shell_other', type: '@runnerty-executor-shell', path: ['executors', 1] }
];

describe('the groups of the executor picker', () => {
  it('lists the declared executors, the installed modules not declared, then the official ones not installed', () => {
    const choices = moduleChoices('executor', declared, [WAIT, SHELL, CONSOLE, HTTP], CATALOG);
    expect(choices.declared.map(item => item.id)).toEqual(['shell_default', 'shell_other']);
    // Executor modules only, without the one config.json declares; by name.
    expect(choices.installed.map(module => module.name)).toEqual([
      '@runnerty/executor-http',
      '@runnerty/executor-wait'
    ]);
    // Executors with a version for this Runnerty, not installed (by the list or in node_modules), not deprecated.
    expect(choices.official.map(module => module.title)).toEqual(['Amazon S3']);
  });

  it('has no official group while the list is not loaded', () => {
    expect(moduleChoices('executor', declared, [SHELL], undefined).official).toEqual([]);
  });

  it('offers an official executor that is not in node_modules', () => {
    const choices = moduleChoices('executor', declared, [SHELL], CATALOG);
    expect(choices.installed).toEqual([]);
    expect(choices.official.map(module => module.name)).toEqual([
      '@runnerty/executor-s3',
      '@runnerty/executor-http',
      '@runnerty/executor-wait'
    ]);
  });
});

describe('declaring an installed executor and using it', () => {
  it('declares it from its sample with a free id and switches the process, keeping the params its schema has', () => {
    const docs = documents();
    const plan = planModuleUse(
      buildProjectModel(docs),
      HTTP,
      { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' },
      [HTTP]
    );
    if (!plan.ok) throw new Error(plan.message);
    // `http_default` (the sample's id) is taken by another executor.
    expect(plan.moduleId).toBe('http_2');
    expect(plan.envNames).toEqual(['HTTP_TOKEN']);
    const after = applyResult(docs, plan.result) as Record<string, { executors?: unknown[]; processes?: unknown[] }>;
    expect(after['config.json'].executors?.[2]).toEqual({
      id: 'http_2',
      type: '@runnerty-executor-http',
      token: '@ENV(HTTP_TOKEN)',
      timeout: 5000
    });
    expect(after['chains/orders.json'].processes?.[0]).toEqual({
      id: 'FETCH',
      exec: { id: 'http_2', url: 'kept' }
    });
    // The other process is left as it was.
    expect(after['chains/orders.json'].processes?.[1]).toMatchObject({ exec: { id: 'shell_default' } });
    expect(plan.result.changes.map(change => change.fileId)).toEqual(['config.json', 'chains/orders.json']);
  });

  it('adds a process with it after another one', () => {
    const docs = documents();
    const plan = planModuleUse(
      buildProjectModel(docs),
      HTTP,
      { kind: 'add', chainId: 'ORDERS', anchor: { kind: 'after', key: 'REPORT' } },
      [HTTP]
    );
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.processId).toBe('NEW_PROCESS');
    expect(plan.key).toBe('NEW_PROCESS');
    const after = applyResult(docs, plan.result) as Record<string, { processes?: unknown[] }>;
    expect(after['chains/orders.json'].processes?.[2]).toEqual({
      id: 'NEW_PROCESS',
      depends_process: ['REPORT'],
      exec: { id: 'http_2' }
    });
  });

  it('works when the plan is inline in config.json (both changes in one file)', () => {
    const config = `{
  "executors": [{ "id": "shell_default", "type": "@runnerty-executor-shell" }],
  "general": {
    "plan": { "chains": [{ "id": "INLINE", "processes": [{ "id": "A", "exec": { "id": "shell_default", "command": "x" } }] }] }
  }
}
`;
    const docs: ProjectDocument[] = [{ id: 'config.json', kind: 'config', text: config }];
    const plan = planModuleUse(buildProjectModel(docs), HTTP, { kind: 'switch', chainId: 'INLINE', processId: 'A' }, [
      HTTP
    ]);
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.moduleId).toBe('http_default');
    const after = applyResult(docs, plan.result) as Record<
      string,
      { executors: unknown[]; general: { plan: { chains: { processes: unknown[] }[] } } }
    >;
    expect(after['config.json'].executors).toHaveLength(2);
    expect(after['config.json'].general.plan.chains[0].processes[0]).toEqual({ id: 'A', exec: { id: 'http_default' } });
  });

  it('refuses when the process is not there any more', () => {
    const plan = planModuleUse(
      buildProjectModel(documents()),
      HTTP,
      { kind: 'switch', chainId: 'ORDERS', processId: 'GONE' },
      [HTTP]
    );
    expect(plan.ok).toBe(false);
  });

  it('proposes ids as the Config page does', () => {
    expect(suggestId(HTTP, [])).toBe('http_default');
    expect(suggestId(HTTP, ['http_default'])).toBe('http_2');
    expect(suggestId(WAIT, [])).toBe('wait_default');
  });
});

// ── The install flow, with the module-add job faked ──

function job(status: ModuleAddJob['status'], id = 'job1'): ModuleAddJob {
  return {
    id,
    name: '@runnerty/executor-http',
    command: 'runnerty add @runnerty/executor-http --without_scaffold',
    status,
    startedAt: '2026-12-11T10:00:00.000Z'
  };
}

function setup(options: { pending?: number; modules?: ModuleInfo[]; refuse?: string } = {}) {
  const docs = documents();
  let endListener: ((job: ModuleAddJob) => void) | null = null;
  const jobs = new Map<string, ModuleAddJob>();
  const deps = {
    addModule: vi.fn(async () => {
      if (options.refuse) throw new Error(options.refuse);
      const started = job('running');
      jobs.set(started.id, started);
      return started;
    }),
    jobOf: (id: string) => jobs.get(id),
    onJobEnd: (listener: (job: ModuleAddJob) => void) => {
      endListener = listener;
      return () => (endListener = null);
    },
    loadModules: vi.fn(async () => options.modules ?? [SHELL, HTTP]),
    project: () => buildProjectModel(docs),
    pendingCount: () => options.pending ?? 0,
    apply: vi.fn((result: ProjectOperationResult) => result),
    label: (id: string, process: string) => `Use ${id} in ${process}`,
    notify: vi.fn(),
    wait: async () => undefined,
    listTries: 2
  } satisfies InstallDeps;
  const flow = createInstallFlow(deps);
  const end = (status: 'done' | 'failed') => {
    const ended = { ...job(status), endedAt: '2026-12-11T10:01:00.000Z' };
    jobs.set(ended.id, ended);
    endListener?.(ended);
  };
  const module = CATALOG.modules.find(item => item.name === '@runnerty/executor-http')!;
  return { flow, deps, end, module, docs, state: () => flow.store.getState() };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('installing an official executor from the picker', () => {
  it('asks first: nothing is installed until the user confirms', () => {
    const { flow, deps, module, state } = setup();
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    expect(state()).toMatchObject({ phase: 'confirm', open: true, module });
    expect(deps.addModule).not.toHaveBeenCalled();
  });

  it('does nothing on cancel', () => {
    const { flow, deps, module, state } = setup();
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    flow.cancel();
    expect(state()).toMatchObject({ phase: 'idle', open: false, module: null });
    expect(deps.addModule).not.toHaveBeenCalled();
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it('does not start while there are unsaved changes', async () => {
    const { flow, deps, module, state } = setup({ pending: 2 });
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    await flow.confirm();
    expect(deps.addModule).not.toHaveBeenCalled();
    expect(state().phase).toBe('confirm');
  });

  it('installs on confirm, then declares the executor and switches the process', async () => {
    const { flow, deps, end, module, docs, state } = setup();
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    await flow.confirm();
    expect(deps.addModule).toHaveBeenCalledWith({ name: '@runnerty/executor-http', scaffold: false });
    expect(state()).toMatchObject({ phase: 'running', jobId: 'job1' });
    expect(deps.apply).not.toHaveBeenCalled();

    end('done');
    await settle();
    expect(deps.loadModules).toHaveBeenCalled();
    expect(deps.apply).toHaveBeenCalledTimes(1);
    const [result, label] = deps.apply.mock.calls[0] as unknown as [ProjectOperationResult, string];
    expect(label).toBe('Use http_2 in FETCH');
    const after = applyResult(docs, result) as Record<
      string,
      { executors?: { id: string }[]; processes?: { exec: { id: string } }[] }
    >;
    expect(after['config.json'].executors?.map(item => item.id)).toEqual(['shell_default', 'http_default', 'http_2']);
    expect(after['chains/orders.json'].processes?.[0].exec.id).toBe('http_2');
    expect(state()).toMatchObject({
      phase: 'done',
      outcome: { moduleId: 'http_2', processId: 'FETCH', envNames: ['HTTP_TOKEN'] }
    });
    expect(deps.notify).not.toHaveBeenCalled();
  });

  it('declares nothing when the install fails, and keeps the log to show', async () => {
    const { flow, deps, end, module, state } = setup();
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    await flow.confirm();
    end('failed');
    await settle();
    expect(state()).toMatchObject({ phase: 'failed', jobId: 'job1' });
    expect(deps.loadModules).not.toHaveBeenCalled();
    expect(deps.apply).not.toHaveBeenCalled();
    // Try again goes back to the confirmation.
    flow.retry();
    expect(state()).toMatchObject({ phase: 'confirm', jobId: undefined });
  });

  it('shows the refusal of the server and stays in the confirmation', async () => {
    const { flow, deps, module, state } = setup({ refuse: 'A module is being added already.' });
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    await flow.confirm();
    expect(state()).toMatchObject({ phase: 'confirm', error: 'A module is being added already.' });
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it('declares nothing when the project does not list the installed module', async () => {
    const { flow, deps, end, module, state } = setup({ modules: [SHELL] });
    flow.request(module, { kind: 'switch', chainId: 'ORDERS', processId: 'FETCH' });
    await flow.confirm();
    end('done');
    await settle();
    expect(deps.loadModules).toHaveBeenCalledTimes(2);
    expect(deps.apply).not.toHaveBeenCalled();
    expect(state().phase).toBe('failed');
    expect(state().error).toContain('@runnerty/executor-http');
  });

  it('goes on while the dialog is hidden, and tells when it ends', async () => {
    const { flow, deps, end, module, state } = setup();
    flow.request(module, { kind: 'add', chainId: 'ORDERS', anchor: { kind: 'chain' } });
    await flow.confirm();
    flow.setOpen(false);
    expect(state()).toMatchObject({ phase: 'running', open: false });
    end('done');
    await settle();
    expect(deps.apply).toHaveBeenCalledTimes(1);
    expect(deps.notify).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ phase: 'done', outcome: { processId: 'NEW_PROCESS', key: 'NEW_PROCESS' } });
  });
});
