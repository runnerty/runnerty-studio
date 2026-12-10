import { describe, expect, it } from 'vitest';
import { applyEdits, parseDocument } from '../../src/shared/jsonedit.ts';
import {
  buildProjectModel,
  findChain,
  findProcessReferences,
  renameProcess,
  type ProjectDocument
} from '../../src/shared/model/index.ts';
import { DEMO, prettierFormat, projectDocuments } from './helpers.ts';

const STABLE = { prettierStable: true, eol: '\n' as const };
const demo = buildProjectModel(projectDocuments(DEMO));
const docOf = (project: ReturnType<typeof buildProjectModel>, chainId: string) => {
  const chain = findChain(project, chainId)!;
  return { fileId: chain.fileId, text: project.documents.get(chain.fileId)!.text, path: chain.path };
};

describe('(f) rename', () => {
  it('SAVE of ORDERS_PIPELINE is refused: a test names it (line 87)', () => {
    const result = renameProcess(docOf(demo, 'ORDERS_PIPELINE'), 'PER_ORDER/SAVE', 'STORE', demo);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('external-references');
    expect(result.message).toContain('tests/orders-pipeline.test.json:87');
    const external = result.references!.filter(reference => reference.fileId !== 'chains/orders-pipeline.json');
    expect(external.map(reference => [reference.kind, reference.line])).toEqual([
      ['test-simulate', 36],
      ['test-row-process', 63],
      ['test-row-process', 70],
      ['test-notification', 87],
      ['test-row-process', 144]
    ]);
    expect(external.find(reference => reference.line === 87)).toMatchObject({
      fileId: 'tests/orders-pipeline.test.json',
      path: ['tests', 0, 'expect', 'notifications', 0, 'process'],
      column: 13,
      text: '"SAVE"'
    });
  });

  it('GET_LOW_STOCK of STOCK_ALERTS (only named in its file) is renamed everywhere, @OUT included', async () => {
    const doc = docOf(demo, 'STOCK_ALERTS');
    const result = renameProcess(doc, 'GET_LOW_STOCK', 'LOW_STOCK', demo);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = await prettierFormat(applyEdits(doc.text, result.edits, STABLE), doc.fileId);
    expect(after).toBe(doc.text.replaceAll('GET_LOW_STOCK', 'LOW_STOCK'));
    expect(after).toContain('"COUNT": "@OUT(LOW_STOCK, count)"');
    expect(after).toContain('"for_each": { "from": "LOW_STOCK", "item_key": "sku" }');
  });

  it('renames in dependencies of every shape, keys, notifications, @FILE and depends_chains of the same file', () => {
    const plan = {
      chains: [
        {
          id: 'MAIN',
          notifications: {
            on_end: [{ id: 'console_default', message: 'sent @FILE(EXPORT, csv) (@FILESIZEQ(EXPORT, csv) bytes)' }]
          },
          processes: [
            {
              id: 'EXPORT',
              files: { csv: 'e.csv' },
              outputs: { rows: '3' },
              exec: { id: 'shell_default', command: 'echo > @FILEQ(csv)' }
            },
            {
              id: 'A',
              depends_process: 'EXPORT',
              exec: { id: 'shell_default', command: 'echo @OUTQ(EXPORT, rows) @OUT( EXPORT , rows)' }
            },
            {
              id: 'B',
              depends_process: { $or: [{ $fail: 'EXPORT' }, { '@OUT(EXPORT, rows)': { $gt: 0 } }] },
              exec: { id: 'shell_default', command: 'echo' }
            },
            {
              id: 'C',
              depends_process: { $end: 'A', $fail: 'EXPORT' },
              when: { '@OUT(EXPORT, rows)': { '@OUT(EXPORT, rows)': 1 } },
              exec: { id: 'shell_default', command: 'echo' }
            },
            {
              id: 'F',
              for_each: {
                from: 'EXPORT',
                processes: [{ id: 'R', exec: { id: 'shell_default', command: 'echo @OUT(EXPORT, rows)' } }]
              }
            }
          ]
        },
        {
          id: 'NEXT',
          depends_chains: { chain_id: 'MAIN', process_id: 'EXPORT' },
          processes: [{ id: 'X', exec: { id: 'shell_default', command: 'echo @OUT(EXPORT, rows)' } }]
        }
      ]
    };
    const text = JSON.stringify(plan, null, 2);
    const project = buildProjectModel([{ id: 'plan.json', kind: 'plan', text }]);
    const chain = findChain(project, 'MAIN')!;
    const references = findProcessReferences(project, { chain, process: 'EXPORT' });
    expect(references.map(reference => reference.kind).sort()).toEqual(
      [
        'depends_chains',
        'depends_process',
        'depends_process',
        'depends_process',
        'expression',
        'expression',
        'expression',
        'expression',
        'expression',
        'expression',
        'expression',
        'expression',
        'for_each.from'
      ].sort()
    );
    const result = renameProcess({ fileId: 'plan.json', text, path: chain.path }, 'EXPORT', 'DUMP', project);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = applyEdits(text, result.edits, STABLE);
    // Everything that named EXPORT names DUMP; the other chain's own @OUT(EXPORT, …) is another scope: untouched.
    const expected = JSON.parse(JSON.stringify(plan).replaceAll('EXPORT', 'DUMP')) as typeof plan;
    (expected.chains[1].processes[0].exec as { command: string }).command = 'echo @OUT(EXPORT, rows)';
    expect(parseDocument(after).value).toEqual(expected);
    expect(after).toContain('"echo @OUTQ(DUMP, rows) @OUT( DUMP , rows)"');
  });

  it('follows the scope of rows: a row reads its own processes first', () => {
    const chain = {
      id: 'S',
      processes: [
        { id: 'X', outputs: { v: '1' }, exec: { id: 'shell_default', command: 'echo' } },
        {
          id: 'F',
          for_each: {
            from: 'X',
            processes: [
              { id: 'X', outputs: { v: '2' }, exec: { id: 'shell_default', command: 'echo' } },
              { id: 'Y', depends_process: ['X'], exec: { id: 'shell_default', command: 'echo @OUT(X, v)' } }
            ]
          }
        },
        { id: 'Z', depends_process: ['X'], exec: { id: 'shell_default', command: 'echo @OUT(X, v)' } }
      ]
    };
    const text = JSON.stringify(chain, null, 2);
    const doc = { fileId: 'chains/s.json', text, path: [] };
    const main = renameProcess(doc, 'X', 'MAIN_X');
    expect(main.ok).toBe(true);
    if (!main.ok) return;
    const afterMain = parseDocument(applyEdits(text, main.edits, STABLE)).value as typeof chain;
    expect(afterMain.processes[1].for_each!.processes[1]).toEqual(chain.processes[1].for_each!.processes[1]);
    expect(afterMain.processes[2].exec.command).toBe('echo @OUT(MAIN_X, v)');
    expect(afterMain.processes[1].for_each!.from).toBe('MAIN_X');
    const row = renameProcess(doc, 'F/X', 'ROW_X');
    expect(row.ok).toBe(true);
    if (!row.ok) return;
    const afterRow = parseDocument(applyEdits(text, row.edits, STABLE)).value as typeof chain;
    expect(afterRow.processes[1].for_each!.processes[1]).toEqual({
      id: 'Y',
      depends_process: ['ROW_X'],
      exec: { id: 'shell_default', command: 'echo @OUT(ROW_X, v)' }
    });
    expect(afterRow.processes[2]).toEqual(chain.processes[2]);
  });

  it('a rename refused when another chain file names the process', () => {
    const documents: ProjectDocument[] = [
      { id: 'config.json', kind: 'config', text: '{}' },
      {
        id: 'plan.json',
        kind: 'plan',
        text: '{ "chains": [{ "chain_path": "chains/a.json" }, { "chain_path": "chains/b.json" }] }'
      },
      { id: 'chains/a.json', kind: 'chain', text: '{ "id": "A", "processes": [{ "id": "P", "exec": {} }] }' },
      {
        id: 'chains/b.json',
        kind: 'chain',
        text: '{\n  "id": "B",\n  "depends_chains": { "chain_id": "A", "process_id": "P" },\n  "processes": []\n}'
      }
    ];
    const project = buildProjectModel(documents);
    const result = renameProcess({ fileId: 'chains/a.json', text: documents[2].text, path: [] }, 'P', 'Q', project);
    expect(!result.ok && result.references).toEqual([
      {
        kind: 'depends_chains',
        fileId: 'chains/b.json',
        path: ['depends_chains', 'process_id'],
        inKey: false,
        text: '"P"',
        chain: 'B',
        line: 3,
        column: 40
      }
    ]);
  });

  it('finds the test references of a for_each (CHAIN/PROCESS, rows) and of a main process', () => {
    const test = {
      chain: 'C/F',
      simulate: { R: {} },
      expect: { rows: [{ processes: { R: 'end' } }] },
      tests: [
        { chain: 'C', expect: { processes: { P: 'end' }, rows: { F: ['end'] }, notifications: [{ process: 'P' }] } }
      ]
    };
    const project = buildProjectModel([
      {
        id: 'plan.json',
        kind: 'plan',
        text: JSON.stringify({
          chains: [
            {
              id: 'C',
              processes: [
                { id: 'P', exec: {} },
                { id: 'F', for_each: { from: 'P', processes: [{ id: 'R', exec: {} }] } }
              ]
            }
          ]
        })
      },
      { id: 'tests/c.test.json', kind: 'test', text: JSON.stringify(test, null, 2) }
    ]);
    const chain = findChain(project, 'C')!;
    const kinds = (process: string) =>
      findProcessReferences(project, { chain, process }).map(
        reference => `${reference.kind} ${reference.path.join('.')}`
      );
    expect(kinds('F')).toEqual(['test-chain chain', 'test-expect-rows tests.0.expect.rows.F']);
    expect(kinds('F/R')).toEqual(['test-simulate simulate.R', 'test-row-process expect.rows.0.processes.R']);
    expect(kinds('P')).toEqual([
      'for_each.from chains.0.processes.1.for_each.from',
      'test-expect-process tests.0.expect.processes.P',
      'test-notification tests.0.expect.notifications.0.process'
    ]);
  });
});
