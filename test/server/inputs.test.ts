import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChainReads, ValueSetList } from '../../src/shared/api.ts';
import { locateProject } from '../../src/server/project.ts';
import { chainReads, inputFieldsOf, readsOf, requiredNames } from '../../src/server/reads.ts';
import { MAX_SETS_PER_CHAIN } from '../../src/server/value-sets.ts';
import { copyDemo, REPO, snapshotFiles, startStudio, type Studio } from './helpers.ts';

describe('what a chain reads', () => {
  it('finds the names read through @REQUIRED(@GV(name), …)', () => {
    expect(requiredNames('@REQUIRED(@GV(order_id), order_id) @GV(other)')).toEqual(['order_id']);
    expect(requiredNames('@REQUIRED( @GV(a), "a") and @required(@GV(b))')).toEqual(['a', 'b']);
    expect(requiredNames('@REQUIRED(@CONCAT(x, @GV(a)), a)')).toEqual([]);
    expect(requiredNames('@GV(a)')).toEqual([]);
  });

  it('keeps the unknown names, and lists apart the ones the engine sets', () => {
    const { reads, engine } = readsOf([
      {
        where: 'C › P › exec.command',
        expression: 'echo @REQUIRED(@GV(a), a) @GV(b) @GV(PROCESS_EXEC_ERR_OUTPUT) @GV(OUT__X)',
        uses: [
          { name: 'a', kind: 'value', origin: 'unknown', present: false },
          { name: 'b', kind: 'value', origin: 'unknown', present: false },
          { name: 'PROCESS_EXEC_ERR_OUTPUT', kind: 'value', origin: 'execution', present: false },
          { name: 'OUT__X', kind: 'value', origin: 'execution', present: false },
          { name: 'GIVEN', kind: 'value', origin: 'given', present: true },
          { name: 'HOME', kind: 'env', origin: 'environment', present: true }
        ]
      },
      {
        where: 'C › Q › exec.command',
        expression: '@GV(b)',
        uses: [{ name: 'b', kind: 'value', origin: 'unknown', present: false }]
      }
    ] as never);
    expect(reads).toEqual([
      { name: 'a', required: true, where: ['C › P › exec.command'] },
      { name: 'b', required: false, where: ['C › P › exec.command', 'C › Q › exec.command'] }
    ]);
    expect(engine).toEqual(['PROCESS_EXEC_ERR_OUTPUT']);
  });

  it('reads the fields of an iterable input', () => {
    expect(inputFieldsOf([{ code: 'code' }, { name: 'label' }])).toEqual(['code', 'label']);
    expect(inputFieldsOf({ code: 'id' })).toEqual(['id']);
    expect(inputFieldsOf(undefined)).toEqual([]);
  });

  it('asks runnerty expr about a chain of the demo', async () => {
    const demo = copyDemo();
    try {
      const result = await chainReads(demo.project, 'WEBHOOK_NEW_ORDER');
      expect(result.iterable).toBe(false);
      expect(result.reads.map(read => read.name).sort()).toEqual(
        ['country', 'customer_id', 'order_id', 'quantity', 'sku'].sort()
      );
      expect(result.reads.every(read => read.required)).toBe(true);
      expect(result.engine).toContain('PROCESS_EXEC_ERR_OUTPUT');
      await expect(chainReads(demo.project, 'NOPE')).rejects.toMatchObject({ status: 404 });
      await expect(chainReads(demo.project, '')).rejects.toMatchObject({ status: 400 });
    } finally {
      demo.remove();
    }
  });

  it('gives the input fields of an iterable chain, and does not ask for the names its input defines', async () => {
    const base = path.join(REPO, '.tmp', `server-${randomBytes(6).toString('hex')}`);
    const dir = path.join(base, 'run-project');
    mkdirSync(base, { recursive: true });
    cpSync(path.join(REPO, 'test', 'fixtures', 'run-project'), dir, { recursive: true });
    try {
      const { project } = locateProject({ dir });
      const result = await chainReads(project, 'ITER');
      expect(result.iterable).toBe(true);
      expect(result.inputFields).toEqual(['code']);
      expect(result.reads.map(read => read.name)).not.toContain('code');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('value sets', () => {
  let demo: ReturnType<typeof copyDemo>;
  let studio: Studio;

  beforeAll(async () => {
    demo = copyDemo();
    studio = await startStudio(demo.project);
  });

  afterAll(async () => {
    await studio?.close();
    demo?.remove();
  });

  const list = async (chain: string): Promise<ValueSetList> =>
    (await studio.api('GET', `/api/value-sets?chain=${encodeURIComponent(chain)}`)).json;

  it('GET /api/chains/:id/reads answers what the chain reads', async () => {
    const res = await studio.api('GET', '/api/chains/WEBHOOK_NEW_ORDER/reads');
    expect(res.status).toBe(200);
    const reads = res.json as ChainReads;
    expect(reads.chain).toBe('WEBHOOK_NEW_ORDER');
    expect(reads.reads.find(read => read.name === 'order_id')).toMatchObject({ required: true });
    expect((await studio.api('GET', '/api/chains/NOPE/reads')).status).toBe(404);
  });

  it('saves, lists, replaces and removes sets under .runnerty/studio, never in the files of the project', async () => {
    const before = snapshotFiles(demo.dir);
    expect(await list('WEBHOOK_NEW_ORDER')).toEqual({ chain: 'WEBHOOK_NEW_ORDER', sets: [] });

    const saved = await studio.api('POST', '/api/value-sets', {
      chain: 'WEBHOOK_NEW_ORDER',
      name: 'a test order',
      customValues: { order_id: '1001', quantity: 2 }
    });
    expect(saved.status).toBe(200);
    expect(saved.json.sets).toHaveLength(1);
    expect(saved.json.sets[0]).toMatchObject({ name: 'a test order', customValues: { order_id: '1001', quantity: 2 } });

    await studio.api('POST', '/api/value-sets', {
      chain: 'WEBHOOK_NEW_ORDER',
      name: 'another',
      customValues: { order_id: '7' }
    });
    const replaced = await studio.api('POST', '/api/value-sets', {
      chain: 'WEBHOOK_NEW_ORDER',
      name: 'a test order',
      customValues: { order_id: '1002' }
    });
    expect(replaced.json.sets.map((set: { name: string }) => set.name)).toEqual(['a test order', 'another']);
    expect(replaced.json.sets[0].customValues).toEqual({ order_id: '1002' });
    expect(await list('ORDERS_PIPELINE')).toEqual({ chain: 'ORDERS_PIPELINE', sets: [] });

    const folder = path.join(demo.dir, '.runnerty', 'studio', 'value-sets');
    const files = readdirSync(folder);
    expect(files).toHaveLength(1);
    expect(statSync(path.join(folder, files[0])).mode & 0o777).toBe(0o600);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(JSON.parse(readFileSync(path.join(folder, files[0]), 'utf8')).chain).toBe('WEBHOOK_NEW_ORDER');
    expect(snapshotFiles(demo.dir)).toEqual(before);

    const removed = await studio.api(
      'DELETE',
      `/api/value-sets?chain=WEBHOOK_NEW_ORDER&name=${encodeURIComponent('a test order')}`
    );
    expect(removed.status).toBe(200);
    expect(removed.json.sets.map((set: { name: string }) => set.name)).toEqual(['another']);
    await studio.api('DELETE', '/api/value-sets?chain=WEBHOOK_NEW_ORDER&name=another');
    // (the last set gone, its file goes too)
    expect(readdirSync(folder)).toEqual([]);
    expect(snapshotFiles(demo.dir)).toEqual(before);
  });

  it('keeps the input values of an iterable chain', async () => {
    const res = await studio.api('POST', '/api/value-sets', {
      chain: 'CUSTOMER_SEGMENTS',
      name: 'two',
      inputValues: [{ code: 'a' }, { code: 'b' }]
    });
    expect(res.status).toBe(200);
    expect(res.json.sets[0].inputValues).toEqual([{ code: 'a' }, { code: 'b' }]);
    await studio.api('DELETE', '/api/value-sets?chain=CUSTOMER_SEGMENTS&name=two');
  });

  it('refuses what is not a set', async () => {
    const post = (body: unknown) => studio.api('POST', '/api/value-sets', body);
    expect((await post({ chain: 'C', name: '', customValues: { a: 1 } })).json.code).toBe('invalid-set-name');
    expect((await post({ chain: 'C', name: 'x'.repeat(81), customValues: { a: 1 } })).json.code).toBe(
      'invalid-set-name'
    );
    expect((await post({ chain: 'C', name: 'a\nb', customValues: { a: 1 } })).json.code).toBe('invalid-set-name');
    expect((await post({ chain: 'C', name: 'n' })).json.code).toBe('empty-set');
    expect((await post({ chain: 'C', name: 'n', customValues: {} })).json.code).toBe('empty-set');
    expect((await post({ chain: 'C', name: 'n', customValues: [1] })).status).toBe(400);
    expect((await post({ chain: 'C', name: 'n', inputValues: [1] })).status).toBe(400);
    expect((await post({ name: 'n', customValues: { a: 1 } })).status).toBe(400);
    expect((await post({ chain: 'C', name: 'n', customValues: { a: 'x'.repeat(70 * 1024) } })).status).toBe(413);
    const missing = await studio.api('DELETE', '/api/value-sets?chain=C&name=nope');
    expect(missing.status).toBe(404);
    expect(missing.json.code).toBe('unknown-set');
  });

  it('keeps at most MAX_SETS_PER_CHAIN sets of a chain', async () => {
    for (let index = 0; index < MAX_SETS_PER_CHAIN; index++) {
      const res = await studio.api('POST', '/api/value-sets', {
        chain: 'MANY',
        name: `set ${index}`,
        customValues: { index }
      });
      expect(res.status).toBe(200);
    }
    const over = await studio.api('POST', '/api/value-sets', {
      chain: 'MANY',
      name: 'one more',
      customValues: { a: 1 }
    });
    expect(over.status).toBe(409);
    expect(over.json.code).toBe('too-many-sets');
    // (replacing one is not one more)
    const again = await studio.api('POST', '/api/value-sets', { chain: 'MANY', name: 'set 3', customValues: { a: 1 } });
    expect(again.status).toBe(200);
  });

  it('needs the header of the Studio to change sets', async () => {
    const body = { chain: 'C', name: 'n', customValues: { a: 1 } };
    const post = await studio.api('POST', '/api/value-sets', body, { 'x-runnerty-studio': '' });
    expect(post.status).toBe(403);
    const del = await studio.api('DELETE', '/api/value-sets?chain=C&name=n', undefined, { 'x-runnerty-studio': '' });
    expect(del.status).toBe(403);
    expect(existsSync(path.join(demo.dir, '.runnerty', 'studio', 'value-sets', 'C.json'))).toBe(false);
    expect((await list('C')).sets).toEqual([]);
  });
});
