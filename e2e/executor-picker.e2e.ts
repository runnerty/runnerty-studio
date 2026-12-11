// End-to-end tests of the executor picker (the Exec tab of a process and the add-process menu of the canvas): the
// executors declared in config.json, then the official executors not installed, under their own label. Picking an
// official one asks first (the module becomes a dependency of the project), then installs it with the project's
// `runnerty add`, declares it from its sample and uses it, as unsaved changes. npm is pointed at a fake registry on
// 127.0.0.1 (e2e/support/fake-registry.ts): nothing is installed from the real one.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import {
  block,
  expectAllSaved,
  fit,
  inspector,
  inspectorTab,
  openChain,
  replaceText,
  saveState,
  selectBlock
} from './support/app.ts';
import { startFakeRegistry, unreachableRegistryEnv, type FakeRegistry } from './support/fake-registry.ts';
import { fixtureFile, readProjectFile } from './support/studio.ts';

const CHAIN_FILE = 'chains/retries-and-timeouts.json';
const HTTP = '@runnerty/executor-http';

/** A small stand-in of the official module: what the Studio reads of it (schema, sample). */
const FAKE_HTTP = {
  name: HTTP,
  version: '4.0.0-alpha.0',
  files: {
    'package.json': JSON.stringify({ name: HTTP, version: '4.0.0-alpha.0', main: 'index.js' }, null, 2),
    'index.js': 'module.exports = class Executor {};\n',
    'schema.json': JSON.stringify({
      title: '@runnerty-executor-http',
      definitions: {
        config: {
          type: 'object',
          required: ['id', 'type'],
          properties: { id: { type: 'string' }, type: { type: 'string' }, token: { type: 'string' } }
        },
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string' }, url: { type: 'string' }, command: { type: 'string' } }
        }
      }
    }),
    'scaffold/config.json': JSON.stringify({
      executors: [{ id: 'http_default', type: '@runnerty-executor-http', token: 'sample-token' }]
    })
  }
};

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * Axe on an open list, menu or dialog (scoped to it: while it is open, Radix hides the rest of the page from
 * assistive technology, which the page-wide suite e2e/phase5-a11y.e2e.ts covers in its own states).
 * `label-content-name-mismatch` of the declared executors is not counted: their name is the id and their hint (the
 * module) is extra text, as in every select of the app with hints.
 */
async function expectNoAxeViolations(page: Page, selector: string): Promise<void> {
  await page.waitForTimeout(250);
  const result = await new AxeBuilder({ page }).withTags(TAGS).include(selector).analyze();
  const found: string[] = [];
  for (const v of result.violations) {
    for (const n of v.nodes) {
      const target = n.target.join(' ');
      if (v.id === 'label-content-name-mismatch') {
        const group = await page
          .locator(target)
          .first()
          .evaluate(el => {
            const labelledBy = el.closest('[role="group"]')?.getAttribute('aria-labelledby');
            return labelledBy ? document.getElementById(labelledBy)?.textContent : null;
          });
        if (group === 'Declared in config.json') continue;
      }
      found.push(`${v.id}: ${target}`);
    }
  }
  expect(found).toEqual([]);
}

/** The npm_config_* variables of the Studio started by the next tests (its runnerty add inherits them). */
function useNpmEnv(env: () => Record<string, string>) {
  const saved: Record<string, string | undefined> = {};
  test.beforeAll(() => {
    for (const [key, value] of Object.entries(env())) {
      saved[key] = process.env[key];
      process.env[key] = value;
    }
  });
  test.afterAll(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

async function openExecutorSelect(page: Page) {
  const select = inspector(page).getByRole('combobox', { name: 'Executor' });
  await select.click();
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  return { select, list };
}

test.describe('the executor picker installs an official executor', () => {
  test.use({ studioArgs: ['--offline'] });
  let registry: FakeRegistry;
  test.beforeAll(async () => {
    registry = await startFakeRegistry([FAKE_HTTP]);
  });
  test.afterAll(async () => registry.close());
  useNpmEnv(() => registry.env);

  test('from the Exec tab: asks, then installs, declares it and switches the process', async ({ page, studio }) => {
    const asked = registry.requests.length;
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await selectBlock(page, 'CLOSE');
    await inspectorTab(page, 'Exec');
    let { select, list } = await openExecutorSelect(page);

    // The groups, announced by their labels: declared first, then the official executors not installed.
    const declared = list.getByRole('group', { name: 'Declared in config.json' });
    const official = list.getByRole('group', { name: 'Official, not installed' });
    await expect(declared.getByRole('option', { name: /^shell_default/ })).toBeVisible();
    await expect(official.getByRole('option', { name: /^HTTP/ })).toBeVisible();
    await expect(official.getByRole('option', { name: /^Amazon S3/ })).toBeVisible();
    // Installed ones are not offered again.
    await expect(official.getByRole('option', { name: /^Shell/ })).toHaveCount(0);
    await expectNoAxeViolations(page, '[role="listbox"]');

    // Picking it only asks: the dialog says it becomes a dependency, the command, and what comes next.
    await official.getByRole('option', { name: /^HTTP/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Install HTTP as an executor' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`This adds ${HTTP} as a dependency of the project.`);
    await expect(dialog).toContainText('package-lock.json');
    await expect(dialog.locator('code', { hasText: 'runnerty add' })).toHaveText(
      `runnerty add ${HTTP} --without_scaffold`
    );
    await expect(dialog).toContainText('switches CLOSE to it');
    await expect(dialog).toContainText('the dependency stays in package.json');
    await expectNoAxeViolations(page, '[role="dialog"]');

    // Cancel: nothing ran, nothing changed, the focus is back on the select.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(select).toBeFocused();
    await expect(select).toHaveText('shell_default');
    await expectAllSaved(page);
    expect(registry.requests.length).toBe(asked);
    expect(readProjectFile(studio.dir, 'package.json')).not.toContain(HTTP);

    // Again, and install.
    ({ select, list } = await openExecutorSelect(page));
    await list.getByRole('option', { name: /^HTTP/ }).click();
    await dialog.getByRole('button', { name: 'Install and use' }).click();
    await expect(dialog.getByRole('log', { name: 'Output of the command' })).toBeVisible();
    await expect(dialog).toContainText('Declared http_default in config.json and switched CLOSE to it.', {
      timeout: 120_000
    });
    await expect(dialog).toContainText('HTTP_TOKEN');
    await expectNoAxeViolations(page, '[role="dialog"]');
    expect(registry.requests.slice(asked).some(request => request.endsWith('.tgz'))).toBe(true);
    // The dependency is in the project; the declaration and the switch are unsaved changes.
    expect(JSON.parse(readProjectFile(studio.dir, 'package.json')).dependencies).toHaveProperty(HTTP);
    expect(readProjectFile(studio.dir, 'config.json')).toBe(fixtureFile('config.json'));
    expect(readProjectFile(studio.dir, CHAIN_FILE)).toBe(fixtureFile(CHAIN_FILE));
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(dialog).toHaveCount(0);
    await expect(saveState(page)).toHaveText('2 unsaved files');
    await expect(select).toHaveText('http_default');
    // The params form is the new module's.
    await expect(inspector(page).getByRole('textbox', { name: /^Url/ })).toBeVisible();

    // One undo takes both back.
    await page.getByRole('main').getByRole('button', { name: 'Undo', exact: true }).click();
    await expectAllSaved(page);
    await expect(select).toHaveText('shell_default');
    await page.getByRole('main').getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(saveState(page)).toHaveText('2 unsaved files');

    // Saved as usual: the executor is declared from the sample (secret as @ENV) and CLOSE uses it.
    await page.keyboard.press('ControlOrMeta+S');
    const anyway = page.getByRole('dialog').getByRole('button', { name: 'Save anyway' });
    await expect(saveState(page).or(anyway)).toBeVisible();
    if (await anyway.isVisible()) await anyway.click();
    await expectAllSaved(page);
    const config = JSON.parse(readProjectFile(studio.dir, 'config.json')) as { executors: Record<string, unknown>[] };
    expect(config.executors.at(-1)).toEqual({
      id: 'http_default',
      type: '@runnerty-executor-http',
      token: '@ENV(HTTP_TOKEN)'
    });
    const chain = JSON.parse(readProjectFile(studio.dir, CHAIN_FILE)) as {
      processes: { id: string; exec: Record<string, unknown> }[];
    };
    expect(chain.processes.find(p => p.id === 'CLOSE')?.exec).toEqual({ id: 'http_default', command: 'echo closed' });
  });

  test('from the add-process menu: saves first when asked, installs, then adds a process with it', async ({
    page,
    studio
  }) => {
    const asked = registry.requests.length;
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    // An unsaved change: the install must not start before it is saved.
    await selectBlock(page, 'FALLBACK');
    await inspectorTab(page, 'Exec');
    await replaceText(page, inspector(page).getByRole('textbox', { name: /^Command/ }), 'echo saved-first');
    await expect(saveState(page)).toHaveText('1 unsaved file');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await fit(page);

    await block(page, 'CLOSE').hover();
    await page.getByRole('button', { name: 'Add a process after CLOSE' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('group', { name: 'Declared in config.json' })).toBeVisible();
    const official = menu.getByRole('group', { name: 'Official, not installed' });
    await expect(official).toBeVisible();
    await expectNoAxeViolations(page, '[role="menu"]');
    await official.getByRole('menuitem', { name: /^HTTP install…/ }).click();

    const dialog = page.getByRole('dialog', { name: 'Install HTTP as an executor' });
    await expect(dialog).toContainText('adds a process with it');
    await expect(dialog.getByText('Save your changes first')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Install and use' })).toHaveCount(0);
    expect(registry.requests.length).toBe(asked);
    await dialog.getByRole('button', { name: 'Save and continue' }).click();
    await expect(dialog).toContainText('Declared http_default in config.json and added NEW_PROCESS with it.', {
      timeout: 120_000
    });
    expect(readProjectFile(studio.dir, CHAIN_FILE)).toContain('echo saved-first');
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(block(page, 'NEW_PROCESS')).toBeVisible();
    await expect(saveState(page)).toHaveText('2 unsaved files');
    await expect(inspector(page).getByRole('heading', { level: 2 }).first()).toHaveText('NEW_PROCESS');
  });
});

test.describe('the executor picker when the install fails', () => {
  test.use({ studioArgs: ['--offline'] });
  const unreachable = unreachableRegistryEnv();
  test.afterAll(() => unreachable.cleanup());
  useNpmEnv(() => unreachable.env);

  test('nothing is declared, the process keeps its executor, and the log says why', async ({ page, studio }) => {
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await selectBlock(page, 'CLOSE');
    await inspectorTab(page, 'Exec');
    const { select, list } = await openExecutorSelect(page);
    await list.getByRole('option', { name: /^HTTP/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Install HTTP as an executor' });
    await expect(dialog).toContainText('The official list shown is the bundled copy (offline).');
    await dialog.getByRole('button', { name: 'Install and use' }).click();
    await expect(dialog.getByText('failed', { exact: true })).toBeVisible({ timeout: 120_000 });
    await expect(dialog).toContainText('No network: npm could not reach the registry.');
    await expect(dialog).toContainText('Nothing was declared: CLOSE keeps its executor.');
    await expectNoAxeViolations(page, '[role="dialog"]');
    await expect(dialog.getByRole('log', { name: 'Output of the command' })).toContainText('runnerty add');
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(dialog).toHaveCount(0);
    await expectAllSaved(page);
    await expect(select).toHaveText('shell_default');
    expect(readProjectFile(studio.dir, 'config.json')).toBe(fixtureFile('config.json'));
    expect(readProjectFile(studio.dir, 'package.json')).not.toContain(HTTP);
  });
});
