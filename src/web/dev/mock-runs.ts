/**
 * Runs in the mock API (`VITE_MOCK=1`): scripted runs of the demo chains played through the fake event stream,
 * with the shapes the real server sends (src/server/runs/snapshot.ts). One script per chain:
 *
 *   ORDERS_PIPELINE       fast and successful: a for_each of 8 rows, ALERT ignored (when) in 5 of them
 *   STOCK_ALERTS          a single-exec for_each of 4 rows whose third row fails: the chain ends in error
 *   CUSTOMER_SEGMENTS     long: it runs until stopped; Stop takes a while, Force stop kills it (unknown states)
 *   RETRIES_AND_TIMEOUTS  FLAKY retries and ends, then the engine dies: what was not final becomes unknown
 *   WEBHOOK_NEW_ORDER     fails to start
 *   DEMO_RESET            log only: the engine's API never answers; it runs until stopped
 *
 * Preview: every process runs, except those after `until` in file order; with `forceProcess`, only that process
 * (and, with `forceProcessDependents`, every process after it in file order). `until` on a for_each is refused, as
 * the real server does. The snapshot echoes the options of the request; processes left out by `forceProcess` are
 * `skipped` with the reason `force_process`.
 *
 * History (`GET /api/runs?history=1`): this session's runs and five runs of "earlier sessions" (yesterday and before;
 * one of them reports a process the chain no longer has). Hooked from mock.ts with `installMockRuns(emit)`.
 */
import type {
  ForEachRunState,
  LogLine,
  ProcessRunState,
  RowRunState,
  RunPreview,
  RunRequest,
  RunSnapshot,
  StudioEvent
} from '../../shared/api.ts';

type Emit = (event: StudioEvent) => void;
type Lines = [at: number, text: string, stream?: LogLine['stream'], level?: LogLine['level']][];

interface Context {
  /** ms since the run started. */
  t: number;
  iso: (ms: number) => string;
  stopAt?: number;
  forced?: boolean;
}

interface Script {
  processes: string[];
  forEach?: { id: string; from: string; processes: string[] };
  state: (c: Context) => Partial<RunSnapshot> & { final?: boolean };
  logs: Lines;
}

/** A process that is waiting before `start`, running until `end`, then ended with `extra`. */
function timed(
  id: string,
  c: Context,
  start: number,
  end: number,
  extra: Partial<ProcessRunState> = {}
): ProcessRunState {
  if (c.t < start) return { id, status: 'waiting' };
  if (c.t < end) return { id, status: 'running', startedAt: c.iso(start) };
  return { id, status: 'end', startedAt: c.iso(start), endedAt: c.iso(end), ...extra };
}

const KILLED = 'The engine was killed from the Studio (signal SIGKILL) before the final states were read.';

function degrade(process: ProcessRunState, reason: string): ProcessRunState {
  return ['end', 'error', 'ignored', 'skipped', 'stopped'].includes(process.status)
    ? process
    : { ...process, status: 'unknown', reason };
}

// ───────────────────────────── Scripts ─────────────────────────────

const ORDERS = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008];
const DECISIONS = ['approved', 'review', 'approved', 'approved', 'rejected', 'approved', 'review', 'approved'];

const scripts: Record<string, Script> = {
  ORDERS_PIPELINE: {
    processes: ['GET_PENDING', 'NOTHING_TO_DO', 'REPORT', 'RECORD_RUN'],
    forEach: { id: 'PER_ORDER', from: 'GET_PENDING', processes: ['SCORE', 'SAVE', 'ALERT'] },
    logs: [
      [350, 'info: ▶ ORDERS_PIPELINE started'],
      [900, 'info:   8 pending orders'],
      [1800, 'info:   order 1001: approved (score 12)'],
      [1900, 'info:   order 1002: review (score 61)'],
      [2050, 'warn:   ⚠ order 1002 of Lucía Gómez is review: amount over the automatic limit', 'stdout', 'warn'],
      [2700, 'info:   order 1004: approved (score 8)'],
      [2800, 'info:   order 1005: rejected (score 88)'],
      [2950, 'warn:   ⚠ order 1005 of Ada Byrne is rejected: shipping and customer countries differ', 'stdout', 'warn'],
      [4300, 'info:   report of 8 orders: /projects/demo/.runnerty/files/orders_report.csv'],
      [4900, 'info: ✔ ORDERS_PIPELINE ended']
    ],
    state: c => {
      const rows: RowRunState[] = [];
      for (let i = 0; i < ORDERS.length; i++) {
        const start = 1000 + Math.floor(i / 3) * 900 + (i % 3) * 60;
        if (c.t < start) continue;
        const flagged = DECISIONS[i] !== 'approved';
        const score = timed('SCORE', c, start, start + 250, {
          outputs: { score: flagged ? 61 + i : 8 + i, decision: DECISIONS[i], reasons: flagged ? 'over limit' : '' }
        });
        const save = timed('SAVE', c, start + 250, start + 500);
        let alert: ProcessRunState = timed('ALERT', c, start + 500, start + 700, {
          msgOutput: `⚠ order ${ORDERS[i]} is ${DECISIONS[i]}\n`
        });
        if (!flagged && c.t >= start + 500) {
          alert = { id: 'ALERT', status: 'ignored', reason: 'when' };
        }
        const over = c.t >= start + 700;
        rows.push({
          index: i,
          key: String(ORDERS[i]),
          status: over ? 'end' : 'running',
          startedAt: c.iso(start),
          ...(over ? { endedAt: c.iso(start + 700) } : {}),
          processes: [score, save, alert]
        });
      }
      const rowsOver = rows.filter(r => r.status === 'end').length;
      const perOrder: ForEachRunState = {
        id: 'PER_ORDER',
        from: 'GET_PENDING',
        status: c.t < 900 ? 'waiting' : rowsOver === ORDERS.length ? 'end' : 'running',
        failed: 0,
        rows,
        ...(c.t >= 900 ? { total: 8, pending: ORDERS.length - rowsOver } : {})
      };
      const done = c.t >= 4900;
      return {
        status: c.t < 300 ? 'starting' : done ? 'end' : 'running',
        processes: [
          timed('GET_PENDING', c, 400, 900, {
            outputs: { count: 8 },
            msgOutput: '[{"id":1001,"customer":"Lucía Gómez","amount":120.5}, …]'
          }),
          c.t >= 900
            ? { id: 'NOTHING_TO_DO', status: 'ignored', reason: 'when' }
            : { id: 'NOTHING_TO_DO', status: 'waiting' },
          timed('REPORT', c, 3700, 4300, {
            files: [{ name: 'report', path: '/projects/demo/.runnerty/files/orders_report.csv' }]
          }),
          timed('RECORD_RUN', c, 4400, 4800, { outputs: {} })
        ],
        forEach: [perOrder],
        ...(done ? { endedAt: c.iso(4900), final: true } : {})
      };
    }
  },

  STOCK_ALERTS: {
    processes: ['GET_LOW_STOCK', 'SUMMARY'],
    forEach: { id: 'SAVE_ALERT', from: 'GET_LOW_STOCK', processes: ['SAVE_ALERT'] },
    logs: [
      [300, 'info: ▶ STOCK_ALERTS started'],
      [800, 'info:   4 products under their minimum stock'],
      [
        2300,
        "error: STOCK_ALERTS › SAVE_ALERT failed: ER_DUP_ENTRY: Duplicate entry 'SKU-103' for key 'alerts.sku'",
        'stderr',
        'error'
      ],
      [3000, 'error: ✖ STOCK_ALERTS ended with errors', 'stdout', 'error']
    ],
    state: c => {
      const skus = ['SKU-101', 'SKU-102', 'SKU-103', 'SKU-104'];
      const rows: RowRunState[] = [];
      skus.forEach((sku, i) => {
        const start = 900 + i * 450;
        if (c.t < start) return;
        const end = start + 500;
        const failed = i === 2;
        const process: ProcessRunState =
          c.t < end
            ? { id: 'SAVE_ALERT', status: 'running', startedAt: c.iso(start) }
            : failed
              ? {
                  id: 'SAVE_ALERT',
                  status: 'error',
                  startedAt: c.iso(start),
                  endedAt: c.iso(end),
                  errOutput: `ER_DUP_ENTRY: Duplicate entry '${sku}' for key 'alerts.sku'\n    at Query.Sequence._packetToError\n    at Protocol._parsePacket`
                }
              : { id: 'SAVE_ALERT', status: 'end', startedAt: c.iso(start), endedAt: c.iso(end), outputs: { sku } };
        rows.push({
          index: i,
          key: sku,
          status: c.t < end ? 'running' : failed ? 'error' : 'end',
          startedAt: c.iso(start),
          ...(c.t >= end ? { endedAt: c.iso(end) } : {}),
          processes: [process]
        });
      });
      const over = rows.filter(r => r.status !== 'running').length;
      const done = c.t >= 3000;
      return {
        status: c.t < 250 ? 'starting' : done ? 'error' : 'running',
        processes: [
          timed('GET_LOW_STOCK', c, 300, 800, { outputs: { count: 4 } }),
          done ? { id: 'SUMMARY', status: 'waiting', reason: 'It did not run.' } : { id: 'SUMMARY', status: 'waiting' }
        ],
        forEach: [
          {
            id: 'SAVE_ALERT',
            from: 'GET_LOW_STOCK',
            status: c.t < 800 ? 'waiting' : over === 4 ? 'error' : 'running',
            failed: rows.filter(r => r.status === 'error').length,
            rows,
            ...(c.t >= 800 ? { total: 4, pending: 4 - over } : {})
          }
        ],
        ...(done ? { endedAt: c.iso(3000), final: true } : {})
      };
    }
  },

  CUSTOMER_SEGMENTS: {
    processes: ['GET_CUSTOMERS', 'SEGMENT', 'TO_CSV', 'SHOW'],
    logs: [
      [300, 'info: ▶ CUSTOMER_SEGMENTS started'],
      ...Array.from({ length: 40 }, (_, i): Lines[number] => [
        1000 + i * 1500,
        `debug: GET_CUSTOMERS still reading (${(i + 1) * 1200} rows)`,
        'stdout',
        'debug'
      ])
    ],
    state: c => {
      const base = {
        processes: [
          c.t < 400
            ? ({ id: 'GET_CUSTOMERS', status: 'waiting' } as ProcessRunState)
            : ({ id: 'GET_CUSTOMERS', status: 'running', startedAt: c.iso(400) } as ProcessRunState),
          { id: 'SEGMENT', status: 'waiting' } as ProcessRunState,
          { id: 'TO_CSV', status: 'waiting' } as ProcessRunState,
          { id: 'SHOW', status: 'waiting' } as ProcessRunState
        ]
      };
      if (c.stopAt === undefined) return { status: c.t < 300 ? 'starting' : 'running', ...base };
      if (c.forced) {
        return {
          status: 'stopped',
          reason: `Stopped from the Studio. ${KILLED}`,
          processes: base.processes.map(p => degrade(p, KILLED)),
          endedAt: c.iso(c.t),
          exitSignal: 'SIGKILL',
          exitCode: null,
          final: true
        };
      }
      // The engine takes the stop, but GET_CUSTOMERS goes on for a while.
      const over = c.t >= c.stopAt + 7000;
      return {
        status: 'stopped',
        reason: 'Stopped from the Studio.',
        processes: [
          over
            ? { id: 'GET_CUSTOMERS', status: 'stopped', startedAt: c.iso(400), endedAt: c.iso(c.stopAt + 7000) }
            : base.processes[0],
          { id: 'SEGMENT', status: 'stopped' },
          { id: 'TO_CSV', status: 'stopped' },
          { id: 'SHOW', status: 'stopped' }
        ],
        ...(over ? { endedAt: c.iso(c.stopAt + 7000), final: true } : {})
      };
    }
  },

  RETRIES_AND_TIMEOUTS: {
    processes: ['FLAKY', 'SLOW', 'FALLBACK', 'CLOSE'],
    logs: [
      [300, 'info: ▶ RETRIES_AND_TIMEOUTS started'],
      [1200, 'warn: FLAKY failed, retrying (1 of 2) in 1s', 'stdout', 'warn'],
      [2600, 'error: FATAL: JavaScript heap out of memory', 'stderr', 'error'],
      [2650, 'The engine exited (code 134) before the Studio read the final state.', 'studio', 'warn']
    ],
    state: c => {
      const lost = c.t >= 2600;
      const flaky: ProcessRunState =
        c.t < 400
          ? { id: 'FLAKY', status: 'waiting' }
          : c.t < 1200
            ? { id: 'FLAKY', status: 'running', startedAt: c.iso(400), retries: 2, retriesCount: 0 }
            : c.t < 2000
              ? { id: 'FLAKY', status: 'retrying', startedAt: c.iso(400), retries: 2, retriesCount: 1 }
              : {
                  id: 'FLAKY',
                  status: 'end',
                  startedAt: c.iso(400),
                  endedAt: c.iso(2000),
                  retries: 2,
                  retriesCount: 1,
                  msgOutput: 'ok on attempt 2\n'
                };
      const processes: ProcessRunState[] = [
        flaky,
        c.t < 400 ? { id: 'SLOW', status: 'waiting' } : { id: 'SLOW', status: 'running', startedAt: c.iso(400) },
        { id: 'FALLBACK', status: 'waiting' },
        { id: 'CLOSE', status: 'waiting' }
      ];
      if (!lost) return { status: c.t < 300 ? 'starting' : 'running', processes };
      const reason = 'The engine exited (code 134) before the Studio read the final state.';
      return {
        status: 'unknown',
        reason,
        processes: processes.map(p => degrade(p, reason)),
        exitCode: 134,
        endedAt: c.iso(2650),
        final: true
      };
    }
  },

  WEBHOOK_NEW_ORDER: {
    processes: ['INSERT_ORDER'],
    logs: [
      [100, 'runnerty run --force_chain_exec=WEBHOOK_NEW_ORDER', 'studio', 'info'],
      [
        450,
        'error: Invalid servers config - server webhooks: port "" is not a port (a number from 1 to 65535).',
        'stderr',
        'error'
      ],
      [600, 'The engine exited (code 1) before its API answered.', 'studio', 'error']
    ],
    state: c =>
      c.t < 600
        ? { status: 'starting', processes: [{ id: 'INSERT_ORDER', status: 'waiting' }] }
        : {
            status: 'failed-to-start',
            reason: 'The engine exited (code 1) before its API answered: the run did not start. See the log.',
            processes: [{ id: 'INSERT_ORDER', status: 'unknown', reason: 'The chain was not started.' }],
            exitCode: 1,
            endedAt: c.iso(600),
            final: true
          }
  },

  DEMO_RESET: {
    processes: ['ORDERS_PENDING', 'REMOVE_WEBHOOK_ORDERS', 'EMPTY_RUNS', 'EMPTY_ALERTS'],
    logs: [
      [100, 'runnerty run --force_chain_exec=DEMO_RESET', 'studio', 'info'],
      [400, 'info: ▶ DEMO_RESET started'],
      [
        1500,
        "The engine's API did not answer within 1 s. Only the log is known; stop the run when it is over.",
        'studio',
        'warn'
      ],
      [2200, 'info:   12 orders pending again'],
      [2600, 'info:   webhook orders removed'],
      [3100, 'info: ✔ DEMO_RESET ended']
    ],
    state: c => {
      const waiting = ['ORDERS_PENDING', 'REMOVE_WEBHOOK_ORDERS', 'EMPTY_RUNS', 'EMPTY_ALERTS'].map(
        (id): ProcessRunState => ({ id, status: 'waiting' })
      );
      if (c.t < 1500) return { status: 'starting', processes: waiting };
      const reason = "The engine's API did not answer within 1 s. Only the log is known; stop the run when it is over.";
      if (c.stopAt !== undefined) {
        return {
          status: 'stopped',
          observation: 'logs',
          reason: `Stopped from the Studio. ${reason}`,
          processes: waiting.map(p => degrade(p, reason)),
          exitCode: 0,
          endedAt: c.iso(c.t),
          final: true
        };
      }
      return { status: 'unknown', observation: 'logs', reason, processes: waiting.map(p => degrade(p, reason)) };
    }
  }
};

// ───────────────────────────── Runs ─────────────────────────────

class MockRun {
  readonly snapshot: RunSnapshot;
  readonly log: LogLine[] = [];
  readonly #script: Script;
  readonly #emit: Emit;
  readonly #started = Date.now();
  #timer: ReturnType<typeof setInterval> | undefined;
  #logged = 0;
  #last = '';
  #stopAt?: number;
  #forced = false;
  /** Processes `forceProcess` lets run (undefined: all). */
  readonly #selected?: Set<string>;

  constructor(id: string, request: RunRequest, script: Script, emit: Emit) {
    this.#script = script;
    this.#emit = emit;
    if (request.forceProcess) this.#selected = new Set(select(script, request.chain, request).runs);
    this.snapshot = {
      id,
      chain: request.chain,
      status: 'starting',
      observation: 'api',
      startedAt: new Date(this.#started).toISOString(),
      processes: script.processes.map(p => ({ id: p, status: 'waiting' })),
      forEach: script.forEach
        ? [{ id: script.forEach.id, from: script.forEach.from, status: 'waiting', failed: 0, rows: [] }]
        : [],
      revision: 0,
      ...(request.until ? { until: request.until } : {}),
      ...(request.customValues ? { customValues: request.customValues } : {}),
      ...options(request)
    };
    this.#timer = setInterval(() => this.tick(), 250);
  }

  tick(): void {
    const t = Date.now() - this.#started;
    const lines: LogLine[] = [];
    const due = this.#script.logs.filter(([at]) => at <= t).sort((a, b) => a[0] - b[0]);
    for (const [at, text, stream = 'stdout', level] of due.slice(this.#logged)) {
      const line: LogLine = {
        seq: this.log.length + 1,
        at: new Date(this.#started + at).toISOString(),
        stream,
        text
      };
      const found = level ?? (/^(info|warn|error|debug):/.exec(text)?.[1] as LogLine['level'] | undefined);
      if (found) line.level = found;
      lines.push(line);
      this.log.push(line);
    }
    this.#logged = due.length;
    if (lines.length) this.#emit({ type: 'run-log', id: this.snapshot.id, lines });

    const { final, ...state } = this.#script.state({
      t,
      iso: ms => new Date(this.#started + ms).toISOString(),
      stopAt: this.#stopAt,
      forced: this.#forced
    });
    const selected = this.#selected;
    if (selected && t >= 300) {
      // What --force_process leaves out: the engine marks it ended without a start; the server says skipped.
      if (state.processes) {
        state.processes = state.processes.map(p =>
          selected.has(p.id) ? p : { id: p.id, status: 'skipped', reason: 'force_process' }
        );
      }
      if (state.forEach) {
        state.forEach = state.forEach.map(item =>
          [...selected].some(label => label === item.id || label.startsWith(`${item.id} › `))
            ? item
            : { id: item.id, from: item.from, status: 'skipped', rows: [], failed: 0, reason: 'force_process' }
        );
      }
    }
    if (state.executionId === undefined && t >= 300 && state.status !== 'failed-to-start') {
      state.executionId = `${this.snapshot.chain}_${this.snapshot.id.slice(-8)}`;
    }
    if (final && this.snapshot.forceChainDependents) {
      // The mock plan has one dependent chain only when a test adds AFTER_STOCK (after STOCK_ALERTS).
      state.dependents =
        this.snapshot.chain === 'STOCK_ALERTS'
          ? [{ chain: 'AFTER_STOCK', status: 'unknown', reason: 'It did not start: STOCK_ALERTS ended with an error.' }]
          : [];
    }
    const key = JSON.stringify(state);
    if (key !== this.#last) {
      this.#last = key;
      Object.assign(this.snapshot, state, { revision: this.snapshot.revision + 1 });
      this.#emit({ type: 'run', run: { ...this.snapshot } });
    }
    if (final) this.finish();
  }

  stop(force: boolean): void {
    const t = Date.now() - this.#started;
    if (force || this.#stopAt !== undefined) this.#forced = true;
    this.#stopAt ??= t;
    this.tick();
  }

  finish(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
  }
}

const runs = new Map<string, MockRun>();

// ───────────────────────────── Earlier sessions ─────────────────────────────

interface Earlier {
  snapshot: RunSnapshot;
  log: LogLine[];
}

function ended(id: string, startedAt: number, ms: number, extra: Partial<ProcessRunState> = {}): ProcessRunState {
  return {
    id,
    status: 'end',
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(startedAt + ms).toISOString(),
    ...extra
  };
}

function earlierRun(
  id: string,
  chain: string,
  daysAgo: number,
  hour: number,
  build: (
    at: number
  ) => Omit<RunSnapshot, 'id' | 'chain' | 'startedAt' | 'observation' | 'revision' | 'forEach'> & Partial<RunSnapshot>,
  lines: string[]
): Earlier {
  // daysAgo 0: some time before now (never in the future); else that day at `hour`.
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  day.setHours(hour, 7, 12, 0);
  const at = daysAgo === 0 ? Date.now() - hour * 60_000 : day.getTime();
  const snapshot: RunSnapshot = {
    id,
    chain,
    observation: 'api',
    startedAt: new Date(at).toISOString(),
    forEach: [],
    revision: 9,
    executionId: `${chain}_${id.slice(-8)}`,
    ...build(at)
  };
  const log = lines.map((text, i): LogLine => ({
    seq: i + 1,
    at: new Date(at + 200 + i * 150).toISOString(),
    stream: text.startsWith('error') ? 'stderr' : 'stdout',
    text,
    ...(/^(info|warn|error):/.exec(text) ? { level: /^(info|warn|error)/.exec(text)?.[1] as LogLine['level'] } : {})
  }));
  return { snapshot, log };
}

const earlier: Earlier[] = [
  earlierRun(
    'old-0001-7f3a9c21',
    'RETRIES_AND_TIMEOUTS',
    0,
    95,
    at => ({
      status: 'stopped',
      reason: 'Stopped from the Studio.',
      endedAt: new Date(at + 41_000).toISOString(),
      processes: [
        ended('FLAKY', at + 300, 1600, { retries: 2, retriesCount: 1 }),
        { id: 'SLOW', status: 'stopped', startedAt: new Date(at + 300).toISOString() },
        { id: 'FALLBACK', status: 'stopped' },
        { id: 'CLOSE', status: 'stopped' }
      ]
    }),
    ['info: ▶ RETRIES_AND_TIMEOUTS started', 'warn: FLAKY failed, retrying (1 of 2) in 1s', 'info: stop asked']
  ),
  earlierRun(
    'old-0002-1b44e0aa',
    'ORDERS_PIPELINE',
    1,
    17,
    at => ({
      status: 'end',
      endedAt: new Date(at + 5200).toISOString(),
      processes: [
        ended('GET_PENDING', at + 300, 600, { outputs: { count: 3 } }),
        { id: 'NOTHING_TO_DO', status: 'ignored', reason: 'when' },
        ended('EXPORT_LEGACY', at + 3600, 400, { msgOutput: 'exported 3 orders to legacy.csv\n' }),
        ended('REPORT', at + 4000, 700),
        ended('RECORD_RUN', at + 4700, 400)
      ],
      forEach: [
        {
          id: 'PER_ORDER',
          from: 'GET_PENDING',
          status: 'end',
          total: 3,
          pending: 0,
          failed: 0,
          rows: [0, 1, 2].map(i => ({
            index: i,
            key: String(990 + i),
            status: 'end' as const,
            startedAt: new Date(at + 1000 + i * 600).toISOString(),
            endedAt: new Date(at + 1500 + i * 600).toISOString(),
            processes: [
              ended('SCORE', at + 1000 + i * 600, 200),
              ended('SAVE', at + 1200 + i * 600, 200),
              { id: 'ALERT', status: 'ignored' as const, reason: 'when' }
            ]
          }))
        }
      ]
    }),
    [
      'info: ▶ ORDERS_PIPELINE started',
      'info:   3 pending orders',
      'info:   exported 3 orders to legacy.csv',
      'info: ✔ ORDERS_PIPELINE ended'
    ]
  ),
  earlierRun(
    'old-0003-c09d5e12',
    'STOCK_ALERTS',
    1,
    9,
    at => ({
      status: 'error',
      endedAt: new Date(at + 2900).toISOString(),
      forceChainDependents: true,
      dependents: [
        { chain: 'AFTER_STOCK', status: 'unknown', reason: 'It did not start: STOCK_ALERTS ended with an error.' }
      ],
      processes: [
        ended('GET_LOW_STOCK', at + 300, 500, { outputs: { count: 2 } }),
        { id: 'SUMMARY', status: 'waiting', reason: 'It did not run.' }
      ],
      forEach: [
        {
          id: 'SAVE_ALERT',
          from: 'GET_LOW_STOCK',
          status: 'error',
          total: 2,
          pending: 0,
          failed: 1,
          rows: [
            {
              index: 0,
              key: 'SKU-201',
              status: 'end',
              startedAt: new Date(at + 900).toISOString(),
              endedAt: new Date(at + 1400).toISOString(),
              processes: [ended('SAVE_ALERT', at + 900, 500)]
            },
            {
              index: 1,
              key: 'SKU-202',
              status: 'error',
              startedAt: new Date(at + 1400).toISOString(),
              endedAt: new Date(at + 1900).toISOString(),
              processes: [
                {
                  id: 'SAVE_ALERT',
                  status: 'error',
                  startedAt: new Date(at + 1400).toISOString(),
                  endedAt: new Date(at + 1900).toISOString(),
                  errOutput: "ER_DUP_ENTRY: Duplicate entry 'SKU-202' for key 'alerts.sku'"
                }
              ]
            }
          ]
        }
      ]
    }),
    ['info: ▶ STOCK_ALERTS started', "error: STOCK_ALERTS › SAVE_ALERT failed: ER_DUP_ENTRY: Duplicate entry 'SKU-202'"]
  ),
  earlierRun(
    'old-0004-5aa8f310',
    'ORDERS_PIPELINE',
    2,
    11,
    at => ({
      status: 'end',
      endedAt: new Date(at + 900).toISOString(),
      forceProcess: 'REPORT',
      processes: [
        { id: 'GET_PENDING', status: 'skipped', reason: 'force_process' },
        { id: 'NOTHING_TO_DO', status: 'skipped', reason: 'force_process' },
        ended('REPORT', at + 200, 600),
        { id: 'RECORD_RUN', status: 'skipped', reason: 'force_process' }
      ],
      forEach: [
        { id: 'PER_ORDER', from: 'GET_PENDING', status: 'skipped', failed: 0, rows: [], reason: 'force_process' }
      ]
    }),
    ['info: ▶ ORDERS_PIPELINE started (only REPORT)', 'info: ✔ ORDERS_PIPELINE ended']
  ),
  earlierRun(
    'old-0005-e61b7d04',
    'CUSTOMER_SEGMENTS',
    3,
    22,
    () => ({
      status: 'unknown',
      reason: 'The Studio stopped before the run ended: the states it had not read are unknown.',
      processes: [
        { id: 'GET_CUSTOMERS', status: 'unknown', reason: 'The Studio stopped before the run ended.' },
        { id: 'SEGMENT', status: 'unknown', reason: 'The Studio stopped before the run ended.' },
        { id: 'TO_CSV', status: 'unknown', reason: 'The Studio stopped before the run ended.' },
        { id: 'SHOW', status: 'unknown', reason: 'The Studio stopped before the run ended.' }
      ],
      inputValues: [{ segment: 'gold' }, { segment: 'silver' }, { segment: 'bronze' }]
    }),
    ['info: ▶ CUSTOMER_SEGMENTS started']
  )
];

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

function labels(script: Script, chain: string): string[] {
  const all = [...script.processes];
  if (script.forEach) {
    // In file order: the for_each sits after its `from`.
    const at = all.indexOf(script.forEach.from) + 1;
    const rows = script.forEach.processes.map(p => (p === script.forEach?.id ? p : `${script.forEach?.id} › ${p}`));
    all.splice(at + (chain === 'ORDERS_PIPELINE' ? 1 : 0), 0, ...rows);
  }
  return all;
}

type Options = Pick<RunRequest, 'until' | 'forceProcess' | 'forceProcessDependents'>;

/** The options a snapshot echoes. */
function options(request: RunRequest): Partial<RunRequest> {
  const out: Partial<RunRequest> = {};
  if (request.forceProcess) out.forceProcess = request.forceProcess;
  if (request.forceProcess && request.forceProcessDependents) out.forceProcessDependents = true;
  if (request.forceChainDependents) out.forceChainDependents = true;
  if (request.inputValues?.length) out.inputValues = request.inputValues;
  return out;
}

/** What runs and what does not, in file order (the mock's scripts have no dependencies: file order stands in). */
function select(script: Script, chain: string, request: Options): { runs: string[]; skipped: string[] } {
  const all = labels(script, chain);
  if (request.forceProcess) {
    const at = all.indexOf(request.forceProcess);
    const runs = request.forceProcessDependents ? all.slice(at) : [request.forceProcess];
    return { runs, skipped: all.filter(label => !runs.includes(label)) };
  }
  const cut = request.until ? all.indexOf(request.until) + 1 : all.length;
  return { runs: all.slice(0, cut), skipped: all.slice(cut) };
}

function preview(chain: string, request: Options = {}): RunPreview {
  const { until, forceProcess } = request;
  const script = scripts[chain];
  if (!script) return { text: '', runs: [], skipped: [], error: `The chain ${chain} is not in the plan.` };
  const target = until ?? forceProcess;
  const flag = until ? '--until' : '--force_process';
  if (target && script.forEach && (target === script.forEach.id || script.forEach.processes.includes(target))) {
    return {
      text: '',
      runs: [],
      skipped: [],
      error: `${flag} ${target}: it is a for_each or one of its row processes. Pick a process of the main chain.`
    };
  }
  if (until && forceProcess) {
    return { text: '', runs: [], skipped: [], error: '--until cannot be combined with --force_process.' };
  }
  const { runs: runsList, skipped } = select(script, chain, request);
  const column = (items: string[]) => items.map(label => `    ${label.padEnd(24)}  shell_default`).join('\n');
  const selection = until
    ? ` until ${until}`
    : forceProcess
      ? ` from ${forceProcess}${request.forceProcessDependents ? ' and its dependents' : ''}`
      : '';
  const text = [
    `${chain}: forced execution${selection}`,
    '',
    `  Runs (${runsList.length})`,
    column(runsList),
    '',
    `  Does not run (${skipped.length})`,
    column(skipped),
    '',
    '  Nothing was executed. Remove --preview to run it.'
  ].join('\n');
  return { text, runs: runsList, skipped };
}

async function handle(method: string, path: string, body: unknown, emit: Emit, history: boolean): Promise<Response> {
  await new Promise(resolve => setTimeout(resolve, 80 + Math.random() * 120));
  if (path === '/api/runs/preview' && method === 'POST') {
    const request = body as { chain: string } & Options;
    await new Promise(resolve => setTimeout(resolve, 350));
    return json(preview(request.chain, request));
  }
  if (path === '/api/runs' && method === 'GET') {
    const session = [...runs.values()].map(run => ({ ...run.snapshot }));
    if (!history) return json({ runs: session });
    const all = [...session, ...earlier.map(item => item.snapshot)].sort((a, b) =>
      a.startedAt < b.startedAt ? 1 : -1
    );
    return json({ runs: all });
  }
  if (path === '/api/runs' && method === 'POST') {
    const request = body as RunRequest;
    const script = scripts[request.chain];
    if (!script)
      return json({ error: `The chain ${request.chain} is not in the plan.`, code: 'invalid-run-request' }, 400);
    const check = preview(request.chain, request);
    if (check.error) return json({ error: check.error, code: 'invalid-run-request' }, 400);
    const id = `${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;
    const run = new MockRun(id, request, script, emit);
    runs.set(id, run);
    return json({ ...run.snapshot });
  }
  const match = /^\/api\/runs\/([^/]+)(\/stop)?$/.exec(path);
  if (match) {
    const run = runs.get(decodeURIComponent(match[1]));
    const old = earlier.find(item => item.snapshot.id === decodeURIComponent(match[1]));
    if (!run && old && !match[2]) return json({ ...old.snapshot, log: old.log });
    if (!run && old) return json({ error: 'The run is over.', code: 'not-running' }, 409);
    if (!run) return json({ error: 'No such run.', code: 'not-found' }, 404);
    if (match[2] && method === 'POST') {
      run.stop(Boolean((body as { force?: boolean } | undefined)?.force));
      return json({ ...run.snapshot });
    }
    return json({ ...run.snapshot, log: run.log });
  }
  return json({ error: `No route ${method} ${path}` }, 404);
}

/** Answers /api/runs* before the rest of the mock. */
export function installMockRuns(emit: Emit): void {
  const inner = window.fetch;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      window.location.href
    );
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/runs')) return inner(input, init);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    return handle(method, url.pathname, body, emit, url.searchParams.get('history') === '1');
  };
  (window as unknown as { __studioMockRuns: unknown }).__studioMockRuns = { runs, earlier };
}
