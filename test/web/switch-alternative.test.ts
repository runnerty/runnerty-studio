import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyEdits } from '../../src/shared/jsonedit.ts';
import { setField } from '../../src/shared/model/index.ts';
import { switchAlternative } from '../../src/web/features/forms/schema.ts';

// The two forms of the params of a SQL executor: a query or a SQL file.
const alternatives = [{ keys: ['command'] }, { keys: ['command_file'] }];
const keyOf = (alternative: number): string => `chains/a.json#GET|exec|${alternative}`;

describe('switching the alternative of a form', () => {
  it('brings back the query after going to the SQL file and back', () => {
    const stash = new Map<string, Record<string, unknown>>();
    const query = { id: 'mysql_shop', command: 'SELECT * FROM orders WHERE status = ?', values: ['pending'] };

    const asFile = switchAlternative(alternatives, 0, 1, query, stash, keyOf);
    expect(asFile).toEqual({ id: 'mysql_shop', command_file: '', values: ['pending'] });
    expect(Object.keys(asFile)).toEqual(['id', 'command_file', 'values']);

    const back = switchAlternative(alternatives, 1, 0, asFile, stash, keyOf);
    expect(back).toEqual(query);
    expect(Object.keys(back)).toEqual(Object.keys(query));
  });

  it('brings back the file path too, as it was typed', () => {
    const stash = new Map<string, Record<string, unknown>>();
    const query = { id: 'mysql_shop', command: 'SELECT 1' };
    const asFile = switchAlternative(alternatives, 0, 1, query, stash, keyOf);
    const typed = { ...asFile, command_file: './sql/orders.sql' };
    const asQuery = switchAlternative(alternatives, 1, 0, typed, stash, keyOf);
    expect(asQuery.command).toBe('SELECT 1');
    expect(switchAlternative(alternatives, 0, 1, asQuery, stash, keyOf).command_file).toBe('./sql/orders.sql');
  });

  it('starts empty when the alternative was never shown, and keeps the other keys in place', () => {
    const stash = new Map<string, Record<string, unknown>>();
    const next = switchAlternative(alternatives, 0, 1, { id: 'x', command: 'SELECT 1', extra: true }, stash, keyOf);
    expect(Object.keys(next)).toEqual(['id', 'command_file', 'extra']);
    expect(next.command_file).toBe('');
  });

  it('leaves the chain file as it was after Query → SQL file → Query (ORDERS_PIPELINE › GET_PENDING)', () => {
    const text = readFileSync('test/fixtures/demo/chains/orders-pipeline.json', 'utf8');
    const stash = new Map<string, Record<string, unknown>>();
    const options = { prettierStable: true, eol: '\n' as const };
    const write = (current: string, exec: Record<string, unknown>): string => {
      const result = setField(
        { fileId: 'chains/orders-pipeline.json', text: current, path: [] },
        ['processes', 0, 'exec'],
        exec
      );
      if (!result.ok) throw new Error(result.message);
      return applyEdits(current, result.edits, options);
    };
    const execOf = (current: string): Record<string, unknown> => JSON.parse(current).processes[0].exec;
    const asFile = write(text, switchAlternative(alternatives, 0, 1, execOf(text), stash, keyOf));
    expect(Object.keys(execOf(asFile))).toEqual(['id', 'command_file', 'values']);
    expect(execOf(asFile).command_file).toBe('');
    const back = write(asFile, switchAlternative(alternatives, 1, 0, execOf(asFile), stash, keyOf));
    expect(back).toBe(text);
  });
});
