import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ValidateResult } from '../../src/shared/api.ts';
import { applyEdits } from '../../src/shared/jsonedit.ts';
import {
  addConfigDeclaration,
  addGlobalGroup,
  buildProjectModel,
  configDocument,
  configReferences,
  globalValues,
  removeConfigDeclaration,
  removeGlobalGroup,
  removeGlobalValue,
  renameConfigId,
  renameGlobalGroup,
  renameGlobalValue,
  setConfigField,
  setField,
  setGlobalValue,
  updateConfigDeclaration,
  type ConfigDocument,
  type OperationResult,
  type ProjectOperationResult
} from '../../src/shared/model/index.ts';
import {
  applyProjectResult,
  DEMO,
  prettierFormat,
  projectDocuments,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

const STABLE = { prettierStable: true, eol: '\n' as const };

function ok<T extends OperationResult | ProjectOperationResult>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result as Extract<T, { ok: true }>;
}

const errors = (folder: string): unknown[] =>
  runnerty<ValidateResult>(folder, ['validate', '--json']).diagnostics.filter(item => item.level === 'error');

let folders: string[] = [];
const temp = (): string => {
  const folder = tempProject(DEMO);
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of folders) removeTemp(folder);
  folders = [];
});

const demoConfig = (): ConfigDocument => configDocument(buildProjectModel(projectDocuments(DEMO)))!;
const applied = (doc: ConfigDocument, result: OperationResult): Record<string, any> =>
  JSON.parse(applyEdits(doc.text, ok(result).edits, STABLE));

describe('declarations', () => {
  it('adds an executor, a chain uses it: validate clean', async () => {
    const folder = temp();
    const documents = projectDocuments(folder);
    const doc = configDocument(buildProjectModel(documents))!;
    const result = ok(addConfigDeclaration(doc, 'executor', { type: '@runnerty-executor-shell', id: 'shell_extra' }));
    const text = await prettierFormat(applyEdits(doc.text, result.edits, STABLE), 'config.json');
    expect(JSON.parse(text).executors.at(-1)).toEqual({ id: 'shell_extra', type: '@runnerty-executor-shell' });
    fs.writeFileSync(path.join(folder, 'config.json'), text);
    const chain = documents.find(item => item.id === 'chains/demo-reset.json')!;
    const use = ok(
      setField({ fileId: chain.id, text: chain.text, path: [] }, ['sequence', 2, 'exec'], {
        id: 'shell_extra',
        command: 'echo runs'
      })
    );
    fs.writeFileSync(
      path.join(folder, chain.id),
      await prettierFormat(applyEdits(chain.text, use.edits, STABLE), chain.id)
    );
    expect(errors(folder)).toEqual([]);
  });

  it('refuses a duplicate or invalid id and a declaration without type', () => {
    const doc = demoConfig();
    expect(addConfigDeclaration(doc, 'executor', { id: 'mysql_shop', type: 'x' })).toMatchObject({
      reason: 'duplicate-id'
    });
    expect(addConfigDeclaration(doc, 'notifier', { id: 'a b', type: 'x' })).toMatchObject({ reason: 'invalid-id' });
    expect(addConfigDeclaration(doc, 'trigger', { id: 't' })).toMatchObject({ reason: 'invalid-value' });
  });

  it('updates the params of a declaration, keeping id and type first', () => {
    const doc = demoConfig();
    const value = applied(
      doc,
      updateConfigDeclaration(doc, 'executor', 'js_default', { type: '@runnerty-executor-js', timeout: '1m' })
    );
    expect(value.executors[2]).toEqual({ id: 'js_default', type: '@runnerty-executor-js', timeout: '1m' });
    expect(updateConfigDeclaration(doc, 'executor', 'js_default', { id: 'js', type: 'x' })).toMatchObject({
      reason: 'protected-field'
    });
  });

  it('a used declaration is not removed: the list of what uses it', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const refused = removeConfigDeclaration(project, 'executor', 'mysql_shop');
    expect(refused).toMatchObject({ ok: false, reason: 'in-use' });
    if (refused.ok) return;
    expect(refused.uses?.length).toBe(12);
    expect(refused.uses?.[0]).toMatchObject({
      fileId: 'chains/orders-pipeline.json',
      chain: 'ORDERS_PIPELINE',
      process: 'GET_PENDING',
      what: 'exec.id',
      line: 32
    });
    expect(refused.uses?.map(use => use.process)).toContain('PER_ORDER/SAVE');
    const documents = projectDocuments(DEMO).map(item =>
      item.kind === 'config'
        ? {
            ...item,
            text: item.text.replace(
              '"executors": [',
              '"executors": [{ "id": "unused", "type": "@runnerty-executor-shell" }, '
            )
          }
        : item
    );
    const doc = configDocument(buildProjectModel(documents))!;
    const value = applied(doc, removeConfigDeclaration(buildProjectModel(documents), 'executor', 'unused'));
    expect(value.executors.map((item: { id: string }) => item.id)).toEqual([
      'shell_default',
      'wait_default',
      'js_default',
      'json2csv_default',
      'mysql_shop'
    ]);
  });

  it('configReferences of a notifier: chains, processes, defaults of the config, tests', () => {
    const documents = projectDocuments(DEMO);
    documents.push({
      id: 'tests/notified.test.json',
      kind: 'test',
      text: JSON.stringify({ chain: 'DEMO_RESET', expect: { notifications: [{ notifier: 'console_default' }] } })
    });
    const uses = configReferences(buildProjectModel(documents), 'notifier', 'console_default');
    const files = new Set(uses.map(use => use.fileId));
    expect(files).toEqual(
      new Set([
        'config.json',
        'tests/notified.test.json',
        ...documents.filter(item => item.kind === 'chain').map(item => item.id)
      ])
    );
    expect(uses.filter(use => use.fileId === 'config.json').map(use => use.what)).toEqual([
      'defaults.chain.notifications.on_fail[0]',
      'defaults.process.notifications.on_fail[0]'
    ]);
    expect(uses.find(use => use.fileId === 'tests/notified.test.json')?.what).toBe('expect.notifications[0].notifier');
  });
});

describe('renameConfigId', () => {
  it('mysql_shop → mysql_main everywhere: validate clean and runnerty test 9/9', async () => {
    const folder = temp();
    const documents = projectDocuments(folder);
    const result = ok(renameConfigId(buildProjectModel(documents), 'executor', 'mysql_shop', 'mysql_main'));
    expect(result.preview.length).toBe(13);
    const texts = await applyProjectResult(documents, result, folder);
    for (const text of texts.values()) expect(text).not.toMatch(/mysql_shop/);
    expect(errors(folder)).toEqual([]);
    const run = runnerty<{ passed: number; failed: number }>(folder, ['test', '--json']);
    expect([run.passed, run.failed]).toEqual([9, 0]);
  });

  it('a notifier (chains, defaults) and a trigger', async () => {
    const folder = temp();
    let documents = projectDocuments(folder);
    await applyProjectResult(
      documents,
      ok(renameConfigId(buildProjectModel(documents), 'notifier', 'console_default', 'console')),
      folder
    );
    documents = projectDocuments(folder);
    await applyProjectResult(
      documents,
      ok(renameConfigId(buildProjectModel(documents), 'trigger', 'schedule_default', 'every')),
      folder
    );
    expect(fs.readFileSync(path.join(folder, 'config.json'), 'utf8')).not.toMatch(/console_default|schedule_default/);
    expect(errors(folder)).toEqual([]);
    const run = runnerty<{ passed: number; failed: number }>(folder, ['test', '--json']);
    expect([run.passed, run.failed]).toEqual([9, 0]);
  });

  it('refuses an id in use and a config it cannot write', () => {
    const documents = projectDocuments(DEMO);
    expect(renameConfigId(buildProjectModel(documents), 'executor', 'mysql_shop', 'js_default')).toMatchObject({
      reason: 'duplicate-id'
    });
    expect(renameConfigId(buildProjectModel(documents), 'executor', 'nope', 'x')).toMatchObject({
      reason: 'not-found'
    });
    const readOnly = buildProjectModel(
      documents.map(item => (item.id === 'chains/demo-reset.json' ? { ...item, writable: false } : item))
    );
    expect(renameConfigId(readOnly, 'executor', 'mysql_shop', 'db')).toMatchObject({ reason: 'read-only' });
  });
});

describe('setConfigField', () => {
  it('new keys in their canonical place, top level and general; a wrapped config', () => {
    const doc = demoConfig();
    const general = applied(doc, setConfigField(doc, ['general', 'calendarsFolder'], './calendars'));
    expect(Object.keys(general.general)).toEqual([
      'scheduler',
      'queues',
      'files',
      'servers',
      'shutdown_timeout',
      'calendarsFolder'
    ]);
    const bare: ConfigDocument = { fileId: 'config.json', text: '{"defaults":{},"general":{}}', path: [] };
    const value = applied(
      bare,
      setConfigField(bare, ['executors'], [{ id: 'shell', type: '@runnerty-executor-shell' }])
    );
    expect(Object.keys(value)).toEqual(['defaults', 'general', 'executors']);
    const ordered: ConfigDocument = { fileId: 'config.json', text: '{"general":{},"defaults":{}}', path: [] };
    expect(Object.keys(applied(ordered, setConfigField(ordered, ['notifiers'], [])))).toEqual([
      'general',
      'notifiers',
      'defaults'
    ]);
    const wrapped: ConfigDocument = {
      fileId: 'config.json',
      text: '{"config":{"general":{"plan":{"chains":[]}}}}',
      path: ['config']
    };
    expect(applied(wrapped, setConfigField(wrapped, ['general', 'queues', 'concurrency', 'erp'], 2))).toEqual({
      config: { general: { queues: { concurrency: { erp: 2 } }, plan: { chains: [] } } }
    });
  });

  it('ids of declarations are protected', () => {
    const doc = demoConfig();
    expect(setConfigField(doc, ['executors', 0, 'id'], 'x')).toMatchObject({ reason: 'protected-field' });
    expect(setConfigField(doc, ['executors'], [])).toMatchObject({ reason: 'protected-field' });
    expect(setConfigField(doc, ['executors', 2, 'timeout'], '1m').ok).toBe(true);
  });
});

describe('global values', () => {
  it('reads them flat; adds, renames and removes values and groups', () => {
    const doc = demoConfig();
    expect(globalValues(doc).map(item => [item.name, item.value])).toEqual([
      ['shop_currency', 'EUR'],
      ['shop_max_auto_amount', '1000']
    ]);
    expect(applied(doc, setGlobalValue(doc, 'shop', 'country', 'ES')).global_values).toEqual([
      { shop: { currency: 'EUR', max_auto_amount: '1000', country: 'ES' } }
    ]);
    expect(applied(doc, setGlobalValue(doc, 'paths', 'exports', '/srv/exports')).global_values).toEqual([
      { shop: { currency: 'EUR', max_auto_amount: '1000' }, paths: { exports: '/srv/exports' } }
    ]);
    expect(applied(doc, addGlobalGroup(doc, 'erp')).global_values[0].erp).toEqual({});
    const project = buildProjectModel(projectDocuments(DEMO));
    const renamed = ok(renameGlobalValue(doc, 'shop', 'max_auto_amount', 'limit', project));
    expect(renamed.remaining?.map(item => item.text)).toEqual(['@GV(shop_max_auto_amount)']);
    expect(ok(removeGlobalValue(doc, 'shop', 'currency', project)).remaining).toEqual([]);
    expect(ok(renameGlobalGroup(doc, 'shop', 'store', project)).remaining?.length).toBe(1);
    expect(applied(doc, removeGlobalGroup(doc, 'shop')).global_values).toEqual([{}]);
    const none: ConfigDocument = { fileId: 'config.json', text: '{"general":{},"defaults":{}}', path: [] };
    const created = applied(none, setGlobalValue(none, 'a', 'b', 1));
    expect(Object.keys(created)).toEqual(['general', 'global_values', 'defaults']);
    expect(setGlobalValue(doc, 'bad group', 'x', 1)).toMatchObject({ reason: 'invalid-id' });
  });
});
