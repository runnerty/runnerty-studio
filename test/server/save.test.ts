import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Diagnostic, FileDoc, SaveResult, ValidateResult } from '../../src/shared/api.ts';
import { formatForSave } from '../../src/server/format.ts';
import { hashText } from '../../src/server/documents.ts';
import { copyDemo, sleep, snapshotFiles, startStudio, type Studio } from './helpers.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;

beforeEach(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
});

afterEach(async () => {
  await studio?.close();
  demo?.remove();
});

async function docs(): Promise<FileDoc[]> {
  return (await studio.api('GET', '/api/documents')).json.files;
}

function runnertyValidate(dir: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [demo.project.runnertyBin, 'validate', '--json'], {
      cwd: dir,
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
      encoding: 'utf8'
    });
    return { code: 0, out };
  } catch (error) {
    return { code: (error as { status: number }).status, out: String((error as { stdout: string }).stdout) };
  }
}

const UNKNOWN = (text: string): string => text.replace('"id": "mysql_shop"', '"id": "mysql_unknown"');

describe('draft validation', () => {
  it('validates the disk when there are no drafts', async () => {
    const res = await studio.api('POST', '/api/validate', { drafts: [] });
    const result = res.json as ValidateResult;
    expect(result.error).toBeUndefined();
    expect(result.diagnostics.filter(item => item.level === 'error')).toEqual([]);
    expect(result.chains).toBeGreaterThan(5);
  });

  it('a draft chain with an unknown executor gives an error with the real file, and the project is untouched', async () => {
    const before = snapshotFiles(demo.dir);
    const chain = (await docs()).find(doc => doc.id === 'chains/demo-reset.json')!;
    const res = await studio.api('POST', '/api/validate', { drafts: [{ id: chain.id, text: UNKNOWN(chain.text) }] });
    expect(res.status).toBe(200);
    const result = res.json as ValidateResult;
    const errors = result.diagnostics.filter(item => item.code === 'unknown-executor');
    expect(errors.length).toBeGreaterThan(0);
    for (const error of errors) {
      expect(error.level).toBe('error');
      expect(error.fileId).toBe('chains/demo-reset.json');
      expect(error.file).toBe(chain.path);
    }
    expect(res.text).not.toContain('.runnerty/studio');
    expect(snapshotFiles(demo.dir)).toEqual(before);
    const drafts = path.join(demo.dir, '.runnerty', 'studio', 'draft');
    expect(existsSync(drafts) ? readdirSync(drafts) : []).toEqual([]);
  });

  it('maps shadow paths inside messages and suggestions too', async () => {
    const plan = (await docs()).find(doc => doc.kind === 'plan')!;
    const chain = (await docs()).find(doc => doc.id === 'chains/stock-alerts.json')!;
    const draftPlan = plan.text.replace('chains/demo-reset.json', 'chains/missing.json');
    const res = await studio.api('POST', '/api/validate', {
      drafts: [
        { id: plan.id, text: draftPlan },
        { id: chain.id, text: chain.text.replace('"name"', '"name" ') }
      ]
    });
    const result = res.json as ValidateResult;
    const missing = result.diagnostics.find(item => item.code === 'file-not-found')!;
    expect(missing).toBeTruthy();
    expect(missing.fileId).toBe('plan.json');
    expect(missing.suggestion ?? '').toContain(demo.dir);
    expect(res.text).not.toContain('.runnerty/studio');
  });

  it('validates a config draft through a shadow config', async () => {
    const config = (await docs()).find(doc => doc.kind === 'config')!;
    const draft = config.text.replace('"id": "mysql_shop"', '"id": "mysql_renamed"');
    const result = (await studio.api('POST', '/api/validate', { drafts: [{ id: config.id, text: draft }] }))
      .json as ValidateResult;
    const unknown = result.diagnostics.filter(item => item.code === 'unknown-executor');
    expect(unknown.length).toBeGreaterThan(0);
    expect(unknown.every(item => item.fileId?.startsWith('chains/'))).toBe(true);
  });

  it('a live validation waiting behind another one is dropped when a newer one arrives', async () => {
    const chain = (await docs()).find(doc => doc.id === 'chains/demo-reset.json')!;
    const send = (n: number) =>
      studio.api('POST', '/api/validate', {
        drafts: [{ id: chain.id, text: chain.text.replace('"DEMO_RESET"', `"DEMO_RESET_${n}"`) }]
      });
    const first = send(1);
    await sleep(30);
    const second = send(2);
    await sleep(30);
    const results = await Promise.all([first, second, send(3)]);
    expect(results[2].status).toBe(200);
    expect(results.map(res => res.status)).toContain(409);
    expect(results.find(res => res.status === 409)?.json.code).toBe('superseded');
  });
});

describe('save', () => {
  it('formats with Prettier, writes, updates hashes, and runnerty validate passes afterwards', async () => {
    const chain = (await docs()).find(doc => doc.id === 'chains/orders-pipeline.json')!;
    // A draft as an editor might leave it: the same content, badly formatted, plus a new key.
    const parsed = JSON.parse(chain.text);
    parsed.meta = { owner: 'ops@example.com' };
    const draft = JSON.stringify(parsed);
    const res = await studio.api('POST', '/api/save', { files: [{ id: chain.id, text: draft, baseHash: chain.hash }] });
    expect(res.status).toBe(200);
    const result = res.json as Extract<SaveResult, { ok: true }>;
    expect(result.ok).toBe(true);
    const text = readFileSync(chain.path, 'utf8');
    const options = { ...(await prettier.resolveConfig(chain.path)), filepath: chain.path };
    expect(await prettier.format(text, options)).toBe(text);
    expect(JSON.parse(text).meta).toEqual({ owner: 'ops@example.com' });
    expect(result.files[0].hash).toBe(hashText(text));
    expect(result.files[0].text).toBe(text);
    expect((await docs()).find(doc => doc.id === chain.id)?.hash).toBe(hashText(text));
    expect(runnertyValidate(demo.dir).code).toBe(0);
    expect(result.diagnostics.filter((item: Diagnostic) => item.level === 'error')).toEqual([]);
    const journal = path.join(demo.dir, '.runnerty', 'studio', 'journal');
    expect(existsSync(journal) ? readdirSync(journal) : []).toEqual([]);
  });

  it('a stale base hash is a conflict and nothing is written', async () => {
    const before = snapshotFiles(demo.dir);
    const chain = (await docs()).find(doc => doc.id === 'chains/stock-alerts.json')!;
    const res = await studio.api('POST', '/api/save', {
      files: [{ id: chain.id, text: chain.text.replace('"name"', '"name" '), baseHash: hashText('older') }]
    });
    expect(res.json).toEqual({ ok: false, reason: 'conflict', conflicts: [{ id: chain.id, diskHash: chain.hash }] });
    expect(snapshotFiles(demo.dir)).toEqual(before);
  });

  it('a draft with a new error is refused with the list, and force writes it', async () => {
    const before = snapshotFiles(demo.dir);
    const chain = (await docs()).find(doc => doc.id === 'chains/demo-reset.json')!;
    const draft = UNKNOWN(chain.text);
    const refused = await studio.api('POST', '/api/save', {
      files: [{ id: chain.id, text: draft, baseHash: chain.hash }]
    });
    expect(refused.json.ok).toBe(false);
    expect(refused.json.reason).toBe('validation');
    expect(refused.json.newErrors.length).toBeGreaterThan(0);
    expect(refused.json.newErrors[0]).toMatchObject({ code: 'unknown-executor', fileId: chain.id });
    expect(snapshotFiles(demo.dir)).toEqual(before);

    const forced = await studio.api('POST', '/api/save', {
      files: [{ id: chain.id, text: draft, baseHash: chain.hash }],
      force: true
    });
    expect(forced.json.ok).toBe(true);
    expect(readFileSync(chain.path, 'utf8')).toContain('mysql_unknown');
    expect(forced.json.diagnostics.some((item: Diagnostic) => item.code === 'unknown-executor')).toBe(true);

    // An error that the disk already has is not new: the next save goes through.
    const now = (await docs()).find(doc => doc.id === chain.id)!;
    const again = await studio.api('POST', '/api/save', {
      files: [{ id: chain.id, text: now.text.replace('"DEMO_RESET"', '"DEMO_RESET"'), baseHash: now.hash }]
    });
    expect(again.json.ok).toBe(true);
  });

  it('saves several files at once', async () => {
    const all = await docs();
    const a = all.find(doc => doc.id === 'chains/stock-alerts.json')!;
    const b = all.find(doc => doc.id === 'chains/customer-segments.json')!;
    const edit = (doc: FileDoc): string => {
      const json = JSON.parse(doc.text);
      json.meta = { edited: true };
      return JSON.stringify(json, null, 2) + '\n';
    };
    const res = await studio.api('POST', '/api/save', {
      files: [
        { id: a.id, text: edit(a), baseHash: a.hash },
        { id: b.id, text: edit(b), baseHash: b.hash }
      ]
    });
    expect(res.json.ok).toBe(true);
    expect(res.json.files.map((doc: FileDoc) => doc.id)).toEqual([a.id, b.id]);
    expect(JSON.parse(readFileSync(a.path, 'utf8')).meta).toEqual({ edited: true });
    expect(JSON.parse(readFileSync(b.path, 'utf8')).meta).toEqual({ edited: true });
  });

  it('writes an existing test file (Prettier-formatted, it was stable); never creates or removes one', async () => {
    const test = (await docs()).find(doc => doc.id === 'tests/customer-segments.test.json')!;
    expect(test.writable).toBe(true);
    expect(test.prettierStable).toBe(true);
    const json = JSON.parse(test.text);
    json.description = 'edited by the Studio';
    const res = await studio.api('POST', '/api/save', {
      files: [{ id: test.id, text: JSON.stringify(json), baseHash: test.hash }]
    });
    expect(res.json.ok).toBe(true);
    const text = readFileSync(test.path, 'utf8');
    const options = { ...(await prettier.resolveConfig(test.path)), filepath: test.path };
    expect(await prettier.format(text, options)).toBe(text);
    expect(JSON.parse(text).description).toBe('edited by the Studio');
    expect(res.json.files[0]).toMatchObject({ id: test.id, kind: 'test', hash: hashText(text) });

    const before = snapshotFiles(demo.dir);
    const create = await studio.api('POST', '/api/save', {
      files: [{ id: 'tests/new.test.json', text: '{ "chain": "DEMO_RESET" }', baseHash: null }]
    });
    expect(create.status).toBe(403);
    expect(create.json.code).toBe('test-file');
    const now = (await docs()).find(doc => doc.id === test.id)!;
    const remove = await studio.api('POST', '/api/save', { files: [], remove: [{ id: test.id, baseHash: now.hash }] });
    expect(remove.status).toBe(403);
    expect(remove.json.code).toBe('not-removable');
    expect(snapshotFiles(demo.dir)).toEqual(before);
  });

  it('keeps CRLF and a missing final newline of a file that is not Prettier-stable', async () => {
    const file = {
      path: path.join(demo.dir, 'x.json'),
      prettierStable: false,
      eol: '\r\n' as const,
      text: '{\r\n  "a": 1\r\n}'
    };
    expect(await formatForSave(file, '{\n  "a": 2\n}\n')).toBe('{\r\n  "a": 2\r\n}');
    const stable = {
      path: path.join(demo.dir, 'x.json'),
      prettierStable: true,
      eol: '\n' as const,
      text: '{ "a": 1 }\n'
    };
    expect(await formatForSave(stable, '{"a":2,   "b":[1,2]}')).toBe('{ "a": 2, "b": [1, 2] }\n');
  });
});

describe('save failures', () => {
  it('a failure injected at the second rename answers failed and leaves the project as it was', async () => {
    await studio.close();
    studio = await startStudio(demo.project, {
      txHooks: {
        beforeRename: index => {
          if (index === 1) throw new Error('injected');
        }
      }
    });
    const before = snapshotFiles(demo.dir);
    const all = await docs();
    const files = ['chains/stock-alerts.json', 'chains/customer-segments.json'].map(id => {
      const doc = all.find(item => item.id === id)!;
      return { id, text: doc.text.replace('"name": "', '"name": "X '), baseHash: doc.hash };
    });
    const res = await studio.api('POST', '/api/save', { files });
    expect(res.json).toEqual({ ok: false, reason: 'failed', error: 'injected', restored: true });
    expect(snapshotFiles(demo.dir)).toEqual(before);
  });

  it('validation results are cached by content', async () => {
    await studio.api('POST', '/api/validate', { drafts: [] });
    const again = await studio.api('POST', '/api/validate', { drafts: [] });
    expect(again.status).toBe(200);
    // A draft equal to the disk is no draft.
    const chain = (await docs()).find(doc => doc.id === 'chains/stock-alerts.json')!;
    const same = await studio.api('POST', '/api/validate', { drafts: [{ id: chain.id, text: chain.text }] });
    expect(same.json).toEqual(again.json);
  });
});
