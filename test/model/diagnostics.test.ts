import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Diagnostic, ValidateResult } from '../../src/shared/api.ts';
import { buildProjectModel, locateDiagnostic } from '../../src/shared/model/index.ts';
import { DEMO, projectDocuments, removeTemp, runnerty, tempProject } from './helpers.ts';

const demo = buildProjectModel(projectDocuments(DEMO));
const locate = (diagnostic: Partial<Diagnostic>) =>
  locateDiagnostic(demo, { level: 'error', code: 'x', message: 'm', ...diagnostic });

describe('diagnostics → graph element and JSON path', () => {
  it('a chain path goes to the Start node', () => {
    expect(locate({ chain: 'ORDERS_PIPELINE', path: 'triggers[0].schedule_interval' })).toEqual({
      fileId: 'chains/orders-pipeline.json',
      chain: 'ORDERS_PIPELINE',
      node: '@start',
      path: ['triggers', 0, 'schedule_interval'],
      exact: true,
      line: 8,
      column: 7
    });
  });

  it('a process path, and a missing key shown on its parent', () => {
    expect(locate({ chain: 'ORDERS_PIPELINE', process: 'NOTHING_TO_DO', path: 'exec.command' })).toMatchObject({
      node: 'NOTHING_TO_DO',
      path: ['processes', 1, 'exec', 'command'],
      exact: true,
      line: 59
    });
    expect(locate({ chain: 'ORDERS_PIPELINE', process: 'GET_PENDING', path: 'depends_process' })).toMatchObject({
      node: 'GET_PENDING',
      path: ['processes', 0],
      exact: false
    });
  });

  it('rows of a for_each, as CHAIN__PROCESS or with the parent chain', () => {
    expect(locate({ chain: 'ORDERS_PIPELINE__PER_ORDER', process: 'SAVE', path: 'exec.id' })).toMatchObject({
      chain: 'ORDERS_PIPELINE',
      node: 'PER_ORDER/SAVE',
      path: ['processes', 2, 'for_each', 'processes', 1, 'exec', 'id'],
      exact: true
    });
    expect(locate({ chain: 'ORDERS_PIPELINE', process: 'SCORE', path: 'outputs' })).toMatchObject({
      node: 'PER_ORDER/SCORE',
      exact: true
    });
    expect(locate({ chain: 'STOCK_ALERTS__SAVE_ALERT', process: 'SAVE_ALERT', path: 'exec.id' })).toMatchObject({
      node: 'SAVE_ALERT',
      path: ['processes', 1, 'exec', 'id']
    });
  });

  it('schema errors with indexes of the chain as written', () => {
    expect(locate({ chain: 'DEMO_RESET', path: 'sequence[2].exec.command' })).toMatchObject({
      node: 'EMPTY_RUNS',
      path: ['sequence', 2, 'exec', 'command'],
      exact: true
    });
    expect(locate({ chain: 'ORDERS_PIPELINE', path: 'processes[2].for_each.processes[0].retries' })).toMatchObject({
      node: 'PER_ORDER/SCORE',
      path: ['processes', 2, 'for_each', 'processes', 0],
      exact: false
    });
  });

  it('a file without a chain', () => {
    expect(locate({ fileId: 'config.json', path: 'executors[4].port' })).toMatchObject({
      fileId: 'config.json',
      path: ['executors', 4, 'port'],
      exact: true,
      line: 36
    });
    expect(locate({ file: `${DEMO}/config.json` })).toMatchObject({ fileId: 'config.json', path: [] });
    expect(locate({ chain: 'NOPE' })).toBeNull();
  });

  it('every diagnostic of a broken copy of the demo is located', () => {
    const folder = tempProject(DEMO);
    try {
      const edit = (file: string, change: (value: any) => void): void => {
        const full = path.join(folder, file);
        const value = JSON.parse(fs.readFileSync(full, 'utf8'));
        change(value);
        fs.writeFileSync(full, JSON.stringify(value, null, 2));
      };
      edit('chains/orders-pipeline.json', chain => {
        chain.processes[2].for_each.processes[0].depends_process = ['GET_PENDING'];
        chain.processes[2].for_each.processes[1].exec.id = 'nope';
        chain.processes[3].depends_process = { $end: 'NOTHING_TO_DO', $fail: 'GET_PENDING' };
        chain.triggers[0].schedule_interval = { rule: '99 * * * *' };
      });
      edit('chains/stock-alerts.json', chain => {
        chain.processes[1].exec.id = 'nope2';
      });
      edit('chains/demo-reset.json', chain => {
        chain.sequence[2].retries = 'x';
      });
      const validation = runnerty<ValidateResult>(folder, ['validate', '--json']);
      expect(validation.diagnostics.length).toBeGreaterThanOrEqual(6);
      const project = buildProjectModel(projectDocuments(folder));
      for (const diagnostic of validation.diagnostics) {
        const target = locateDiagnostic(project, diagnostic);
        expect(target, JSON.stringify(diagnostic)).not.toBeNull();
        expect(target!.node, JSON.stringify(diagnostic)).toBeDefined();
        expect(target!.line).toBeGreaterThan(0);
      }
      const nodes = validation.diagnostics.map(diagnostic => locateDiagnostic(project, diagnostic)!.node).sort();
      expect(nodes).toEqual(
        ['@start', 'EMPTY_RUNS', 'PER_ORDER/SAVE', 'PER_ORDER/SCORE', 'REPORT', 'SAVE_ALERT'].sort()
      );
    } finally {
      removeTemp(folder);
    }
  });
});
