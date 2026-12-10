// Chain management and the map of chains, against the REAL server (not a test of the suite; a script to run and
// look at). Builds nothing: run `npm run build` first.
//   node e2e/chains.shots.ts [outDir]
//
// 1. A copy of test/fixtures/demo under .tmp/chains-<random>/demo, served by `node dist/cli.js --offline`, driven
//    in the system Chrome (1440×900): create (Empty) → save, undo of a create before saving, duplicate
//    ORDERS_PIPELINE → save, rename RETRIES_AND_TIMEOUTS → RETRY_DEMO → save, delete the created chain → save.
//    After each save, what is on disk is checked with the project's own runnerty (validate, inspect, test) and
//    the diffs against the fixture are printed (they must be minimal).
// 2. A second copy with chains that start after other chains (after a chain, after a process, an iterable chain,
//    an unknown chain, namespaces): screenshots of the map.
// Screenshots go to outDir (default .tmp/shots-chains). Exits 1 on a failed check or a console error. Stops the
// servers it started and removes its copies.
import { chromium } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { FIXTURE, REPO, gitDiffNoIndex, inspect, runTests, validate } from './support/studio.ts';

const out = path.resolve(REPO, process.argv[2] ?? '.tmp/shots-chains');
mkdirSync(out, { recursive: true });
const root = path.join(REPO, '.tmp', `chains-${randomBytes(4).toString('hex')}`);
const failures: string[] = [];
const errors: string[] = [];
const servers: ChildProcess[] = [];

function check(ok: unknown, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}

function copyDemo(name: string): string {
  const dir = path.join(root, name);
  mkdirSync(dir, { recursive: true });
  cpSync(FIXTURE, dir, {
    recursive: true,
    filter: source => !path.relative(FIXTURE, source).split(path.sep).includes('.runnerty')
  });
  copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'));
  // The fixture's scripts are CommonJS; a copy under the repo would otherwise inherit "type": "module".
  writeFileSync(path.join(dir, 'package.json'), '{ "private": true, "type": "commonjs" }\n');
  return dir;
}

async function startServer(dir: string, port: number): Promise<{ base: string; token: string }> {
  const token = randomBytes(16).toString('hex');
  let output = '';
  const child = spawn(process.execPath, ['dist/cli.js', dir, `--port=${port}`, '--no-open', '--offline'], {
    cwd: REPO,
    env: { ...process.env, STUDIO_TOKEN: token, NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  servers.push(child);
  child.stdout?.on('data', chunk => (output += String(chunk)));
  child.stderr?.on('data', chunk => (output += String(chunk)));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const printed = /Server\s+http:\/\/127\.0\.0\.1:(\d+)/.exec(output);
    if (printed) return { base: `http://127.0.0.1:${printed[1]}`, token };
    if (child.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`The Studio did not start:\n${output}`);
}

async function stopServers(): Promise<void> {
  for (const child of servers) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    child.kill('SIGTERM');
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 15_000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

const read = (dir: string, file: string) => readFileSync(path.join(dir, file), 'utf8');

async function diff(dir: string, file: string): Promise<string[]> {
  const text = await gitDiffNoIndex(path.join(FIXTURE, file), path.join(dir, file));
  return text.split('\n').filter(line => /^[+-](?![+-])/.test(line));
}

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
  acceptDownloads: false
});
const page = await context.newPage();
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));
page.on('dialog', dialog => void dialog.accept());

async function shot(name: string): Promise<void> {
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log(`     ${name}.png`);
}

const sidebar = () => page.getByRole('complementary', { name: 'Studio' });
const main = () => page.getByRole('main');
const saveState = () => page.getByRole('status').filter({ hasText: /^(All saved|\d+ unsaved files?)$/ });

async function open(base: string, token: string, to = '/'): Promise<void> {
  await page.goto(`${base}/?token=${token}`);
  await saveState().waitFor({ timeout: 30_000 });
  if (to !== '/') {
    await page.goto(base + to);
    await saveState().waitFor({ timeout: 30_000 });
  }
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

/** In-app navigation (a reload would drop the drafts). */
async function go(href: string): Promise<void> {
  await page.evaluate(to => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, href);
  await page.waitForTimeout(400);
}

async function save(): Promise<void> {
  await page.locator('body').click({ position: { x: 700, y: 12 } });
  await page.keyboard.press('ControlOrMeta+s');
  const anyway = page.getByRole('button', { name: 'Save anyway' });
  const done = await Promise.race([
    saveState()
      .filter({ hasText: 'All saved' })
      .waitFor({ timeout: 30_000 })
      .then(() => 'saved'),
    anyway.waitFor({ timeout: 30_000 }).then(() => 'review')
  ]);
  if (done === 'review') {
    console.log('     (the save showed new validate errors: Save anyway)');
    await anyway.click();
    await saveState().filter({ hasText: 'All saved' }).waitFor({ timeout: 30_000 });
  }
  await page.waitForTimeout(600);
}

async function fillId(label: string, value: string): Promise<Locator> {
  const field = page.getByRole('dialog').getByLabel(label, { exact: true });
  await field.fill(value);
  return field;
}

try {
  // ───────────────────────────── 1. The demo ─────────────────────────────
  const demo = copyDemo('demo');
  const studio = await startServer(demo, 4522);
  console.log(`demo: ${studio.base} on ${demo}`);
  await open(studio.base, studio.token);
  await shot('01-overview');
  await go('/chains');
  await shot('02-chains');
  await go('/map');
  await page.getByRole('group', { name: 'Chain ORDERS_PIPELINE' }).waitFor();
  await shot('03-map-demo');
  await page.getByRole('group', { name: 'Chain ORDERS_PIPELINE' }).click();
  await shot('04-map-demo-selected');

  // Sidebar: the "…" on hover and the context menu.
  await go('/chains');
  await sidebar()
    .getByRole('link', { name: /^STOCK_ALERTS\b/ })
    .hover();
  await shot('05-sidebar-hover');
  await sidebar()
    .getByRole('link', { name: /^STOCK_ALERTS\b/ })
    .click({ button: 'right' });
  await shot('06-sidebar-context-menu');
  await page.keyboard.press('Escape');

  // Palette.
  await page.keyboard.press('ControlOrMeta+k');
  await page.waitForTimeout(200);
  await shot('07-palette-empty');
  await page.keyboard.type('get pend');
  await shot('08-palette-process');
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/chains\/ORDERS_PIPELINE\?process=GET_PENDING/);
  check(true, 'palette: a process opens its chain with ?process=');
  await page.keyboard.press('ControlOrMeta+k');
  await page.waitForTimeout(200);
  await page.waitForTimeout(200);
  await shot('09-palette-recent');
  await page.keyboard.press('Escape');

  // Create (Empty) → save.
  await go('/chains');
  await sidebar().getByRole('button', { name: 'New chain' }).click();
  await fillId('Id', 'BAD ID');
  await shot('10-new-chain-invalid-id');
  await fillId('Id', 'NIGHTLY_EXPORT');
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Nightly export');
  await shot('11-new-chain-form');
  await page.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('button', { name: 'Create chain' }).waitFor();
  await shot('12-new-chain-preview');
  await page.getByRole('button', { name: 'Create chain' }).click();
  await page.waitForURL(/\/chains\/NIGHTLY_EXPORT$/);
  await sidebar()
    .getByRole('link', { name: /^NIGHTLY_EXPORT\b/ })
    .waitFor();
  check(!existsSync(path.join(demo, 'chains/nightly-export.json')), 'create: nothing on disk before saving');
  await shot('13-new-chain-created');
  await go('/');
  await shot('14-overview-unsaved-new-chain');
  await save();
  check(existsSync(path.join(demo, 'chains/nightly-export.json')), 'create: chains/nightly-export.json exists');
  check(read(demo, 'plan.json').includes('"chain_path": "chains/nightly-export.json"'), 'create: the plan names it');
  let validated = await validate(demo);
  check(validated.diagnostics.filter(d => d.level === 'error').length === 0, 'create: runnerty validate, no errors');
  let inspected = await inspect(demo);
  check(
    inspected.chains.some(c => c.id === 'NIGHTLY_EXPORT'),
    'create: runnerty inspect lists NIGHTLY_EXPORT'
  );
  const planDiff = await diff(demo, 'plan.json');
  console.log(`     plan.json diff:\n       ${planDiff.join('\n       ')}`);
  check(planDiff.length === 3, 'create: the plan diff is minimal (the last entry gets a comma, one entry added)');
  console.log(
    `     chains/nightly-export.json:\n${read(demo, 'chains/nightly-export.json').replace(/^/gm, '       ')}`
  );

  // Undo of a create before saving: the draft file goes.
  await sidebar().getByRole('button', { name: 'New chain' }).click();
  await fillId('Id', 'TEMP_UNDO');
  await page.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('button', { name: 'Create chain' }).click();
  await sidebar()
    .getByRole('link', { name: /^TEMP_UNDO\b/ })
    .waitFor();
  await page.locator('body').click({ position: { x: 700, y: 12 } });
  await page.keyboard.press('ControlOrMeta+z');
  await saveState().filter({ hasText: 'All saved' }).waitFor({ timeout: 10_000 });
  check(
    (await sidebar()
      .getByRole('link', { name: /^TEMP_UNDO\b/ })
      .count()) === 0,
    'undo: TEMP_UNDO left the sidebar'
  );
  check(!existsSync(path.join(demo, 'chains/temp-undo.json')), 'undo: no chains/temp-undo.json');
  check(!read(demo, 'plan.json').includes('temp-undo'), 'undo: the plan does not name it');
  await shot('15-undo-create');

  // Duplicate ORDERS_PIPELINE → save.
  await go('/chains');
  await main().getByRole('button', { name: 'Actions of ORDERS_PIPELINE' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate…' }).click();
  await page.getByRole('dialog').getByLabel('Id', { exact: true }).waitFor();
  await shot('16-duplicate-form');
  await page.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await page.waitForURL(/\/chains\/ORDERS_PIPELINE_COPY$/);
  await save();
  const copyFile = 'chains/orders-pipeline-copy.json';
  check(existsSync(path.join(demo, copyFile)), `duplicate: ${copyFile} exists`);
  const copy = JSON.parse(read(demo, copyFile)) as Record<string, unknown>;
  check(copy.id === 'ORDERS_PIPELINE_COPY' && copy.triggers === undefined, 'duplicate: new id, no triggers');
  const copyDiff = (await gitDiffNoIndex(path.join(FIXTURE, 'chains/orders-pipeline.json'), path.join(demo, copyFile)))
    .split('\n')
    .filter(line => /^[+-](?![+-])/.test(line));
  console.log(`     ${copyFile} vs orders-pipeline.json:\n       ${copyDiff.join('\n       ')}`);
  validated = await validate(demo);
  check(validated.diagnostics.filter(d => d.level === 'error').length === 0, 'duplicate: validate, no errors');

  // Rename RETRIES_AND_TIMEOUTS → RETRY_DEMO (from the sidebar's context menu) → save.
  await sidebar()
    .getByRole('link', { name: /^RETRIES_AND_TIMEOUTS\b/ })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  await fillId('New id', 'RETRY_DEMO');
  await shot('17-rename-form');
  await page.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).waitFor();
  await shot('18-rename-preview');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await sidebar()
    .getByRole('link', { name: /^RETRY_DEMO\b/ })
    .waitFor();
  await save();
  const testFile = 'tests/retries-and-timeouts.test.json';
  check(read(demo, testFile).includes('"chain": "RETRY_DEMO"'), `rename: ${testFile} names RETRY_DEMO`);
  check(!read(demo, testFile).includes('RETRIES_AND_TIMEOUTS'), `rename: ${testFile} no longer names the old id`);
  console.log(
    `     diffs:\n       ${[...(await diff(demo, 'chains/retries-and-timeouts.json')), ...(await diff(demo, testFile))].join('\n       ')}`
  );
  const tests = await runTests(demo);
  check(
    tests.tests.length === 9 && tests.passed === 9 && tests.failed === 0,
    `rename: runnerty test ${tests.passed}/9`
  );

  // Delete the created chain (from the palette, on its page) → save.
  await go('/chains/NIGHTLY_EXPORT');
  await page.keyboard.press('ControlOrMeta+k');
  await page.waitForTimeout(200);
  await page.keyboard.type('delete night');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Delete chain' }).waitFor();
  await shot('19-delete-preview');
  await page.getByRole('button', { name: 'Delete chain' }).click();
  await page.waitForURL(/\/chains$/);
  await shot('20-deleted-draft');
  await save();
  check(!existsSync(path.join(demo, 'chains/nightly-export.json')), 'delete: chains/nightly-export.json is gone');
  check(!read(demo, 'plan.json').includes('nightly-export'), 'delete: the plan entry is gone');
  const finalPlan = await diff(demo, 'plan.json');
  console.log(`     final plan.json diff:\n       ${finalPlan.join('\n       ')}`);
  check(
    finalPlan.length === 3 && finalPlan.join('\n').includes('orders-pipeline-copy'),
    'final plan diff: the copy only'
  );
  validated = await validate(demo);
  check(validated.diagnostics.filter(d => d.level === 'error').length === 0, 'final: validate, no errors');
  inspected = await inspect(demo);
  check(
    inspected.chains.some(c => c.id === 'RETRY_DEMO') && !inspected.chains.some(c => c.id === 'NIGHTLY_EXPORT'),
    'final: inspect has RETRY_DEMO, not NIGHTLY_EXPORT'
  );

  // Delete refused while another chain depends on it: made on disk, read by the Studio.
  writeFileSync(
    path.join(demo, 'chains/after-copy.json'),
    '{\n  "id": "AFTER_COPY",\n  "depends_chains": ["ORDERS_PIPELINE_COPY"],\n  "processes": [{ "id": "GO", "exec": { "id": "shell_default", "command": "echo go" } }]\n}\n'
  );
  const plan = read(demo, 'plan.json').replace(
    '{ "chain_path": "chains/orders-pipeline-copy.json" }',
    '{ "chain_path": "chains/orders-pipeline-copy.json" },\n    { "chain_path": "chains/after-copy.json" }'
  );
  writeFileSync(path.join(demo, 'plan.json'), plan);
  await sidebar()
    .getByRole('link', { name: /^AFTER_COPY\b/ })
    .waitFor({ timeout: 15_000 });
  await main().getByRole('button', { name: 'Actions of ORDERS_PIPELINE_COPY' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page.getByRole('dialog').getByText('cannot be deleted yet').waitFor();
  await shot('21-delete-refused');
  check(
    (await page
      .getByRole('dialog')
      .getByRole('link', { name: /AFTER_COPY/ })
      .count()) === 1,
    'delete refused: the dependent chain is listed with a link'
  );
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /AFTER_COPY/ })
    .click();
  await page.waitForURL(/\/chains\/AFTER_COPY$/);
  await go('/map?chain=ORDERS_PIPELINE_COPY');
  await page.getByRole('group', { name: 'Chain AFTER_COPY' }).waitFor();
  await shot('22-map-after-copy');

  // ───────────────────────────── 2. A project with depends_chains ─────────────────────────────
  const mapDir = copyDemo('mapdemo');
  const chain = (file: string, value: unknown) =>
    writeFileSync(path.join(mapDir, 'chains', file), `${JSON.stringify(value, null, 2)}\n`);
  const step = (id: string) => ({ id, exec: { id: 'shell_default', command: `echo ${id.toLowerCase()}` } });
  chain('after-orders.json', {
    id: 'AFTER_ORDERS',
    name: 'Publishes the orders report',
    depends_chains: ['ORDERS_PIPELINE'],
    processes: [step('PUBLISH')]
  });
  chain('after-pending.json', {
    id: 'AFTER_PENDING',
    name: 'Warms the cache once the pending orders are read',
    queue: 'shop_db',
    depends_chains: [{ chain_id: 'ORDERS_PIPELINE', process_id: 'GET_PENDING' }],
    processes: [step('WARM')]
  });
  chain('daily-digest.json', {
    id: 'DAILY_DIGEST',
    name: 'One mail with the day',
    namespace: 'reports',
    depends_chains: ['AFTER_ORDERS', 'STOCK_ALERTS'],
    processes: [step('COMPOSE'), { ...step('SEND'), depends_process: ['COMPOSE'] }]
  });
  chain('segment-mailer.json', {
    id: 'SEGMENT_MAILER',
    name: 'A mail per segment',
    namespace: 'reports',
    iterable: 'serie',
    depends_chains: { chain_id: 'CUSTOMER_SEGMENTS', process_id: 'GET_CUSTOMERS' },
    processes: [step('MAIL')]
  });
  chain('orphan.json', {
    id: 'ORPHAN',
    name: 'Waits for a chain that is not in the plan',
    depends_chains: ['LEGACY_IMPORT'],
    processes: [step('NOTHING')]
  });
  const mapPlan = JSON.parse(read(mapDir, 'plan.json')) as { chains: { chain_path: string }[] };
  for (const file of ['after-orders', 'after-pending', 'daily-digest', 'segment-mailer', 'orphan'])
    mapPlan.chains.push({ chain_path: `chains/${file}.json` });
  writeFileSync(path.join(mapDir, 'plan.json'), `${JSON.stringify(mapPlan, null, 2)}\n`);
  const mapValidate = await validate(mapDir);
  console.log(
    `mapdemo validate: ${mapValidate.diagnostics.map(d => `${d.level} ${d.code} ${d.chain ?? ''}: ${d.message}`).join(' | ')}`
  );

  const mapStudio = await startServer(mapDir, 4523);
  console.log(`mapdemo: ${mapStudio.base} on ${mapDir}`);
  await open(mapStudio.base, mapStudio.token, '/map');
  await page.getByRole('group', { name: 'Chain DAILY_DIGEST' }).waitFor();
  await page.waitForTimeout(1200);
  await shot('30-map-queue');
  await page.getByRole('radio', { name: 'None' }).click();
  await shot('31-map-none');
  await page.getByRole('radio', { name: 'Namespace' }).click();
  await shot('32-map-namespace');
  await page.getByRole('group', { name: 'Chain ORDERS_PIPELINE' }).click();
  await shot('33-map-selected');
  await page.getByRole('group', { name: 'Unknown chain LEGACY_IMPORT' }).click();
  await shot('34-map-unknown');
  await page.getByRole('group', { name: 'Chain SEGMENT_MAILER' }).click();
  await shot('35-map-iterable');
  await page.getByRole('group', { name: 'Chain AFTER_PENDING' }).dblclick();
  await page.waitForURL(/\/chains\/AFTER_PENDING$/);
  check(true, 'map: double-click opens the chain');
  await go('/');
  await shot('36-overview-map-card');
  await go('/chains');
  await shot('37-chains-namespaces');
  // More than 8 chains: the sidebar has a filter.
  await sidebar().getByRole('textbox', { name: 'Filter the chains of the sidebar' }).fill('after');
  await shot('38-sidebar-filter');
} catch (error) {
  failures.push(`script: ${(error as Error).stack ?? error}`);
  await page.screenshot({ path: path.join(out, 'zz-failure.png') }).catch(() => undefined);
  console.error(error);
} finally {
  await browser.close();
  await stopServers();
  rmSync(root, { recursive: true, force: true });
}

for (const error of errors) console.log(`console error: ${error}`);
console.log(
  failures.length || errors.length
    ? `\n${failures.length} failed checks, ${errors.length} console errors`
    : '\nAll checks passed'
);
process.exit(failures.length || errors.length ? 1 : 0);
