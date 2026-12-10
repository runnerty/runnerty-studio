// Screenshots of the Config, Modules and Environment screens, and scripted edits.
//   Mock:  VITE_MOCK=1 node_modules/.bin/vite --port 5221 --strictPort &
//          node e2e/config.shots.ts http://127.0.0.1:5221 .tmp/shots-config [--only=shots|add]
//   Real:  node e2e/config.shots.ts http://127.0.0.1:4521 .tmp/shots-config --token=<STUDIO_TOKEN> --only=edits
//          (a temp copy of test/fixtures/demo served by dist/cli.js; the edits are saved to its files)
// Uses the system Chrome (channel 'chrome'); prints console errors and failed checks, exits 1 when there are any.
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const flag = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = flag('only');
const token = flag('token');
const base = args[0] ?? 'http://127.0.0.1:5221';
const out = args[1] ?? '.tmp/shots-config';
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const failures: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark'
});
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
/** While the refusals of the server are checked, the browser logs those answers as failed resources. */
let expectRefusals = false;
page.on('console', msg => {
  if (msg.type() !== 'error') return;
  if (expectRefusals && /Failed to load resource: .* (400|403|409)/.test(msg.text())) return;
  errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  ok  ${name}`);
  else {
    failures.push(`${name} ${detail}`);
    console.log(`  FAIL ${name} ${detail}`);
  }
}

async function open(path: string): Promise<void> {
  await page.goto(`${base}/${token ? `?token=${token}` : ''}`);
  await page
    .getByRole('status')
    .filter({ hasText: /^(All saved|\d+ unsaved files?)$/ })
    .waitFor({ timeout: 30_000 });
  // In-app navigation keeps the drafts (a reload would drop them).
  await page.evaluate(href => {
    window.history.pushState(null, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(700);
}

/** In-app navigation (through another page, so a page of the same route mounts again and reads its hash). */
async function go(path: string): Promise<void> {
  await page.evaluate(href => {
    window.history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.pushState(null, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(600);
}

async function section(label: string): Promise<void> {
  const name = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`);
  await page.getByRole('navigation', { name: 'Sections of the config' }).getByRole('link', { name }).click();
  await page.waitForTimeout(500);
}

/** The whole page (the main scroll area grown to show everything). */
async function shot(name: string, target: Page = page): Promise<void> {
  const extra = await target.evaluate(() => {
    const main = document.getElementById('main');
    return main ? main.scrollHeight - main.clientHeight : 0;
  });
  if (extra > 0) await target.setViewportSize({ width: 1440, height: Math.min(900 + extra, 5000) });
  await target.waitForTimeout(250);
  await target.screenshot({ path: `${out}/${name}.png` });
  if (extra > 0) await target.setViewportSize({ width: 1440, height: 900 });
  console.log(`${name}.png`);
}

async function shotDialog(name: string): Promise<void> {
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${name}.png`);
}

/** The draft text of a file (the store, through the app's module graph in dev; the saved file otherwise). */
async function text(fileId: string): Promise<string> {
  return page.evaluate(async id => {
    const response = await fetch('/api/documents', { credentials: 'same-origin' });
    const set = (await response.json()) as { files: { id: string; text: string }[] };
    return set.files.find(file => file.id === id)?.text ?? '';
  }, fileId);
}

// ───────────────────────────── Screenshots ─────────────────────────────

async function shots(): Promise<void> {
  console.log('shots');
  await open('/config#executors');
  await shot('config-executors');
  await page.getByRole('button', { name: /mysql_shop/ }).click();
  await page.waitForTimeout(400);
  await shot('config-executor-mysql');
  await page.getByRole('button', { name: /Used by/ }).click();
  await page.waitForTimeout(300);
  await shot('config-executor-mysql-uses');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await shotDialog('config-remove-refused');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox').last().fill('mysql_main');
  await shotDialog('config-rename');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(400);
  await shotDialog('config-rename-preview');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Add executor' }).first().click();
  await shotDialog('config-add-executor');
  await page.keyboard.press('Escape');
  for (const [label, name] of [
    ['Notifiers', 'config-notifiers'],
    ['Triggers', 'config-triggers'],
    ['Global values', 'config-global-values'],
    ['Defaults', 'config-defaults'],
    ['Queues', 'config-queues'],
    ['Scheduler', 'config-scheduler'],
    ['Calendars', 'config-calendars'],
    ['Files & isolation', 'config-files'],
    ['Servers', 'config-servers'],
    ['API', 'config-api'],
    ['Other (JSON)', 'config-other'],
    ['JSON', 'config-json']
  ]) {
    await section(label);
    await shot(name);
  }
  await open('/modules');
  await page.waitForTimeout(500);
  await shot('modules');
  await open('/environment');
  await shot('environment');
}

// ───────────────────────────── Add a module (mock: scripted job) ─────────────────────────────

async function addFlow(): Promise<void> {
  console.log('add a module (mock)');
  await open('/modules');
  await page.getByRole('textbox', { name: 'Search modules' }).fill('http');
  await page.waitForTimeout(300);
  await page
    .getByRole('listitem')
    .filter({ hasText: '@runnerty/executor-http' })
    .getByRole('button', { name: 'Add' })
    .click();
  await shotDialog('modules-add-dialog');
  const command = await page.getByRole('dialog').locator('code', { hasText: 'runnerty add' }).textContent();
  check(
    'the command is shown',
    command?.includes('runnerty add @runnerty/executor-http --without_scaffold') ?? false,
    command ?? ''
  );
  await page.getByRole('checkbox').click();
  const withSample = await page.getByRole('dialog').locator('code', { hasText: 'runnerty add' }).textContent();
  check('the sample option changes the command', !withSample?.includes('--without_scaffold'), withSample ?? '');
  await page.getByRole('checkbox').click();
  await page.getByRole('button', { name: 'Install and declare' }).click();
  await page.waitForTimeout(900);
  await shotDialog('modules-add-running');
  await page.getByRole('button', { name: 'Declare it' }).waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Declare it', disabled: false }).waitFor({ timeout: 10_000 });
  await shotDialog('modules-add-done');
  await page.getByRole('button', { name: 'Declare it' }).click();
  await page.waitForTimeout(500);
  await shotDialog('modules-declare');
  await page.getByRole('button', { name: 'Declare', exact: true }).click();
  await page.waitForTimeout(500);
  await shot('modules-after-declare');
  // A failing job (the mock fails any name with "fail"): not in the list, so only through the dialog's path
  // when the list has one; skipped otherwise.
}

// ───────────────────────────── Edits against the real server ─────────────────────────────

interface Config {
  general: { queues: { concurrency: Record<string, unknown> }; scheduler: Record<string, unknown> };
  executors: { id: string; type: string }[];
  notifiers: { id: string; type: string }[];
  global_values: Record<string, Record<string, unknown>>[];
}

async function save(): Promise<void> {
  await page.keyboard.press('Meta+s');
  await page.getByRole('status').filter({ hasText: 'All saved' }).waitFor({ timeout: 30_000 });
}

async function edits(): Promise<void> {
  console.log('edits (saved to disk)');
  // 1. A notifier declared from a module's sample.
  await open('/config#notifiers');
  await page.getByRole('button', { name: 'Add notifier' }).first().click();
  await page.waitForTimeout(400);
  const idBox = page.getByRole('dialog').getByRole('textbox').first();
  await idBox.fill('console_alerts');
  await shotDialog('edit-declare-notifier');
  await page.getByRole('button', { name: 'Declare', exact: true }).click();
  await page.waitForTimeout(500);
  await save();
  let config = JSON.parse(await text('config.json')) as Config;
  check(
    'notifier declared on disk',
    config.notifiers.some(item => item.id === 'console_alerts' && item.type === '@runnerty-notifier-console')
  );

  // 2. Rename mysql_shop → mysql_main through the preview.
  await go('/config#executors/mysql_shop');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('mysql_main');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(500);
  await shotDialog('edit-rename-preview');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  await page.waitForTimeout(500);
  await save();
  const raw = await text('config.json');
  config = JSON.parse(raw) as Config;
  check(
    'rename on disk (config)',
    config.executors.some(item => item.id === 'mysql_main') && !raw.includes('mysql_shop')
  );
  for (const file of [
    'chains/orders-pipeline.json',
    'chains/customer-segments.json',
    'chains/stock-alerts.json',
    'chains/webhook-new-order.json',
    'chains/demo-reset.json'
  ]) {
    const chain = await text(file);
    check(`rename on disk (${file})`, chain.includes('"mysql_main"') && !chain.includes('mysql_shop'));
  }

  // 3. Remove a used executor: refused with the list.
  await go('/config#executors/mysql_main');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.waitForTimeout(300);
  const refused = await page.getByRole('dialog').filter({ hasText: 'is in use' }).count();
  check('removing a used executor is refused with the list', refused === 1);
  await shotDialog('edit-remove-refused');
  await page.keyboard.press('Escape');

  // 4. A global value.
  await go('/config#global-values');
  await page.getByRole('button', { name: 'Value', exact: true }).first().click();
  await page.waitForTimeout(300);
  await save();
  config = JSON.parse(await text('config.json')) as Config;
  check('global value added on disk', config.global_values[0].shop.value === '');

  // 5. Queue shop_db → 2.
  await go('/config#queues');
  const slots = page.getByRole('textbox', { name: 'Slots of shop_db' });
  await slots.fill('2');
  await page.waitForTimeout(300);
  await save();
  config = JSON.parse(await text('config.json')) as Config;
  check('queue limit on disk', config.general.queues.concurrency.shop_db === 2);

  // 6. Scheduler missed → all.
  await go('/config#scheduler');
  await page.locator('[aria-label="Missed occurrences"]').getByText('all', { exact: true }).click();
  await page.waitForTimeout(300);
  await save();
  config = JSON.parse(await text('config.json')) as Config;
  check('scheduler missed on disk', config.general.scheduler.missed === 'all');
  await shot('edit-scheduler-saved');
}

// ───────────────────────────── Add a module against the real server (nothing is installed) ─────────────────────

async function post(path: string, body: unknown): Promise<{ status: number; body: { error?: string; code?: string } }> {
  return page.evaluate(
    async ([url, data]) => {
      const response = await fetch(url as string, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-runnerty-studio': '1' },
        body: JSON.stringify(data)
      });
      return { status: response.status, body: (await response.json()) as { error?: string; code?: string } };
    },
    [path, body] as const
  );
}

async function realAdd(): Promise<void> {
  console.log('add a module (real server: dialog and refusals only)');
  await open('/modules');
  // Refusals of the server, before anything runs.
  expectRefusals = true;
  const outside = await post('/api/modules/add', { name: 'left-pad' });
  check('a package outside the official list is refused (403)', outside.status === 403, JSON.stringify(outside));
  const v3 = await post('/api/modules/add', { name: '@runnerty/executor-postgres' });
  check('a module without a version for Runnerty 4 is refused (409)', v3.status === 409, JSON.stringify(v3));
  const version = await post('/api/modules/add', { name: '@runnerty/executor-http@1.0.0' });
  check('a name with a version is refused (400)', version.status === 400, JSON.stringify(version));
  expectRefusals = false;
  // The v3-only card has no Add button.
  await page.getByRole('textbox', { name: 'Search modules' }).fill('postgres');
  await page.waitForTimeout(300);
  const card = page.getByRole('listitem').filter({ hasText: '@runnerty/executor-postgres' });
  check(
    'the v3-only card says it has no version',
    (await card.getByText('No version for Runnerty 4 yet').count()) === 1
  );
  check('the v3-only card has no Add', (await card.getByRole('button', { name: 'Add' }).count()) === 0);
  // The dialog: what happens, the command, and "save first" while something is unsaved.
  await go('/config#global-values');
  await page.getByRole('button', { name: 'Value', exact: true }).first().click();
  await page.waitForTimeout(300);
  await go('/modules');
  await page.getByRole('textbox', { name: 'Search modules' }).fill('http');
  await page.waitForTimeout(300);
  await page
    .getByRole('listitem')
    .filter({ hasText: '@runnerty/executor-http' })
    .getByRole('button', { name: 'Add' })
    .click();
  await page.waitForTimeout(400);
  const command = await page.getByRole('dialog').locator('code', { hasText: 'runnerty add' }).textContent();
  check(
    'the command is shown',
    command?.trim() === 'runnerty add @runnerty/executor-http --without_scaffold',
    command ?? ''
  );
  const install = page.getByRole('button', { name: 'Install and declare' });
  check('unsaved changes: Install is disabled', await install.isDisabled());
  check('unsaved changes: the dialog says so', (await page.getByText('Save your changes first').count()) === 1);
  await shotDialog('real-add-unsaved');
  await page.getByRole('button', { name: 'Save all' }).click();
  await page.getByText('Save your changes first').waitFor({ state: 'detached', timeout: 30_000 });
  check('after saving: Install is enabled', await install.isEnabled());
  await shotDialog('real-add-dialog');
  await page.getByRole('button', { name: 'Cancel' }).click();
}

if (!only || only === 'shots') await shots();
if (only === 'real-add') await realAdd();
if (only === 'add') await addFlow();
if (only === 'edits') await edits();

await browser.close();
if (errors.length) {
  console.log('\nconsole errors:');
  for (const error of errors) console.log(`  ${error}`);
}
if (failures.length) {
  console.log('\nfailed checks:');
  for (const failure of failures) console.log(`  ${failure}`);
}
process.exit(errors.length || failures.length ? 1 : 0);
