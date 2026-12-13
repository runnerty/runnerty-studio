// End-to-end tests of phase 2 (build) on a temp copy of test/fixtures/demo: config.json with forms, the modules of
// the official list, chain management, the map of chains, structural editing on the canvas, the schedule builder
// and quick fixes. What the Studio writes is checked on disk and with the project's own runnerty.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import {
  block,
  expectAllSaved,
  expectUnsaved,
  fit,
  inspector,
  inspectorTab,
  openApp,
  openChain,
  saveState,
  sidebarLink
} from './support/app.ts';
import {
  FIXTURE,
  REPO,
  fixtureFile,
  gitDiffNoIndex,
  inspect,
  listDir,
  readProjectFile,
  runTests,
  runnerty,
  validate,
  writeProjectFile
} from './support/studio.ts';

const CHAIN_FILES = [
  'chains/orders-pipeline.json',
  'chains/customer-segments.json',
  'chains/stock-alerts.json',
  'chains/retries-and-timeouts.json',
  'chains/webhook-new-order.json',
  'chains/demo-reset.json'
];
const ORDERS_FILE = 'chains/orders-pipeline.json';
const RETRIES_FILE = 'chains/retries-and-timeouts.json';
const SEGMENTS_FILE = 'chains/customer-segments.json';

interface ChainProcess {
  id: string;
  depends_process?: unknown;
  when?: unknown;
  for_each?: { from?: string; item_key?: string; max_parallel?: number; processes?: ChainProcess[] };
}

interface ChainFile {
  id: string;
  triggers?: { schedule_interval?: unknown }[];
  processes?: ChainProcess[];
  sequence?: ChainProcess[];
}

function chainOf(text: string): ChainFile {
  return JSON.parse(text) as ChainFile;
}

function processOf(text: string, id: string): ChainProcess | undefined {
  const find = (list: ChainProcess[] | undefined): ChainProcess | undefined => {
    for (const item of list ?? []) {
      if (item.id === id) return item;
      const inner = find(item.for_each?.processes);
      if (inner) return inner;
    }
    return undefined;
  };
  const chain = chainOf(text);
  return find(chain.processes) ?? find(chain.sequence);
}

async function expectNoValidateErrors(dir: string): Promise<void> {
  const result = await validate(dir);
  expect(result.diagnostics.filter(d => d.level === 'error')).toEqual([]);
}

/** "N unsaved file(s)" in the top bar (any page). */
async function expectUnsavedFiles(page: Page, count: number): Promise<void> {
  await expect(saveState(page)).toHaveText(`${count} unsaved file${count === 1 ? '' : 's'}`);
}

async function expectTestsPass(dir: string): Promise<void> {
  const result = await runTests(dir);
  expect(result.tests).toHaveLength(9);
  expect(result.failed).toBe(0);
  expect(result.passed).toBe(9);
}

/** Saves everything with the shortcut (from a neutral place of the page) and waits for "All saved". */
async function saveAll(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+S');
  await expectAllSaved(page);
}

/** The lines that differ between two texts of the same number of lines. */
function changedLines(before: string, after: string): { before: string; after: string }[] {
  const a = before.split('\n');
  const b = after.split('\n');
  expect(b.length, 'same number of lines').toBe(a.length);
  return a.flatMap((line, i) => (line === b[i] ? [] : [{ before: line, after: b[i] }]));
}

// ───────────────────────────── 1. Config ─────────────────────────────

test.describe('config', () => {
  test('a notifier declared from its module’s sample is saved to config.json', async ({ page, studio }) => {
    const original = fixtureFile('config.json');
    await openApp(page, studio, '/config#notifiers');
    await page.getByRole('main').getByRole('button', { name: 'Add notifier' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Prefilled from the sample of the module.');
    // The only notifier module of the project is chosen, with a free id from its sample.
    await expect(dialog.getByLabel('Id', { exact: true })).not.toHaveValue('');
    await dialog.getByLabel('Id', { exact: true }).fill('console_alerts');
    await dialog.getByRole('button', { name: 'Declare', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expectUnsavedFiles(page, 1);
    await saveAll(page);

    const config = JSON.parse(readProjectFile(studio.dir, 'config.json')) as { notifiers: unknown[] };
    expect(config.notifiers).toEqual([
      { id: 'console_default', type: '@runnerty-notifier-console' },
      { id: 'console_alerts', type: '@runnerty-notifier-console' }
    ]);
    // Nothing but the notifiers changed (Prettier, which formatted the file, may wrap the longer list).
    const outside = (text: string) => text.replace(/\n  "notifiers": \[[^]*?\],\n  "global_values"/, '<notifiers>');
    expect(outside(readProjectFile(studio.dir, 'config.json'))).toBe(outside(original));
    expect(outside(original)).toContain('<notifiers>');
    await expectNoValidateErrors(studio.dir);
  });

  test('renaming an executor reaches every chain, and removing a used one is refused', async ({ page, studio }) => {
    const users = CHAIN_FILES.filter(file => fixtureFile(file).includes('"mysql_shop"'));
    expect(users.length).toBeGreaterThan(0);
    await openApp(page, studio, '/config#executors/mysql_shop');
    const detail = page.getByRole('main');
    await expect(detail.getByRole('heading', { level: 3, name: 'mysql_shop' })).toBeVisible();
    await detail.getByRole('button', { name: 'Rename', exact: true }).click();
    const ask = page.getByRole('dialog', { name: 'Rename mysql_shop' });
    await ask.getByLabel('New id').fill('mysql_main');
    await ask.getByRole('button', { name: 'Continue' }).click();

    // The preview names config.json and every chain file that uses it.
    const preview = page.getByRole('dialog', { name: 'Rename mysql_shop to mysql_main' });
    await expect(preview).toBeVisible();
    for (const file of ['config.json', ...users]) await expect(preview.getByText(file).first()).toBeVisible();
    await preview.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(preview).toHaveCount(0);
    await expect(detail.getByRole('heading', { level: 3, name: 'mysql_main' })).toBeVisible();
    await saveAll(page);

    for (const file of ['config.json', ...users]) {
      const text = readProjectFile(studio.dir, file);
      expect(text, file).toContain('"mysql_main"');
      expect(text, file).not.toContain('mysql_shop');
      // Only the lines that named it changed.
      for (const line of changedLines(fixtureFile(file), text)) {
        expect(line.before, file).toContain('mysql_shop');
        expect(line.after, file).toBe(line.before.replaceAll('mysql_shop', 'mysql_main'));
      }
    }
    await expectNoValidateErrors(studio.dir);
    await expectTestsPass(studio.dir);

    // Removing it is refused while chains name it: the dialog lists them.
    const saved = readProjectFile(studio.dir, 'config.json');
    await detail.getByRole('button', { name: 'Remove', exact: true }).click();
    const refused = page.getByRole('dialog', { name: 'mysql_main is in use' });
    await expect(refused).toBeVisible();
    const chains = users.map(file => chainOf(fixtureFile(file)).id);
    for (const chain of chains) await expect(refused.getByRole('link', { name: chain, exact: true })).toBeVisible();
    await refused.getByRole('button', { name: 'Close' }).first().click();
    await expect(refused).toHaveCount(0);
    await expectAllSaved(page);
    expect(readProjectFile(studio.dir, 'config.json')).toBe(saved);
  });

  test('a field edit (queues concurrency) saves a one-line diff', async ({ page, studio }) => {
    await openApp(page, studio, '/config#queues');
    await page.getByRole('textbox', { name: 'Slots of shop_db' }).fill('2');
    await expectUnsavedFiles(page, 1);
    await saveAll(page);
    const diff = await gitDiffNoIndex(path.join(FIXTURE, 'config.json'), path.join(studio.dir, 'config.json'));
    const changed = diff.split('\n').filter(line => /^[-+]/.test(line) && !/^(---|\+\+\+) /.test(line));
    expect(changed).toEqual(['-      "concurrency": { "shop_db": 1 }', '+      "concurrency": { "shop_db": 2 }']);
    await expectNoValidateErrors(studio.dir);
  });
});

// ───────────────────────────── 2. Modules ─────────────────────────────

interface CatalogFile {
  executors: CatalogEntry[];
  notifiers: CatalogEntry[];
  triggers: CatalogEntry[];
}
interface CatalogEntry {
  name: string;
  runnerty: Record<string, unknown>;
}

test.describe('modules', () => {
  test.use({ studioArgs: ['--offline'] });

  test('the catalog lists the official modules, and v3-only ones cannot be added', async ({ page, studio }) => {
    const bundled = JSON.parse(readFileSync(path.join(REPO, 'catalog', 'modules.json'), 'utf8')) as CatalogFile;
    const all = [...bundled.executors, ...bundled.notifiers, ...bundled.triggers];
    await openApp(page, studio, '/modules');
    // Which list it is (offline: the bundled one) is said by the tooltip of Refresh.
    await page.getByRole('main').getByRole('button', { name: 'Refresh', exact: true }).hover();
    await expect(page.getByRole('tooltip').getByText('Bundled list (offline)')).toBeVisible();
    // The modules with no version for Runnerty 4 are folded under one line: open it.
    const main = page.getByRole('main');
    await main.getByRole('button', { name: /modules? without a version for Runnerty 4 yet$/ }).click();
    // The two lists of the catalog (with a version, without): every official module is in one of them, once.
    const items = main
      .getByRole('list')
      .filter({ has: page.getByText(/^@runnerty\//) })
      .getByRole('listitem');
    await expect(items).toHaveCount(all.length);
    for (const module of all) {
      const item = items.filter({ has: page.getByText(module.name, { exact: true }) });
      await expect(item, module.name).toHaveCount(1);
      if (module.runnerty['4']) {
        await expect(item.getByRole('button', { name: 'Add' }).or(item.getByText(/^installed /))).toBeVisible();
        await expect(item.getByText('No version for Runnerty 4 yet')).toHaveCount(0);
      } else {
        await expect(item.getByText('No version for Runnerty 4 yet')).toBeVisible();
        await expect(item.getByRole('button', { name: 'Add' })).toHaveCount(0);
      }
    }
  });

  test('the Add dialog shows the command and asks to save first', async ({ page, studio }) => {
    await openApp(page, studio, '/config#queues');
    await page.getByRole('textbox', { name: 'Slots of shop_db' }).fill('3');
    await expectUnsavedFiles(page, 1);
    await sidebarLink(page, 'Modules');
    await page.getByRole('textbox', { name: 'Search modules' }).fill('http');
    await page
      .getByRole('listitem')
      .filter({ has: page.getByText('@runnerty/executor-http', { exact: true }) })
      .getByRole('button', { name: 'Add' })
      .click();
    const dialog = page.getByRole('dialog');
    const command = dialog.locator('code', { hasText: 'runnerty add' });
    await expect(command).toHaveText('runnerty add @runnerty/executor-http --without_scaffold');
    await dialog.getByRole('checkbox').click();
    await expect(command).toHaveText('runnerty add @runnerty/executor-http');
    await dialog.getByRole('checkbox').click();
    await expect(command).toHaveText('runnerty add @runnerty/executor-http --without_scaffold');

    // Unsaved changes: nothing can start until they are saved.
    const install = dialog.getByRole('button', { name: 'Install and declare' });
    await expect(dialog.getByText('Save your changes first')).toBeVisible();
    await expect(dialog).toContainText('config.json');
    await expect(install).toBeDisabled();
    await dialog.getByRole('button', { name: 'Save all' }).click();
    await expect(dialog.getByText('Save your changes first')).toHaveCount(0);
    await expect(install).toBeEnabled();
    // Never installed here (no network): the dialog is left with Cancel.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expectAllSaved(page);
    expect(readProjectFile(studio.dir, 'config.json')).toContain('"concurrency": { "shop_db": 3 }');
    expect(listDir(studio.dir, 'node_modules')).toEqual([]);
  });
});

// ───────────────────────────── 3. Chains ─────────────────────────────

function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Studio' });
}

function sidebarChain(page: Page, id: string) {
  return sidebar(page).getByRole('link', { name: new RegExp(`^${id}\\b`) });
}

async function newChain(page: Page, id: string): Promise<void> {
  await sidebar(page).getByRole('button', { name: 'New chain' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Id', { exact: true }).fill(id);
  await dialog.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create chain' }).click();
  await expect(page).toHaveURL(new RegExp(`/chains/${id}$`));
  await expect(sidebarChain(page, id)).toBeVisible();
}

test.describe('chains', () => {
  test('a new chain is saved to its file and the plan, then deleted', async ({ page, studio }) => {
    await openApp(page, studio, '/chains');
    await newChain(page, 'NIGHTLY_EXPORT');
    const file = 'chains/nightly-export.json';
    expect(listDir(studio.dir, 'chains')).not.toContain('nightly-export.json');
    await saveAll(page);
    expect(listDir(studio.dir, 'chains')).toContain('nightly-export.json');
    expect(chainOf(readProjectFile(studio.dir, file)).id).toBe('NIGHTLY_EXPORT');
    expect(readProjectFile(studio.dir, 'plan.json')).toContain(`"chain_path": "${file}"`);
    await expectNoValidateErrors(studio.dir);
    expect((await inspect(studio.dir)).chains.map(c => c.id)).toContain('NIGHTLY_EXPORT');

    // Delete it (the actions of its row in Chains), then save: the file and the plan entry are gone.
    await sidebarLink(page, 'Chains');
    await page.getByRole('main').getByRole('button', { name: 'Actions of NIGHTLY_EXPORT' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete chain' }).click();
    await expect(sidebarChain(page, 'NIGHTLY_EXPORT')).toHaveCount(0);
    await saveAll(page);
    expect(listDir(studio.dir, 'chains')).not.toContain('nightly-export.json');
    expect(readProjectFile(studio.dir, 'plan.json')).toBe(fixtureFile('plan.json'));
    await expectNoValidateErrors(studio.dir);
  });

  test('undo of a create before saving leaves nothing', async ({ page, studio }) => {
    await openApp(page, studio, '/chains');
    await newChain(page, 'TEMP_UNDO');
    await expectUnsavedFiles(page, 2);
    await page.keyboard.press('Escape');
    await page.getByRole('heading', { level: 1 }).first().click();
    await page.keyboard.press('ControlOrMeta+Z');
    await expectAllSaved(page);
    await expect(sidebarChain(page, 'TEMP_UNDO')).toHaveCount(0);
    expect(listDir(studio.dir, 'chains')).not.toContain('temp-undo.json');
    expect(readProjectFile(studio.dir, 'plan.json')).toBe(fixtureFile('plan.json'));
  });

  test('a duplicated chain has no triggers', async ({ page, studio }) => {
    await openApp(page, studio, '/chains');
    await page.getByRole('main').getByRole('button', { name: 'Actions of ORDERS_PIPELINE' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Review changes' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(page).toHaveURL(/\/chains\/ORDERS_PIPELINE_COPY$/);
    await saveAll(page);
    const copy = chainOf(readProjectFile(studio.dir, 'chains/orders-pipeline-copy.json'));
    const original = chainOf(fixtureFile(ORDERS_FILE));
    expect(copy.id).toBe('ORDERS_PIPELINE_COPY');
    expect(original.triggers?.length).toBeGreaterThan(0);
    expect(copy.triggers).toBeUndefined();
    expect(copy.processes?.map(p => p.id)).toEqual(original.processes?.map(p => p.id));
    expect(readProjectFile(studio.dir, 'plan.json')).toContain('"chain_path": "chains/orders-pipeline-copy.json"');
    await expectNoValidateErrors(studio.dir);
  });

  test('renaming a chain updates its test file, and the tests still pass', async ({ page, studio }) => {
    const testFile = 'tests/retries-and-timeouts.test.json';
    expect(fixtureFile(testFile)).toContain('"chain": "RETRIES_AND_TIMEOUTS"');
    await openApp(page, studio, '/chains');
    await sidebarChain(page, 'RETRIES_AND_TIMEOUTS').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename…' }).click();
    await page.getByRole('dialog').getByLabel('New id', { exact: true }).fill('RETRY_DEMO');
    await page.getByRole('dialog').getByRole('button', { name: 'Review changes' }).click();
    const preview = page.getByRole('dialog');
    await expect(preview.getByText(testFile).first()).toBeVisible();
    await preview.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(sidebarChain(page, 'RETRY_DEMO')).toBeVisible();
    await expect(sidebarChain(page, 'RETRIES_AND_TIMEOUTS')).toHaveCount(0);
    await saveAll(page);
    const tests = readProjectFile(studio.dir, testFile);
    expect(tests).toContain('"chain": "RETRY_DEMO"');
    expect(tests).not.toContain('RETRIES_AND_TIMEOUTS');
    expect(chainOf(readProjectFile(studio.dir, RETRIES_FILE)).id).toBe('RETRY_DEMO');
    await expectNoValidateErrors(studio.dir);
    await expectTestsPass(studio.dir);
  });
});

// ───────────────────────────── 4. Map ─────────────────────────────

test('the map shows a node per chain, and selecting one opens its panel', async ({ page, studio }) => {
  const ids = CHAIN_FILES.map(file => chainOf(fixtureFile(file)).id);
  await openApp(page, studio, '/map');
  const map = page.getByRole('main');
  await expect(map.getByRole('group', { name: /^Chain / })).toHaveCount(ids.length);
  for (const id of ids) await expect(map.getByRole('group', { name: `Chain ${id}`, exact: true })).toBeVisible();
  await map.getByRole('group', { name: 'Chain STOCK_ALERTS', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Chain STOCK_ALERTS', exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { level: 2, name: 'STOCK_ALERTS' })).toBeVisible();
  await expect(panel).toContainText('How it starts');
});

// ───────────────────────────── 5. Canvas structure ─────────────────────────────

test.describe('canvas structure', () => {
  test('two blocks wrapped in a for_each are saved as one, and validate is clean', async ({ page, studio }) => {
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await fit(page);
    await block(page, 'SLOW').click({ position: { x: 60, y: 14 } });
    await block(page, 'FALLBACK').click({ position: { x: 60, y: 14 }, modifiers: ['Shift'] });
    const bar = page.getByRole('toolbar', { name: 'Selection' });
    await expect(bar).toContainText('2 blocks selected');
    await bar.getByRole('button', { name: 'Run per row' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Item key', { exact: true }).fill('id');
    await dialog.getByLabel('Rows at a time', { exact: true }).fill('2');
    await dialog.getByRole('button', { name: 'Wrap in for_each' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'for_each PER_ROW', exact: true })).toBeVisible();
    await expectUnsaved(page);
    await page.getByRole('main').getByRole('button', { name: /^Save/ }).click();
    await expectAllSaved(page);

    const saved = readProjectFile(studio.dir, RETRIES_FILE);
    const container = processOf(saved, 'PER_ROW');
    expect(container?.for_each).toMatchObject({ from: 'FLAKY', item_key: 'id', max_parallel: 2 });
    expect(container?.for_each?.processes?.map(p => p.id)).toEqual(['SLOW', 'FALLBACK']);
    expect(chainOf(saved).processes?.map(p => p.id)).not.toContain('SLOW');
    expect(JSON.stringify(processOf(saved, 'CLOSE')?.depends_process)).toContain('PER_ROW');
    await expectNoValidateErrors(studio.dir);
  });

  test('a step of a sequence is moved with Alt+↑ and saved', async ({ page, studio }) => {
    const before = chainOf(fixtureFile(SEGMENTS_FILE)).sequence?.map(p => p.id);
    expect(before).toEqual(['GET_CUSTOMERS', 'SEGMENT', 'TO_CSV', 'SHOW']);
    await openChain(page, studio, 'CUSTOMER_SEGMENTS');
    await fit(page);
    await block(page, 'TO_CSV').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expectUnsaved(page);
    await page.getByRole('main').getByRole('button', { name: /^Save/ }).click();
    await expectAllSaved(page);
    expect(chainOf(readProjectFile(studio.dir, SEGMENTS_FILE)).sequence?.map(p => p.id)).toEqual([
      'GET_CUSTOMERS',
      'TO_CSV',
      'SEGMENT',
      'SHOW'
    ]);
    await expectNoValidateErrors(studio.dir);
  });

  test('the data-flow layer shows the @OUT reads of ORDERS_PIPELINE', async ({ page, studio }) => {
    // What reads an output, from the file: "<expression> read by <process>".
    const expected = new Set<string>();
    // Rows of a for_each are keyed CONTAINER/PROCESS.
    const walk = (list: ChainProcess[] | undefined, prefix: string): void => {
      for (const item of list ?? []) {
        const own = JSON.stringify({ ...item, for_each: undefined });
        for (const match of own.matchAll(/@OUT\(\w+, \w+\)/g)) expected.add(`${match[0]} read by ${prefix}${item.id}`);
        walk(item.for_each?.processes, `${prefix}${item.id}/`);
      }
    };
    walk(chainOf(fixtureFile(ORDERS_FILE)).processes, '');
    expect(expected.size).toBeGreaterThan(0);

    await openChain(page, studio, 'ORDERS_PIPELINE');
    const toggle = page.getByRole('main').getByRole('button', { name: 'Data flow', exact: true });
    const parts = page.getByRole('region', { name: 'Chain' }).getByRole('button', { name: / read by / });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(parts).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(parts.first()).toBeAttached();
    const shown = await parts.evaluateAll(list =>
      list.map(el =>
        (el.getAttribute('aria-label') ?? '')
          .replace(/^[^@]*?: (?=@)/, '')
          .replace(/ in .*$/, '')
          .replace(/ \(it does not .*$/, '')
      )
    );
    const outs = new Set(shown.filter(label => label.startsWith('@OUT(')));
    expect([...outs].sort()).toEqual([...expected].sort());
    await toggle.click();
    await expect(parts).toHaveCount(0);
  });
});

// ───────────────────────────── 6. Inspector ─────────────────────────────

test.describe('inspector', () => {
  test.use({ timezoneId: 'Europe/Madrid' });

  test('the schedule builder writes "weekdays at 07:30" and shows what runnerty explain says', async ({
    page,
    studio
  }) => {
    await openChain(page, studio, 'ORDERS_PIPELINE');
    await page.getByRole('button', { name: 'Chain settings' }).click();
    await inspectorTab(page, 'Starts');
    await inspector(page).getByRole('radio', { name: 'Weekdays' }).click();
    await inspector(page).getByLabel('Schedule: time').fill('07:30');
    const occurrences = inspector(page)
      .getByRole('region', { name: 'Next occurrences' })
      .locator('tbody tr td:first-child');
    await expect(occurrences.first()).toContainText('07:30');
    await expectUnsaved(page);
    await saveAll(page);

    const trigger = chainOf(readProjectFile(studio.dir, ORDERS_FILE)).triggers?.[0];
    expect(trigger?.schedule_interval).toEqual({ rule: '30 7 * * 1-5', tz: 'Europe/Madrid' });
    expect(readProjectFile(studio.dir, ORDERS_FILE)).toContain('"rule": "30 7 * * 1-5"');

    const explained = await runnerty(studio.dir, ['explain', 'ORDERS_PIPELINE', '--next', '10', '--json']);
    const json = JSON.parse(explained.stdout) as { triggers: { occurrences: { at: string }[] }[] };
    const format = new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Europe/Madrid'
    });
    const expected = json.triggers[0].occurrences.map(o => format.format(new Date(o.at)));
    expect(expected).toHaveLength(10);
    // The inspector shows the first five.
    await expect(occurrences).toHaveText(expected.slice(0, 5));
  });

  test('a quick fix from Problems clears a planted condition-ignored', async ({ page, studio }) => {
    const original = fixtureFile(ORDERS_FILE);
    const anchor = '"id": "RECORD_RUN",\n      "depends_process": ["REPORT"],';
    expect(original).toContain(anchor);
    writeProjectFile(
      studio.dir,
      ORDERS_FILE,
      original.replace(
        anchor,
        `${anchor}\n      "when": { "@OUT(GET_PENDING, count)": { "$gt": 0 }, "@GV(CHAIN_ID)": { "$eq": "ORDERS_PIPELINE" } },`
      )
    );
    const planted = await validate(studio.dir);
    expect(planted.diagnostics.filter(d => d.code === 'condition-ignored')).toHaveLength(1);

    await openApp(page, studio, '/problems');
    const fix = page.getByRole('main').getByRole('button', { name: 'Fix: Read every part (wrap in $and)' });
    await expect(fix).toHaveCount(1);
    await fix.click();
    await expectUnsavedFiles(page, 1);
    await saveAll(page);
    await expect(fix).toHaveCount(0);

    expect(processOf(readProjectFile(studio.dir, ORDERS_FILE), 'RECORD_RUN')?.when).toEqual({
      $and: [{ '@OUT(GET_PENDING, count)': { $gt: 0 } }, { '@GV(CHAIN_ID)': { $eq: 'ORDERS_PIPELINE' } }]
    });
    const after = await validate(studio.dir);
    expect(after.diagnostics.filter(d => d.code === 'condition-ignored')).toEqual([]);
    expect(after.diagnostics.filter(d => d.level === 'error')).toEqual([]);
  });
});
