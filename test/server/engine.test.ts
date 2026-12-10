import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExplainResult, ExprResult, InspectResult } from '../../src/shared/api.ts';
import { clampNext } from '../../src/server/engine.ts';
import { copyDemo, envValues, startStudio, type Studio } from './helpers.ts';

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

describe('the argument forms are accepted by the CLI', () => {
  it('runnerty <cmd> --help lists the options the Studio uses', () => {
    const help = (cmd: string): string =>
      execFileSync(process.execPath, [demo.project.runnertyBin, cmd, '--help'], {
        cwd: demo.dir,
        env: { ...process.env, NO_UPDATE_NOTIFIER: '1' },
        encoding: 'utf8'
      });
    expect(help('validate')).toMatch(/--config <path>[\s\S]*--plan <plan_path>[\s\S]*--json/);
    expect(help('inspect')).toMatch(/--json/);
    expect(help('explain')).toMatch(/--at <date>[\s\S]*--next <number>[\s\S]*--json/);
    const expr = help('expr');
    for (const option of ['--chain', '--process', '--field', '--values', '--at', '--functions', '--json'])
      expect(expr).toContain(option);
  });
});

describe('inspect', () => {
  it('gives the chains with their file id', async () => {
    const res = await studio.api('POST', '/api/inspect', {});
    const result = res.json as InspectResult;
    expect(result.error).toBeUndefined();
    const orders = result.chains.find(chain => chain.id === 'ORDERS_PIPELINE')!;
    expect(orders.fileId).toBe('chains/orders-pipeline.json');
    expect(orders.processes.length).toBeGreaterThan(0);
  });

  it('inspects drafts through the shadow, with real files', async () => {
    const files = (await studio.api('GET', '/api/documents')).json.files;
    const chain = files.find((doc: { id: string }) => doc.id === 'chains/demo-reset.json');
    const draft = chain.text.replace('"name": "', '"name": "Draft: ');
    const result = (await studio.api('POST', '/api/inspect', { drafts: [{ id: chain.id, text: draft }] }))
      .json as InspectResult;
    const reset = result.chains.find(item => item.id === 'DEMO_RESET')!;
    expect(reset.name).toMatch(/^Draft: /);
    expect(reset.fileId).toBe('chains/demo-reset.json');
    expect(JSON.stringify(result)).not.toContain('.runnerty/studio');
  });
});

describe('explain', () => {
  it('clamps next to 1..100', () => {
    expect(clampNext(undefined)).toBe(20);
    expect(clampNext('0')).toBe(1);
    expect(clampNext('-5')).toBe(1);
    expect(clampNext('7')).toBe(7);
    expect(clampNext('500')).toBe(100);
    expect(clampNext('abc')).toBe(20);
  });

  it('answers requested and limit, and at most 100 occurrences', async () => {
    const res = await studio.api('GET', '/api/explain?chain=ORDERS_PIPELINE&next=500');
    const result = res.json as ExplainResult;
    expect(result.error).toBeUndefined();
    expect(result.requested).toBe(100);
    expect(result.limit).toBe(100);
    expect(result.triggers[0].occurrences).toHaveLength(100);
    const three = (await studio.api('GET', '/api/explain?chain=ORDERS_PIPELINE&next=3')).json as ExplainResult;
    expect(three.requested).toBe(3);
    expect(three.triggers[0].occurrences).toHaveLength(3);
  });

  it('explains at a date', async () => {
    const at = encodeURIComponent('2026-12-25T06:00:00+01:00');
    const result = (await studio.api('GET', `/api/explain?chain=ORDERS_PIPELINE&at=${at}`)).json as ExplainResult;
    expect(result.chain).toBe('ORDERS_PIPELINE');
    expect(result.error).toBeUndefined();
  });

  it('a chain id that looks like an option stays a chain id', async () => {
    const result = (await studio.api('GET', `/api/explain?chain=${encodeURIComponent('--help')}`))
      .json as ExplainResult;
    expect(result.error ?? '').not.toMatch(/Usage:/);
  });

  it('refuses a bad date and a missing chain', async () => {
    expect((await studio.api('GET', '/api/explain?chain=ORDERS_PIPELINE&at=nope')).status).toBe(400);
    expect((await studio.api('GET', '/api/explain')).status).toBe(400);
  });
});

describe('expr', () => {
  it('evaluates a free expression with values', async () => {
    const res = await studio.api('POST', '/api/expr', { expression: '@UPPER(@GV(NAME))', values: { NAME: 'ana' } });
    const result = res.json as ExprResult;
    expect(result.error).toBeUndefined();
    expect(result.items[0].value).toBe('ANA');
  });

  it('an expression whose text is --reveal is an expression, and reveals nothing', async () => {
    for (const expression of ['--reveal', '--json', '--functions', '-h']) {
      const res = await studio.api('POST', '/api/expr', { expression });
      const result = res.json as ExprResult;
      expect(result.error, expression).toBeUndefined();
      expect(result.items).toHaveLength(1);
      expect(result.items[0].expression).toBe(expression);
      expect(result.items[0].value).toBe(expression);
    }
    const env = await studio.api('POST', '/api/expr', {
      expression: '--reveal @ENV(MYSQL_PASSWORD) @ENV(WEBHOOK_APIKEY)'
    });
    expect(env.json.items[0].uses.every((use: { hidden?: boolean }) => use.hidden === true)).toBe(true);
    expect(env.json.items[0].value).toContain('hidden');
    expect(env.text).not.toContain('change-me-demo-key');
  });

  it('evaluates the expressions of a process as saved, never revealed', async () => {
    const res = await studio.api('POST', '/api/expr', { chain: 'ORDERS_PIPELINE', process: 'GET_PENDING' });
    const result = res.json as ExprResult;
    expect(result.error).toBeUndefined();
    expect(result.items.length).toBeGreaterThan(0);
    const field = await studio.api('POST', '/api/expr', {
      chain: 'ORDERS_PIPELINE',
      process: 'GET_PENDING',
      field: 'exec.command'
    });
    expect(field.json.items.length).toBe(1);
    const config = readFileSync(demo.project.configPath, 'utf8');
    for (const value of envValues(demo.dir).filter(value => value.length >= 3 && !config.includes(value))) {
      expect(res.text).not.toContain(value);
    }
  });

  it('refuses malformed requests', async () => {
    expect((await studio.api('POST', '/api/expr', {})).status).toBe(400);
    expect((await studio.api('POST', '/api/expr', { expression: 1 })).status).toBe(400);
    expect((await studio.api('POST', '/api/expr', { expression: 'x', values: [1] })).status).toBe(400);
    expect((await studio.api('POST', '/api/expr', { process: 'P' })).status).toBe(400);
  });
});

describe('functions', () => {
  it('lists the catalog (cached)', async () => {
    const first = await studio.api('GET', '/api/functions');
    expect(first.status).toBe(200);
    expect(first.json.functions.find((item: { name: string }) => item.name === 'GV')).toBeTruthy();
    const second = await studio.api('GET', '/api/functions');
    expect(second.json).toEqual(first.json);
  });
});

describe('runs routes', () => {
  it('forward to the RunService', async () => {
    expect((await studio.api('POST', '/api/runs/preview', { chain: 'ORDERS_PIPELINE' })).json.text).toBe(
      'preview ORDERS_PIPELINE'
    );
    const started = await studio.api('POST', '/api/runs', { chain: 'ORDERS_PIPELINE' });
    expect(started.json.chain).toBe('ORDERS_PIPELINE');
    expect((await studio.api('GET', '/api/runs')).json.runs).toHaveLength(1);
    expect((await studio.api('GET', `/api/runs/${started.json.id}`)).json.id).toBe(started.json.id);
    expect((await studio.api('GET', '/api/runs/nope')).status).toBe(404);
    expect((await studio.api('POST', `/api/runs/${started.json.id}/stop`, {})).json.status).toBe('stopped');
    expect((await studio.api('POST', '/api/runs', {})).status).toBe(400);
  });
});
