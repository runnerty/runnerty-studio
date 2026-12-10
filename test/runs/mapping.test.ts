import { describe, expect, it } from 'vitest';
import { shapeOfChain } from '../../src/server/runs/chain-shape.ts';
import { chainFields } from '../../src/server/runs/fields.ts';
import { levelOf, RunLog } from '../../src/server/runs/log.ts';
import { parsePreview } from '../../src/server/runs/preview.ts';
import { degrade, observe } from '../../src/server/runs/snapshot.ts';

/** The pure parts of the run adapter: shape, fields, mapping of the engine's answer, preview, log. */

const rowsChain = shapeOfChain({
  id: 'C',
  sequence: [{ id: 'FIRST', exec: {} }],
  processes: [
    { id: 'LIST', exec: {}, outputs: { n: '1' }, files: { out: 'a.csv' } },
    { id: 'EACH', for_each: { from: 'LIST', item_key: 'code', processes: [{ id: 'STEP', outputs: { r: 'x' } }] } },
    { id: 'OTHER', for_each: { from: 'LIST' }, exec: {} },
    { id: 'LAST', depends_process: { $finalized: 'EACH' }, exec: {} }
  ]
});

describe('chain shape and fields', () => {
  it('orders sequence then processes, and takes for_each out', () => {
    expect(rowsChain.processes.map(process => process.id)).toEqual(['FIRST', 'LIST', 'LAST']);
    expect(rowsChain.forEach.map(item => [item.id, item.from, item.rowsChainId, item.itemKey])).toEqual([
      ['EACH', 'LIST', 'C__EACH', 'code'],
      ['OTHER', 'LIST', 'C__OTHER', undefined]
    ]);
    // A single exec: the row process has the id of the for_each.
    expect(rowsChain.forEach[1].processes.map(process => process.id)).toEqual(['OTHER']);
  });

  it('lists leaf paths only, outputs and files from the chain file', () => {
    const fields = chainFields(rowsChain);
    expect(fields).toContain('processes.status');
    expect(fields).toContain('processes.execute_outputs.n');
    expect(fields).toContain('execution_files.LIST.out.path');
    expect(fields).toContain('processes.childs_chains.startedBy.rowIndex');
    expect(fields).toContain('processes.childs_chains.processes.execute_outputs.r');
    expect(fields).not.toContain('processes');
    expect(fields).not.toContain('processes.childs_chains');
    expect(fields.some(field => /data_output|command_executed/.test(field))).toBe(false);
  });
});

const row = (id: string, index: number, status: string, execId?: string) => ({
  id,
  uId: `${id}_${index}`,
  execId,
  status,
  started_at: '2026-01-01T00:00:01Z',
  ...(status === 'end' || status === 'error' ? { ended_at: '2026-01-01T00:00:02Z' } : {}),
  startedBy: { rowIndex: index },
  processes: [{ id: id === 'C__EACH' ? 'STEP' : 'OTHER', status }]
});

describe('mapping the engine answer', () => {
  it('maps retrying, queued and waiting processes', () => {
    const shape = shapeOfChain({ id: 'X', processes: [{ id: 'A' }, { id: 'B' }, { id: 'C' }] });
    const result = observe(
      shape,
      {
        id: 'X',
        status: 'running',
        started_at: 't',
        processes: [
          { id: 'C', status: 'stop' },
          { id: 'B', status: 'stop', queued: true },
          { id: 'A', status: 'running', started_at: 't', retries: 3, retries_count: 1 }
        ]
      },
      { stopRequested: false }
    );
    expect(result.status).toBe('running');
    expect(result.finished).toBe(false);
    expect(result.processes.map(process => [process.id, process.status])).toEqual([
      ['A', 'retrying'],
      ['B', 'queued'],
      ['C', 'waiting']
    ]);
  });

  it('separates the rows of two for_each over the same process, and is not over while rows run', () => {
    const running = observe(
      rowsChain,
      {
        id: 'C',
        status: 'running',
        processes: [
          {
            id: 'LIST',
            status: 'end',
            started_at: 't',
            childs_chains_status: 'running',
            childs_chains_total: 4,
            childs_chains_pending: 1,
            childs_chains: [
              row('C__OTHER', 0, 'end'),
              row('C__EACH', 1, 'error', 'b'),
              row('C__EACH', 0, 'running', 'a')
            ]
          }
        ]
      },
      { stopRequested: false }
    );
    const [each, other] = running.forEach;
    expect(each.rows.map(item => [item.index, item.key, item.status])).toEqual([
      [0, 'a', 'running'],
      [1, 'b', 'error']
    ]);
    expect(each.failed).toBe(1);
    // Two for_each over LIST: the engine's total and pending are of both, so they are not given.
    expect(each.total).toBeUndefined();
    expect(each.status).toBe('running');
    expect(other.rows).toHaveLength(1);
    // without item_key there is no key
    expect(other.rows[0].key).toBeUndefined();
    expect(running.finished).toBe(false);
  });

  it('is finished only when the chain ended, rows are done and it is not retrying', () => {
    const base = { id: 'C', status: 'error', started_at: 't', ended_at: 'u', processes: [] };
    expect(observe(rowsChain, base, { stopRequested: false }).finished).toBe(true);
    expect(observe(rowsChain, { ...base, retrying: true }, { stopRequested: false }).finished).toBe(false);
    expect(observe(rowsChain, { ...base, status: 'stop', retryStarting: true }, { stopRequested: false }).status).toBe(
      'running'
    );
  });

  it('an unmatched row is never attached to a container', () => {
    const shape = shapeOfChain({
      id: 'C',
      processes: [{ id: 'LIST' }, { id: 'EACH', for_each: { from: 'LIST' }, exec: {} }]
    });
    const result = observe(
      shape,
      {
        id: 'C',
        status: 'running',
        processes: [
          {
            id: 'LIST',
            status: 'end',
            started_at: 't',
            childs_chains_status: 'running',
            childs_chains: [{ status: 'end' }]
          }
        ]
      },
      { stopRequested: false }
    );
    expect(result.forEach[0].rows).toEqual([]);
    expect(result.forEach[0].reason).toMatch(/could not be matched/);
  });

  it('a process ended without a start time is skipped only with until', () => {
    const shape = shapeOfChain({ id: 'X', processes: [{ id: 'A' }] });
    const answer = { id: 'X', status: 'end', ended_at: 'u', processes: [{ id: 'A', status: 'end' }] };
    expect(observe(shape, answer, { until: 'Z', stopRequested: false }).processes[0]).toMatchObject({
      status: 'skipped',
      reason: 'until'
    });
    expect(observe(shape, answer, { stopRequested: false }).processes[0].status).toBe('unknown');
  });

  it('a row the engine has not started yet is waiting', () => {
    const result = observe(
      rowsChain,
      {
        id: 'C',
        status: 'running',
        processes: [
          {
            id: 'LIST',
            status: 'end',
            started_at: 't',
            childs_chains_status: 'running',
            childs_chains: [
              row('C__EACH', 0, 'running', 'a'),
              {
                id: 'C__EACH',
                status: 'stop',
                execId: 'b',
                startedBy: { rowIndex: 1 },
                processes: [{ id: 'STEP', status: 'stop' }]
              }
            ]
          }
        ]
      },
      { stopRequested: false }
    );
    expect(result.forEach[0].rows.map(item => [item.index, item.status])).toEqual([
      [0, 'running'],
      [1, 'waiting']
    ]);
    expect(result.forEach[0].rows[1].processes[0].status).toBe('waiting');
  });

  describe('a for_each whose from gave no rows', () => {
    const shape = shapeOfChain({
      id: 'C',
      processes: [{ id: 'LIST' }, { id: 'EACH', for_each: { from: 'LIST' }, exec: {} }]
    });
    const over = { id: 'C', status: 'end', started_at: 't', ended_at: 'u' };
    const container = (chain: Record<string, unknown>, list: Record<string, unknown>, until?: string) =>
      observe(shape, { ...chain, processes: [{ id: 'LIST', ...list }] }, { until, stopRequested: false }).forEach[0];

    it('is skipped when until left from out', () => {
      expect(container(over, { status: 'end' }, 'FIRST')).toMatchObject({
        status: 'skipped',
        reason: expect.stringMatching(/LIST was left out by until/)
      });
    });

    it('is skipped when from never ran in a finished run, waiting while the run goes on', () => {
      expect(container(over, { status: 'stop' })).toMatchObject({
        status: 'skipped',
        reason: expect.stringMatching(/LIST did not run/)
      });
      const running = container({ id: 'C', status: 'running', started_at: 't' }, { status: 'stop' });
      expect(running.status).toBe('waiting');
      expect(running.reason).toBeUndefined();
      expect(container({ id: 'C', status: 'running', started_at: 't' }, { status: 'running' }).status).toBe('waiting');
    });

    it('is skipped when from failed', () => {
      expect(container({ ...over, status: 'error' }, { status: 'error', started_at: 't' })).toMatchObject({
        status: 'skipped',
        reason: expect.stringMatching(/LIST did not end well/)
      });
    });

    it('is ignored when from was ignored', () => {
      expect(container(over, { status: 'ignored', ignore_reason: 'when' })).toMatchObject({
        status: 'ignored',
        reason: expect.stringMatching(/LIST was ignored \(when\)/)
      });
    });

    it('ended with no rows when from ended in a finished run', () => {
      expect(container(over, { status: 'end', started_at: 't' })).toMatchObject({ status: 'end', total: 0 });
    });

    it('is unknown when the state of from is unknown', () => {
      expect(container(over, { status: 'end' })).toMatchObject({
        status: 'unknown',
        reason: expect.stringMatching(/without a start time/)
      });
      expect(container(over, { status: 'weird' }).status).toBe('unknown');
      expect(observe(shape, { ...over, processes: [] }, { stopRequested: false }).forEach[0].status).toBe('unknown');
    });

    it('skipped and ignored are kept when the engine is lost', () => {
      const result = degrade(
        {
          processes: [],
          forEach: [
            { id: 'EACH', from: 'LIST', status: 'skipped', reason: 'r', failed: 0, rows: [] },
            { id: 'EACH', from: 'LIST', status: 'ignored', reason: 'r', failed: 0, rows: [] }
          ]
        },
        'lost'
      );
      expect(result.forEach.map(item => [item.status, item.reason])).toEqual([
        ['skipped', 'r'],
        ['ignored', 'r']
      ]);
    });
  });

  it('degrade keeps final states and makes the rest unknown', () => {
    const result = degrade(
      {
        processes: [
          { id: 'A', status: 'end' },
          { id: 'B', status: 'running' },
          { id: 'C', status: 'waiting' }
        ],
        forEach: [
          {
            id: 'E',
            from: 'A',
            status: 'running',
            failed: 0,
            rows: [
              { index: 0, status: 'end', processes: [{ id: 'S', status: 'end' }] },
              { index: 1, status: 'running', processes: [{ id: 'S', status: 'running' }] }
            ]
          }
        ]
      },
      'lost'
    );
    expect(result.processes.map(process => process.status)).toEqual(['end', 'unknown', 'unknown']);
    expect(result.forEach[0].status).toBe('unknown');
    expect(result.forEach[0].rows.map(item => item.status)).toEqual(['end', 'unknown']);
    expect(result.forEach[0].rows[1].reason).toBe('lost');
    expect(result.forEach[0].rows[1].processes[0]).toMatchObject({ status: 'unknown', reason: 'lost' });
  });
});

describe('preview and log', () => {
  it('parses the sections of --preview', () => {
    const text = [
      'FEATURES: forced execution until FLAKY',
      '',
      'Runs (2)',
      '  PRODUCE         shell_default',
      '  PER_X › STEP    shell_default  each row of PRODUCE',
      '',
      'Does not run (1)',
      '  LAST   shell_default  FLAKY',
      '',
      'Nothing was executed. Remove --preview to run it.'
    ].join('\n');
    expect(parsePreview(text)).toEqual({ runs: ['PRODUCE', 'PER_X › STEP'], skipped: ['LAST'] });
  });

  it('splits lines, takes the level from the prefix and caps the log', () => {
    const log = new RunLog(3);
    expect(log.write('stdout', 'info: a\nwarn: b\npart')).toHaveLength(2);
    expect(log.write('stdout', 'ial\nerror: c\n').map(line => line.text)).toEqual(['partial', 'error: c']);
    expect(log.lines.map(line => line.text)).toEqual(['warn: b', 'partial', 'error: c']);
    expect(log.lines.map(line => line.level)).toEqual(['warn', undefined, 'error']);
    expect(levelOf('debug: x')).toBe('debug');
  });
});
