import { cpSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExplainResult, FileDoc, OccurrencesResult, ScheduleOccurrences } from '../../src/shared/api.ts';
import { loadDocuments } from '../../src/server/documents.ts';
import { locateProject } from '../../src/server/project.ts';
import { MAX_OCCURRENCES, ScheduleOccurrencesService, UNSUPPORTED_ENGINE } from '../../src/server/schedules.ts';
import { copyDemo, REPO, startStudio, type Studio } from './helpers.ts';

/**
 * POST /api/schedules/occurrences against the real engine (runnerty 4.0.0-alpha.0): the occurrences of its schedule
 * module, compared with what `runnerty explain` says, and the calendar verdicts of `runnerty explain --at`.
 */

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;
let docs: FileDoc[];

beforeAll(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
  docs = (await studio.api('GET', '/api/documents')).json.files;
});

afterAll(async () => {
  await studio?.close();
  demo?.remove();
});

async function occurrences(body: Record<string, unknown>): Promise<OccurrencesResult> {
  const res = await studio.api('POST', '/api/schedules/occurrences', body);
  expect(res.status).toBe(200);
  return res.json as OccurrencesResult;
}

function scheduleOf(result: OccurrencesResult, chain: string, trigger = 0): ScheduleOccurrences {
  const found = result.chains.find(item => item.chain === chain)?.schedules.find(item => item.trigger === trigger);
  if (!found) throw new Error(`No schedule ${trigger} of ${chain}: ${JSON.stringify(result)}`);
  return found;
}

function chainText(id: string): string {
  return docs.find(doc => doc.id === id)!.text;
}

/** A draft of chains/stock-alerts.json with other triggers. */
function stockAlertsWith(triggers: unknown[], extra: Record<string, unknown> = {}): { id: string; text: string } {
  const chain = JSON.parse(chainText('chains/stock-alerts.json'));
  return { id: 'chains/stock-alerts.json', text: JSON.stringify({ ...chain, triggers, ...extra }, null, 2) };
}

async function explainAt(drafts: { id: string; text: string }[], chain: string, at: string): Promise<ExplainResult> {
  return (await studio.api('POST', '/api/explain', { chain, at, drafts })).json as ExplainResult;
}

describe('the occurrences are the engine’s', () => {
  it('the first 100 of every demo schedule are the ones of runnerty explain --next 100', async () => {
    for (const chain of ['ORDERS_PIPELINE', 'CUSTOMER_SEGMENTS', 'STOCK_ALERTS']) {
      const explained = (await studio.api('GET', `/api/explain?chain=${chain}&next=100`)).json as ExplainResult;
      const expected = explained.triggers[0].occurrences!.map(item => item.at);
      expect(expected).toHaveLength(100);
      const result = await occurrences({ from: expected[0], to: expected[99], chains: [chain] });
      expect(result.error).toBeUndefined();
      expect(result.source).toBe('engine');
      const schedule = scheduleOf(result, chain);
      expect(schedule.occurrences.map(item => item.at)).toEqual(expected);
      expect(schedule.occurrences.every(item => item.runs && item.reasons.length === 0)).toBe(true);
      expect(schedule.description).toBe(explained.triggers[0].description);
    }
  });

  it('a day of */10 in Europe/Madrid has 144, with the deadline of the trigger', async () => {
    const result = await occurrences({
      from: '2027-01-15T00:00:00+01:00',
      to: '2027-01-15T23:59:59.999+01:00',
      chains: ['ORDERS_PIPELINE']
    });
    const schedule = scheduleOf(result, 'ORDERS_PIPELINE');
    expect(schedule).toMatchObject({
      id: 'schedule_default',
      rule: '*/10 * * * *',
      tz: 'Europe/Madrid',
      deadline: '5m'
    });
    expect(schedule.occurrences).toHaveLength(144);
    // `from` itself is given (midnight), and the next midnight is not.
    expect(schedule.occurrences[0].at).toBe('2027-01-14T23:00:00.000Z');
    expect(schedule.occurrences[143].at).toBe('2027-01-15T22:50:00.000Z');
    expect(schedule.truncatedAt).toBeUndefined();
  });

  it('by default: every chain with a schedule trigger or deadlines', async () => {
    const result = await occurrences({ from: '2027-01-15T00:00:00Z', to: '2027-01-16T00:00:00Z' });
    expect(result.chains.map(item => item.chain).sort()).toEqual([
      'CUSTOMER_SEGMENTS',
      'ORDERS_PIPELINE',
      'STOCK_ALERTS'
    ]);
  });

  for (const [day, hours] of [
    ['2027-03-28', 23],
    ['2027-10-31', 25]
  ] as const) {
    it(`the clock change of ${day} in Europe/Madrid is the engine’s`, async () => {
      const drafts = [
        stockAlertsWith([
          { id: 'schedule_default', schedule_interval: { rule: '30 2 * * *', tz: 'Europe/Madrid' } },
          { id: 'schedule_default', schedule_interval: { rule: '*/30 * * * *', tz: 'Europe/Madrid' } }
        ])
      ];
      // A fixed hour, two days before and after: every one is an occurrence for the engine, and the next one too.
      const start = new Date(`${day}T00:00:00Z`).getTime() - 2 * 86_400_000;
      const fixed = scheduleOf(
        await occurrences({
          drafts,
          from: new Date(start).toISOString(),
          to: new Date(start + 5 * 86_400_000).toISOString(),
          chains: ['STOCK_ALERTS']
        }),
        'STOCK_ALERTS',
        0
      ).occurrences.map(item => item.at);
      expect(fixed).toHaveLength(5);
      for (const [index, at] of fixed.entries()) {
        const explained = await explainAt(drafts, 'STOCK_ALERTS', at);
        const trigger = explained.triggers[0] as unknown as Record<string, unknown>;
        expect(trigger.is_occurrence).toBe(true);
        if (index < fixed.length - 1) expect(trigger.next).toBe(fixed[index + 1]);
        if (index > 0) expect(trigger.previous).toBe(fixed[index - 1]);
      }

      // Every 30 minutes: the local day has 23 or 25 hours.
      const local = scheduleOf(
        await occurrences({
          drafts,
          from: `${day}T00:00:00+01:00`,
          to: new Date(Date.parse(`${day}T00:00:00+01:00`) + hours * 3_600_000 - 1).toISOString(),
          chains: ['STOCK_ALERTS']
        }),
        'STOCK_ALERTS',
        1
      ).occurrences.map(item => item.at);
      expect(local).toHaveLength(hours * 2);
      // Around the change (01:00 UTC), each one's neighbours are the engine's.
      const around = local.findIndex(at => at === `${day}T01:00:00.000Z`);
      expect(around).toBeGreaterThan(0);
      for (const index of [around - 2, around - 1, around, around + 1, around + 2]) {
        const explained = await explainAt(drafts, 'STOCK_ALERTS', local[index]);
        const trigger = explained.triggers[1] as unknown as Record<string, unknown>;
        expect(trigger.is_occurrence).toBe(true);
        expect(trigger.previous).toBe(local[index - 1]);
        expect(trigger.next).toBe(local[index + 1]);
      }
    });
  }
});

describe('drafts, errors, limits', () => {
  it('a drafted schedule is what is computed', async () => {
    const chain = JSON.parse(chainText('chains/orders-pipeline.json'));
    chain.triggers[0].schedule_interval.rule = '0 * * * *';
    const result = await occurrences({
      drafts: [{ id: 'chains/orders-pipeline.json', text: JSON.stringify(chain) }],
      from: '2027-01-15T00:00:00+01:00',
      to: '2027-01-15T23:59:59.999+01:00',
      chains: ['ORDERS_PIPELINE']
    });
    expect(scheduleOf(result, 'ORDERS_PIPELINE').occurrences).toHaveLength(24);
    // The disk is as it was.
    const disk = await occurrences({
      from: '2027-01-15T00:00:00+01:00',
      to: '2027-01-15T23:59:59.999+01:00',
      chains: ['ORDERS_PIPELINE']
    });
    expect(scheduleOf(disk, 'ORDERS_PIPELINE').occurrences).toHaveLength(144);
  });

  it('a disabled chain: its occurrences do not run, and why', async () => {
    const chain = JSON.parse(chainText('chains/orders-pipeline.json'));
    const result = await occurrences({
      drafts: [{ id: 'chains/orders-pipeline.json', text: JSON.stringify({ ...chain, disable: true }) }],
      from: '2027-01-15T00:00:00Z',
      to: '2027-01-15T00:59:59Z',
      chains: ['ORDERS_PIPELINE']
    });
    expect(result.chains[0].disabled).toBe(true);
    const items = scheduleOf(result, 'ORDERS_PIPELINE').occurrences;
    expect(items).toHaveLength(6);
    expect(items.every(item => !item.runs && item.reasons.join() === 'the chain is disabled')).toBe(true);
  });

  it('what cannot be computed says what it is', async () => {
    const drafts = [
      stockAlertsWith([
        { id: 'schedule_default', schedule_interval: '2027-01-15T10:00:00' },
        { id: 'schedule_default', schedule_interval: { hour: 3 } },
        { id: 'schedule_default', schedule_interval: '@ENV(STOCK_SCHEDULE)' },
        { id: 'schedule_default', schedule_interval: '61 * * * *' },
        { id: 'schedule_default', schedule_interval: { rule: '0 6 * * *', tz: 'UTC' } }
      ])
    ];
    const result = await occurrences({
      drafts,
      from: '2027-01-15T00:00:00Z',
      to: '2027-01-16T00:00:00Z',
      chains: ['STOCK_ALERTS']
    });
    const schedules = result.chains[0].schedules;
    expect(schedules.map(item => item.trigger)).toEqual([0, 1, 2, 3, 4]);
    expect(schedules[0].error).toMatch(/is a date/);
    expect(schedules[1].error).toMatch(/recurrence object/);
    expect(schedules[2].error).toMatch(/expression/);
    expect(schedules[3].error).toMatch(/Invalid schedule/);
    expect(schedules[4].error).toBeUndefined();
    // The Studio's own sentences carry a code (the web translates them); what the engine says does not.
    expect(schedules[0].errorCode).toBeUndefined();
    expect(schedules[1]).toMatchObject({ errorCode: 'recurrence-object' });
    expect(schedules[1].errorParams).toBeUndefined();
    expect(schedules[2]).toMatchObject({
      error:
        '"@ENV(STOCK_SCHEDULE)" is an expression: its value is only known when the engine runs, so its occurrences cannot be computed here.',
      errorCode: 'interval-expression',
      errorParams: { value: '@ENV(STOCK_SCHEDULE)' }
    });
    expect(schedules[3].errorCode).toBeUndefined();
    expect(schedules[4].occurrences.map(item => item.at)).toEqual(['2027-01-15T06:00:00.000Z']);
  });

  it('refuses a bad request', async () => {
    const post = (body: unknown) => studio.api('POST', '/api/schedules/occurrences', body);
    expect((await post({ from: 'nope', to: '2027-01-01T00:00:00Z' })).status).toBe(400);
    expect((await post({ from: '2027-01-02T00:00:00Z', to: '2027-01-01T00:00:00Z' })).status).toBe(400);
    expect((await post({ from: '2027-01-01T00:00:00Z', to: '2029-01-01T00:00:00Z' })).status).toBe(400);
    expect((await post({ from: '2027-01-01T00:00:00Z', to: '2027-01-02T00:00:00Z', chains: 'X' })).status).toBe(400);
    const unknown = await post({ from: '2027-01-01T00:00:00Z', to: '2027-01-02T00:00:00Z', chains: ['NOPE'] });
    expect(unknown.status).toBe(404);
    expect(unknown.json.code).toBe('unknown-chain');
  });

  it('an engine without the schedule module (or another shape): said, nothing computed', async () => {
    const missing = new ScheduleOccurrencesService(demo.project, { modulePath: path.join(demo.dir, 'nope.js') });
    const body = { from: '2027-01-15T00:00:00Z', to: '2027-01-16T00:00:00Z' };
    expect(await missing.occurrences(docs, body)).toEqual({
      from: '2027-01-15T00:00:00.000Z',
      to: '2027-01-16T00:00:00.000Z',
      chains: [],
      source: 'engine',
      error: UNSUPPORTED_ENGINE,
      errorCode: 'unsupported-engine'
    });
    const other = path.join(demo.dir, 'other-shape.cjs');
    writeFileSync(other, 'exports.parseSchedule = () => ({});\n');
    const shaped = new ScheduleOccurrencesService(demo.project, { modulePath: other });
    expect((await shaped.occurrences(docs, body)).error).toBe(UNSUPPORTED_ENGINE);
    writeFileSync(
      other,
      'exports.parseSchedule = () => ({}); exports.occurrencesBetween = () => ({ occurrences: [1] });\n'
    );
    expect((await shaped.occurrences(docs, body)).error).toBe(UNSUPPORTED_ENGINE);
  });
});

describe('calendars and limits (scheduler-project)', () => {
  let base: string;
  let service: ScheduleOccurrencesService;
  let projectDocs: FileDoc[];

  beforeAll(async () => {
    base = path.join(REPO, '.tmp', `occ-${randomBytes(6).toString('hex')}`);
    const dir = path.join(base, 'project');
    mkdirSync(base, { recursive: true });
    cpSync(path.join(REPO, 'test', 'fixtures', 'scheduler-project'), dir, { recursive: true });
    const { project } = locateProject({ dir });
    service = new ScheduleOccurrencesService(project);
    projectDocs = await loadDocuments(project);
  });

  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it('a disallowed day does not run, with the engine’s reason; the verdicts are cached', async () => {
    const body = { from: '2027-01-04T00:00:00+01:00', to: '2027-01-08T23:59:59.999+01:00', chains: ['HOLIDAY'] };
    const result = await service.occurrences(projectDocs, body);
    expect(result.error).toBeUndefined();
    const items = result.chains[0].schedules[0].occurrences;
    expect(items.map(item => [item.at, item.runs])).toEqual([
      ['2027-01-04T08:00:00.000Z', true],
      ['2027-01-05T08:00:00.000Z', true],
      ['2027-01-06T08:00:00.000Z', false],
      ['2027-01-07T08:00:00.000Z', true],
      ['2027-01-08T08:00:00.000Z', true]
    ]);
    expect(items[2].reasons).toEqual(['the date is in the calendar "holidays" (disallow)']);
    expect(items.filter(item => item.runs).every(item => item.reasons.length === 0)).toBe(true);
    expect(service.explainCalls).toBe(5);

    await service.occurrences(projectDocs, body);
    expect(service.explainCalls).toBe(5);
  });

  it('a calendar that changes is asked again', async () => {
    const before = service.explainCalls;
    const ics = path.join(service.project.root, 'calendars', 'holidays.ics');
    // The holiday moves from the 6th to the 7th.
    const text = readFileSync(ics, 'utf8')
      .replace('DTSTART;VALUE=DATE:20270106', 'DTSTART;VALUE=DATE:20270107')
      .replace('DTEND;VALUE=DATE:20270107', 'DTEND;VALUE=DATE:20270108');
    writeFileSync(ics, text);
    const later = new Date(Date.now() + 5000);
    utimesSync(ics, later, later);
    const result = await service.occurrences(projectDocs, {
      from: '2027-01-06T00:00:00+01:00',
      to: '2027-01-07T23:59:59.999+01:00',
      chains: ['HOLIDAY']
    });
    expect(result.chains[0].schedules[0].occurrences.map(item => item.runs)).toEqual([true, false]);
    expect(service.explainCalls).toBe(before + 2);
  });

  it('more than 5,000 occurrences of a schedule: cut, with the last one given', async () => {
    const result = await service.occurrences(projectDocs, {
      from: '2027-01-15T00:00:00Z',
      to: '2027-01-15T23:59:59Z',
      chains: ['TICKER']
    });
    const schedule = result.chains[0].schedules[0];
    expect(schedule.occurrences).toHaveLength(MAX_OCCURRENCES);
    expect(schedule.truncatedAt).toBe(schedule.occurrences[MAX_OCCURRENCES - 1].at);
    expect(schedule.occurrences[0].at).toBe('2027-01-15T00:00:00.000Z');
    expect(schedule.deadline).toBe('1s');
  });

  it('chain deadlines: their due times', async () => {
    const result = await service.occurrences(projectDocs, {
      from: '2027-01-15T00:00:00Z',
      to: '2027-01-15T00:00:59.999Z',
      chains: ['TICKER']
    });
    const deadline = result.chains[0].deadlines[0];
    expect(deadline).toMatchObject({ id: 'every_ten', at: '*/10 * * * * *', within: '5s' });
    expect(deadline.error).toBeUndefined();
    expect(deadline.due.map(item => item.at)).toEqual(
      [0, 10, 20, 30, 40, 50].map(second => `2027-01-15T00:00:${String(second).padStart(2, '0')}.000Z`)
    );
  });
});
