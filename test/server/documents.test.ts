import { appendFileSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentSet, FileDoc, ProjectInfo } from '../../src/shared/api.ts';
import { readOnlyReasonOf, resolveId, resolvePlanPath } from '../../src/server/documents.ts';
import { parseEnvFile } from '../../src/server/project.ts';
import { copyDemo, envValues, startStudio, type Studio } from './helpers.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;
/** A value only the env file has: it must never be answered. */
const SECRET = 'secret-value-7f3a9c1e5b';

beforeAll(async () => {
  demo = copyDemo();
  appendFileSync(path.join(demo.dir, '.env'), `\nSTUDIO_TEST_SECRET=${SECRET}\nEMPTY_ONE=\n`);
  studio = await startStudio(demo.project);
});

afterAll(async () => {
  await studio?.close();
  demo?.remove();
});

/** Env values that are not written in any file of the project (those cannot be told apart from the files' text). */
function secretValues(): string[] {
  const docs = ['config.json', 'plan.json'].map(file => readFileSync(path.join(demo.dir, file), 'utf8')).join('\n');
  const values = envValues(demo.dir).filter(value => value.length >= 3 && !docs.includes(value));
  expect(values).toContain(SECRET);
  expect(values).toContain('change-me-demo-key');
  return values;
}

function expectNoSecrets(text: string): void {
  for (const value of secretValues()) expect(text, `the env value "${value}" leaked`).not.toContain(value);
}

describe('documents', () => {
  it('lists the fixture: 1 config, 1 plan, 6 chains, 3 tests (writable from phase 2)', async () => {
    const res = await studio.api('GET', '/api/documents');
    expect(res.status).toBe(200);
    const { files } = res.json as DocumentSet;
    const count = (kind: FileDoc['kind']): number => files.filter(file => file.kind === kind).length;
    expect([count('config'), count('plan'), count('chain'), count('test')]).toEqual([1, 1, 6, 3]);
    const config = files.find(file => file.kind === 'config')!;
    expect(config.id).toBe('config.json');
    expect(config.path).toBe(path.join(demo.dir, 'config.json'));
    expect(config.writable).toBe(true);
    expect(config.prettierStable).toBe(true);
    expect(config.eol).toBe('\n');
    expect(files.find(file => file.id === 'chains/orders-pipeline.json')?.kind).toBe('chain');
    for (const test of files.filter(file => file.kind === 'test')) {
      expect(test.writable).toBe(true);
      expect(test.readOnlyReason).toBeUndefined();
      expect(test.id).toMatch(/^tests\/.+\.test\.json$/);
    }
    for (const file of files) {
      expect(file.text).toBe(readFileSync(file.path, 'utf8'));
      expect(file.hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('marks invalid JSON, comments and duplicate keys as read only', () => {
    expect(readOnlyReasonOf('{"a": 1}')).toBeNull();
    expect(readOnlyReasonOf('{"a": 1,}')).toMatch(/Invalid JSON/);
    expect(readOnlyReasonOf('{"a": 1 // note\n}')).toMatch(/comments/);
    expect(readOnlyReasonOf('{"a": {"b": 1, "b": 2}}')).toMatch(/"b" is repeated/);
    expect(readOnlyReasonOf('{"a": {"b": 1}, "c": {"b": 2}}')).toBeNull();
  });

  it('finds the plan by the engine rules', () => {
    const config = path.join(demo.dir, 'config.json');
    expect(resolvePlanPath(demo.dir, config, '{"general": {}}')).toBe(path.join(demo.dir, 'plan.json'));
    expect(resolvePlanPath(demo.dir, config, '{"general": {"plan": {"chains": []}}}')).toBeNull();
    expect(resolvePlanPath(demo.dir, config, '{"general": {"planFilePath": "chains/../plan.json"}}')).toBe(
      path.join(demo.dir, 'plan.json')
    );
    expect(
      resolvePlanPath(demo.dir, config, '{"general": {"planFilePath": "https://example.com/plan.json"}}')
    ).toBeNull();
    expect(resolvePlanPath(demo.dir, config, '{"config": {"general": {"plan": {"chains": []}}}}')).toBeNull();
  });

  it('refuses any id outside the root', async () => {
    writeFileSync(path.join(demo.dir, '..', 'outside.json'), '{}');
    symlinkSync(path.join(demo.dir, '..', 'outside.json'), path.join(demo.dir, 'link.json'));
    for (const id of ['../outside.json', '/etc/passwd', 'chains/../../outside.json', 'link.json', '', 'a\0b']) {
      expect(() => resolveId(demo.dir, id), id).toThrow();
    }
    expect(resolveId(demo.dir, 'chains/orders-pipeline.json')).toBe(
      path.join(demo.dir, 'chains', 'orders-pipeline.json')
    );

    for (const id of ['../outside.json', 'link.json', '/etc/passwd']) {
      const save = await studio.api('POST', '/api/save', { files: [{ id, text: '{}', baseHash: 'x' }] });
      expect([400, 403], id).toContain(save.status);
      const validate = await studio.api('POST', '/api/validate', { drafts: [{ id, text: '{}' }] });
      expect([400, 403, 404], id).toContain(validate.status);
    }
    expect(readFileSync(path.join(demo.dir, '..', 'outside.json'), 'utf8')).toBe('{}');
  });
});

describe('the env file', () => {
  it('parses names and values in dotenv syntax', () => {
    const entries = parseEnvFile('# c\nA=1\nexport B="two words"\nC=\nD=\'x\' \nE=v # comment\nF="multi\nline"\n');
    expect([...entries.keys()]).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(entries.get('B')).toBe('two words');
    expect(entries.get('C')).toBe('');
    expect(entries.get('E')).toBe('v');
    expect(entries.get('F')).toBe('multi\nline');
  });

  it('/api/project gives env names and whether they are set, never values', async () => {
    const res = await studio.api('GET', '/api/project');
    expect(res.status).toBe(200);
    const info = res.json as ProjectInfo;
    expect(info.env.file).toBe('.env');
    expect(info.env.names).toContainEqual({ name: 'MYSQL_PASSWORD', set: true });
    expect(info.env.names).toContainEqual({ name: 'STUDIO_TEST_SECRET', set: true });
    expect(info.env.names).toContainEqual({ name: 'EMPTY_ONE', set: false });
    expectNoSecrets(res.text);
  });

  it('no env value in /api/documents, /api/validate or /api/expr', async () => {
    expectNoSecrets((await studio.api('GET', '/api/documents')).text);
    const validate = await studio.api('POST', '/api/validate', { drafts: [] });
    expect(validate.status).toBe(200);
    expectNoSecrets(validate.text);
    for (const name of ['MYSQL_PASSWORD', 'WEBHOOK_APIKEY', 'STUDIO_TEST_SECRET', 'MYSQL_PORT']) {
      const res = await studio.api('POST', '/api/expr', { expression: `@ENV(${name}) @GV(${name})` });
      expect(res.status).toBe(200);
      expect(res.json.items.length).toBe(1);
      expectNoSecrets(res.text);
    }
    const process = await studio.api('POST', '/api/expr', { chain: 'WEBHOOK_NEW_ORDER' });
    expect(process.status).toBe(200);
    expectNoSecrets(process.text);
  });

  it('hides env values that a command would print', async () => {
    // A chain draft that names the secret as executor: validate quotes it in its message.
    const chain = readFileSync(path.join(demo.dir, 'chains', 'demo-reset.json'), 'utf8');
    const draft = chain.replace('"id": "mysql_shop"', `"id": "${SECRET}"`);
    const res = await studio.api('POST', '/api/validate', { drafts: [{ id: 'chains/demo-reset.json', text: draft }] });
    expect(res.status).toBe(200);
    expect(res.json.diagnostics.some((item: { code: string }) => item.code === 'unknown-executor')).toBe(true);
    expect(res.text).toContain('‹hidden›');
    expectNoSecrets(res.text);
  });

  it('the project info has the engine, modules and schemas', async () => {
    const info = (await studio.api('GET', '/api/project')).json as ProjectInfo;
    expect(info.root).toBe(demo.dir);
    expect(info.configFile).toBe('config.json');
    expect(info.planFile).toBe('plan.json');
    expect(info.engine).toMatchObject({ testedVersion: '4.0.0-alpha.0' });
    expect(info.run).toEqual({ supported: true });
    const shell = info.modules.find(item => item.name === '@runnerty/executor-shell')!;
    expect(shell).toMatchObject({ type: '@runnerty-executor-shell', kind: 'executor' });
    expect(shell.schema.params).toBeTruthy();
    expect(info.modules.find(item => item.name === '@runnerty/notifier-console')?.kind).toBe('notifier');
    expect(info.modules.find(item => item.name === '@runnerty/trigger-schedule')?.kind).toBe('trigger');
    expect(Object.keys(info.engineSchemas).sort()).toEqual(['chain', 'config', 'plan', 'process']);
  });
});
