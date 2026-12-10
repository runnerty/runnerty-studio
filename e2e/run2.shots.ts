// Screenshots of phase 3 of the run view: the run dialog's modes, the history of runs and the watch of a running
// instance, with checks of what the screen says.
//   Against the mock API (scripted runs, history and instance):
//     VITE_MOCK=1 node_modules/.bin/vite --port 5232 --strictPort &
//     node e2e/run2.shots.ts [baseUrl] [outDir]
//   Against the real server and engine (a temp copy of test/fixtures/run-project):
//     STUDIO_TOKEN=<token> node dist/cli.js <copy> --port=4532 --no-open --offline &
//     node e2e/run2.shots.ts --real <baseUrl> <token> <outDir> <phase> [engineUrl user password]
//   phases: runs (modes and runs), history (after a restart of the Studio), watch (an instance with general.api).
// Uses the system Chrome (channel 'chrome'); exits 1 when a check fails or the console shows errors.
import { chromium } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const real = process.argv[2] === '--real';
const args = real ? process.argv.slice(3) : process.argv.slice(2);
const base = args[0] ?? (real ? 'http://127.0.0.1:4532' : 'http://127.0.0.1:5232');
const token = real ? args[1] : 'dev-token';
const out = (real ? args[2] : args[1]) ?? (real ? '.tmp/shots-run3/real' : '.tmp/shots-run3');
const phase = real ? (args[3] ?? 'runs') : 'mock';
const engine = { url: args[4] ?? '', user: args[5] ?? '', password: args[6] ?? '' };
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const requests: string[] = [];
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
page.on('request', req => requests.push(req.url()));

const failures: string[] = [];
async function expectText(scope: Page | Locator, text: string | RegExp, what: string, timeout = 8000): Promise<void> {
  try {
    await scope.getByText(text).first().waitFor({ timeout });
  } catch {
    failures.push(`${what}: "${text}" not on screen`);
  }
}
async function expectNoText(scope: Page | Locator, text: string | RegExp, what: string): Promise<void> {
  if (
    await scope
      .getByText(text)
      .first()
      .isVisible()
      .catch(() => false)
  )
    failures.push(`${what}: "${text}" is on screen`);
}

async function shot(name: string): Promise<void> {
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${name}.png`);
}

/** In-app navigation (keeps the mock's state, which lives in the page). */
async function go(path: string): Promise<void> {
  await page.evaluate(href => {
    window.history.pushState(null, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(600);
}

async function finish(): Promise<never> {
  await browser.close();
  if (failures.length) console.error(`\n${failures.length} check(s) failed:\n${failures.join('\n')}`);
  if (errors.length) console.error(`\n${errors.length} console error(s):\n${errors.join('\n')}`);
  process.exit(failures.length || errors.length ? 1 : 0);
}

const dialog = () => page.getByRole('dialog');
const procs = () => page.getByRole('table', { name: 'Processes of the run' });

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

async function openDialog(chain: string): Promise<void> {
  await go(`/chains/${chain}`);
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Run chain' }).first().click();
  await dialog()
    .getByText(/^Runs \(\d+\)$/)
    .first()
    .waitFor({ timeout: 30_000 });
}

async function pick(combobox: string, option: string): Promise<void> {
  await dialog().getByRole('combobox', { name: combobox }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await page.waitForTimeout(900);
}

async function typeIn(editor: string, text: string): Promise<void> {
  await dialog().getByRole('textbox', { name: editor }).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.waitForTimeout(250);
}

async function runIt(): Promise<void> {
  await dialog()
    .getByRole('button', { name: /^Run$|^Save and run$/ })
    .click();
  await dialog().waitFor({ state: 'detached', timeout: 30_000 });
}

async function waitOver(timeout = 90_000): Promise<void> {
  try {
    await page.getByText('Took', { exact: true }).first().waitFor({ timeout });
  } catch {
    failures.push(`the run did not end within ${timeout} ms (${page.url()})`);
  }
}

/** The detail page of the latest run of a chain. */
async function openLatest(chain: string): Promise<void> {
  await go(`/runs?chain=${chain}`);
  await page.getByRole('table', { name: 'Runs' }).getByRole('link', { name: chain, exact: true }).first().click();
  await page.waitForTimeout(800);
}

// ───────────────────────────── Watch ─────────────────────────────

async function connect(url: string, user: string, password: string): Promise<void> {
  await page.getByRole('textbox', { name: 'URL' }).fill(url);
  await page.getByRole('textbox', { name: 'User' }).fill(user);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.waitForTimeout(900);
  const left = await page
    .getByLabel('Password')
    .inputValue()
    .catch(() => '');
  if (left) failures.push('the password field was not emptied after the request');
}

function checkNoSecretInUrls(secret: string): void {
  const leaked = requests.filter(url => url.includes(encodeURIComponent(secret)) || url.includes(secret));
  if (leaked.length) failures.push(`the password appears in a request URL: ${leaked[0]}`);
  if (page.url().includes(secret)) failures.push('the password appears in the page URL');
}

// ───────────────────────────── Real server ─────────────────────────────

if (real) {
  await page.goto(`${base}/?token=${token}`);
  await page.waitForTimeout(1500);

  if (phase === 'runs') {
    // FEATURES: only FLAKY and what depends on it (LAST).
    await openDialog('FEATURES');
    await dialog().getByRole('radio', { name: 'Only one process' }).click();
    await pick('Only this process', 'FLAKY');
    await dialog().getByRole('checkbox', { name: 'And what depends on it' }).click();
    await page.waitForTimeout(1500);
    await expectText(dialog(), 'FLAKY + dependents', 'mode shown in the dialog');
    await shot('r01-dialog-only-flaky');
    console.log(
      'preview of FEATURES only FLAKY + dependents:',
      await dialog()
        .getByRole('region', { name: 'Preview' })
        .innerText()
        .catch(() => '?')
    );
    await runIt();
    await page.waitForTimeout(1000);
    await shot('r02-chain-panel-only');
    await openLatest('FEATURES');
    await waitOver();
    await expectText(page, 'FLAKY + dependents', 'mode in the run header');
    console.log('FEATURES rows', await rowTexts());
    await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 560 }));
    await shot('r03-detail-only');

    // LIST with the chains that depend on it (NEXT, ITER).
    await openDialog('LIST');
    await dialog().getByRole('checkbox', { name: 'Also run the chains that depend on it' }).click();
    await page.waitForTimeout(1200);
    await expectText(dialog(), 'NEXT', 'dependent NEXT listed');
    await expectText(dialog(), 'ITER', 'dependent ITER listed');
    await shot('r04-dialog-dependents');
    await runIt();
    await openLatest('LIST');
    await waitOver();
    await expectText(page, '+ dependent chains', 'dependents mode in header');
    await expectText(page, 'Chains that depend on it', 'dependents list');
    await shot('r05-detail-dependents');

    // ITER with three input values.
    await openDialog('ITER');
    await typeIn('Input values', '[{"code": "A"}, {"code": "B"}, {"code": "C"}]');
    await page.waitForTimeout(1200);
    await expectText(dialog(), 'runs once per element', 'iterable explained');
    await shot('r06-dialog-inputs');
    await runIt();
    await openLatest('ITER');
    await waitOver();
    await expectText(page, '3 inputs', 'inputs mode in header');
    await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 99999 }));
    await shot('r07-detail-inputs-log');
    await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 0 }));

    await go('/runs');
    await shot('r08-runs-list');
    await finish();
  }

  if (phase === 'history') {
    await go('/runs');
    await page.waitForTimeout(1200);
    await expectText(page, 'earlier session', 'runs of the earlier session listed');
    await shot('h01-runs-after-restart');
    await page.getByRole('radio', { name: 'From this session' }).click();
    await page.waitForTimeout(500);
    await expectText(page, 'No run matches these filters', 'nothing of this session yet');
    await shot('h02-this-session-filter');
    await page.getByRole('radio', { name: 'All sessions' }).click();
    await page.waitForTimeout(500);
    await openLatest('FEATURES');
    await expectText(page, 'From an earlier session.', 'earlier session note');
    await expectText(page, 'FLAKY + dependents', 'mode of an earlier run');
    await shot('h03-earlier-detail');
    await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 99999 }));
    await shot('h04-earlier-detail-log');
    await go('/chains/FEATURES');
    await page.waitForTimeout(1200);
    await page.getByRole('tab', { name: 'Run', exact: true }).click();
    await page.waitForTimeout(800);
    await expectText(page, 'Latest runs', 'history list in the Run panel');
    await shot('h05-chain-panel-history');
    await finish();
  }

  if (phase === 'watch') {
    await go('/watch');
    await shot('w01-watch-form');
    await connect(engine.url, engine.user, 'not-the-password');
    await expectText(page, /refused the login/, 'wrong password refused');
    await shot('w02-watch-refused');
    await connect(engine.url, engine.user, engine.password);
    await expectText(page, 'Connected to', 'connected', 15_000);
    checkNoSecretInUrls(engine.password);
    await page.waitForTimeout(2500);
    await shot('w03-watch-connected');
    // The caller forces a chain through the engine's API meanwhile; this waits for it to show up as running/ended.
    await page
      .getByRole('list', { name: 'Chains of the instance' })
      .getByRole('link', { name: /^SLOW/ })
      .first()
      .click()
      .catch(() => failures.push('SLOW not listed'));
    await page.waitForTimeout(2500);
    await shot('w04-watch-slow');
    await page.waitForTimeout(8000);
    await shot('w05-watch-slow-later');
    // The caller stops the engine: the page should say the connection is lost.
    console.log('READY-FOR-STOP');
    await expectText(page, /Not connected to/, 'connection lost', 60_000);
    await shot('w06-watch-lost');
    await finish();
  }
  await finish();
}

// ───────────────────────────── Mock ─────────────────────────────

await page.goto(`${base}/?token=${token}`);
await page.waitForTimeout(1200);

// ── History: this session is empty, earlier sessions have five runs ──
await go('/runs');
await expectText(page, 'Yesterday', 'grouped by day');
await expectText(page, 'earlier session', 'earlier runs marked');
await expectText(page, 'only REPORT', 'mode of an earlier run');
await expectText(page, '3 inputs', 'inputs mode of an earlier run');
await shot('01-history');
await page.getByRole('combobox', { name: 'Chain' }).click();
await page.getByRole('option', { name: 'ORDERS_PIPELINE', exact: true }).click();
await page.waitForTimeout(400);
if (!page.url().includes('chain=ORDERS_PIPELINE')) failures.push('chain filter not in the URL');
await shot('02-history-filter-chain');
await page.getByRole('radio', { name: 'From this session' }).click();
await expectText(page, 'No run matches these filters', 'session filter empty');
await shot('03-history-filter-session');
await page.getByRole('button', { name: 'Clear filters' }).first().click();
await page.waitForTimeout(300);

// ── An earlier run whose chain has changed since ──
await page
  .getByRole('row', { name: /ORDERS_PIPELINE.*Ended.*5\.2 s/ })
  .first()
  .click();
await page.waitForTimeout(900);
await expectText(page, 'From an earlier session.', 'earlier session note');
await expectText(page, 'The chain has changed since', 'changed chain note');
await shot('04-earlier-changed');
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 420 }));
await expectText(page, 'EXPORT_LEGACY', 'missing process listed');
await shot('05-earlier-changed-list');

// ── The dialog: only one process, until, input values ──
await openDialog('ORDERS_PIPELINE');
await shot('06-dialog-whole');
await dialog().getByRole('radio', { name: 'Only one process' }).click();
await pick('Only this process', 'REPORT');
await expectText(dialog(), 'only REPORT', 'mode badge');
await expectText(dialog(), 'Does not run (6)', 'preview of only REPORT');
await expectText(dialog(), '--force_process REPORT', 'command line');
await shot('07-dialog-only');
await dialog().getByRole('checkbox', { name: 'And what depends on it' }).click();
await page.waitForTimeout(900);
await expectText(dialog(), 'REPORT + dependents', 'dependents badge');
await shot('08-dialog-only-dependents');
await dialog().getByRole('radio', { name: 'Until a process' }).click();
await pick('Run until', 'NOTHING_TO_DO');
await expectText(dialog(), 'until NOTHING_TO_DO', 'until badge');
await page.getByText('Advanced: input values').click();
await typeIn('Input values', '{"a": 1}');
await expectText(dialog(), 'Input values must be a JSON list of objects', 'input values validation');
await shot('09-dialog-until-invalid-inputs');
await typeIn('Input values', '[{"a": 1}, 2]');
await expectText(dialog(), 'Element 2 is not an object', 'element validation');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
if (await dialog().isVisible()) await page.keyboard.press('Escape');

// ── Run with only one process: the panel header says it ──
await openDialog('ORDERS_PIPELINE');
await dialog().getByRole('radio', { name: 'Only one process' }).click();
await pick('Only this process', 'REPORT');
await runIt();
await page.waitForTimeout(5500);
await expectText(page, 'only REPORT', 'mode in the panel header');
await shot('10-chain-panel-only');
await page.getByRole('button', { name: /^History/ }).click();
await page.waitForTimeout(300);
await expectText(page, 'See all runs of ORDERS_PIPELINE', 'history menu');
await shot('11-chain-panel-history-menu');
await page.keyboard.press('Escape');
await openLatest('ORDERS_PIPELINE');
await expectRow(/GET_PENDING\s*Skipped.*only the chosen process/, 'GET_PENDING left out by force_process');
await page.evaluate(() => document.getElementById('main')?.scrollTo({ top: 520 }));
await shot('12-detail-only');

// ── Dependent chains: a chain made to depend on STOCK_ALERTS (in the mock's memory) ──
await page.evaluate(async () => {
  const mock = (
    window as unknown as {
      __studioMock: {
        touch(id: string, text?: string): Promise<string>;
        create(id: string, text?: string): Promise<string>;
      };
    }
  ).__studioMock;
  await mock.create(
    'chains/after-stock.json',
    JSON.stringify(
      {
        id: 'AFTER_STOCK',
        name: 'Runs after the stock alerts',
        depends_chains: ['STOCK_ALERTS'],
        processes: [{ id: 'NOTE', exec: { id: 'shell_default', command: 'echo after' } }]
      },
      null,
      2
    ) + '\n'
  );
});
const planText = await page.evaluate(async () => {
  const response = await fetch('/api/documents');
  const set = (await response.json()) as { files: { id: string; text: string }[] };
  return set.files.find(file => file.id === 'plan.json')?.text ?? '';
});
if (planText) {
  const plan = JSON.parse(planText) as { chains: unknown[] };
  plan.chains.push({ chain_path: 'chains/after-stock.json' });
  await page.evaluate(
    async text =>
      (window as unknown as { __studioMock: { touch(id: string, text?: string): Promise<string> } }).__studioMock.touch(
        'plan.json',
        text
      ),
    JSON.stringify(plan, null, 2) + '\n'
  );
  await page.waitForTimeout(800);
}
await openDialog('STOCK_ALERTS');
await dialog().getByRole('checkbox', { name: 'Also run the chains that depend on it' }).click();
await page.waitForTimeout(900);
await expectText(dialog(), 'AFTER_STOCK', 'dependent chain listed');
await expectText(
  dialog(),
  'The preview does not take the chains that depend on STOCK_ALERTS',
  'preview note for dependents'
);
await shot('13-dialog-dependents');
await runIt();
await page.waitForTimeout(3800);
await openLatest('STOCK_ALERTS');
await expectText(page, 'Chains that depend on it', 'dependents list');
await expectText(page, 'It did not start: STOCK_ALERTS ended with an error.', 'dependent reason');
await shot('13b-detail-dependents');

// ── Input values on a run ──
await openDialog('CUSTOMER_SEGMENTS');
await page.getByText('Advanced: input values').click();
await typeIn('Input values', '[{"segment": "gold"}, {"segment": "silver"}]');
await expectText(dialog(), 'takes only the first element', 'non-iterable explained');
await shot('14-dialog-inputs');
await runIt();
await page.waitForTimeout(1500);
await go('/runs');
await expectText(page, '2 inputs', 'inputs mode in the list');
await expectText(page, '+ dependent chains', 'dependents mode in the list');
await shot('15-history-with-session');

// ── Watch ──
await go('/watch');
await expectText(page, 'Read only.', 'what it is not');
await shot('20-watch-form');
await page.getByRole('textbox', { name: 'URL' }).fill('http://192.168.1.20:3456');
await page.getByRole('button', { name: 'Connect' }).click();
await expectText(page, 'Only an address of this machine', 'remote address refused');
await shot('21-watch-remote-refused');
await connect('http://127.0.0.1:3456', 'admin', 'wrong');
await expectText(page, /refused the login/, 'wrong password');
await shot('22-watch-refused');
await connect('http://127.0.0.1:3456', 'admin', 'mock-password-1');
await expectText(page, 'Connected to', 'connected');
checkNoSecretInUrls('mock-password-1');
await page.waitForTimeout(3500);
await expectText(page, /read \d+ s ago/, 'read time');
await shot('23-watch-orders');
await page.waitForTimeout(7000);
await shot('24-watch-orders-later');
await page
  .getByRole('list', { name: 'Chains of the instance' })
  .getByRole('link', { name: /^RETRIES_AND_TIMEOUTS/ })
  .click();
await page.waitForTimeout(700);
await expectText(page, 'The engine reported the status "paused".', 'unknown status explained');
await expectText(page, 'Its API did not list this process.', 'unlisted process');
await shot('25-watch-unknown');
await page
  .getByRole('list', { name: 'Chains of the instance' })
  .getByRole('link', { name: /^NIGHTLY_BACKUP/ })
  .click();
await page.waitForTimeout(700);
await expectText(page, 'Not in this project', 'chain of another plan');
await shot('26-watch-other-plan');
await page
  .getByRole('list', { name: 'Chains of the instance' })
  .getByRole('link', { name: /^DEMO_RESET/ })
  .click();
await page.waitForTimeout(700);
await shot('27-watch-not-running');
await page.evaluate(() => (window as unknown as { __studioMockWatch: { lose(): void } }).__studioMockWatch.lose());
await page.waitForTimeout(600);
await expectText(page, /Not connected to http:\/\/127\.0\.0\.1:3456/, 'connection lost');
await expectNoText(page, /^Connected to$/, 'no stale connected view');
await shot('28-watch-lost');
await connect('http://127.0.0.1:3456', 'admin', 'mock-password-1');
await expectText(page, 'Connected to', 'connected again');
await page.evaluate(() => (window as unknown as { __studioMockWatch: { expire(): void } }).__studioMockWatch.expire());
await page.waitForTimeout(600);
await expectText(page, /no longer accepts the session/, 'token expired');
await shot('29-watch-expired');
await finish();
