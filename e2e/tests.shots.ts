// Screenshots and checks of the Tests screens (phase 4): the list, Run all, a case on its graph, the case editor,
// "Record from the last run", a new test, coverage, the chain page's Tests tab and the Overview card.
//   Against the mock API (results from a real run of test/fixtures/demo, see src/web/dev/mock-tests.ts):
//     VITE_MOCK=1 node_modules/.bin/vite --port 5241 --strictPort &
//     node e2e/tests.shots.ts [baseUrl] [outDir]
//   Against the real server (a temp copy of test/fixtures/demo; only `runnerty test` runs, simulated):
//     STUDIO_TOKEN=<token> STUDIO_DEV_ORIGIN=<vite origin> node src/cli.ts <copy> --port=4541 --no-open --offline &
//     STUDIO_API=http://127.0.0.1:4541 STUDIO_WEB_PORT=<port> node_modules/.bin/vite &
//     node e2e/tests.shots.ts --real <baseUrl> <token> <copy> [outDir]
//   The real run edits the copy through the Studio (save) and checks the files on disk after each save.
// Uses the system Chrome (channel 'chrome'); exits 1 when a check fails or the console shows errors.
import { chromium } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const real = process.argv[2] === '--real';
const args = real ? process.argv.slice(3) : process.argv.slice(2);
const base = args[0] ?? (real ? 'http://127.0.0.1:5242' : 'http://127.0.0.1:5241');
const token = real ? args[1] : 'dev-token';
const copy = real ? args[2] : '';
const out = (real ? args[3] : args[1]) ?? (real ? '.tmp/shots-tests/real' : '.tmp/shots-tests');
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark'
});
const page = await context.newPage();
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));

const failures: string[] = [];
function check(ok: boolean, what: string): void {
  if (!ok) failures.push(what);
}
async function expectText(scope: Page | Locator, text: string | RegExp, what: string, timeout = 10_000): Promise<void> {
  try {
    await scope.getByText(text).first().waitFor({ timeout });
  } catch {
    failures.push(`${what}: "${text}" not on screen`);
  }
}

/** The case as it is now passed: no "changed since this run" notice, and the Passed title of its result. */
async function expectPassed(what: string): Promise<void> {
  try {
    await page.getByText('Changed since this run: run it again').waitFor({ state: 'detached', timeout: 20_000 });
    await page.getByText('Passed', { exact: true }).first().waitFor({ timeout: 20_000 });
  } catch {
    failures.push(`${what}: the case does not show as passed`);
  }
}

async function shot(name: string): Promise<void> {
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${name}.png`);
}

/** In-app navigation (keeps the state of the session and of the mock, which live in the page). */
async function go(href: string): Promise<void> {
  await page.evaluate(to => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, href);
  await page.waitForTimeout(700);
}

async function finish(): Promise<never> {
  await browser.close();
  if (failures.length) console.error(`\n${failures.length} check(s) failed:\n${failures.join('\n')}`);
  if (errors.length) console.error(`\n${errors.length} console error(s):\n${errors.join('\n')}`);
  process.exit(failures.length || errors.length ? 1 : 0);
}

const dialog = () => page.getByRole('dialog');

/** Waits until no run is going (the primary Run button is enabled again). */
async function waitRun(timeout = 120_000): Promise<void> {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[aria-busy="true"]'), null, { timeout });
  await page.waitForTimeout(500);
}

async function save(): Promise<void> {
  await page.keyboard.press('ControlOrMeta+s');
  await page.getByText('All saved').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
}

async function openCase(file: string, index: number): Promise<void> {
  await go(`/tests?file=${encodeURIComponent(file)}&case=${index}`);
  await page.waitForTimeout(900);
}

const fileOf = (id: string) => path.join(copy, id);
const readJson = (id: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileOf(id), 'utf8')) as Record<string, unknown>;

await page.goto(`${base}/?token=${token}`);
await page.getByText('All saved').first().waitFor({ timeout: 30_000 });

// ───────────────────────────── The list, Run all ─────────────────────────────

await go('/tests');
await expectText(page, 'tests/orders-pipeline.test.json', 'files listed');
await shot('01-tests-not-run');
await page.getByRole('button', { name: 'Run all' }).click();
await waitRun();
// (the Passed figure of the summary: 9 of 9)
try {
  await page
    .locator('dt', { hasText: /^Passed$/ })
    .locator('xpath=following-sibling::dd[1]')
    .filter({ hasText: /^9\s*of 9$/ })
    .waitFor({ timeout: 10_000 });
} catch {
  failures.push('nine cases passed: the Passed figure is not "9 of 9"');
}
const passedBadges = await page.getByText('passed', { exact: true }).count();
check(passedBadges >= 9, `9 cases passed: ${passedBadges} "passed" badges`);
await shot('02-tests-run-all');

// ───────────────────────────── A case on its graph ─────────────────────────────

await openCase('tests/orders-pipeline.test.json', 2);
await expectText(page, 'the score of one order fails', 'case view title');
await shot('03-case-orders-row-fails');
await page.getByRole('tab', { name: /Processes|SCORE/ }).click();
await page.getByRole('table', { name: 'What each process did' }).getByRole('button', { name: 'PER_ORDER' }).click();
await page.waitForTimeout(600);
await shot('04-case-rows-detail');

// The expect editor of a case with rows and notifications.
await openCase('tests/orders-pipeline.test.json', 0);
await page.getByRole('tab', { name: /^Expect/ }).click();
await page.waitForTimeout(300);
await page.getByText('Rows of each for_each').first().scrollIntoViewIfNeeded();
await shot('04b-case-expect-rows');
await page.getByText('Notification 1', { exact: true }).first().scrollIntoViewIfNeeded();
await shot('04c-case-expect-notifications');

// Break a case: change an expected value in the editor, run, read the CLI's failure, restore.
await openCase('tests/retries-and-timeouts.test.json', 0);
await page.getByRole('tab', { name: /^Expect/ }).click();
await page.waitForTimeout(300);
const attempts = page.getByRole('textbox', { name: 'attempts of FLAKY' });
await attempts.fill('3');
await attempts.press('Enter');
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Run case' }).click();
await waitRun();
await expectText(page, 'processes.FLAKY.attempts: expected 3, but it is 2', 'the failure as the CLI words it');
await shot('05-case-broken');
await page.getByText('processes.FLAKY.attempts: expected 3, but it is 2').first().click();
await page.waitForTimeout(700);
await shot('06-case-failure-selects-process');
await attempts.fill('2');
await attempts.press('Enter');
await page.waitForTimeout(400);
await expectText(page, /^stale/, 'an edited case is stale');
await shot('05b-case-stale');
await page.getByRole('button', { name: 'Run case' }).click();
await waitRun();
await expectPassed('passes again');

// The simulate editor.
await page.getByRole('tab', { name: /^Simulate/ }).click();
await page.waitForTimeout(400);
await shot('07-case-simulate');

// A process left without a simulation: the CLI's failure, then the one-click fix in Problems.
await openCase('tests/retries-and-timeouts.test.json', 1);
await page.getByRole('tab', { name: /^Simulate/ }).click();
await page.getByRole('combobox', { name: 'Answer of CLOSE' }).click();
await page.getByRole('option', { name: 'No simulation', exact: true }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Run case' }).click();
await waitRun();
await expectText(
  page,
  'The process CLOSE started, and the test has no simulation for it ("simulate").',
  'a process without simulation fails the case'
);
await page.getByRole('tab', { name: /^Problems/ }).click();
await page.waitForTimeout(300);
await shot('07b-case-problem-fix');
await page.getByRole('button', { name: 'Simulate: ends well' }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Run case' }).click();
await waitRun();
await expectPassed('the fix makes it pass');
await page.getByRole('tab', { name: /^Case/ }).click();
await page.waitForTimeout(300);
await shot('07c-case-fields');

// Add a case (scaffolded), see it, take it back with undo.
await page.getByRole('button', { name: 'Case actions' }).click();
await page.getByRole('menuitem', { name: 'Add a case…' }).click();
await dialog().getByRole('textbox', { name: 'Name' }).fill('a new scaffolded case');
await dialog().getByRole('button', { name: 'Add case' }).click();
await page.waitForTimeout(800);
await expectText(page, 'a new scaffolded case', 'the new case is open');
await page.getByRole('tab', { name: /^Expect/ }).click();
await page.waitForTimeout(300);
await shot('07d-case-added');
// (once the new case is undone its URL names no case: the page says so; ⌘Z works anywhere)
await page.locator('h1').first().click();
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(300);
}
await page.getByText('All saved').first().waitFor({ timeout: 10_000 });

if (!real) {
  // ───────────────────────────── Mock only: a simulation for no process, renamed in one click ─────────────────
  await openCase('tests/retries-and-timeouts.test.json', 2);
  await page.evaluate(() => {
    const store = (window as unknown as { __studio: { getState(): Record<string, unknown> } }).__studio.getState() as {
      drafts: Record<string, string>;
      docs: Record<string, { text: string }>;
      applyChange(id: string, text: string, options: { label: string }): boolean;
    };
    const id = 'tests/retries-and-timeouts.test.json';
    const text = store.drafts[id] ?? store.docs[id].text;
    const at = text.lastIndexOf('"CLOSE": {}');
    store.applyChange(id, `${text.slice(0, at)}"CLOSSE": {}${text.slice(at + '"CLOSE": {}'.length)}`, {
      label: 'typo'
    });
  });
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Run case' }).click();
  await waitRun();
  await expectText(
    page,
    /simulate\.CLOSSE: the chain RETRIES_AND_TIMEOUTS has no process with that id/,
    'unknown simulation'
  );
  await page.getByRole('tab', { name: /^Problems/ }).click();
  await page.waitForTimeout(300);
  await shot('07e-unknown-simulation');
  await page.getByRole('button', { name: 'Rename to CLOSE' }).first().click();
  await page.waitForTimeout(400);
  const fixed = await page.evaluate(() => {
    const state = (
      window as unknown as { __studio: { getState(): { drafts: Record<string, string> } } }
    ).__studio.getState();
    return state.drafts['tests/retries-and-timeouts.test.json'] ?? '';
  });
  check(!fixed.includes('CLOSSE'), 'the simulation was renamed to CLOSE');
  await page.locator('h1').first().click();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(300);
  }
  await page.getByText('All saved').first().waitFor({ timeout: 10_000 });

  // ───────────────────────────── Mock only: a new test, record, delete ─────────────────────────────
  await go('/tests');
  await page.getByRole('button', { name: 'New test' }).first().click();
  await dialog().getByRole('combobox', { name: 'Chain' }).click();
  await page.getByRole('option', { name: 'RETRIES_AND_TIMEOUTS', exact: true }).click();
  await page.waitForTimeout(300);
  await shot('08-new-test-dialog');
}

if (real) {
  await page.waitForTimeout(100);
}

// ───────────────────────────── New test from the scaffold (both) ─────────────────────────────

await go('/tests');
if (real) {
  await page.getByRole('button', { name: 'New test' }).first().click();
  await dialog().getByRole('combobox', { name: 'Chain' }).click();
  await page.getByRole('option', { name: 'RETRIES_AND_TIMEOUTS', exact: true }).click();
  await page.waitForTimeout(300);
}
const pathInput = dialog().getByRole('textbox', { name: 'File' });
const newFile = await pathInput.inputValue();
check(newFile.endsWith('.test.json') && newFile.startsWith('tests/'), `proposed path: ${newFile}`);
await dialog().getByRole('button', { name: 'Preview…' }).click();
await page.waitForTimeout(400);
await shot('09-new-test-preview');
await dialog().getByRole('button', { name: 'Create' }).click();
await page.waitForTimeout(800);
await waitRun();
await expectPassed('the scaffolded case passes');
await shot('10-new-test-ran');
await save();
if (real) {
  check(existsSync(fileOf(newFile)), `${newFile} written on disk`);
  const written = readJson(newFile);
  check(written.chain === 'RETRIES_AND_TIMEOUTS', 'the new file tests RETRIES_AND_TIMEOUTS');
}

// Record from the last run, with received.
await page.getByRole('button', { name: 'Record from the last run…' }).click();
await dialog().getByRole('radio', { name: '+ received' }).click();
await page.waitForTimeout(300);
await shot('11-record-dialog');
await dialog().getByRole('button', { name: 'Write expect and run' }).click();
await page.waitForTimeout(600);
await waitRun();
await expectPassed('the recorded expect passes');
await page.getByRole('tab', { name: /^Expect/ }).click();
await page.waitForTimeout(400);
await shot('12-recorded-expect');
await save();
if (real) {
  const written = readJson(newFile) as {
    tests?: { expect?: { processes?: Record<string, { received?: unknown }> } }[];
  };
  const processes = written.tests?.[0]?.expect?.processes ?? {};
  check(Boolean(processes.FLAKY?.received), `received of FLAKY recorded on disk: ${JSON.stringify(processes.FLAKY)}`);
}

// ───────────────────────────── Coverage ─────────────────────────────

await go('/tests?tab=coverage');
await expectText(page, 'Chains without tests', 'untested chains');
for (const id of ['STOCK_ALERTS', 'WEBHOOK_NEW_ORDER', 'DEMO_RESET']) await expectText(page, id, `${id} without tests`);
await shot('13-coverage');
const retriesCard = page.locator('section', { has: page.getByRole('heading', { name: 'RETRIES_AND_TIMEOUTS' }) });
const neverSimulated = await retriesCard.getByText('never simulated').count();
check(neverSimulated === 0, 'every process of RETRIES_AND_TIMEOUTS simulated');

// ───────────────────────────── The rows of a for_each alone (CHAIN/PROCESS) ─────────────────────────────

await go('/tests');
await page.getByRole('button', { name: 'New test' }).first().click();
await dialog().getByRole('combobox', { name: 'Chain' }).click();
await page.getByRole('option', { name: /^ORDERS_PIPELINE\/PER_ORDER/ }).click();
await dialog().getByRole('textbox', { name: 'Name of the first case' }).fill('one order alone');
await dialog().getByRole('button', { name: 'Preview…' }).click();
await page.waitForTimeout(300);
await dialog().getByRole('button', { name: 'Create' }).click();
await page.waitForTimeout(800);
await waitRun();
await expectText(page, 'one order alone', 'the CHAIN/PROCESS case is open');
await page.getByRole('tab', { name: /^Case/ }).click();
await page.waitForTimeout(300);
await shot('13b-rows-case');
await page.getByRole('tab', { name: /^Expect/ }).click();
await page.waitForTimeout(300);
await shot('13c-rows-case-expect');
await page.locator('h1').first().click();
await page.keyboard.press('ControlOrMeta+z');
await page.waitForTimeout(400);
await page.getByText('All saved').first().waitFor({ timeout: 10_000 });

// ───────────────────────────── Chain page, Overview ─────────────────────────────

await go('/chains/ORDERS_PIPELINE');
await page.getByRole('tab', { name: /^Tests/ }).click();
await page.waitForTimeout(600);
await shot('14-chain-tests-tab');
// The Overview names the tests only when a case failed or went stale: after a clean run, it does not.
await go('/');
check(
  (await page.getByRole('main').getByRole('heading', { name: 'Tests', exact: true }).count()) === 0,
  'overview: no tests strip'
);
await shot('15-overview-card');

// ───────────────────────────── Delete the new file ─────────────────────────────

await go('/tests');
await page.getByRole('button', { name: `Actions of ${newFile}` }).click();
await page.getByRole('menuitem', { name: 'Delete file…' }).click();
await page.waitForTimeout(300);
await shot('16-delete-file');
await dialog().getByRole('button', { name: 'Delete' }).click();
await page.waitForTimeout(500);
await save();
if (real) check(!existsSync(fileOf(newFile)), `${newFile} removed from disk`);
await page.getByRole('button', { name: 'Run all' }).click();
await waitRun();
await shot('17-tests-final');

await finish();
