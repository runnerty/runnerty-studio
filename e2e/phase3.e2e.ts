// End-to-end tests of phase 3 (schedules and runs): the day and month views of every schedule against the engine,
// the durable scheduler's registry of a real engine (firings, an interrupted firing and its recovery), manual runs
// with their modes and the history, and the watch of a running instance. Engines run in temp copies of the shell
// fixtures (run-project, scheduler-project) and are stopped by pid; the demo's chains never run here.
import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { block, openApp, openChain, replaceText } from './support/app.ts';
import { engineTime } from './support/engine.ts';
import {
  freePort,
  processesMentioning,
  readProjectFile,
  runnertyJson,
  startStudio,
  writeProjectFile
} from './support/studio.ts';

// ───────────────────────────── 1. Schedules views (demo) ─────────────────────────────

interface BackfillPreview {
  items: { schedule_key: string; at: string; action: string }[];
}

/** The occurrences the engine counts for a chain in a past period (`scheduler backfill --preview`). */
async function engineOccurrences(dir: string, chain: string, from: string, to: string): Promise<number> {
  const preview = await runnertyJson<BackfillPreview>(dir, [
    'scheduler',
    'backfill',
    '--chain',
    chain,
    '--from',
    from,
    '--to',
    to,
    '--preview',
    '--limit',
    '5000'
  ]);
  return preview.items.length;
}

test.describe('schedules views', () => {
  test.use({ studioArgs: ['--offline'] });

  test('the day view of ORDERS_PIPELINE has the 144 occurrences the engine computes', async ({ page, studio }) => {
    const date = '2026-11-18';
    const engine = await engineOccurrences(
      studio.dir,
      'ORDERS_PIPELINE',
      `${date}T00:00:00+01:00`,
      `${date}T23:59:59.999+01:00`
    );
    expect(engine).toBe(144);
    await openApp(page, studio, `/schedules?view=day&date=${date}&tz=Europe/Madrid`);
    const coverage = page.getByRole('status', { name: 'Coverage' });
    await expect(coverage).toContainText('All occurrences of');
    await expect(coverage).not.toContainText('Not every occurrence');
    const section = page.getByRole('region', { name: /in Europe\/Madrid$/ });
    await expect(section).toContainText('24 hours');
    const lane = page.locator('#lane-ORDERS_PIPELINE');
    await expect(lane).toContainText(`${engine} occurrences`);
  });

  test('the month view of STOCK_ALERTS has one occurrence per weekday', async ({ page, studio }) => {
    const weekdays = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, i + 1)).getUTCDay()).filter(
      day => day !== 0 && day !== 6
    ).length;
    expect(weekdays).toBe(21);
    const engine = await engineOccurrences(
      studio.dir,
      'STOCK_ALERTS',
      '2026-11-01T00:00:00+01:00',
      '2026-11-30T23:59:59.999+01:00'
    );
    expect(engine).toBe(weekdays);
    await openApp(page, studio, '/schedules?view=month&date=2026-11-01&tz=Europe/Madrid');
    const coverage = page.getByRole('status', { name: 'Coverage' });
    await expect(coverage).toContainText('All occurrences of');
    await expect(coverage).not.toContainText('Not every occurrence');
    const days = page.getByRole('main').getByRole('button', { name: /^2026-11-\d\d: / });
    await expect(days).toHaveCount(30);
    const labels = await days.evaluateAll(list => list.map(el => el.getAttribute('aria-label') ?? ''));
    const stock = labels.map(label => Number(/STOCK_ALERTS (\d+)/.exec(label)?.[1] ?? 0));
    expect(stock.reduce((a, b) => a + b, 0)).toBe(weekdays);
    // Each weekday has one, each weekend day none.
    labels.forEach((label, i) => {
      const day = new Date(Date.UTC(2026, 10, i + 1)).getUTCDay();
      expect(stock[i], label).toBe(day === 0 || day === 6 ? 0 : 1);
    });
  });
});

// ───────────────────────────── 2. Scheduler registry (scheduler-project) ─────────────────────────────

interface Firing {
  id: number;
  chain_id: string;
  state: string;
  reason: string | null;
  attempt: number;
  recovery: unknown;
}

interface RecoverPreview {
  recovered: boolean;
  blocked: string[];
  execution: { processes: { id: string; action: string; reason: string }[] };
  summary: { run: number; keep: number; rows: number; blocked: number };
}

interface Step {
  process_id: string;
  attempt: number;
  state: string;
}

function firings(dir: string, args: string[] = []): Promise<Firing[]> {
  return runnertyJson<Firing[]>(dir, ['scheduler', 'firings', '--limit', '1000', ...args]);
}

function steps(dir: string, id: number): Promise<Step[]> {
  return runnertyJson<Step[]>(dir, ['scheduler', 'steps', '--firing', String(id)]);
}

/** `end`, `error`, `interrupted (engine_stopped)`… as the Studio and the CLI write a firing's state. */
function stateText(f: Pick<Firing, 'state' | 'reason'>): string {
  return f.reason ? `${f.state} (${f.reason})` : f.state;
}

function firingRow(page: Page, id: number): Locator {
  return page
    .getByRole('table', { name: 'Firings' })
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: `#${id}`, exact: true }) });
}

test.describe('scheduler registry', () => {
  test.use({ project: 'scheduler-project', studioArgs: ['--offline'] });

  test('the firings of a real engine, an interrupted one and its recovery', async ({ page, studio, engines }) => {
    test.setTimeout(240_000);
    const dir = studio.dir;

    // A normal start for a while, then a normal stop.
    const first = engines.start(dir);
    await engineTime(12_000);
    await first.stop();
    const registered = await firings(dir);
    const states = new Set(registered.map(f => f.state));
    expect(states).toContain('end');
    expect(states).toContain('error');

    await openApp(page, studio, '/scheduler?tab=firings');
    const table = page.getByRole('table', { name: 'Firings' });
    await expect(table).toBeVisible();
    for (const f of registered) {
      const row = firingRow(page, f.id);
      await expect(row, `firing #${f.id}`).toContainText(f.chain_id);
      await expect(row, `firing #${f.id}`).toContainText(stateText(f));
    }

    // A firing on the graph: the steps of a TICKER that ended.
    const ended = registered.find(f => f.chain_id === 'TICKER' && f.state === 'end')!;
    await firingRow(page, ended.id)
      .getByRole('link', { name: `#${ended.id}` })
      .click();
    await expect(page).toHaveURL(new RegExp(`/scheduler/firings/${ended.id}$`));
    await expect(page.getByRole('heading', { level: 1, name: `Firing #${ended.id}` })).toBeVisible();
    await expect(block(page, 'TICK').locator('[aria-label^="Run state: "]')).toHaveAttribute(
      'aria-label',
      /^Run state: ended/
    );
    await expect(
      page.getByRole('table', { name: 'Steps of the firing' }).getByRole('row', { name: /TICK/ })
    ).toContainText('end');

    // The engine dies mid-run (SIGKILL to its whole tree) while a SLEEPER runs; a short start marks it interrupted.
    const second = engines.start(dir);
    let killed: Firing | undefined;
    await expect
      .poll(
        async () => {
          killed = (await firings(dir, ['--chain', 'SLEEPER', '--state', 'running']))[0];
          return Boolean(killed);
        },
        { timeout: 30_000, intervals: [500] }
      )
      .toBe(true);
    await second.kill();
    expect((await firings(dir, ['--chain', 'SLEEPER'])).find(f => f.id === killed!.id)?.state).toBe('running');
    const third = engines.start(dir);
    await expect
      .poll(async () => (await firings(dir, ['--chain', 'SLEEPER'])).find(f => f.id === killed!.id)?.state, {
        timeout: 30_000,
        intervals: [500]
      })
      .toBe('interrupted');
    await third.stop();
    const interrupted = (await firings(dir, ['--chain', 'SLEEPER'])).find(f => f.id === killed!.id)!;
    expect(interrupted.reason).toBe('engine_stopped');

    // It needs a decision; the Recover dialog shows the CLI's preview.
    await page.goto(`${studio.base}/scheduler?tab=firings`);
    const attention = page
      .getByRole('main')
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Needs a decision', exact: true }) });
    await expect(attention).toHaveCount(1);
    const item = attention
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: `#${interrupted.id}`, exact: true }) });
    await expect(item).toContainText('SLEEPER');
    await expect(item).toContainText('interrupted (engine_stopped)');
    await item.getByRole('button', { name: 'Recover…' }).click();
    const dialog = page.getByRole('dialog', { name: `Recover firing #${interrupted.id} · SLEEPER` });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('code').first()).toHaveText(
      `$ runnerty scheduler recover --firing=${interrupted.id} --preview`
    );
    // What the CLI's own preview says, on the screen.
    const cli = await runnertyJson<RecoverPreview>(dir, [
      'scheduler',
      'recover',
      '--firing',
      String(interrupted.id),
      '--preview'
    ]);
    expect(cli.recovered).toBe(false);
    expect(cli.execution.processes).toEqual([
      expect.objectContaining({ id: 'NAP', action: 'blocked', reason: 'it started and its result is unknown' })
    ]);
    await expect(dialog.getByRole('table', { name: 'Recovery plan' }).getByRole('row', { name: /NAP/ })).toHaveText(
      /^SLEEPER\s*NAP\s*needs a decision\s*it started and its result is unknown$/
    );
    await expect(dialog).toContainText(
      `${cli.summary.run} process(es) run, ${cli.summary.keep} kept, ${cli.summary.rows} row(s) run again, ${cli.summary.blocked} need a decision.`
    );
    for (const blocked of cli.blocked) await expect(dialog.getByText(blocked, { exact: true })).toBeVisible();
    const recover = dialog.getByRole('button', { name: 'Recover…' });
    await expect(recover).toBeDisabled();
    // Safe on this copy: NAP only sleeps. Taken as ended, nothing runs again.
    await dialog
      .getByRole('radiogroup', { name: 'What to do with NAP' })
      .getByRole('radio', { name: 'Take as ended' })
      .click();
    await expect(dialog).toContainText('0 process(es) run, 1 kept, 0 row(s) run again.');
    await expect(recover).toBeEnabled();
    await recover.click();
    await expect(dialog).toContainText('No process runs again');
    await expect(dialog.locator('code').first()).toHaveText(
      new RegExp(`runnerty scheduler recover --firing=${interrupted.id} --assume-ended[= ]NAP$`)
    );
    await dialog.getByRole('button', { name: `Recover firing #${interrupted.id}` }).click();
    await expect(dialog).toContainText('Recovery asked for: 0 process(es) run, 1 kept, 0 row(s) run again.');
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(dialog).toHaveCount(0);
    const asked = (await firings(dir, ['--chain', 'SLEEPER'])).find(f => f.id === interrupted.id)!;
    expect(stateText(asked)).toBe('pending (manual)');
    await page.goto(`${studio.base}/scheduler?tab=firings`);
    await expect(firingRow(page, interrupted.id)).toContainText('pending (manual)');

    // A short start: the engine takes the recovery (a second attempt in which NAP is kept). SLEEPER's own trigger
    // is removed from the copy first, so that a new SLEEPER firing does not hold the chain meanwhile.
    const sleeper = JSON.parse(readProjectFile(dir, 'chains/sleeper.json')) as Record<string, unknown>;
    delete sleeper.triggers;
    writeProjectFile(dir, 'chains/sleeper.json', `${JSON.stringify(sleeper, null, 2)}\n`);
    const fourth = engines.start(dir);
    await expect
      .poll(async () => (await steps(dir, interrupted.id)).some(s => s.process_id === 'NAP' && s.state === 'kept'), {
        timeout: 30_000,
        intervals: [500]
      })
      .toBe(true);
    await fourth.stop();
    const recovered = (await firings(dir, ['--chain', 'SLEEPER'])).find(f => f.id === interrupted.id)!;
    expect(recovered.attempt).toBe(2);
    expect(stateText(recovered)).not.toBe('pending (manual)');
    expect(stateText(recovered)).not.toBe('interrupted (engine_stopped)');
    await page.goto(`${studio.base}/scheduler?tab=firings`);
    await expect(firingRow(page, interrupted.id)).toContainText(stateText(recovered));
    await expect(firingRow(page, interrupted.id)).not.toContainText('engine_stopped');
  });
});

// ───────────────────────────── 3. Runs (run-project) ─────────────────────────────

function runPanel(page: Page): Locator {
  return page.getByRole('tabpanel', { name: 'Run' });
}

function processRow(scope: Locator, name: RegExp): Locator {
  return scope.getByRole('table', { name: 'Processes of the run' }).getByRole('row', { name });
}

/** Run chain → the dialog (`setUp` chooses its options) → Run. */
async function runFromDialog(page: Page, chain: string, setUp: (dialog: Locator) => Promise<void>): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: 'Run chain' }).first().click();
  const dialog = page.getByRole('dialog', { name: `Run ${chain}` });
  await expect(dialog.getByRole('region', { name: 'Preview' }).getByText(/^Runs \(\d+\)$/)).toBeVisible({
    timeout: 30_000
  });
  await setUp(dialog);
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** Waits for the run of the chain page's panel to be over, and returns its status. */
async function runEnds(page: Page, scope: Locator = runPanel(page)): Promise<string> {
  await expect(scope.getByText('Took', { exact: true }).first()).toBeVisible({ timeout: 90_000 });
  return (
    (await scope
      .getByText(/^(Ended|Error|Stopped|Unknown|Failed to start)$/)
      .first()
      .textContent()) ?? ''
  );
}

/** The detail page of the latest run of a chain, from the history. */
async function openLatestRun(page: Page, chain: string): Promise<void> {
  await page.getByRole('complementary', { name: 'Studio' }).getByRole('link', { name: 'Runs', exact: true }).click();
  await page.getByRole('table', { name: 'Runs' }).getByRole('link', { name: chain, exact: true }).first().click();
  await expect(page).toHaveURL(/\/runs\/[^/?]+$/);
}

test.describe('runs', () => {
  test.use({ project: 'run-project', studioArgs: ['--offline'] });

  // The Studio ends the engine of every run: nothing but the Studio names the copy afterwards.
  test.afterEach(async ({ studio }) => {
    await expect
      .poll(async () => (await processesMentioning(studio.dir)).filter(p => p.pid !== studio.pid), { timeout: 20_000 })
      .toEqual([]);
  });

  test('"Only one process" runs FLAKY alone: the others are skipped', async ({ page, studio }) => {
    await openChain(page, studio, 'FEATURES');
    await runFromDialog(page, 'FEATURES', async dialog => {
      await dialog.getByRole('radio', { name: 'Only one process' }).click();
      await dialog.getByRole('combobox', { name: 'Only this process' }).click();
      await page.getByRole('option', { name: 'FLAKY', exact: true }).click();
      await expect(dialog).toContainText('only FLAKY');
      await expect(dialog).toContainText('--force_process FLAKY');
    });
    expect(await runEnds(page)).toBe('Ended');
    await expect(processRow(runPanel(page), /^FLAKY Ended/)).toBeVisible();
    for (const id of ['PRODUCE', 'NEVER', 'LAST'])
      await expect(processRow(runPanel(page), new RegExp(`^${id} Skipped`))).toBeVisible();
    await expect(runPanel(page)).toContainText('only FLAKY');
  });

  test('"+ dependent chains" runs NEXT after LIST', async ({ page, studio }) => {
    await openChain(page, studio, 'LIST');
    await runFromDialog(page, 'LIST', async dialog => {
      await dialog.getByRole('checkbox', { name: 'Also run the chains that depend on it' }).click();
      const dependents = dialog.getByRole('list', { name: 'Dependent chains' });
      await expect(dependents).toContainText('NEXT');
      await expect(dependents).toContainText('ITER');
    });
    expect(await runEnds(page)).toBe('Ended');
    await openLatestRun(page, 'LIST');
    const main = page.getByRole('main');
    await expect(main).toContainText('+ dependent chains');
    const dependents = main.getByRole('region', { name: 'Chains that depend on it' });
    const next = dependents
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: 'NEXT', exact: true }) });
    await expect(next).toContainText('Ended', { timeout: 60_000 });
  });

  test('an iterable chain with input values is followed from its log only', async ({ page, studio }) => {
    await openChain(page, studio, 'ITER');
    await runFromDialog(page, 'ITER', async dialog => {
      await dialog
        .getByRole('radiogroup', { name: 'Edit the input values as' })
        .getByRole('radio', { name: 'JSON' })
        .click();
      await replaceText(
        page,
        dialog.getByRole('textbox', { name: 'Input values' }),
        '[{"code": "A"}, {"code": "B"}, {"code": "C"}]'
      );
      await expect(dialog).toContainText('runs once per element');
      await expect(dialog).toContainText('followed through its log only');
    });
    await runEnds(page);
    await openLatestRun(page, 'ITER');
    const main = page.getByRole('main');
    await expect(main.getByText('Log only', { exact: true })).toBeVisible();
    await expect(main).toContainText('3 inputs');
    // The engine cannot be followed (P22): the process is unknown, not made up.
    await expect(processRow(main, /^STEP Unknown/)).toBeVisible();
    await expect(main).toContainText('item A');
  });

  test('the history of runs survives a restart of the Studio', async ({ page, studio }) => {
    await openChain(page, studio, 'QUICK');
    await runFromDialog(page, 'QUICK', async () => undefined);
    expect(await runEnds(page)).toBe('Ended');
    await openApp(page, studio, '/runs');
    const runs = page.getByRole('table', { name: 'Runs' });
    await expect(runs.getByRole('link', { name: 'QUICK', exact: true })).toHaveCount(1);

    // The same copy, a new Studio.
    await page.goto('about:blank');
    await studio.stop({ keepDir: true });
    const again = await startStudio(studio.dir, ['--offline']);
    try {
      await openApp(page, again, '/runs');
      await expect(runs.getByRole('link', { name: 'QUICK', exact: true })).toHaveCount(1);
      await expect(runs.getByRole('row', { name: /QUICK/ })).toContainText('earlier session');
      await page.getByRole('radio', { name: 'From this session' }).click();
      await expect(page.getByText('No run matches these filters')).toBeVisible();
      await page.getByRole('radio', { name: 'All sessions' }).click();
      await runs.getByRole('link', { name: 'QUICK', exact: true }).click();
      await expect(page.getByText('From an earlier session.')).toBeVisible();
      await expect(processRow(page.getByRole('main'), /^ECHO Ended/)).toBeVisible();
      await page.goto('about:blank');
    } finally {
      await again.stop({ keepDir: true });
    }
  });
});

// ───────────────────────────── 4. Watch (run-project with an API) ─────────────────────────────

interface RunProjectConfig {
  general: {
    servers: { port: number }[];
    api: { port: number; users: { user: string; password: string }[] };
  };
}

async function waitForApi(base: string): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(`${base}/health`)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 30_000, intervals: [300] }
    )
    .toBe(200);
}

test.describe('watch', () => {
  test.use({ project: 'run-project', studioArgs: ['--offline'] });

  test('connect to a running engine, see a forced chain move, disconnect', async ({ page, studio, engines }) => {
    // The copy's API on a free port, with a password made for this test (its hooks server too).
    const password = randomBytes(12).toString('hex');
    const config = JSON.parse(readProjectFile(studio.dir, 'config.json')) as RunProjectConfig;
    const apiPort = await freePort();
    let hooksPort = await freePort();
    while (hooksPort === apiPort) hooksPort = await freePort();
    config.general.api.port = apiPort;
    config.general.api.users = [{ user: 'admin', password }];
    config.general.servers[0].port = hooksPort;
    writeProjectFile(studio.dir, 'config.json', `${JSON.stringify(config, null, 2)}\n`);
    const api = `http://127.0.0.1:${apiPort}`;
    engines.start(studio.dir);
    await waitForApi(api);

    await openApp(page, studio, '/watch');
    // Only an address of this machine is accepted.
    await page.getByRole('textbox', { name: 'URL' }).fill('http://192.168.1.20:3456');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByText(/Only an address of this machine/)).toBeVisible();

    await page.getByRole('textbox', { name: 'URL' }).fill(api);
    await page.getByRole('textbox', { name: 'User' }).fill('admin');
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByText('Connected to', { exact: true })).toBeVisible();
    const chains = page.getByRole('list', { name: 'Chains of the instance' });
    const slow = chains.getByRole('link', { name: /^SLOW/ });
    await expect(slow).toBeVisible();
    await expect(slow).not.toContainText('Running');
    expect(page.url()).not.toContain(password);

    // The chain is forced through the engine's own API: its status moves.
    const auth = (await (
      await fetch(`${api}/auth`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user: 'admin', password })
      })
    ).json()) as { token: string };
    const forced = await fetch(`${api}/chain/forceStart/SLOW`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
      body: '{}'
    });
    expect(forced.status).toBeLessThan(300);
    await expect(slow).toContainText('Running');
    await slow.click();
    const processes = page.getByRole('table', { name: 'Processes of SLOW' });
    await expect(processes.getByRole('row', { name: /^NAP/ })).toContainText('Running');
    await expect(processes.getByRole('row', { name: /^AFTER/ })).not.toContainText('Running');

    await page.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByText('Connected to', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible();
  });
});
