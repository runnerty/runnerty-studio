// Screenshots of the run view, for visual review, with checks of what the screen says.
//   Against the mock API (scripted runs):
//     VITE_MOCK=1 node_modules/.bin/vite --port 5203 --strictPort &
//     node e2e/run.shots.ts [baseUrl] [outDir]
//   Against the real server and engine (test/fixtures/run-project):
//     STUDIO_TOKEN=<token> node dist/cli.js test/fixtures/run-project --port=4421 --no-open &
//     node e2e/run.shots.ts --real http://127.0.0.1:4421 <token> [outDir]
// Uses the system Chrome (channel 'chrome'); exits 1 when a check fails or the console shows errors.
import { chromium } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const real = process.argv[2] === '--real';
const args = real ? process.argv.slice(3) : process.argv.slice(2);
const base = args[0] ?? (real ? 'http://127.0.0.1:4421' : 'http://127.0.0.1:5203');
const token = real ? args[1] : 'dev-token';
const out = (real ? args[2] : args[1]) ?? (real ? '.tmp/shots-run/real' : '.tmp/shots-run');
mkdirSync(out, { recursive: true });

const errors: string[] = [];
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

const failures: string[] = [];
const procs = (p: Page = page) => p.getByRole('table', { name: 'Processes of the run' });
async function expectText(scope: Page | Locator, text: string | RegExp, what: string): Promise<void> {
  try {
    await scope.getByText(text).first().waitFor({ timeout: 8000 });
  } catch {
    failures.push(`${what}: "${text}" not on screen`);
  }
}

async function shot(name: string, p: Page = page): Promise<void> {
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${out}/${name}.png` });
  console.log(`${name}.png`);
}

/** In-app navigation (keeps the mock's runs, which live in the page). */
async function go(path: string): Promise<void> {
  await page.evaluate(href => {
    window.history.pushState(null, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(500);
}

async function runFromDialog(chain: string, options: { until?: string; values?: string; shotPrefix?: string } = {}) {
  await page.getByRole('button', { name: 'Run a chain' }).click();
  await page.getByRole('menuitem', { name: chain, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByText(/^Runs \(\d+\)$/)
    .first()
    .waitFor();
  if (options.until) {
    await dialog.getByRole('radio', { name: 'Until a process' }).click();
    await dialog.getByRole('combobox', { name: 'Run until' }).click();
    await page.getByRole('option', { name: options.until, exact: true }).click();
    await page.waitForTimeout(700);
  }
  if (options.values !== undefined) {
    const editor = dialog.getByRole('textbox', { name: 'Custom values' });
    await editor.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(options.values);
    await page.waitForTimeout(200);
  }
  if (options.shotPrefix) await shot(`${options.shotPrefix}-dialog`);
  await dialog.getByRole('button', { name: /^Run$|^Save and run$/ }).click();
  await dialog.waitFor({ state: 'detached' });
}

async function finish(): Promise<never> {
  await browser.close();
  if (failures.length) console.error(`\n${failures.length} check(s) failed:\n${failures.join('\n')}`);
  if (errors.length) console.error(`\n${errors.length} console error(s):\n${errors.join('\n')}`);
  process.exit(failures.length || errors.length ? 1 : 0);
}

/** Text of every row of the processes table, for checks and for the record. */
async function rowTexts(): Promise<string[]> {
  return procs()
    .locator('[role=row]')
    .evaluateAll(rows => rows.map(row => (row.textContent ?? '').replace(/\s+/g, ' ').trim()));
}

async function expectRow(pattern: RegExp, what: string): Promise<void> {
  const rows = await rowTexts();
  if (!rows.some(row => pattern.test(row)))
    failures.push(`${what}: no row matches ${pattern} in ${JSON.stringify(rows)}`);
}

/** Runs a chain from its own page: the "Run chain" button of the chain page, then the dialog. */
async function runFromChainPage(
  chain: string,
  options: { until?: string; values?: string; shotPrefix?: string } = {}
): Promise<void> {
  await go(`/chains/${chain}`);
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Run chain' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByText(/^Runs \(\d+\)$/)
    .first()
    .waitFor({ timeout: 30_000 });
  if (options.until) {
    await dialog.getByRole('radio', { name: 'Until a process' }).click();
    await dialog.getByRole('combobox', { name: 'Run until' }).click();
    await page.getByRole('option', { name: options.until, exact: true }).click();
    await dialog
      .getByText(/^Does not run \(\d+\)$/)
      .first()
      .waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
  }
  if (options.values !== undefined) {
    await dialog.getByRole('textbox', { name: 'Custom values' }).click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(options.values);
    await page.waitForTimeout(200);
  }
  if (options.shotPrefix) await shot(`${options.shotPrefix}-dialog`);
  await dialog.getByRole('button', { name: /^Run$|^Save and run$/ }).click();
  await dialog.waitFor({ state: 'detached', timeout: 30_000 });
}

/** The detail page of the latest run of a chain, through the Runs list. */
async function openLatest(chain: string): Promise<void> {
  await go('/runs?session=1');
  await page.locator('table').getByRole('link', { name: chain, exact: true }).first().click();
  await page.waitForTimeout(800);
}

/** On the chain page: the bottom panel should be open on the Run tab once a run starts. */
async function chainPanelShowsEnd(timeout: number): Promise<void> {
  const expand = page.getByRole('button', { name: 'Expand panel' });
  if (await expand.isVisible().catch(() => false)) {
    failures.push('chain page: the bottom panel stayed collapsed after the run started (opened by hand)');
    await expand.click();
  }
  await page
    .getByRole('tabpanel')
    .getByText('Took', { exact: true })
    .first()
    .waitFor({ timeout })
    .catch(() => failures.push('chain page: the Run panel did not show the run as over'));
}

async function waitOver(timeout = 60_000): Promise<void> {
  // The run is over when the header says how long it took.
  try {
    await page.getByText('Took', { exact: true }).first().waitFor({ timeout });
  } catch {
    failures.push(`the run did not end within ${timeout} ms (${page.url()})`);
    await shot(`debug-${Date.now()}`);
  }
}

if (real) {
  await page.goto(`${base}/?token=${token}`);
  await page.waitForTimeout(1500);

  // QUICK: one process that ends between two reads.
  await runFromChainPage('QUICK', { shotPrefix: '50-quick' });
  await chainPanelShowsEnd(60_000);
  await shot('51-quick-chain-page');
  await openLatest('QUICK');
  await waitOver();
  await expectText(page, 'Ended', 'QUICK ended');
  await expectRow(/ECHO\s*Ended/, 'QUICK › ECHO ended');
  await procs().getByText('ECHO', { exact: true }).click();
  await expectText(page, 'hello', 'ECHO output');
  await shot('52-quick-detail');
  console.log('QUICK rows', await rowTexts());

  // ROWS: a for_each of 3 rows whose second fails.
  await runFromChainPage('ROWS');
  await chainPanelShowsEnd(90_000);
  await shot('53-rows-chain-page');
  await openLatest('ROWS');
  await waitOver();
  await procs().getByText('PER_ROW', { exact: true }).click();
  await page.waitForTimeout(300);
  await expectRow(/PER_ROW\s*for_each\s*3 \/ 3 rows\s*1 failed\s*Error/, 'PER_ROW 3/3 rows, 1 failed, error');
  await expectRow(/#1\s*A\s*Ended/, 'row A ended');
  await expectRow(/#2\s*B\s*Error/, 'row B error');
  await expectRow(/#3\s*C\s*Ended/, 'row C ended');
  await procs().getByText('B', { exact: true }).click();
  await page.waitForTimeout(200);
  await expectRow(/STEP\s*Error/, 'row B › STEP error');
  const status = await page
    .locator('main')
    .getByText(/^(Ended|Error|Unknown|Stopped)$/)
    .first()
    .textContent();
  if (status !== 'Error') failures.push(`ROWS chain status: expected Error, saw ${status}`);
  await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 560 }));
  await shot('54-rows-detail');
  console.log('ROWS rows', await rowTexts());

  // SLOW: a long sleep, stopped from the Studio.
  await runFromChainPage('SLOW');
  await openLatest('SLOW');
  await expectRow(/NAP\s*Running/, 'NAP running');
  await shot('55-slow-running');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.getByRole('button', { name: 'Stop run' }).click();
  await waitOver(60_000);
  await expectText(page, 'Stopped', 'SLOW stopped');
  const slowStatus = await page
    .locator('main')
    .getByText(/^(Ended|Error|Unknown|Stopped)$/)
    .first()
    .textContent();
  if (slowStatus !== 'Stopped') failures.push(`SLOW chain status: expected Stopped, saw ${slowStatus}`);
  await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 560 }));
  await shot('56-slow-stopped');
  console.log('SLOW rows', await rowTexts());

  // FEATURES: until FLAKY with custom values.
  await runFromChainPage('FEATURES', {
    until: 'FLAKY',
    values: '{"greeting": "hello from the studio"}',
    shotPrefix: '57-features'
  });
  await openLatest('FEATURES');
  await waitOver(90_000);
  await expectText(page, 'until FLAKY', 'until shown');
  await expectRow(/PRODUCE\s*Ended/, 'PRODUCE ended');
  await expectRow(/NEVER\s*Skipped.*until/, 'NEVER left out by until (FLAKY does not need it)');
  await expectRow(/FLAKY\s*Ended\s*1 \/ 2/, 'FLAKY ended after one retry');
  await expectRow(/LAST\s*Skipped.*until/, 'LAST skipped by until');
  await procs().getByText('PRODUCE', { exact: true }).click();
  await expectText(page, '"hello from the studio"', 'PRODUCE output said');
  await expectText(page, /report\.txt/, 'PRODUCE file');
  await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 560 }));
  await shot('58-features-detail');
  console.log('FEATURES rows', await rowTexts());
  await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 99999 }));
  await shot('59-features-log');

  await go('/runs');
  await shot('60-runs-list');
  await finish();
}

// ── The Runs page, empty ──
await page.goto(`${base}/?token=${token}`);
await page.waitForTimeout(1200);
await go('/runs');
// The history may hold runs of earlier sessions (the mock has five): this session has none yet.
await page.getByRole('radio', { name: 'From this session' }).click();
await expectText(page, 'No run matches these filters', 'no run of this session yet');
await shot('20-runs-empty');
await page.getByRole('radio', { name: 'All sessions' }).click();

// ── Dialog: preview, until, invalid custom values, until refused ──
await page.getByRole('button', { name: 'Run a chain' }).click();
await page.getByRole('menuitem', { name: 'ORDERS_PIPELINE', exact: true }).click();
const dialog = page.getByRole('dialog');
await dialog
  .getByText(/^Runs \(\d+\)$/)
  .first()
  .waitFor();
await expectText(dialog, 'This really runs', 'dialog warning');
await expectText(dialog, 'Values are data: they are not evaluated as expressions', 'custom values note');
await shot('21-dialog');
await dialog.getByRole('radio', { name: 'Until a process' }).click();
await dialog.getByRole('combobox', { name: 'Run until' }).click();
await page.getByRole('option', { name: 'NOTHING_TO_DO', exact: true }).click();
await expectText(dialog, 'Does not run (5)', 'preview with until');
await dialog.getByText('Output of runnerty --preview').click();
await shot('22-dialog-until');
await dialog.getByRole('textbox', { name: 'Custom values' }).click();
await page.keyboard.press('ControlOrMeta+A');
await page.keyboard.type('[1, 2]');
await expectText(dialog, 'Custom values must be a JSON object', 'custom values validation');
await shot('23-dialog-invalid-values');
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' }).catch(() => undefined);
if (await dialog.isVisible()) await page.keyboard.press('Escape');

// ── Runs started from the Runs page ──
await runFromDialog('ORDERS_PIPELINE', { values: '{"shop_max_auto_amount": 500}', shotPrefix: '24' });
await page.waitForTimeout(1600);
await shot('25-runs-list-running');
await runFromDialog('STOCK_ALERTS');
await runFromDialog('RETRIES_AND_TIMEOUTS');
await runFromDialog('WEBHOOK_NEW_ORDER');
await runFromDialog('DEMO_RESET');
await runFromDialog('CUSTOMER_SEGMENTS');
await page.waitForTimeout(5200);
await expectText(page, 'Failed to start', 'failed-to-start in list');
await expectText(page, 'log only', 'logs-only in list');
await shot('26-runs-list');

// ── Detail of the successful run (of this session: the history also lists earlier ones) ──
await go('/runs?session=1');
await page.locator('table').getByRole('link', { name: 'ORDERS_PIPELINE' }).first().click();
await page.waitForTimeout(800);
await expectText(page, 'Ended', 'ORDERS_PIPELINE ended');
await procs().getByText('PER_ORDER', { exact: true }).first().click();
await page.waitForTimeout(300);
await expectText(page, '8 / 8 rows', 'rows done');
await shot('27-detail-end');
await page.screenshot({ path: `${out}/27-detail-end-full.png`, fullPage: false });
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 900 }));
await page.waitForTimeout(300);
await procs().getByText('1002', { exact: true }).first().click();
await page.waitForTimeout(200);
await shot('28-detail-rows');
await procs().getByText('REPORT', { exact: true }).first().click();
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 99999 }));
await shot('29-detail-log');

// ── Detail of the failing for_each ──
await go('/runs?session=1');
await page.locator('table').getByRole('link', { name: 'STOCK_ALERTS' }).first().click();
await page.waitForTimeout(800);
await expectText(page, '1 failed', 'one failed row');
await procs().getByText('SAVE_ALERT', { exact: true }).first().click();
await procs().getByText('SKU-103', { exact: true }).first().click();
await page.waitForTimeout(200);
await page
  .locator('[role=row]')
  .filter({ hasText: 'SKU-103' })
  .locator('xpath=following-sibling::*[1]')
  .first()
  .click()
  .catch(() => undefined);
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 520 }));
await shot('30-detail-row-error');

// ── Unknown midway ──
await go('/runs?session=1');
await page.locator('table').getByRole('link', { name: 'RETRIES_AND_TIMEOUTS' }).first().click();
await page.waitForTimeout(800);
await expectText(page, 'before the Studio read the final state', 'unknown reason');
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 520 }));
await shot('31-detail-unknown');

// ── Failed to start ──
await go('/runs?session=1');
await page.locator('table').getByRole('link', { name: 'WEBHOOK_NEW_ORDER' }).first().click();
await page.waitForTimeout(800);
await expectText(page, 'Failed to start', 'failed to start');
await shot('32-detail-failed-to-start');

// ── Log only ──
await go('/runs?session=1');
await page.locator('table').getByRole('link', { name: 'DEMO_RESET' }).first().click();
await page.waitForTimeout(800);
await expectText(page, 'Only the log is known for this run', 'logs-only banner');
await shot('33-detail-logs-only');

// ── Stop, then force stop ──
await go('/runs?session=1');
await page.locator('table').getByRole('link', { name: 'CUSTOMER_SEGMENTS' }).first().click();
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Stop', exact: true }).click();
await shot('34-stop-confirm');
await page.getByRole('button', { name: 'Stop run' }).click();
await page.waitForTimeout(700);
await expectText(page, 'Force stop', 'force stop offered');
await shot('35-stopping');
await page.getByRole('button', { name: 'Force stop' }).click();
await expectText(page, 'States the engine had not reported yet become unknown', 'force explanation');
await shot('36-force-confirm');
await page.getByRole('dialog').getByRole('button', { name: 'Force stop' }).click();
await page.waitForTimeout(800);
await expectText(page, 'Stopped', 'stopped');
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 520 }));
await shot('37-force-stopped');

// ── Toast when a run ends elsewhere ──
await go('/runs');
await runFromDialog('STOCK_ALERTS');
await go('/config');
await page.waitForTimeout(3600);
await expectText(page, /STOCK_ALERTS: error/, 'end toast');
await shot('38-toast');

// ── Unknown run id ──
await go('/runs/does-not-exist');
await page.waitForTimeout(800);
await expectText(page, 'This run is not in the history', 'unknown run id');
await shot('39-not-in-session');

// ── Harness: the Run panel as the chain page shows it ──
const harness = await context.newPage();
harness.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${harness.url()}: ${msg.text()}`);
});
harness.on('pageerror', err => errors.push(`${harness.url()}: ${err.message}`));
await harness.goto(`${base}/features/run/dev/harness.html?token=dev-token`);
await harness.waitForTimeout(1200);
await expectText(harness, 'Not run in this session', 'panel empty state');
await shot('40-panel-empty', harness);
await harness.getByRole('button', { name: 'Run chain' }).first().click();
await harness
  .getByRole('dialog')
  .getByText(/^Runs \(\d+\)$/)
  .first()
  .waitFor();
await harness.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click();
await harness.waitForTimeout(2600);
await shot('41-panel-running', harness);
await harness.waitForTimeout(3000);
await expectText(harness, 'PER_ORDER/ALERT', 'row process key in the overlay');
await shot('42-panel-end', harness);
await harness.getByRole('tab', { name: /Log/ }).click();
await harness.waitForTimeout(300);
await shot('43-panel-log', harness);
await harness.getByRole('button', { name: 'Hide on graph' }).click();
await expectText(harness, 'No overlay', 'hide on graph');
await shot('44-panel-hidden', harness);

// Single-exec for_each keys and the run selector.
await harness.getByRole('combobox', { name: 'Chain' }).click();
await harness.getByRole('option', { name: 'STOCK_ALERTS', exact: true }).click();
await harness.getByRole('button', { name: 'Run chain' }).first().click();
await harness
  .getByRole('dialog')
  .getByText(/^Runs \(\d+\)$/)
  .first()
  .waitFor();
await harness.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click();
await harness.waitForTimeout(3600);
await harness.getByRole('button', { name: 'Run chain' }).first().click();
await harness
  .getByRole('dialog')
  .getByText(/^Runs \(\d+\)$/)
  .first()
  .waitFor();
await harness.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click();
await harness.waitForTimeout(1000);
await expectText(harness.getByRole('combobox', { name: 'Run to show' }), /· (Running|Starting)/, 'run selector');
await shot('45-panel-single-exec', harness);

// A big log: 5,000 lines stay smooth (windowed).
await harness.evaluate(() => {
  const runStore = (window as unknown as { __runStore: { getState(): any } }).__runStore;
  const store = runStore.getState();
  const run = Object.values(store.runs as Record<string, { chain: string; startedAt: string; id: string }>)
    .filter(r => r.chain === 'STOCK_ALERTS')
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))[0];
  const lines = Array.from({ length: 6000 }, (_, i) => ({
    seq: 100000 + i,
    at: new Date().toISOString(),
    stream: 'stdout' as const,
    level: (i % 50 === 0 ? 'error' : i % 7 === 0 ? 'warn' : 'info') as 'error' | 'warn' | 'info',
    text: `info: line ${i} ${'x'.repeat(i % 120)}`
  }));
  store.appendLog(run.id, lines);
});
await harness.getByRole('tab', { name: /Log/ }).click();
await harness.waitForTimeout(500);
const rendered = await harness.locator('[role=log] .font-mono').count();
console.log(`log: ${rendered} line elements rendered for 5,000 lines`);
await harness.locator('[role=log]').hover();
await harness.mouse.wheel(0, -1500);
await harness.waitForTimeout(300);
await expectText(harness, 'Jump to latest', 'jump to latest pill');
await shot('46-panel-log-5000', harness);

await finish();
