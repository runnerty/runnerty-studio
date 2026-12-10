/**
 * Schedules and the durable registry in the mock API (`VITE_MOCK=1`), with the shapes of src/shared/api.ts:
 *
 *   POST /api/schedules/occurrences   every occurrence of the period, from the cron rules of the chain files (of the
 *                                     draft set when given) with the mock's cron helper; STOCK_ALERTS has a
 *                                     "holidays" disallow calendar; CUSTOMER_SEGMENTS gets a chain deadline.
 *   GET  /api/scheduler/…             a fake registry made around "now": every firing state, interrupted and
 *                                     missed firings, deadline checks, steps of a for_each, files.
 *   POST /api/scheduler/recover|backfill   plans as `runnerty scheduler … --json` gives them; without `preview`
 *                                     they change the fake registry and play the engine through `scheduler` events.
 *
 * Scenarios (sessionStorage `studio-mock-scheduler`, or `__studioMockSchedules.scenario(name)` then reload):
 * `not-durable`, `no-registry`, `postgres`, `unreadable` (the registry codes) and `issues` (a schedule that cannot
 * be computed and a limit of 1,000 occurrences per schedule, so a week of ORDERS_PIPELINE is truncated).
 * Hooked from mock.ts with `installMockSchedules(emit, view, ready)`.
 */
import type {
  BackfillRequest,
  ChainOccurrences,
  DeadlineCheck,
  DraftSet,
  Firing,
  FiringFile,
  FiringStep,
  OccurrencesRequest,
  OccurrencesResult,
  RecoverRequest,
  ScheduleOccurrence,
  SchedulerActionResult,
  SchedulerList,
  SchedulerStatusResult,
  StudioEvent
} from '../../shared/api.ts';
import { nextOccurrences } from './cron.ts';

type Emit = (event: StudioEvent) => void;
type View = (set?: DraftSet) => Map<string, string>;

const ROOT = '/projects/demo';
const REGISTRY = `${ROOT}/.runnerty/scheduler.sqlite`;
const LOCAL = Intl.DateTimeFormat().resolvedOptions().timeZone;
const HOLIDAYS = ['2026-12-08', '2026-12-25', '2027-01-01', '2027-01-06'];
const HOLIDAY_REASON = 'the date is in the calendar "holidays" (disallow)';

function scenario(): string {
  try {
    return sessionStorage.getItem('studio-mock-scheduler') ?? '';
  } catch {
    return '';
  }
}

function dayIn(at: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    at
  );
}

// ───────────────────────────── Occurrences ─────────────────────────────

interface TriggerJson {
  id?: string;
  schedule_interval?: unknown;
  deadline?: string;
}

interface DeadlineJson {
  id?: string;
  at?: string;
  tz?: string;
  within?: string;
}

interface ChainJson {
  id?: string;
  disable?: boolean;
  triggers?: TriggerJson[];
  deadlines?: DeadlineJson[];
}

/** Mock only: a chain deadline the demo does not have, so the views show one. */
const EXTRA_DEADLINES: Record<string, DeadlineJson[]> = {
  CUSTOMER_SEGMENTS: [{ id: 'by_nine', at: '0 9 * * 1-5', tz: 'Europe/Madrid', within: '2h' }]
};

function between(rule: string, tz: string, from: Date, to: Date, limit: number): { list: Date[]; truncated: boolean } {
  const found = nextOccurrences(rule, tz, limit + 1, from).filter(d => d.getTime() <= to.getTime());
  return found.length > limit ? { list: found.slice(0, limit), truncated: true } : { list: found, truncated: false };
}

function verdict(chain: string, at: Date, tz: string, disabled: boolean): ScheduleOccurrence {
  if (disabled) return { at: at.toISOString(), runs: false, reasons: ['the chain is disabled (disable: true)'] };
  const holiday = chain === 'STOCK_ALERTS' && HOLIDAYS.includes(dayIn(at, tz));
  return { at: at.toISOString(), runs: !holiday, reasons: holiday ? [HOLIDAY_REASON] : [] };
}

function occurrences(view: View, body: OccurrencesRequest): OccurrencesResult {
  // Both bounds are inclusive: the cron helper gives what is after `from`.
  const from = new Date(Date.parse(body.from) - 1);
  const to = new Date(body.to);
  const issues = scenario() === 'issues';
  const limit = issues ? 1000 : 5000;
  const chains: ChainOccurrences[] = [];
  for (const [fileId, text] of view(body)) {
    if (!fileId.startsWith('chains/')) continue;
    let chain: ChainJson;
    try {
      chain = JSON.parse(text) as ChainJson;
    } catch {
      continue;
    }
    if (!chain.id || (body.chains && !body.chains.includes(chain.id))) continue;
    const triggers = (chain.triggers ?? []).map((t, i) => ({ t, i })).filter(x => x.t.schedule_interval !== undefined);
    const deadlines = [...(chain.deadlines ?? []), ...(EXTRA_DEADLINES[chain.id] ?? [])];
    if (!triggers.length && !deadlines.length) continue;
    const disabled = chain.disable === true;
    const out: ChainOccurrences = { chain: chain.id, schedules: [], deadlines: [] };
    if (disabled) out.disabled = true;
    for (const { t, i } of triggers) {
      const interval = t.schedule_interval;
      const rule =
        typeof interval === 'string'
          ? interval
          : typeof interval === 'object' && interval && 'rule' in interval
            ? String((interval as { rule: unknown }).rule)
            : '';
      const tz =
        typeof interval === 'object' && interval && 'tz' in interval
          ? String((interval as { tz: unknown }).tz)
          : undefined;
      const base = {
        trigger: i,
        id: t.id ?? 'schedule',
        rule: rule || JSON.stringify(interval),
        tz,
        description: `schedule ${rule}${tz ? ` (${tz})` : ''}${t.deadline ? `, deadline ${t.deadline}` : ''}`,
        ...(t.deadline ? { deadline: t.deadline } : {})
      };
      if (!rule || rule.trim().split(/\s+/).length !== 5 || (issues && chain.id === 'CUSTOMER_SEGMENTS')) {
        out.schedules.push({
          ...base,
          occurrences: [],
          error: 'The schedule is a recurrence object: it stays with the trigger module and is not computed here.'
        });
        continue;
      }
      const { list, truncated } = between(rule, tz ?? LOCAL, from, to, limit);
      out.schedules.push({
        ...base,
        occurrences: list.map(d => verdict(chain.id as string, d, tz ?? LOCAL, disabled)),
        ...(truncated ? { truncatedAt: list[list.length - 1].toISOString() } : {})
      });
    }
    deadlines.forEach((d, j) => {
      const rule = d.at ?? '';
      const { list, truncated } = between(rule, d.tz ?? LOCAL, from, to, limit);
      out.deadlines.push({
        id: d.id ?? String(j),
        at: rule,
        ...(d.tz ? { tz: d.tz } : {}),
        ...(d.within ? { within: d.within } : {}),
        due: list.map(x => ({ at: x.toISOString(), runs: true, reasons: [] })),
        ...(truncated ? { truncatedAt: list[list.length - 1].toISOString() } : {})
      });
    });
    chains.push(out);
  }
  return { from: from.toISOString(), to: to.toISOString(), chains, source: 'engine' };
}

// ───────────────────────────── The fake registry ─────────────────────────────

const firings: Firing[] = [];
const steps: FiringStep[] = [];
const files: (FiringFile & { firing_id: number })[] = [];
const deadlines: DeadlineCheck[] = [];
let nextStep = 1;
const engine = { pid: 48213, host: 'localhost', started: Date.now() - 2 * 3_600_000 - 17 * 60_000 };

const iso = (t: number) => new Date(t).toISOString();

function addFiring(f: Partial<Firing> & { chain_id: string; scheduled_at: string; state: string }): Firing {
  const schedule = f.kind === 'event' ? `${f.chain_id}#server_default#0` : `${f.chain_id}#schedule_default#0`;
  const firing: Firing = {
    id: 0,
    kind: 'schedule',
    schedule_key: schedule,
    origin: 'live',
    reason: null,
    expression: null,
    tz: 'Europe/Madrid',
    queue: null,
    attempt: 1,
    started_at: null,
    finished_at: null,
    deadline_missed: null,
    created_at: f.scheduled_at,
    claimed_at: null,
    requested_at: null,
    ...f
  } as Firing;
  firings.push(firing);
  return firing;
}

function step(
  firing: Firing,
  process: string,
  state: string,
  start: number | null,
  seconds: number | null,
  extra: Partial<FiringStep> & { row?: { of: string; execution: string } } = {}
): void {
  const { row, ...rest } = extra;
  const execution = `${firing.scheduled_at}_${firing.chain_id}_${String(firing.id).padStart(4, '0')}a7c3`;
  steps.push({
    id: nextStep++,
    firing_id: firing.id,
    chain_id: row ? `${firing.chain_id}__${row.of}` : firing.chain_id,
    execution_id: row ? row.execution : execution,
    parent_execution_id: row ? execution : null,
    process_id: process,
    attempt: 1,
    state,
    started_at: start === null ? null : iso(start),
    finished_at: start === null || seconds === null ? null : iso(start + seconds * 1000),
    error: null,
    queue: null,
    queued_at: null,
    worker_attempt: null,
    ...rest
  });
}

type RowPlan = { SCORE?: string; SAVE?: string; ALERT?: string };

/** Steps of an ORDERS_PIPELINE firing: GET_PENDING, the rows of PER_ORDER, REPORT and RECORD_RUN. */
function ordersSteps(firing: Firing, rows: RowPlan[], tail: 'end' | 'none' | 'running', withFile: boolean): void {
  const t0 = Date.parse(firing.scheduled_at) + 20;
  step(firing, 'GET_PENDING', 'end', t0, 0.4, { queue: 'shop_db', queued_at: iso(t0 - 5) });
  let t = t0 + 500;
  rows.forEach((row, index) => {
    const execution = `${firing.scheduled_at}_${firing.chain_id}__PER_ORDER_${1040 + index}`;
    for (const process of ['SCORE', 'SAVE', 'ALERT'] as const) {
      const state = row[process];
      if (!state) continue;
      const seconds = state === 'running' || state === 'interrupted' ? null : process === 'SCORE' ? 0.8 : 0.3;
      step(firing, process, state, t, seconds, {
        row: { of: 'PER_ORDER', execution },
        ...(process === 'SAVE' ? { queue: 'shop_db', queued_at: iso(t - 120) } : {}),
        ...(state === 'interrupted'
          ? { error: 'The engine stopped while the process was running: its result is unknown.' }
          : {})
      });
      t += 900;
    }
  });
  if (tail === 'none') return;
  step(firing, 'REPORT', tail === 'running' ? 'running' : 'end', t, tail === 'running' ? null : 1.6);
  if (tail === 'running') return;
  step(firing, 'RECORD_RUN', 'end', t + 1700, 0.2, { queue: 'shop_db', queued_at: iso(t + 1690) });
  if (withFile) {
    const execution = `${firing.scheduled_at}_${firing.chain_id}_${String(firing.id).padStart(4, '0')}a7c3`;
    const stamp = firing.scheduled_at.replace(/:/g, '-');
    const old = Date.now() - Date.parse(firing.scheduled_at) > 86_400_000;
    files.push({
      firing_id: firing.id,
      chain_id: firing.chain_id,
      execution_id: execution,
      process_id: 'REPORT',
      state: 'end',
      at: iso(t + 1600),
      name: 'report',
      path: `${ROOT}/.runnerty/files/ORDERS_PIPELINE/${stamp}_${execution.slice(-12)}/REPORT/orders_report.csv`,
      size: 2318 + firing.id * 7,
      exists: !old
    });
  }
}

function deadline(
  chain: string,
  key: string,
  due: number,
  state: string,
  missed: boolean,
  firing: number | null,
  detail: string | null = null
): void {
  deadlines.push({
    id: deadlines.length + 1,
    deadline_key: key,
    chain_id: chain,
    due_at: iso(due),
    checked_at: iso(due + 12_000),
    missed: missed ? 1 : 0,
    state,
    detail,
    firing_id: firing
  });
}

function build(): void {
  const now = Date.now();
  const step10 = 600_000;
  const latest = Math.floor(now / step10) * step10;
  const full: RowPlan = { SCORE: 'end', SAVE: 'end', ALERT: 'end' };
  const noAlert: RowPlan = { SCORE: 'end', SAVE: 'end' };

  // Two backfilled occurrences of yesterday: one ended, one waiting its turn (the oldest pending).
  const yesterday = latest - 86_400_000 - 6 * step10;
  addFiring({
    chain_id: 'ORDERS_PIPELINE',
    scheduled_at: iso(yesterday),
    origin: 'backfill',
    state: 'end',
    started_at: iso(now - 50 * 60_000),
    finished_at: iso(now - 50 * 60_000 + 6200)
  });
  addFiring({
    chain_id: 'ORDERS_PIPELINE',
    scheduled_at: iso(yesterday + step10),
    origin: 'backfill',
    state: 'pending'
  });

  // ORDERS_PIPELINE every 10 minutes, the last 6 hours, oldest first.
  for (let k = 36; k >= 0; k--) {
    const at = latest - k * step10;
    const base = { chain_id: 'ORDERS_PIPELINE', scheduled_at: iso(at), expression: '*/10 * * * *' };
    const started = iso(at + 8);
    if (k === 0) {
      addFiring({ ...base, state: 'running', started_at: started });
    } else if (k === 3) {
      addFiring({
        ...base,
        state: 'error',
        started_at: started,
        finished_at: iso(at + 64_000),
        deadline_missed: 1,
        deadline_checked_at: iso(at + 330_000)
      });
    } else if (k === 5) {
      addFiring({
        ...base,
        state: 'interrupted',
        reason: 'engine_stopped',
        started_at: started,
        finished_at: iso(at + 41_000),
        deadline_missed: 1,
        deadline_checked_at: iso(at + 330_000)
      });
    } else if (k === 6) {
      addFiring({ ...base, state: 'skipped', reason: 'concurrence', finished_at: iso(at + 3) });
    } else if (k >= 9 && k <= 12) {
      // Runnerty was stopped from k=12 to k=9: with missed "last" only the newest ran when it came back.
      if (k === 9) {
        addFiring({
          ...base,
          origin: 'recovered',
          state: 'end',
          started_at: iso(at + 2 * step10 + 40_000),
          finished_at: iso(at + 2 * step10 + 46_000)
        });
      } else {
        addFiring({
          ...base,
          origin: 'recovered',
          state: 'skipped',
          reason: 'superseded',
          finished_at: iso(at + 3 * step10)
        });
      }
    } else {
      addFiring({ ...base, state: 'end', started_at: started, finished_at: iso(at + 5800 + (k % 4) * 700) });
    }
  }

  // CUSTOMER_SEGMENTS (07:00 Madrid, weekdays) and STOCK_ALERTS (08:30 Madrid, weekdays), the last 8 days.
  const since = new Date(now - 8 * 86_400_000);
  const segments = nextOccurrences('0 7 * * 1-5', 'Europe/Madrid', 10, since).filter(d => d.getTime() < now);
  segments.forEach((d, i) => {
    const at = d.getTime();
    const base = { chain_id: 'CUSTOMER_SEGMENTS', scheduled_at: iso(at), expression: '0 7 * * 1-5' };
    if (i === segments.length - 4)
      addFiring({
        ...base,
        origin: 'recovered',
        state: 'skipped',
        reason: 'expired',
        finished_at: iso(at + 7 * 3_600_000)
      });
    else if (i === segments.length - 3)
      addFiring({
        ...base,
        origin: 'recovered',
        state: 'skipped',
        reason: 'missed',
        finished_at: iso(at + 3 * 3_600_000)
      });
    else addFiring({ ...base, state: 'end', started_at: iso(at + 15), finished_at: iso(at + 74_000) });
  });
  const stock = nextOccurrences('30 8 * * 1-5', 'Europe/Madrid', 10, since).filter(d => d.getTime() < now);
  stock.forEach((d, i) => {
    const at = d.getTime();
    const base = { chain_id: 'STOCK_ALERTS', scheduled_at: iso(at), expression: '30 8 * * 1-5' };
    if (HOLIDAYS.includes(dayIn(d, 'Europe/Madrid')))
      addFiring({ ...base, state: 'skipped', reason: 'calendar', finished_at: iso(at + 4) });
    else if (i === stock.length - 2)
      addFiring({
        ...base,
        state: 'error',
        reason: 'recovery_blocked',
        attempt: 2,
        started_at: iso(at + 20),
        finished_at: iso(now - 3_600_000)
      });
    else addFiring({ ...base, state: 'end', started_at: iso(at + 20), finished_at: iso(at + 9_400) });
  });

  // A webhook execution waiting for the queue shop_db.
  addFiring({
    chain_id: 'WEBHOOK_NEW_ORDER',
    kind: 'event',
    scheduled_at: iso(now - 40_000),
    origin: 'event (api)',
    state: 'claimed',
    tz: null,
    queue: 'shop_db',
    claimed_at: iso(now - 40_000)
  });

  firings.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  firings.forEach((f, i) => (f.id = i + 1));

  for (const f of firings) {
    if (f.chain_id === 'ORDERS_PIPELINE') {
      if (f.state === 'end') ordersSteps(f, f.id % 3 ? [full, noAlert, full] : [noAlert, noAlert], 'end', true);
      else if (f.state === 'running') ordersSteps(f, [full, { SCORE: 'end', SAVE: 'running' }], 'none', false);
      else if (f.state === 'interrupted')
        ordersSteps(
          f,
          [full, { SCORE: 'end', SAVE: 'end', ALERT: 'interrupted' }, { SCORE: 'interrupted' }],
          'none',
          false
        );
      else if (f.state === 'error') {
        const t0 = Date.parse(f.scheduled_at) + 20;
        const lock = 'ER_LOCK_WAIT_TIMEOUT: Lock wait timeout exceeded; try restarting transaction';
        step(f, 'GET_PENDING', 'failed', t0, 30, { error: lock, queue: 'shop_db', queued_at: iso(t0 - 4) });
        step(f, 'GET_PENDING', 'error', t0 + 33_000, 30, { attempt: 2, error: lock });
      }
    } else if (f.chain_id === 'CUSTOMER_SEGMENTS' && f.state === 'end') {
      const t0 = Date.parse(f.scheduled_at) + 30;
      step(f, 'EXTRACT', 'end', t0, 12);
      step(f, 'SEGMENT', 'end', t0 + 12_500, 48);
      step(f, 'PUBLISH', 'end', t0 + 61_000, 9);
    } else if (f.chain_id === 'STOCK_ALERTS' && (f.state === 'end' || f.state === 'error')) {
      const t0 = Date.parse(f.scheduled_at) + 30;
      step(f, 'GET_LOW_STOCK', 'end', t0, 1.2);
      for (let r = 0; r < 3; r++)
        step(f, 'SAVE_ALERT', r === 2 && f.state === 'error' ? 'error' : 'end', t0 + 1500 + r * 900, 0.6, {
          row: { of: 'SAVE_ALERT', execution: `${f.scheduled_at}_STOCK_ALERTS__SAVE_ALERT_${r}` },
          ...(r === 2 && f.state === 'error' ? { error: 'Duplicate entry for key stock_alerts.sku_day' } : {})
        });
      if (f.state === 'end') step(f, 'SUMMARY', 'end', t0 + 4500, 0.4);
    }
  }

  // Deadline checks: the 5 minutes of ORDERS_PIPELINE's trigger, and the mock's chain deadline of CUSTOMER_SEGMENTS.
  for (const f of firings) {
    if (f.chain_id === 'ORDERS_PIPELINE' && f.origin === 'live' && ['end', 'error', 'interrupted'].includes(f.state)) {
      const due = Date.parse(f.scheduled_at) + 300_000;
      if (due > now) continue;
      if (f.state === 'end') deadline(f.chain_id, `${f.schedule_key}#deadline`, due, 'met', false, f.id);
      else if (f.state === 'error')
        deadline(
          f.chain_id,
          `${f.schedule_key}#deadline`,
          due,
          'error',
          true,
          f.id,
          `It failed at ${f.finished_at}: the process GET_PENDING.`
        );
      else
        deadline(
          f.chain_id,
          `${f.schedule_key}#deadline`,
          due,
          'interrupted (engine_stopped)',
          true,
          f.id,
          `It was running when the engine stopped, at ${f.finished_at}.`
        );
    }
  }
  const nine = nextOccurrences('0 9 * * 1-5', 'Europe/Madrid', 10, since).filter(d => d.getTime() < now);
  nine.forEach(d => {
    const day = dayIn(d, 'Europe/Madrid');
    const segment = firings.find(
      f => f.chain_id === 'CUSTOMER_SEGMENTS' && dayIn(new Date(f.scheduled_at), 'Europe/Madrid') === day
    );
    if (!segment)
      deadline(
        'CUSTOMER_SEGMENTS',
        'CUSTOMER_SEGMENTS#deadline#by_nine',
        d.getTime(),
        'not started',
        true,
        null,
        'No execution of the chain was asked for in that time.'
      );
    else if (segment.state === 'end')
      deadline('CUSTOMER_SEGMENTS', 'CUSTOMER_SEGMENTS#deadline#by_nine', d.getTime(), 'met', false, segment.id);
    else
      deadline(
        'CUSTOMER_SEGMENTS',
        'CUSTOMER_SEGMENTS#deadline#by_nine',
        d.getTime(),
        `${segment.state} (${segment.reason})`,
        true,
        segment.id,
        `The occurrence of ${segment.scheduled_at} was ${segment.state} (${segment.reason}): nothing ran.`
      );
  });
}

function summary(): Record<string, unknown> {
  const counts: Record<string, number> = {};
  for (const f of firings) counts[f.state] = (counts[f.state] ?? 0) + 1;
  const pendings = firings
    .filter(f => f.state === 'pending')
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const schedules = [
    ['CUSTOMER_SEGMENTS', '0 7 * * 1-5'],
    ['ORDERS_PIPELINE', '*/10 * * * *'],
    ['STOCK_ALERTS', '30 8 * * 1-5']
  ].map(([chain, expression]) => ({
    schedule_key: `${chain}#schedule_default#0`,
    chain_id: chain,
    expression,
    tz: 'Europe/Madrid',
    cursor_at: iso(Math.floor(Date.now() / 1000) * 1000 - 4000),
    updated_at: iso(Date.now() - 4000)
  }));
  const waiting = [
    ...firings
      .filter(f => f.state === 'claimed')
      .map(f => ({ kind: 'chain', firing_id: f.id, chain_id: f.chain_id, queue: f.queue, since: f.claimed_at })),
    ...steps
      .filter(s => s.state === 'waiting')
      .map(s => ({
        kind: 'process',
        firing_id: s.firing_id,
        chain_id: s.chain_id,
        process_id: s.process_id,
        queue: s.queue,
        since: s.queued_at
      }))
  ];
  return {
    engine: {
      id: 1,
      run_id: 'run-7f3a',
      pid: engine.pid,
      host: engine.host,
      started_at: iso(engine.started),
      heartbeat_at: iso(Date.now() - 2000),
      released_at: null,
      identity: null
    },
    schedules,
    firings: counts,
    ...(pendings[0] ? { oldest_pending: pendings[0] } : {}),
    unfinished: firings.filter(f => ['claimed', 'running', 'interrupted'].includes(f.state)),
    waiting
  };
}

// ───────────────────────────── recover / backfill ─────────────────────────────

interface Shown {
  id: string;
  action: 'keep' | 'run' | 'blocked';
  reason: string;
  restores?: { outputs: string[]; shared: string[] };
  children: unknown[];
}

function recoverPlan(body: RecoverRequest): Record<string, unknown> | null {
  const firing = firings.find(f => f.id === body.firing);
  if (!firing) return null;
  const head = {
    firing: {
      id: firing.id,
      chain_id: firing.chain_id,
      scheduled_at: firing.scheduled_at,
      state: firing.state,
      ...(firing.reason ? { reason: firing.reason } : {})
    },
    blocked: [] as string[]
  };
  if (!['end', 'error', 'skipped', 'interrupted'].includes(firing.state)) {
    head.blocked.push(`The firing ${firing.id} is ${firing.state}: only a finished firing can be recovered.`);
    return { ...head, summary: { keep: 0, run: 0, blocked: 0, rows: 0 } };
  }
  const own = steps.filter(s => s.firing_id === firing.id);
  if (!own.length) {
    head.blocked.push(
      `Nothing is known about the processes of the firing ${firing.id} (it did not run, or its history is not ` +
        `in the registry). Run it again instead.`
    );
    return { ...head, summary: { keep: 0, run: 0, blocked: 0, rows: 0 } };
  }
  const run = new Set(body.run ?? []);
  const assumed = new Set(body.assumeEnded ?? []);
  const counts = { keep: 0, run: 0, blocked: 0, rows: 0 };
  const decide = (chain: string, id: string, last: FiringStep | undefined): Shown => {
    let shown: Shown;
    if (run.has(id)) shown = { id, action: 'run', reason: 'asked', children: [] };
    else if (assumed.has(id)) shown = { id, action: 'keep', reason: 'assumed', children: [] };
    else if (!last || last.state === 'not_started')
      shown = { id, action: 'run', reason: 'it never started', children: [] };
    else if (last.state === 'end' || last.state === 'kept')
      shown = {
        id,
        action: 'keep',
        reason: 'ended',
        restores: { outputs: id === 'GET_PENDING' ? ['rows'] : [], shared: [] },
        children: []
      };
    else if (last.state === 'interrupted' || last.state === 'running') {
      shown = { id, action: 'blocked', reason: 'it started and its result is unknown', children: [] };
      head.blocked.push(
        `Process ${id} of ${chain}: it started and its result is unknown. Say what to do with it: run it again ` +
          `(run) or take it as ended (assume_ended).`
      );
    } else shown = { id, action: 'run', reason: 'it failed', children: [] };
    if (shown.action === 'keep') counts.keep++;
    else if (shown.action === 'run') counts.run++;
    else counts.blocked++;
    return shown;
  };
  const lastOf = (chain: string, execution: string | null, id: string) =>
    own
      .filter(s => s.chain_id === chain && (execution === null || s.execution_id === execution) && s.process_id === id)
      .pop();
  const main = own.find(s => s.parent_execution_id === null);
  const mainIds =
    firing.chain_id === 'ORDERS_PIPELINE'
      ? ['GET_PENDING', 'NOTHING_TO_DO', 'REPORT', 'RECORD_RUN']
      : [...new Set(own.filter(s => s.parent_execution_id === null).map(s => s.process_id))];
  const processes = mainIds.map(id => decide(firing.chain_id, id, lastOf(firing.chain_id, null, id)));
  const rowChains = [...new Set(own.filter(s => s.parent_execution_id).map(s => s.chain_id))];
  for (const rowChain of rowChains) {
    const executions = [...new Set(own.filter(s => s.chain_id === rowChain).map(s => s.execution_id))];
    const producer = processes[0];
    const rowIds = rowChain.endsWith('__PER_ORDER') ? ['SCORE', 'SAVE', 'ALERT'] : [rowChain.split('__')[1]];
    const rows: unknown[] = [];
    const done: number[] = [];
    executions.forEach((execution, index) => {
      const rowSteps = own.filter(s => s.execution_id === execution);
      const ended = rowIds.every(id => {
        const last = rowSteps.filter(s => s.process_id === id).pop();
        return !last || last.state === 'end';
      });
      if (ended) {
        done.push(index);
        return;
      }
      counts.rows++;
      rows.push({
        index,
        input: { order_id: 1040 + index },
        state: rowSteps.some(s => s.state === 'interrupted') ? 'interrupted' : 'error',
        previous: execution,
        plan: {
          chain: rowChain,
          execution,
          processes: rowIds.map(id => decide(rowChain, id, lastOf(rowChain, execution, id))),
          blocked: []
        }
      });
    });
    producer.children.push({ chain: rowChain, iterable: true, total: executions.length, done, rows });
  }
  return {
    ...head,
    execution: {
      chain: firing.chain_id,
      execution: main?.execution_id ?? '',
      revision: { recorded: 'b81f0c2e', current: 'b81f0c2e', changed: false },
      processes,
      blocked: []
    },
    summary: counts
  };
}

function command(parts: (string | false | undefined)[]): string {
  return ['runnerty', 'scheduler', ...parts.filter((p): p is string => Boolean(p)), '--json'].join(' ');
}

function play(emit: Emit, firing: Firing, delays: [number, number]): void {
  setTimeout(() => {
    firing.state = 'running';
    firing.reason = firing.origin === 'backfill' ? null : 'manual';
    firing.started_at = iso(Date.now());
    emit({ type: 'scheduler' });
  }, delays[0]);
  setTimeout(() => {
    firing.state = 'end';
    firing.reason = null;
    firing.finished_at = iso(Date.now());
    emit({ type: 'scheduler' });
  }, delays[1]);
}

function recover(emit: Emit, body: RecoverRequest): SchedulerActionResult {
  const cmd = command([
    'recover',
    `--firing ${body.firing}`,
    body.run?.length ? `--run ${body.run.join(',')}` : undefined,
    body.assumeEnded?.length ? `--assume-ended ${body.assumeEnded.join(',')}` : undefined,
    body.force && '--force',
    body.preview && '--preview'
  ]);
  const plan = recoverPlan(body);
  if (!plan) return { ok: false, command: cmd, error: `The firing ${body.firing} is not in the registry.` };
  const blocked = (plan.blocked as string[]).length > 0;
  let recovered = false;
  if (!body.preview && !blocked) {
    const firing = firings.find(f => f.id === body.firing) as Firing;
    firing.previous_state = firing.state;
    firing.previous_reason = firing.reason;
    firing.state = 'pending';
    firing.reason = 'manual';
    firing.attempt += 1;
    firing.requested_at = iso(Date.now());
    recovered = true;
    setTimeout(() => emit({ type: 'scheduler' }), 50);
    play(emit, firing, [4000, 9000]);
  }
  return { ok: !blocked, command: cmd, result: { ...plan, recovered } };
}

function backfill(emit: Emit, view: View, body: BackfillRequest): SchedulerActionResult {
  const cmd = command([
    'backfill',
    `--chain ${body.chain}`,
    `--from ${body.from}`,
    `--to ${body.to}`,
    body.retry && '--retry',
    body.limit ? `--limit ${body.limit}` : undefined,
    body.preview && '--preview'
  ]);
  const from = new Date(body.from);
  const to = new Date(body.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to)
    return { ok: false, command: cmd, error: 'Give a period: --from and --to dates, from before to.' };
  if (to.getTime() > Date.now())
    return { ok: false, command: cmd, error: 'A backfill registers past occurrences: --to must not be in the future.' };
  const result = occurrences(view, { from: body.from, to: body.to, chains: [body.chain] });
  const chain = result.chains[0];
  const plan = {
    chain: body.chain,
    from: from.toISOString(),
    to: to.toISOString(),
    registry: REGISTRY,
    items: [] as Record<string, unknown>[],
    notes: [] as string[]
  };
  if (!chain || !chain.schedules.length) {
    plan.notes.push(`The chain ${body.chain} has no schedule trigger: there is nothing to backfill.`);
  } else {
    const limit = Math.min(body.limit ?? 1000, 100_000);
    for (const s of chain.schedules) {
      if (s.error) {
        plan.notes.push(`The trigger ${s.id}: ${s.error}`);
        continue;
      }
      for (const o of s.occurrences) {
        if (plan.items.length >= limit) break;
        const key = `${body.chain}#${s.id}#${s.trigger}`;
        const existing = firings.find(f => f.schedule_key === key && f.scheduled_at === o.at);
        plan.items.push({
          schedule_key: key,
          expression: s.rule,
          ...(s.tz ? { tz: s.tz } : {}),
          at: o.at,
          action: existing ? 'exists' : o.runs ? 'create' : 'calendar',
          ...(existing ? { firing: { id: existing.id, state: existing.state, reason: existing.reason } } : {}),
          ...(o.runs ? {} : { reasons: o.reasons })
        });
      }
    }
    if (plan.items.length >= limit) plan.notes.push(`Only the first ${limit} occurrences (--limit).`);
  }
  if (body.preview) return { ok: true, command: cmd, result: plan };
  const done = { created: 0, retried: 0, unchanged: 0, excluded: 0 };
  let delay = 3000;
  for (const item of plan.items) {
    if (item.action === 'calendar') done.excluded++;
    else if (item.action === 'exists') {
      const firing = firings.find(f => f.id === (item.firing as { id: number }).id) as Firing;
      if (body.retry && firing.state !== 'end' && ['error', 'skipped', 'interrupted'].includes(firing.state)) {
        firing.state = 'pending';
        firing.reason = 'manual';
        firing.attempt += 1;
        done.retried++;
        play(emit, firing, [delay, delay + 3000]);
        delay += 4000;
      } else done.unchanged++;
    } else {
      const firing = addFiring({
        chain_id: body.chain,
        scheduled_at: item.at as string,
        origin: 'backfill',
        state: 'pending',
        schedule_key: item.schedule_key as string,
        expression: item.expression as string
      });
      firing.id = Math.max(...firings.map(f => f.id)) + 1;
      done.created++;
      play(emit, firing, [delay, delay + 3000]);
      delay += 4000;
    }
  }
  setTimeout(() => emit({ type: 'scheduler' }), 50);
  return { ok: true, command: cmd, result: { ...plan, result: done } };
}

// ───────────────────────────── Routes ─────────────────────────────

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function unavailable(): { error: string; code: NonNullable<SchedulerList<unknown>['code']> } | null {
  switch (scenario()) {
    case 'not-durable':
      return {
        code: 'not-durable',
        error:
          'The durable scheduler is not enabled in config.json: there is no registry to read. Set "durable": true in general.scheduler and start runnerty.'
      };
    case 'no-registry':
      return { code: 'no-registry', error: `There is no registry yet: ${REGISTRY} does not exist.` };
    case 'postgres':
      return {
        code: 'postgres',
        error: 'The scheduler of this project keeps its registry in PostgreSQL (general.scheduler.store.type).'
      };
    case 'unreadable':
      return {
        code: 'unreadable',
        error: `${REGISTRY} cannot be read: it belongs to another user (only the user of Runnerty can read it).`
      };
    default:
      return null;
  }
}

function list<T>(items: T[]): SchedulerList<T> {
  const down = unavailable();
  return down ? { items: [], ...down } : { items };
}

async function handle(emit: Emit, view: View, method: string, url: URL, body: unknown): Promise<Response> {
  const path = url.pathname;
  await wait(path === '/api/schedules/occurrences' ? 160 + Math.random() * 160 : 80 + Math.random() * 120);
  if (path === '/api/schedules/occurrences' && method === 'POST') {
    const request = body as OccurrencesRequest;
    if (Number.isNaN(Date.parse(request?.from)) || Number.isNaN(Date.parse(request?.to)))
      return json({ error: 'from and to must be dates.', code: 'invalid' }, 400);
    return json(occurrences(view, request));
  }
  const q = url.searchParams;
  if (path === '/api/scheduler/status') {
    const down = unavailable();
    const result: SchedulerStatusResult = down
      ? {
          durable: down.code !== 'not-durable',
          registry: REGISTRY,
          exists: down.code !== 'no-registry' && down.code !== 'not-durable',
          ...down
        }
      : { durable: true, registry: REGISTRY, exists: true, status: summary() };
    return json(result);
  }
  if (path === '/api/scheduler/firings') {
    const limit = Number(q.get('limit') ?? 100);
    const items = firings
      .filter(
        f => (!q.get('chain') || f.chain_id === q.get('chain')) && (!q.get('state') || f.state === q.get('state'))
      )
      .sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at) || b.id - a.id)
      .slice(0, limit);
    return json(list(items));
  }
  const match = /^\/api\/scheduler\/firings\/(\d+)\/(steps|files)$/.exec(path);
  if (match) {
    const id = Number(match[1]);
    if (match[2] === 'steps') return json(list(steps.filter(s => s.firing_id === id)));
    return json(list(files.filter(f => f.firing_id === id)));
  }
  if (path === '/api/scheduler/deadlines') {
    const items = deadlines
      .filter(d => (!q.get('chain') || d.chain_id === q.get('chain')) && (!q.get('missed') || d.missed === 1))
      .sort((a, b) => String(b.due_at).localeCompare(String(a.due_at)));
    return json(list(items));
  }
  if (path === '/api/scheduler/recover' && method === 'POST') {
    const down = unavailable();
    if (down) return json({ ok: false, command: 'runnerty scheduler recover', error: down.error });
    return json(recover(emit, body as RecoverRequest));
  }
  if (path === '/api/scheduler/backfill' && method === 'POST') {
    const down = unavailable();
    if (down) return json({ ok: false, command: 'runnerty scheduler backfill', error: down.error });
    return json(backfill(emit, view, body as BackfillRequest));
  }
  return json({ error: `No route ${method} ${path}` }, 404);
}

export function installMockSchedules(emit: Emit, view: View, ready: Promise<void>): void {
  build();
  const inner = window.fetch;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      window.location.href
    );
    if (
      url.origin !== window.location.origin ||
      !(url.pathname.startsWith('/api/schedules/') || url.pathname.startsWith('/api/scheduler/'))
    )
      return inner(input, init);
    await ready;
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    return handle(emit, view, method, url, body);
  };
  // The running firing of ORDERS_PIPELINE ends a little later: the Firings table follows it live.
  setTimeout(() => {
    const running = firings.find(f => f.state === 'running' && f.origin === 'live');
    if (!running) return;
    running.state = 'end';
    running.finished_at = iso(Date.now());
    for (const s of steps)
      if (s.firing_id === running.id && s.state === 'running') {
        s.state = 'end';
        s.finished_at = iso(Date.now());
      }
    emit({ type: 'scheduler' });
  }, 45_000);
  (window as unknown as { __studioMockSchedules: unknown }).__studioMockSchedules = {
    firings,
    steps,
    deadlines,
    scenario(name: string) {
      sessionStorage.setItem('studio-mock-scheduler', name);
      return `scenario ${name || 'normal'}: reload the page`;
    }
  };
}
