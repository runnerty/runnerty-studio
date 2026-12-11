// End-to-end tests of the values form of the Run dialog (the values a chain reads, saved sets of values, the
// table of input values) and of "Test connection" of a MySQL executor. The tests against the database are
// skipped when the demo MySQL (docker compose of the demo, 127.0.0.1:13306) is not listening.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { openApp, openChain, replaceText } from './support/app.ts';
import { createProjectCopy, portIsOpen, startStudio } from './support/studio.ts';

const DB_PORT = 13306;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function openRunDialog(page: Page, chain: string): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: 'Run chain' }).first().click();
  const dialog = page.getByRole('dialog', { name: `Run ${chain}` });
  await expect(dialog.getByRole('region', { name: 'Preview' }).getByText(/^Runs \(\d+\)$/)).toBeVisible({
    timeout: 30_000
  });
  return dialog;
}

/** axe on the page in both themes (the violations of one state, as phase5-a11y.e2e.ts reports them). */
async function axeBothThemes(page: Page, state: string): Promise<string[]> {
  const found: string[] = [];
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.waitForTimeout(250);
    const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    for (const violation of result.violations)
      found.push(
        `${theme} · ${state} · ${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`
      );
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  return found;
}

test.describe('the values form of the Run dialog', () => {
  test.use({ studioArgs: ['--offline'] });

  test('one field per value the chain reads, in step with the JSON, and saved sets', async ({ page, studio }) => {
    await openChain(page, studio, 'WEBHOOK_NEW_ORDER');
    let dialog = await openRunDialog(page, 'WEBHOOK_NEW_ORDER');

    // The five values the chain reads through @REQUIRED, each a required field.
    const names = ['order_id', 'customer_id', 'quantity', 'country', 'sku'];
    for (const name of names) {
      const field = dialog.getByRole('textbox', { name, exact: true });
      await expect(field).toBeVisible({ timeout: 30_000 });
      await expect(field).toHaveAttribute('aria-required', 'true');
    }
    await expect(dialog).toContainText('5 required values are empty');
    // What the engine sets is said, not asked.
    await expect(dialog).toContainText('PROCESS_EXEC_ERR_OUTPUT');

    await dialog.getByRole('textbox', { name: 'order_id', exact: true }).fill('1001');
    await dialog.getByRole('textbox', { name: 'quantity', exact: true }).fill('2');
    await expect(dialog).toContainText('3 required values are empty');

    // JSON view: the same values; a change there shows in the form.
    const toggle = dialog.getByRole('radiogroup', { name: 'Edit the custom values as' });
    await toggle.getByRole('radio', { name: 'JSON' }).click();
    const json = dialog.getByRole('textbox', { name: 'Custom values' });
    await expect(json).toContainText('"order_id": "1001"');
    await replaceText(page, json, '{"order_id": "1002", "quantity": 3, "sku": "SKU-1", "extra": {"a": 1}}');
    await toggle.getByRole('radio', { name: 'Form' }).click();
    await expect(dialog.getByRole('textbox', { name: 'order_id', exact: true })).toHaveValue('1002');
    // (a number keeps its type: it is edited as JSON)
    await expect(dialog.getByRole('textbox', { name: 'quantity', exact: true })).toHaveValue('3');
    // ("Other values" opens by itself when there are some)
    await expect(dialog.getByRole('textbox', { name: 'Other values (JSON)' })).toContainText('"extra"');

    expect(await axeBothThemes(page, 'Run dialog: values form'), 'axe violations').toEqual([]);

    // Save the values as a set: the note says where, and that they may hold real data.
    const sets = dialog.getByRole('region', { name: 'Saved values' });
    await expect(sets).toContainText('.runnerty/studio/');
    await expect(sets).toContainText('keep .runnerty/ in .gitignore');
    await sets.getByRole('button', { name: 'Save values…' }).click();
    await page.keyboard.type('first order');
    expect(await axeBothThemes(page, 'Run dialog: naming a set'), 'axe violations').toEqual([]);
    await page.keyboard.press('Enter');
    await expect(sets.getByRole('combobox', { name: 'Load saved values' })).toContainText('first order');
    await expect(sets.getByRole('button', { name: 'Save values…' })).toBeFocused();

    // In .runnerty/studio of the project, not in its files.
    const folder = path.join(studio.dir, '.runnerty', 'studio', 'value-sets');
    const [file] = readdirSync(folder);
    const stored = JSON.parse(readFileSync(path.join(folder, file), 'utf8'));
    expect(stored.chain).toBe('WEBHOOK_NEW_ORDER');
    expect(stored.sets[0]).toMatchObject({
      name: 'first order',
      customValues: { order_id: '1002', quantity: 3, sku: 'SKU-1', extra: { a: 1 } }
    });

    // A new dialog starts empty; loading the set fills the form.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    dialog = await openRunDialog(page, 'WEBHOOK_NEW_ORDER');
    await expect(dialog.getByRole('textbox', { name: 'order_id', exact: true })).toHaveValue('', { timeout: 30_000 });
    await dialog.getByRole('combobox', { name: 'Load saved values' }).click();
    await page.getByRole('option', { name: 'first order' }).click();
    await expect(dialog.getByRole('textbox', { name: 'order_id', exact: true })).toHaveValue('1002');
    await expect(dialog.getByRole('textbox', { name: 'sku', exact: true })).toHaveValue('SKU-1');

    // Delete it (with a confirmation).
    await dialog.getByRole('button', { name: 'Delete the saved values first order' }).click();
    await expect(dialog).toContainText('Delete first order?');
    expect(await axeBothThemes(page, 'Run dialog: deleting a set'), 'axe violations').toEqual([]);
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(dialog.getByRole('combobox', { name: 'Load saved values' })).toContainText('No saved values');
    expect(readdirSync(folder)).toEqual([]);
  });
});

test.describe('values given to a run', () => {
  test.use({ project: 'run-project', studioArgs: ['--offline'] });

  test('the custom values of the form go to the run as data', async ({ page, studio }) => {
    await openChain(page, studio, 'FEATURES');
    const dialog = await openRunDialog(page, 'FEATURES');
    const greeting = dialog.getByRole('textbox', { name: 'greeting', exact: true });
    await expect(greeting).toBeVisible({ timeout: 30_000 });
    await greeting.fill('hello @GV(x)');
    const started = page.waitForRequest(
      request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/runs'
    );
    await dialog.getByRole('button', { name: 'Run', exact: true }).click();
    const body = (await started).postDataJSON();
    expect(body).toMatchObject({ chain: 'FEATURES', customValues: { greeting: 'hello @GV(x)' } });
    await expect(dialog).toHaveCount(0);
  });

  test('the input values of an iterable chain as a table of elements', async ({ page, studio }) => {
    await openChain(page, studio, 'ITER');
    const dialog = await openRunDialog(page, 'ITER');
    const inputs = dialog.getByRole('region', { name: 'Input values' });
    await expect(inputs).toContainText('No elements yet');
    await inputs.getByRole('button', { name: 'Add element' }).click();
    await inputs.getByRole('button', { name: 'Add element' }).click();
    await inputs.getByRole('textbox', { name: 'code of element 1' }).fill('A');
    await inputs.getByRole('textbox', { name: 'code of element 2' }).fill('B');
    expect(await axeBothThemes(page, 'Run dialog: input values table'), 'axe violations').toEqual([]);
    await inputs
      .getByRole('radiogroup', { name: 'Edit the input values as' })
      .getByRole('radio', { name: 'JSON' })
      .click();
    await expect(inputs.getByRole('textbox', { name: 'Input values' })).toContainText('"code": "B"');
    const started = page.waitForRequest(
      request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/runs'
    );
    await dialog.getByRole('button', { name: 'Run', exact: true }).click();
    expect((await started).postDataJSON()).toMatchObject({
      chain: 'ITER',
      inputValues: [{ code: 'A' }, { code: 'B' }]
    });
    await expect(dialog).toHaveCount(0);
  });
});

test.describe('Test connection of a MySQL executor', () => {
  test.use({ studioArgs: ['--offline'] });

  async function openExecutor(page: Page): Promise<Locator> {
    const main = page.getByRole('main');
    await main.getByText('mysql_shop', { exact: true }).first().click();
    const button = main.getByRole('button', { name: 'Test connection' });
    await expect(button).toBeVisible();
    await expect(main).toContainText('Contacts the real server');
    return main;
  }

  test('connects to the demo MySQL', async ({ page, studio }) => {
    test.skip(!(await portIsOpen(DB_PORT)), `The demo MySQL is not listening on 127.0.0.1:${DB_PORT}`);
    await openApp(page, studio, '/config');
    const main = await openExecutor(page);
    await main.getByRole('button', { name: 'Test connection' }).click();
    await expect(main.getByRole('status').filter({ hasText: /Connected \(\d+ ms\)/ })).toBeVisible({
      timeout: 30_000
    });
    expect(await axeBothThemes(page, 'Config: connection tested'), 'axe violations').toEqual([]);
    // Nothing of the test is left: no run folder.
    expect(readdirSync(path.join(studio.dir, '.runnerty', 'studio', 'runs'))).toEqual([]);
  });

  test('a wrong password: the error of the module, never the password', async ({ page }) => {
    test.skip(!(await portIsOpen(DB_PORT)), `The demo MySQL is not listening on 127.0.0.1:${DB_PORT}`);
    const dir = createProjectCopy();
    const password = `wrong-${randomBytes(6).toString('hex')}`;
    const envPath = path.join(dir, '.env');
    writeFileSync(envPath, readFileSync(envPath, 'utf8').replace(/^MYSQL_PASSWORD=.*$/m, `MYSQL_PASSWORD=${password}`));
    const studio = await startStudio(dir, ['--offline']);
    try {
      await openApp(page, studio, '/config');
      const main = await openExecutor(page);
      await main.getByRole('button', { name: 'Test connection' }).click();
      const status = main.getByRole('status').filter({ hasText: 'could not connect' });
      await expect(status).toBeVisible({ timeout: 30_000 });
      await expect(status).toContainText('Access denied');
      expect(await page.content()).not.toContain(password);
      expect(await page.locator('body').innerText()).not.toContain(password);
    } finally {
      // (the page first: no errors of a stopped server)
      await page.close();
      await studio.stop();
    }
  });
});
