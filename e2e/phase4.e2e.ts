// End-to-end tests of phase 4 (tests) on a temp copy of test/fixtures/demo: `runnerty test` run from the Studio
// (it simulates every executor and notifier: nothing of the demo really runs), a case broken and fixed in the
// editor, a new test written from the scaffold and from the last run, and the coverage of the chains.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { expectAllSaved, openApp, saveState } from './support/app.ts';
import { fixtureFile, listDir, readProjectFile, runnertyJson } from './support/studio.ts';
import type { Studio } from './support/studio.ts';

const RETRIES_TEST = 'tests/retries-and-timeouts.test.json';
const TEST_FILES = ['tests/customer-segments.test.json', 'tests/orders-pipeline.test.json', RETRIES_TEST];
const CHAINS = [
  'ORDERS_PIPELINE',
  'CUSTOMER_SEGMENTS',
  'STOCK_ALERTS',
  'RETRIES_AND_TIMEOUTS',
  'WEBHOOK_NEW_ORDER',
  'DEMO_RESET'
];

interface CliTests {
  tests: { file: string; name: string; failures: string[]; passed: boolean }[];
  passed: number;
  failed: number;
  skipped: number;
}

/** `runnerty test --json` of the copy (all its test files, or the paths given). */
function cliTests(dir: string, paths: string[] = []): Promise<CliTests> {
  return runnertyJson<CliTests>(dir, ['test', ...paths]);
}

async function save(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+S');
  await expectAllSaved(page);
}

function casesTable(page: Page, file: string): Locator {
  return page.getByRole('table', { name: `Cases of ${file}` });
}

/**
 * The result of a case that passed, of the case as it is now: the title of its empty Failures tab, and no notice
 * that the case changed since that run (an older "Passed" stays on screen until the new run answers).
 */
async function expectPassed(page: Page): Promise<void> {
  await expect(page.getByText('Changed since this run: run it again')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText('Passed', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
}

/** Run case of the case's toolbar (the result panel has one too until the case has run). */
function runCaseButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Run case' }).first();
}

/** The case page, its graph drawn. */
async function openCase(page: Page, studio: Studio, file: string, index: number): Promise<void> {
  await openApp(page, studio, `/tests?file=${encodeURIComponent(file)}&case=${index}`);
  await expect(page.getByRole('region', { name: 'Graph of the case' })).toBeVisible();
  await expect(runCaseButton(page)).toBeEnabled();
}

test('Run all: the nine cases pass on screen and from the CLI', async ({ page, studio }) => {
  const cli = await cliTests(studio.dir);
  expect(cli.tests).toHaveLength(9);
  expect(cli.passed).toBe(9);
  await openApp(page, studio, '/tests');
  for (const file of TEST_FILES) await expect(casesTable(page, file)).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Run all' }).click();
  // The summary: 9 of 9 passed.
  await expect(
    page
      .getByRole('main')
      .locator('dt', { hasText: /^Passed$/ })
      .locator('xpath=following-sibling::dd[1]')
  ).toHaveText(/^9\s*of 9$/, { timeout: 120_000 });
  // Every case the CLI ran is passed on its row.
  for (const item of cli.tests) {
    const file = TEST_FILES.find(f => item.file.endsWith(f))!;
    const row = casesTable(page, file).getByRole('row').filter({ hasText: item.name });
    await expect(row, item.name).toHaveCount(1);
    await expect(row, item.name).toContainText('passed');
  }
  const states = await page
    .getByRole('main')
    .getByRole('table', { name: /^Cases of / })
    .getByRole('row')
    .evaluateAll(rows => rows.slice(0).map(row => row.textContent ?? ''));
  expect(states.filter(text => /passed/.test(text))).toHaveLength(9);
});

test('a broken expectation fails with the CLI’s words, selects its process, and passes once restored', async ({
  page,
  studio
}) => {
  await openCase(page, studio, RETRIES_TEST, 0);
  await page.getByRole('tab', { name: /^Expect/ }).click();
  const attempts = page.getByRole('textbox', { name: 'attempts of FLAKY' });
  await expect(attempts).toHaveValue('2');
  await attempts.fill('3');
  await attempts.press('Enter');
  await expect(saveState(page)).toHaveText('1 unsaved file');
  await runCaseButton(page).click();
  const failures = page.getByRole('list', { name: 'Failures' });
  await expect(failures).toBeVisible({ timeout: 60_000 });

  // The same draft, saved and run by the CLI: the screen shows its words.
  await save(page);
  const cli = await cliTests(studio.dir, [RETRIES_TEST]);
  const broken = cli.tests.find(t => !t.passed)!;
  expect(cli.failed).toBe(1);
  expect(broken.failures).toEqual(['processes.FLAKY.attempts: expected 3, but it is 2']);
  await expect(failures.getByRole('listitem')).toHaveText(broken.failures.map(line => `✖${line}`));

  // A line about a process selects it on the graph.
  await failures.getByRole('button', { name: broken.failures[0] }).click();
  await expect(
    page.getByRole('region', { name: 'Graph of the case' }).locator('.react-flow__node.selected')
  ).toHaveAttribute('data-id', 'FLAKY');
  await expect(page.getByRole('tab', { name: 'FLAKY', exact: true })).toHaveAttribute('aria-selected', 'true');

  // Restored: it passes, on screen and from the CLI.
  await page.getByRole('tab', { name: /^Expect/ }).click();
  await attempts.fill('2');
  await attempts.press('Enter');
  await runCaseButton(page).click();
  await expectPassed(page);
  await save(page);
  expect(readProjectFile(studio.dir, RETRIES_TEST)).toBe(fixtureFile(RETRIES_TEST));
  const restored = await cliTests(studio.dir);
  expect(restored.passed).toBe(9);
  expect(restored.failed).toBe(0);
});

test('a new test from the scaffold, recorded from its last run, then deleted', async ({ page, studio }) => {
  await openApp(page, studio, '/tests');
  await page.getByRole('main').getByRole('button', { name: 'New test' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New test' });
  await dialog.getByRole('combobox', { name: 'Chain' }).click();
  await page.getByRole('option', { name: 'RETRIES_AND_TIMEOUTS', exact: true }).click();
  const file = await dialog.getByRole('textbox', { name: 'File' }).inputValue();
  expect(file).toMatch(/^tests\/.+\.test\.json$/);
  expect(TEST_FILES).not.toContain(file);
  await dialog.getByRole('button', { name: 'Preview…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click();
  // The new case opens and runs: it passes.
  await expectPassed(page);
  expect(listDir(studio.dir, 'tests')).not.toContain(file.slice('tests/'.length));
  await save(page);
  expect(listDir(studio.dir, 'tests')).toContain(file.slice('tests/'.length));
  const written = JSON.parse(readProjectFile(studio.dir, file)) as { chain: string };
  expect(written.chain).toBe('RETRIES_AND_TIMEOUTS');
  const scaffolded = await cliTests(studio.dir, [file]);
  expect(scaffolded.tests.length).toBeGreaterThan(0);
  expect(scaffolded.failed).toBe(0);

  // Record from the last run, with what each process received.
  await page.getByRole('main').getByRole('button', { name: 'Record from the last run…' }).click();
  const record = page.getByRole('dialog', { name: 'Record from the last run' });
  await record.getByRole('radio', { name: '+ received' }).click();
  await record.getByRole('button', { name: 'Write expect and run' }).click();
  await expect(record).toHaveCount(0);
  await expectPassed(page);
  await save(page);
  const recorded = JSON.parse(readProjectFile(studio.dir, file)) as {
    tests?: { expect?: { processes?: Record<string, { received?: unknown }> } }[];
  };
  expect(recorded.tests?.[0]?.expect?.processes?.FLAKY?.received).toBeTruthy();
  const replayed = await cliTests(studio.dir, [file]);
  expect(replayed.failed).toBe(0);
  expect(replayed.passed).toBe(scaffolded.passed);

  // Deleted from the list: the file is gone, and the project has its nine cases again.
  await page.goto(`${studio.base}/tests`);
  await page
    .getByRole('main')
    .getByRole('button', { name: `Actions of ${file}` })
    .click();
  await page.getByRole('menuitem', { name: 'Delete file…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(casesTable(page, file)).toHaveCount(0);
  await save(page);
  expect(listDir(studio.dir, 'tests')).not.toContain(file.slice('tests/'.length));
  const after = await cliTests(studio.dir);
  expect(after.tests).toHaveLength(9);
  expect(after.passed).toBe(9);
});

test('coverage lists the chains without tests', async ({ page, studio }) => {
  const tested = new Set(TEST_FILES.map(file => (JSON.parse(fixtureFile(file)) as { chain: string }).chain));
  const untested = CHAINS.filter(chain => !tested.has(chain));
  expect(untested).toEqual(['STOCK_ALERTS', 'WEBHOOK_NEW_ORDER', 'DEMO_RESET']);
  await openApp(page, studio, '/tests?tab=coverage');
  const card = page
    .getByRole('main')
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Chains without tests', exact: true }) });
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('button', { name: 'New test' })).toHaveCount(untested.length);
  for (const chain of CHAINS) {
    const chip = card.getByText(new RegExp(`^${chain}`));
    if (untested.includes(chain)) await expect(chip, chain).toBeVisible();
    else await expect(chip, chain).toHaveCount(0);
  }
});
