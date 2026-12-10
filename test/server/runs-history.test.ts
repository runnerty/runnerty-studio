import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RunSnapshot } from '../../src/shared/api.ts';
import { copyDemo, envValues, startStudio, type Studio } from './helpers.ts';

/** GET /api/runs?history=1 and GET /api/runs/:id of a run of an earlier session (the run service is a fake). */

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;

const run = (id: string, startedAt: string, extra: Partial<RunSnapshot> = {}): RunSnapshot => ({
  id,
  chain: 'ORDERS_PIPELINE',
  status: 'end',
  observation: 'api',
  startedAt,
  processes: [],
  forEach: [],
  revision: 1,
  ...extra
});

beforeAll(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
});

afterAll(async () => {
  await studio?.close();
  demo?.remove();
});

describe('the history of runs', () => {
  it('lists this session and earlier ones, de-duplicated; serves an old run with its log', async () => {
    await studio.api('POST', '/api/runs', { chain: 'ORDERS_PIPELINE' });
    const session = studio.runs.runs[0];
    studio.runs.stored = [
      run('old-1', '2026-01-01T00:00:00.000Z', {
        log: [{ seq: 1, at: '2026-01-01T00:00:00.000Z', stream: 'stdout', text: 'hello' }]
      }),
      { ...session }
    ];
    const plain = (await studio.api('GET', '/api/runs')).json.runs as RunSnapshot[];
    expect(plain.map(item => item.id)).toEqual([session.id]);
    const all = (await studio.api('GET', '/api/runs?history=1')).json.runs as RunSnapshot[];
    expect(all.map(item => item.id)).toEqual([session.id, 'old-1']);
    const old = (await studio.api('GET', '/api/runs/old-1')).json as RunSnapshot;
    expect(old.log?.[0].text).toBe('hello');
    expect((await studio.api('GET', '/api/runs/nope')).status).toBe(404);
  });

  it('the server gives the run service its redactor (the history is stored with it)', async () => {
    const secret = envValues(demo.dir).find(value => value === 'change-me-demo-key') as string;
    expect(studio.runs.redact?.({ text: `x ${secret} y` })).toEqual({ text: 'x ‹hidden› y' });
    studio.runs.stored = [run('old-2', '2026-01-02T00:00:00.000Z', { reason: `leaked ${secret}` })];
    const res = await studio.api('GET', '/api/runs?history=1');
    expect(res.text).not.toContain(secret);
  });
});
