import { describe, expect, it } from 'vitest';
import { buildProjectModel, normalize, type ProjectDocument } from '../../src/shared/model/index.ts';
import { DEMO, projectDocuments } from './helpers.ts';

describe('project model', () => {
  it('reads the demo', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    expect(project.problems).toEqual([]);
    expect(project.plan).toEqual({ fileId: 'plan.json', path: [], source: 'file' });
    expect(project.chains.map(chain => [chain.id, chain.fileId, chain.path, chain.planIndex, chain.writable])).toEqual([
      ['ORDERS_PIPELINE', 'chains/orders-pipeline.json', [], 0, true],
      ['CUSTOMER_SEGMENTS', 'chains/customer-segments.json', [], 1, true],
      ['STOCK_ALERTS', 'chains/stock-alerts.json', [], 2, true],
      ['RETRIES_AND_TIMEOUTS', 'chains/retries-and-timeouts.json', [], 3, true],
      ['WEBHOOK_NEW_ORDER', 'chains/webhook-new-order.json', [], 4, true],
      ['DEMO_RESET', 'chains/demo-reset.json', [], 5, true]
    ]);
    const config = project.config;
    expect(config.executors.map(module => `${module.id}=${module.type}`)).toEqual([
      'shell_default=@runnerty-executor-shell',
      'wait_default=@runnerty-executor-wait',
      'js_default=@runnerty-executor-js',
      'json2csv_default=@runnerty-executor-json2csv',
      'mysql_shop=@runnerty-executor-mysql'
    ]);
    expect(config.executors[4].path).toEqual(['executors', 4]);
    expect(config.notifiers.map(module => module.id)).toEqual(['console_default']);
    expect(config.triggers.map(module => module.id)).toEqual(['schedule_default', 'server_default']);
    expect(config.globalValues.map(value => [value.name, value.value])).toEqual([
      ['shop_currency', 'EUR'],
      ['shop_max_auto_amount', '1000']
    ]);
    expect(config.queues).toEqual([
      {
        name: 'shop_db',
        concurrency: 1,
        usedBy: ['ORDERS_PIPELINE', 'STOCK_ALERTS', 'DEMO_RESET'],
        path: ['general', 'queues', 'concurrency', 'shop_db']
      }
    ]);
    expect(config.servers).toEqual([
      { id: 'webhooks', endpoint: '/hooks', port: '@ENV(WEBHOOK_PORT)', path: ['general', 'servers', 0] }
    ]);
    expect(Object.keys(config.defaults.process as object)).toEqual(['notifications']);
    expect(project.tests).toEqual([
      { fileId: 'tests/customer-segments.test.json', chains: ['CUSTOMER_SEGMENTS'] },
      { fileId: 'tests/orders-pipeline.test.json', chains: ['ORDERS_PIPELINE'] },
      { fileId: 'tests/retries-and-timeouts.test.json', chains: ['RETRIES_AND_TIMEOUTS'] }
    ]);
  });

  it('inline chains, chain_path from the plan folder, a wrapped config with its plan inside', () => {
    const documents: ProjectDocument[] = [
      { id: 'config.json', kind: 'config', text: '{}' },
      {
        id: 'plans/plan.json',
        kind: 'plan',
        text: JSON.stringify({
          chains: [{ chain_path: 'chains/a.json' }, { id: 'INLINE', processes: [] }, { chain_path: '../shared/b.json' }]
        })
      },
      { id: 'plans/chains/a.json', kind: 'chain', text: '{ "id": "A", "processes": [] }' },
      { id: 'shared/b.json', kind: 'chain', text: '{ "id": "B", "processes": [] }' }
    ];
    const project = buildProjectModel(documents);
    expect(project.problems).toEqual([]);
    expect(project.chains.map(chain => [chain.id, chain.fileId, chain.path])).toEqual([
      ['A', 'plans/chains/a.json', []],
      ['INLINE', 'plans/plan.json', ['chains', 1]],
      ['B', 'shared/b.json', []]
    ]);
    const wrapped = buildProjectModel([
      {
        id: 'config.json',
        kind: 'config',
        text: JSON.stringify({
          config: { general: { plan: { chains: [{ id: 'C', processes: [] }] } }, executors: [{ id: 'x', type: 't' }] }
        })
      }
    ]);
    expect(wrapped.plan).toEqual({ fileId: 'config.json', path: ['config', 'general', 'plan'], source: 'config' });
    expect(wrapped.chains[0]).toMatchObject({
      id: 'C',
      fileId: 'config.json',
      path: ['config', 'general', 'plan', 'chains', 0]
    });
    expect(wrapped.config.executors[0].path).toEqual(['config', 'executors', 0]);
  });

  it('reports problems instead of throwing', () => {
    const project = buildProjectModel([
      { id: 'config.json', kind: 'config', text: '{ "a": 1, }' },
      {
        id: 'plan.json',
        kind: 'plan',
        text: JSON.stringify({
          chains: [
            { chain_path: 'chains/missing.json' },
            { chain_path: '@ENV(CHAIN)' },
            { chain_path: 'chains/dup.json' },
            { id: 'D', processes: [] }
          ]
        })
      },
      { id: 'chains/dup.json', kind: 'chain', text: '{ "id": "D", "id": "D" }' }
    ]);
    expect(project.problems.map(problem => problem.code)).toEqual([
      'unreadable-file',
      'duplicate-keys',
      'missing-chain-file',
      'chain-path-expression',
      'duplicate-chain-id'
    ]);
    expect(project.chains.map(chain => [chain.id, chain.writable])).toEqual([
      ['D', false],
      ['D', true]
    ]);
    expect(buildProjectModel([]).problems.map(problem => problem.code)).toEqual(['no-config', 'no-plan']);
  });

  it('normalizes paths', () => {
    expect(normalize('./a//b/../c.json')).toBe('a/c.json');
    expect(normalize('plans/../chains/x.json')).toBe('chains/x.json');
  });
});
