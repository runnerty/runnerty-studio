import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ValidateResult } from '../../src/shared/api.ts';
import { applyEdits } from '../../src/shared/jsonedit.ts';
import {
  buildProjectModel,
  createChain,
  deleteChain,
  duplicateChain,
  formatJson,
  type ProjectDocument,
  type ProjectOperationResult
} from '../../src/shared/model/index.ts';
import {
  applyProjectResult,
  DEMO,
  PLAN_REFERENCE,
  prettierFormat,
  projectDocuments,
  removeTemp,
  runnerty,
  tempProject
} from './helpers.ts';

const PHASE2 = path.join(PLAN_REFERENCE, 'phase2');

function ok(result: ProjectOperationResult): Extract<ProjectOperationResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused (${result.reason}): ${result.message}`);
  return result;
}

const errors = (folder: string): unknown[] =>
  runnerty<ValidateResult>(folder, ['validate', '--json']).diagnostics.filter(item => item.level === 'error');
const inspected = (folder: string): { id: string; starts: string[] }[] =>
  runnerty<{ chains: { id: string; starts: string[] }[] }>(folder, ['inspect', '--json']).chains;

let folders: string[] = [];
const temp = (project: string): string => {
  const folder = tempProject(project);
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of folders) removeTemp(folder);
  folders = [];
});

describe('createChain', () => {
  for (const template of ['empty', 'sequence'] as const) {
    it(`${template}: a new file next to the others and its plan entry; validate clean, inspect lists it`, async () => {
      const folder = temp(DEMO);
      const documents = projectDocuments(folder);
      const result = ok(
        createChain(buildProjectModel(documents), { id: 'NIGHTLY_EXPORT', name: 'Nightly export', template })
      );
      expect(result.create?.map(file => file.fileId)).toEqual(['chains/nightly-export.json']);
      expect(result.chain).toBe('NIGHTLY_EXPORT');
      const text = result.create![0].text;
      // formatted as the server's Prettier leaves it
      expect(await prettierFormat(text, 'chains/nightly-export.json')).toBe(text);
      const texts = await applyProjectResult(documents, result, folder);
      expect(JSON.parse(texts.get('plan.json')!).chains.at(-1)).toEqual({ chain_path: 'chains/nightly-export.json' });
      expect(errors(folder)).toEqual([]);
      expect(inspected(folder).map(chain => chain.id)).toContain('NIGHTLY_EXPORT');
    });
  }

  it('writes chain_path in the style of the plan, and inline when the plan holds its chains inline', () => {
    const config = {
      id: 'config.json',
      kind: 'config' as const,
      text: '{"executors":[{"id":"run","type":"@runnerty-executor-shell"}]}'
    };
    const chainFile = { id: 'flows/a.json', kind: 'chain' as const, text: '{"id":"A","processes":[]}' };
    const dotted = buildProjectModel([
      config,
      { id: 'plan.json', kind: 'plan', text: '{"chains":[{"chain_path":"./flows/a.json"}]}' },
      chainFile
    ]);
    const result = ok(createChain(dotted, { id: 'B', template: 'empty' }));
    expect(result.create?.[0].fileId).toBe('flows/b.json');
    expect(result.changes[0].edits).toEqual([
      { op: 'insert', path: ['chains'], index: 1, value: { chain_path: './flows/b.json' } }
    ]);
    // a plan in a folder, its entries relative to that folder
    const nested = buildProjectModel([
      config,
      { id: 'plans/plan.json', kind: 'plan', text: '{"chains":[{"chain_path":"../flows/a.json"}]}' },
      chainFile
    ]);
    expect(ok(createChain(nested, { id: 'B', template: 'empty' })).changes[0].edits[0]).toMatchObject({
      value: { chain_path: '../flows/b.json' }
    });
    // inline
    const inline = buildProjectModel([
      config,
      { id: 'plan.json', kind: 'plan', text: '{"chains":[{"id":"A","processes":[]}]}' }
    ]);
    const added = ok(createChain(inline, { id: 'B', template: 'sequence' }));
    expect(added.create).toBeUndefined();
    expect(added.changes[0].edits[0]).toEqual({
      op: 'insert',
      path: ['chains'],
      index: 1,
      value: {
        id: 'B',
        sequence: [
          { id: 'STEP_1', exec: { id: 'run', command: "echo 'step 1'" } },
          { id: 'STEP_2', exec: { id: 'run', command: "echo 'step 2'" } }
        ]
      }
    });
  });

  it('refuses ids in use, invalid ids and paths, and a project without executors', () => {
    const project = buildProjectModel(projectDocuments(DEMO));
    const refusal = (input: Parameters<typeof createChain>[1]) => {
      const result = createChain(project, input);
      return result.ok ? 'ok' : result.reason;
    };
    expect(refusal({ id: 'DEMO_RESET', template: 'empty' })).toBe('duplicate-id');
    expect(refusal({ id: 'A B', template: 'empty' })).toBe('invalid-id');
    expect(refusal({ id: 'X', filePath: '../x.json', template: 'empty' })).toBe('invalid-value');
    expect(refusal({ id: 'X', filePath: '/tmp/x.json', template: 'empty' })).toBe('invalid-value');
    expect(refusal({ id: 'X', filePath: 'chains/x.txt', template: 'empty' })).toBe('invalid-value');
    expect(refusal({ id: 'X', filePath: 'chains/x.test.json', template: 'empty' })).toBe('invalid-value');
    expect(refusal({ id: 'X', filePath: 'chains/demo-reset.json', template: 'empty' })).toBe('invalid-value');
    expect(refusal({ id: 'X', filePath: 'other/x.json', template: 'empty' })).toBe('ok');
    const bare = buildProjectModel([
      { id: 'config.json', kind: 'config', text: '{}' },
      { id: 'plan.json', kind: 'plan', text: '{"chains":[]}' }
    ]);
    expect(createChain(bare, { id: 'X', template: 'empty' })).toMatchObject({ ok: false, reason: 'invalid-value' });
    const readOnly = buildProjectModel(
      projectDocuments(DEMO).map((item: ProjectDocument) =>
        item.kind === 'plan' ? { ...item, writable: false } : item
      )
    );
    expect(createChain(readOnly, { id: 'X', template: 'empty' })).toMatchObject({ ok: false, reason: 'read-only' });
  });

  it('formats like Prettier: objects expanded, short lists on one line, long ones broken', async () => {
    const value = {
      id: 'X',
      list: ['a', 'b'],
      empty: {},
      long: Array.from({ length: 30 }, (_, index) => `value-${index}`),
      nested: [{ a: 1 }, []]
    };
    const text = formatJson(value);
    expect(await prettierFormat(text, 'chains/x.json')).toBe(text);
  });
});

describe('duplicateChain', () => {
  it('copies the file text with a new id, without triggers; validate clean, inspect: no start', async () => {
    const folder = temp(DEMO);
    const documents = projectDocuments(folder);
    const result = ok(duplicateChain(buildProjectModel(documents), 'ORDERS_PIPELINE', { id: 'ORDERS_COPY' }));
    expect(result.summary).toMatch(/Left out: triggers/);
    const source = documents.find(item => item.id === 'chains/orders-pipeline.json')!.text;
    const copy = result.create![0];
    expect(copy.fileId).toBe('chains/orders-copy.json');
    const value = JSON.parse(copy.text);
    expect(value.id).toBe('ORDERS_COPY');
    expect(value.name).toBe('Pending orders: score, approve and report (copy)');
    expect(value.triggers).toBeUndefined();
    expect(value.processes).toEqual(JSON.parse(source).processes);
    await applyProjectResult(documents, result, folder);
    expect(errors(folder)).toEqual([]);
    expect(inspected(folder).find(chain => chain.id === 'ORDERS_COPY')?.starts).toEqual([]);
  });

  it('drops depends_chains too (the copy would start after the other chain)', () => {
    const result = ok(duplicateChain(buildProjectModel(projectDocuments(PHASE2)), 'AFTER_ANY', { id: 'AFTER_ANY_2' }));
    expect(JSON.parse(result.create![0].text).depends_chains).toBeUndefined();
    expect(result.summary).toMatch(/depends_chains/);
  });
});

describe('deleteChain', () => {
  it('removes the plan entry and the file; the tests of the chain are listed; validate clean', async () => {
    const folder = temp(DEMO);
    const documents = projectDocuments(folder);
    const result = ok(deleteChain(buildProjectModel(documents), 'RETRIES_AND_TIMEOUTS'));
    expect(result.remove).toEqual(['chains/retries-and-timeouts.json']);
    expect(result.remaining?.map(item => [item.fileId, item.kind])).toEqual([
      ['tests/retries-and-timeouts.test.json', 'test-chain']
    ]);
    await applyProjectResult(documents, result, folder);
    fs.rmSync(path.join(folder, 'tests/retries-and-timeouts.test.json'));
    expect(errors(folder)).toEqual([]);
    expect(inspected(folder).map(chain => chain.id)).not.toContain('RETRIES_AND_TIMEOUTS');
  });

  it('is refused while another chain starts after it', () => {
    const result = deleteChain(buildProjectModel(projectDocuments(PHASE2)), 'SHADOWED');
    expect(result).toMatchObject({ ok: false, reason: 'in-use' });
    expect(!result.ok && result.references?.map(item => item.fileId)).toEqual([
      'chains/after.json',
      'chains/after-any.json'
    ]);
  });

  it('an inline chain: only its plan entry', () => {
    const project = buildProjectModel([
      { id: 'config.json', kind: 'config', text: '{}' },
      { id: 'plan.json', kind: 'plan', text: '{"chains":[{"id":"A","processes":[]},{"id":"B","processes":[]}]}' }
    ]);
    const result = ok(deleteChain(project, 'A'));
    expect(result.remove).toBeUndefined();
    expect(
      applyEdits(project.documents.get('plan.json')!.text, result.changes[0].edits, { prettierStable: true, eol: '\n' })
    ).toBe('{"chains":[{"id":"B","processes":[]}]}');
  });
});
