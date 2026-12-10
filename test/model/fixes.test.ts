import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Diagnostic, ValidateResult } from '../../src/shared/api.ts';
import { applyEdits } from '../../src/shared/jsonedit.ts';
import {
  applyFix,
  availableFixes,
  buildProjectModel,
  literalRanges,
  scanSql,
  shellQuoteAt,
  wrapIgnoredParts,
  type ProjectOperationResult
} from '../../src/shared/model/index.ts';
import { applyProjectResult, PLAN_REFERENCE, projectDocuments, removeTemp, runnerty, tempProject } from './helpers.ts';

const PHASE2 = path.join(PLAN_REFERENCE, 'phase2');

interface TestRun {
  passed: number;
  failed: number;
  tests: { name: string; failures: string[] }[];
}

const validate = (folder: string): Diagnostic[] => runnerty<ValidateResult>(folder, ['validate', '--json']).diagnostics;
const same = (a: Diagnostic, b: Diagnostic): boolean =>
  a.code === b.code && a.chain === b.chain && a.process === b.process && a.path === b.path && a.message === b.message;

let folder = '';
beforeAll(() => {
  folder = tempProject(PHASE2);
});
afterAll(() => removeTemp(folder));

/** Finds a diagnostic of the temp copy, applies its fix there, and checks it is gone (and no error came). */
async function fix(
  code: string,
  process: string | undefined,
  field: string,
  fixId: string
): Promise<ProjectOperationResult> {
  const documents = projectDocuments(folder);
  const project = buildProjectModel(documents);
  const before = validate(folder);
  const diagnostic = before.find(item => item.code === code && item.process === process && item.path === field);
  expect(diagnostic, `${code} ${process} ${field}`).toBeDefined();
  expect(availableFixes(project, diagnostic!).map(item => item.id)).toContain(fixId);
  const result = applyFix(project, diagnostic!, fixId);
  expect(result.ok, result.ok ? '' : result.message).toBe(true);
  await applyProjectResult(documents, result, folder);
  const after = validate(folder);
  expect(after.filter(item => same(item, diagnostic!))).toEqual([]);
  expect(after.filter(item => item.level === 'error')).toEqual([]);
  return result;
}

const chainValue = (): { processes: Record<string, any>[]; notifications?: Record<string, unknown> } =>
  JSON.parse(fs.readFileSync(path.join(folder, 'chains/fixes.json'), 'utf8'));

describe('quick fixes, applied on a copy: the diagnostic is gone', () => {
  it('the commands before the fixes (runnerty test)', () => {
    fs.writeFileSync(
      path.join(folder, 'tests/fixes.test.json'),
      JSON.stringify({
        chain: 'FIXES',
        simulate: { LIST: { data_output: [{ name: 'Ana' }] }, CHECKED: {}, LITERAL: {}, SAY: {}, SAVE: {} },
        expect: {
          processes: { CHECKED: { received: { command: 'echo 1 items; echo "total 1"' } } },
          rows: {
            EACH: [
              {
                processes: {
                  SAY: { received: { command: "echo Hello 'Ana'" } },
                  SAVE: { received: { values: ['x', 'y'] } }
                }
              }
            ]
          }
        }
      })
    );
    const run = runnerty<TestRun>(folder, ['test', 'tests/fixes.test.json', '--json']);
    fs.rmSync(path.join(folder, 'tests/fixes.test.json'));
    expect(run.tests.flatMap(item => item.failures)).toEqual([]);
  });

  it('condition-ignored (depends_process and when): wrapped in $and', async () => {
    const result = await fix('condition-ignored', 'CHECKED', 'depends_process', 'wrap-in-and');
    expect(result.ok && result.preview[0]).toMatchObject({
      what: 'depends_process',
      before: '{"$end":"LIST","$finalized":"LIST"}'
    });
    await fix('condition-ignored', 'CHECKED', 'when', 'wrap-in-and');
    const checked = chainValue().processes[1];
    expect(checked.depends_process).toEqual({ $and: [{ $end: 'LIST' }, { $finalized: 'LIST' }] });
    expect(checked.when).toEqual({ $and: [{ '@OUT(LIST, count)': { $gt: 0 } }, { '@OUT(LIST, count)': { $lt: 5 } }] });
  });

  it('outside-value-in-shell-command: to env with a free name, "$NAME" in and out of double quotes', async () => {
    await fix('outside-value-in-shell-command', 'CHECKED', 'exec.command', 'move-to-env');
    expect(chainValue().processes[1].exec).toEqual({
      id: 'shell_default',
      command: 'echo "$LIST_COUNT_2" items; echo "total $LIST_COUNT_2"',
      env: { LIST_COUNT: 'other', LIST_COUNT_2: '@OUT(LIST, count)' }
    });
    await fix('outside-value-in-shell-command', 'SAY', 'exec.command', 'move-to-env');
    expect(chainValue().processes[3].for_each.processes[0].exec).toEqual({
      id: 'shell_default',
      command: 'echo Hello "$NAME"',
      env: { NAME: '@ITEM(name)' }
    });
  });

  it('a value inside single quotes is not interpreted: no fix', () => {
    const project = buildProjectModel(projectDocuments(folder));
    const literal = validate(folder).find(
      item => item.code === 'outside-value-in-shell-command' && item.process === 'LITERAL'
    )!;
    expect(literal).toBeDefined();
    expect(availableFixes(project, literal)).toEqual([]);
  });

  it('outside-value-in-sql-query (MySQL): ? at its place, the value in values at the right position', async () => {
    await fix('outside-value-in-sql-query', 'SAVE', 'exec.command', 'use-parameter');
    expect(chainValue().processes[3].for_each.processes[1].exec).toEqual({
      id: 'mysql_main',
      command: "UPDATE t SET note = '?' /* ? */ WHERE a = ? AND name = ? AND b = ? -- ?",
      values: ['x', '@ITEM(name)', 'y']
    });
  });

  it('unknown-property, unknown-function, deadline-not-notified, queue-of-its-chain', async () => {
    await fix('unknown-property', 'CHECKED', 'retry_dely', 'rename-property');
    expect(chainValue().processes[1].retry_delay).toBe('1s');
    await fix('unknown-function', 'CHECKED', 'notifications.on_end[0].message', 'rename-function');
    expect(chainValue().processes[1].notifications.on_end[0].message).toBe('@UPPER(@GV(CHAIN_ID)) checked');
    await fix('deadline-not-notified', undefined, 'notifications.on_deadline', 'add-on-deadline:console_default');
    const late = JSON.parse(fs.readFileSync(path.join(folder, 'chains/deadline.json'), 'utf8'));
    expect(late.notifications.on_deadline[0]).toEqual({
      id: 'console_default',
      mode: 'warn',
      message: '@GV(CHAIN_ID) of @GV(CHAIN_DEADLINE_SCHEDULED_AT) is late: @GV(CHAIN_DEADLINE_STATE)'
    });
    expect(Object.keys(late)).toEqual(['id', 'triggers', 'notifications', 'processes']);
    await fix('queue-of-its-chain', 'LIST', 'queue', 'remove-queue');
    expect(chainValue().processes[0].queue).toBeUndefined();
  });

  it('after the fixes the commands get the same values, as data (runnerty test)', () => {
    fs.writeFileSync(
      path.join(folder, 'tests/fixes.test.json'),
      JSON.stringify({
        chain: 'FIXES',
        simulate: { LIST: { data_output: [{ name: 'Ana' }] }, CHECKED: {}, LITERAL: {}, SAY: {}, SAVE: {} },
        expect: {
          processes: {
            CHECKED: {
              received: {
                command: 'echo "$LIST_COUNT_2" items; echo "total $LIST_COUNT_2"',
                env: { LIST_COUNT: 'other', LIST_COUNT_2: '1' }
              }
            }
          },
          rows: {
            EACH: [
              {
                processes: {
                  SAY: { received: { command: 'echo Hello "$NAME"', env: { NAME: 'Ana' } } },
                  SAVE: { received: { values: ['x', 'Ana', 'y'] } }
                }
              }
            ]
          }
        }
      })
    );
    const run = runnerty<TestRun>(folder, ['test', 'tests/fixes.test.json', '--json']);
    expect(run.tests.flatMap(item => item.failures)).toEqual([]);
    expect(run.passed).toBe(1);
  });
});

describe('the pieces of the fixes', () => {
  it('literal ranges as the interpreter reads them', () => {
    // runnerty expr gives: echo '@GV(A)' x='2' ("@GV(C)") ,'4' — a quote that starts a token opens a literal
    const text = "echo '@GV(A)' x='@GV(B)' (\"@GV(C)\") ,'@GV(D)'";
    const literal = literalRanges(text).map(([start, end]) => text.slice(start, end));
    expect(literal).toEqual(["'@GV(A)'", '\' ("@GV(C)") ,\'', "'"]);
  });

  it('shell quoting', () => {
    const text = `a "b c" 'd e' f`;
    expect(shellQuoteAt(text, text.indexOf('b'))).toBe('double');
    expect(shellQuoteAt(text, text.indexOf('d'))).toBe('single');
    expect(shellQuoteAt(text, text.indexOf('f'))).toBe('none');
    expect(shellQuoteAt('a \\"b', 4)).toBe('none');
  });

  it('SQL placeholders outside quotes and comments', () => {
    const sql = 'SELECT \'?\', "a?", `?` FROM t /* ? */ WHERE a = ? AND b = ?? -- ?\n AND c = ? # ?';
    const { placeholders } = scanSql(sql);
    expect(placeholders.map(at => sql.slice(at, at + 2))).toEqual(['? ', '??', '? ']);
  });

  it('wrapIgnoredParts keeps the read part first and nests what it must', () => {
    expect(wrapIgnoredParts({ $end: 'A' })).toEqual({ $end: 'A' });
    expect(wrapIgnoredParts({ $or: [{ $end: 'A' }, { $end: 'B', $fail: 'C' }], $end: 'D' })).toEqual({
      $and: [{ $or: [{ $end: 'A' }, { $and: [{ $end: 'B' }, { $fail: 'C' }] }] }, { $end: 'D' }]
    });
    expect(wrapIgnoredParts({ $and: [{ x: { $gt: 1, $lt: 3 } }], $end: 'B' })).toEqual({
      $and: [{ $and: [{ x: { $gt: 1 } }, { x: { $lt: 3 } }] }, { $end: 'B' }]
    });
  });

  it('shell: @GV(PROCESS_EXEC_*) outside quotes and inside shell single quotes that the interpreter reads', () => {
    const chain = {
      id: 'SH',
      processes: [
        {
          id: 'P',
          exec: { id: 'sh', command: "x='@GV(PROCESS_EXEC_MSG_OUTPUT)'; echo @GV(PROCESS_EXEC_MSG_OUTPUT)!" }
        }
      ]
    };
    const documents = [
      {
        id: 'config.json',
        kind: 'config' as const,
        text: '{"executors":[{"id":"sh","type":"@runnerty-executor-shell"}]}'
      },
      { id: 'plan.json', kind: 'plan' as const, text: JSON.stringify({ chains: [chain] }) }
    ];
    const diagnostic: Diagnostic = {
      level: 'warning',
      code: 'outside-value-in-shell-command',
      chain: 'SH',
      process: 'P',
      path: 'exec.command',
      message:
        '@GV(PROCESS_EXEC_MSG_OUTPUT) can come from outside the plan (a result of a process) and is written in the text of a shell command: it is run as shell.',
      suggestion:
        'Give it in "env" ("env": { "PROCESS_EXEC_MSG_OUTPUT": "@GV(PROCESS_EXEC_MSG_OUTPUT)" }) and write "$PROCESS_EXEC_MSG_OUTPUT" in the command.'
    };
    const result = applyFix(buildProjectModel(documents), diagnostic, 'move-to-env');
    if (!result.ok) throw new Error(result.message);
    const text = applyEdits(documents[1].text, result.changes[0].edits, { prettierStable: true, eol: '\n' });
    expect(JSON.parse(text).chains[0].processes[0].exec).toEqual({
      id: 'sh',
      // (the quote after the first value opens a literal to the end: runnerty expr leaves the second as written)
      command: `x=''"$PROCESS_EXEC_MSG_OUTPUT"''; echo @GV(PROCESS_EXEC_MSG_OUTPUT)!`,
      env: { PROCESS_EXEC_MSG_OUTPUT: '@GV(PROCESS_EXEC_MSG_OUTPUT)' }
    });
    expect(result.preview.map(item => item.what)).toEqual(['exec.command', 'exec.env.PROCESS_EXEC_MSG_OUTPUT']);
  });

  it('SQL Server: @name and inputs; a value inside a larger quoted text is left alone', () => {
    const chain = {
      id: 'SQL',
      processes: [
        {
          id: 'Q',
          exec: {
            id: 'mssql',
            command: 'SELECT * FROM t WHERE a = "@ITEM(a)" AND b = @ITEM(a)',
            inputs: { A: 'other' }
          }
        },
        { id: 'R', exec: { id: 'mssql', command: 'SELECT * FROM t WHERE a LIKE "x@ITEM(a)"' } }
      ]
    };
    const documents = [
      {
        id: 'config.json',
        kind: 'config' as const,
        text: '{"executors":[{"id":"mssql","type":"@runnerty-executor-sqlserver"}]}'
      },
      { id: 'plan.json', kind: 'plan' as const, text: JSON.stringify({ chains: [chain] }) }
    ];
    const project = buildProjectModel(documents);
    const diagnostic = (process: string): Diagnostic => ({
      level: 'warning',
      code: 'outside-value-in-sql-query',
      chain: 'SQL',
      process,
      path: 'exec.command',
      message:
        '@ITEM(a) can come from outside the plan (a field of the row of the for_each) and is written in the text of a query: it is run as SQL.',
      suggestion: 'Write @A in its place, without quotes, and give it in "inputs" ("inputs": { "A": "@ITEM(a)" }).'
    });
    const result = applyFix(project, diagnostic('Q'), 'use-parameter');
    if (!result.ok) throw new Error(result.message);
    const text = applyEdits(documents[1].text, result.changes[0].edits, { prettierStable: true, eol: '\n' });
    expect(JSON.parse(text).chains[0].processes[0].exec).toEqual({
      id: 'mssql',
      command: 'SELECT * FROM t WHERE a = @A_2 AND b = @A_2',
      inputs: { A: 'other', A_2: '@ITEM(a)' }
    });
    expect(availableFixes(project, diagnostic('R'))).toEqual([]);
  });
});
