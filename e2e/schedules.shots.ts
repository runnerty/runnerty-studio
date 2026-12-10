// Screenshots of the Schedules views (List · Day · Week · Month) and the durable scheduler's registry (status,
// firings, deadlines, firing detail, Recover…, Backfill…), for visual review, with checks of what the screen says.
//   Against the mock API:
//     VITE_MOCK=1 node_modules/.bin/vite --port 5231 --strictPort &
//     node e2e/schedules.shots.ts [baseUrl] [outDir]
//   Against the real server (a temp copy of a project; the demo is durable):
//     STUDIO_TOKEN=<token> node dist/cli.js <copy> --port=4531 --no-open --offline &
//     node e2e/schedules.shots.ts --real http://127.0.0.1:4531 <token> [outDir]
//   With a registry of real firings (a temp copy of test/fixtures/scheduler-project run for a few seconds with its
//   own runnerty, then stopped), also Recover… and Backfill… for real on that copy:
//     SHOTS_REGISTRY=1 node e2e/schedules.shots.ts --real http://127.0.0.1:4533 <token> [outDir]
// Uses the system Chrome (channel 'chrome'); exits 1 when a check fails or the console shows errors.
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const real = process.argv[2] === '--real';
const args = real ? process.argv.slice(3) : process.argv.slice(2);
const base = args[0] ?? (real ? 'http://127.0.0.1:4531' : 'http://127.0.0.1:5231');
const token = real ? args[1] : 'dev-token';
const out = (real ? args[2] : args[1]) ?? (real ? '.tmp/shots-schedules/real' : '.tmp/shots-schedules');
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const failures: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
  permissions: ['clipboard-read', 'clipboard-write']
});
const page = await context.newPage();
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));

async function shot(name: string, p: Page = page, fullPage = false): Promise<void> {
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${name}.png`, fullPage });
  console.log(`${name}.png`);
}

async function expectText(text: string | RegExp, what: string, timeout = 15_000): Promise<void> {
  try {
    await page.getByText(text).first().waitFor({ timeout });
  } catch {
    failures.push(`${what}: "${text}" not on screen`);
  }
}

/** In-app navigation (keeps the mock's state, which lives in the page). */
async function go(path: string): Promise<void> {
  await page.evaluate(href => {
    window.history.pushState(null, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(400);
}

async function idle(): Promise<void> {
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), undefined, { timeout: 60_000 });
  await page.waitForTimeout(300);
}

/** The text of the coverage note of a period view. */
async function coverage(): Promise<string> {
  return (await page.getByRole('status', { name: 'Coverage' }).first().textContent()) ?? '';
}

async function setScenario(name: string): Promise<void> {
  await page.evaluate(n => sessionStorage.setItem('studio-mock-scheduler', n), name);
  await page.reload();
  await page.waitForTimeout(1200);
}

async function finish(): Promise<never> {
  await browser.close();
  if (failures.length) console.error(`\n${failures.length} check(s) failed:\n${failures.join('\n')}`);
  if (errors.length) console.error(`\n${errors.length} console error(s):\n${errors.join('\n')}`);
  process.exit(failures.length || errors.length ? 1 : 0);
}

await page.goto(`${base}/?token=${token}`);
await page.getByRole('heading', { name: 'Overview' }).waitFor({ timeout: 30_000 });
await page.waitForTimeout(1500);
await shot('overview');

// ── Day ──
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
await go(`/schedules?view=day&date=${today}&tz=Europe/Madrid`);
await idle();
await expectText(/All occurrences of|Not every occurrence of/, 'day coverage');
const dayNote = await coverage();
console.log(`  day coverage: ${dayNote.replace(/\s+/g, ' ').trim()}`);
await shot('day');

// The exact list of an hour of a dense schedule.
const hour = page.getByRole('button', { name: /^[A-Z_]+ · 00:00–01:00/ }).first();
if (await hour.count()) {
  await hour.click();
  await expectText(/occurrences? · computed by the engine/, 'hour popover');
  await shot('day-hour-popover');
  await page.keyboard.press('Escape');
} else failures.push('day: no hour button of a dense schedule');

// DST days of Europe/Madrid in 2026: 29 March (23 h) and 25 October (25 h).
await go('/schedules?view=day&date=2026-03-29&tz=Europe/Madrid');
await idle();
await expectText('23 hours', 'spring DST day');
await shot('day-dst-spring');
console.log(`  spring: ${(await coverage()).replace(/\s+/g, ' ').trim()}`);
await go('/schedules?view=day&date=2026-10-25&tz=Europe/Madrid');
await idle();
await expectText('25 hours', 'autumn DST day');
await shot('day-dst-autumn');
console.log(`  autumn: ${(await coverage()).replace(/\s+/g, ' ').trim()}`);

// Each chain in its own zone.
await go(`/schedules?view=day&date=${today}&tz=chain`);
await idle();
await shot('day-chain-zones');

// ── Week, Month, List ──
await go(`/schedules?view=week&date=${today}&tz=Europe/Madrid`);
await idle();
await shot('week');
console.log(`  week: ${(await coverage()).replace(/\s+/g, ' ').trim()}`);
await go('/schedules?view=month&date=2026-12-01&tz=Europe/Madrid');
await idle();
await shot('month', page, true);
console.log(`  month: ${(await coverage()).replace(/\s+/g, ' ').trim()}`);
await go('/schedules?view=list');
await page.waitForTimeout(1500);
await shot('list');

if (!real) {
  // A draft: STOCK_ALERTS moved to 09:15. The views show it, and say so.
  await page.evaluate(() => {
    const store = (
      window as unknown as {
        __studio: {
          getState(): {
            docs: Record<string, { text: string }>;
            applyChange(id: string, text: string, o: { label: string }): boolean;
          };
        };
      }
    ).__studio.getState();
    const id = 'chains/stock-alerts.json';
    store.applyChange(id, store.docs[id].text.replace('30 8 * * 1-5', '15 9 * * 1-5'), { label: 'shots' });
  });
  await go(`/schedules?view=day&date=${today}&tz=Europe/Madrid`);
  await idle();
  await expectText('Unsaved changes · computed from', 'draft indicator');
  await expectText('15 9 * * 1-5', 'draft rule');
  await shot('day-draft');
  await page.evaluate(() =>
    (window as unknown as { __studio: { getState(): { revert(id: string): void } } }).__studio
      .getState()
      .revert('chains/stock-alerts.json')
  );

  // A schedule that cannot be computed and a truncated one: said plainly.
  await setScenario('issues');
  await go(`/schedules?view=week&date=${today}&tz=Europe/Madrid`);
  await idle();
  await expectText('Not every occurrence of', 'issues coverage');
  await expectText(/shows the first 1,000/, 'truncation note');
  await expectText(/not computed/, 'not computed');
  await shot('week-issues', page, true);
  await setScenario('');
}

// ── Scheduler (registry) ──
await go('/scheduler');
await page.waitForTimeout(1500);
await shot('scheduler-status', page, true);
await go('/scheduler?tab=firings');
await page.waitForTimeout(1500);
await shot('scheduler-firings');
await go('/scheduler?tab=deadlines');
await page.waitForTimeout(1200);
await shot('scheduler-deadlines', page, true);

if (!real) {
  // The interrupted firing on the graph, before it is recovered.
  const before = await page.evaluate(
    () =>
      (
        window as unknown as { __studioMockSchedules: { firings: { id: number; state: string }[] } }
      ).__studioMockSchedules.firings.find(f => f.state === 'interrupted')?.id
  );
  await go(`/scheduler/firings/${before}`);
  await page.waitForTimeout(2200);
  await expectText('Steps', 'firing detail');
  await shot('firing-detail-interrupted', page, true);

  // Recover… on the interrupted firing: preview, decisions, confirm, done.
  await go('/scheduler?tab=firings');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Recover…' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByText(/needs a decision/)
    .first()
    .waitFor();
  await shot('recover-preview');
  await dialog
    .getByRole('radiogroup', { name: 'What to do with ALERT' })
    .getByRole('radio', { name: 'Take as ended' })
    .click();
  await page.waitForTimeout(500);
  await dialog
    .getByRole('radiogroup', { name: 'What to do with SCORE' })
    .getByRole('radio', { name: 'Run again' })
    .click();
  await page.waitForTimeout(900);
  await shot('recover-decided');
  await dialog.getByRole('button', { name: 'Recover…' }).click();
  await expectText(/The engine will run/, 'recover confirm');
  await shot('recover-confirm');
  await dialog.getByRole('button', { name: /^Recover firing #/ }).click();
  await expectText(/Recovery asked for/, 'recover done');
  await shot('recover-done');
  await dialog.getByRole('button', { name: 'Close' }).first().click();

  // A missed firing: Recover says there is nothing to recover; Run again… is a backfill with retry.
  await page.getByRole('button', { name: 'Run again…' }).first().click();
  const backfill = page.getByRole('dialog');
  await backfill.getByRole('button', { name: 'Preview' }).click();
  await expectText(/already registered/, 'backfill preview of a missed firing');
  await shot('backfill-missed-preview');
  await backfill.getByRole('button', { name: 'Cancel' }).click();

  // Backfill… of ORDERS_PIPELINE for yesterday morning.
  await page.getByRole('button', { name: 'Backfill…' }).click();
  const bf = page.getByRole('dialog');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() - 86_400_000));
  await bf.getByLabel(/^From/).fill(`${day}T05:00:00`);
  await bf.getByLabel(/^To/).fill(`${day}T06:00:00`);
  await bf.getByRole('button', { name: 'Preview' }).click();
  await expectText(/to register/, 'backfill preview');
  await shot('backfill-preview');
  await bf.getByRole('button', { name: 'Backfill…' }).click();
  await shot('backfill-confirm');
  await bf.getByRole('button', { name: /^Register \d+/ }).click();
  await expectText(/registered, \d+ asked to run again/, 'backfill done');
  await shot('backfill-done');
  await bf.getByRole('button', { name: 'Close' }).first().click();

  // The interrupted firing on the graph.
  const ids = await page.evaluate(
    () =>
      (window as unknown as { __studioMockSchedules: { firings: { id: number; state: string }[] } })
        .__studioMockSchedules.firings
  );
  const recovered = ids.find(f => f.state !== 'end' && f.state !== 'running' && f.state !== 'skipped');
  const done = ids.find(f => f.state === 'end');
  await go(`/scheduler/firings/${recovered?.id ?? done?.id}`);
  await page.waitForTimeout(2000);
  await shot('firing-detail', page, true);
  const errorFiring = ids.find(f => f.state === 'error');
  if (errorFiring) {
    await go(`/scheduler/firings/${errorFiring.id}`);
    await page.waitForTimeout(1800);
    await shot('firing-detail-error');
  }

  for (const scenario of ['not-durable', 'no-registry', 'postgres', 'unreadable']) {
    await setScenario(scenario);
    await go('/scheduler');
    await page.waitForTimeout(1200);
    await shot(`scheduler-${scenario}`);
  }
  await setScenario('');
}

if (real && process.env.SHOTS_REGISTRY === '1') {
  // The engine was stopped: the scheduler's own registry, with an interrupted firing (SLEEPER, shutdown_timeout).
  await go('/scheduler?tab=firings');
  await page.waitForTimeout(2500);
  await shot('registry-firings', page, true);
  await go('/scheduler?tab=firings&state=interrupted');
  await page.waitForTimeout(2500);
  const first = page.locator('table[aria-label="Firings"] a').first();
  const id = ((await first.textContent()) ?? '').replace('#', '');
  await go(`/scheduler/firings/${id}`);
  await page.waitForTimeout(2500);
  await shot('registry-firing-detail', page, true);
  await page.getByRole('button', { name: 'Recover…' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByText(/needs a decision|process\(es\) run/)
    .first()
    .waitFor({ timeout: 60_000 });
  await shot('registry-recover-preview');
  const group = dialog.getByRole('radiogroup', { name: 'What to do with NAP' });
  if (await group.count()) {
    await group.getByRole('radio', { name: 'Take as ended' }).click();
    await page.waitForTimeout(4000);
    await shot('registry-recover-decided');
    await dialog.getByRole('button', { name: 'Recover…' }).click();
    await expectText(/The engine will/, 'real recover confirm');
    await shot('registry-recover-confirm');
    await dialog.getByRole('button', { name: /^Recover firing #/ }).click();
    await expectText(/Recovery asked for|was not asked for/, 'real recover done', 60_000);
    await shot('registry-recover-done');
    await dialog.getByRole('button', { name: 'Close' }).first().click();
  } else failures.push('registry: no decision for NAP');
  await go('/scheduler');
  await page.waitForTimeout(2500);
  await shot('registry-status', page, true);
  await go('/scheduler?tab=deadlines');
  await page.waitForTimeout(2500);
  await shot('registry-deadlines', page, true);
  // Backfill… of TICKER: ten seconds of yesterday.
  await page.getByRole('button', { name: 'Backfill…' }).click();
  const bf = page.getByRole('dialog');
  await bf.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /^TICKER/ }).click();
  const y = new Date(Date.now() - 86_400_000);
  const p = (n: number) => String(n).padStart(2, '0');
  // A minute never backfilled before (a backfill is idempotent: a registered one is left as it is).
  const minute = 10 + Math.floor(Math.random() * 48);
  const local = `${y.getFullYear()}-${p(y.getMonth() + 1)}-${p(y.getDate())}T10:${p(minute)}`;
  await bf.getByLabel(/^From/).fill(`${local}:00`);
  await bf.getByLabel(/^To/).fill(`${local.slice(0, -2)}${p(minute + 1)}:00`);
  await bf.getByRole('button', { name: 'Preview' }).click();
  await expectText(/to register/, 'real backfill preview', 60_000);
  await shot('registry-backfill-preview');
  await bf.getByRole('button', { name: 'Backfill…' }).click();
  await shot('registry-backfill-confirm');
  await bf.getByRole('button', { name: /^Register \d+/ }).click();
  await expectText(/registered, \d+ asked to run again|was not done/, 'real backfill done', 60_000);
  await shot('registry-backfill-done');
  await bf.getByRole('button', { name: 'Close' }).first().click();
  // Every two seconds is more than the server gives for a period: the views say where they stop.
  await go(`/schedules?view=week&date=${today}&tz=Europe/Madrid`);
  await idle();
  await expectText('Not every occurrence of', 'truncated coverage (real)');
  await shot('registry-week-truncated', page, true);
  await go('/schedules?view=week&date=2027-01-04&tz=Europe/Madrid');
  await idle();
  await shot('registry-week-holiday', page, true);
}

await finish();
