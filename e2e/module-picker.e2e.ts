// End-to-end tests of the notifier and trigger pickers (the same flow as the executor picker, by module kind) and of
// installing a package outside the official list (from the Modules page and from a picker). npm, and the metadata
// the Studio reads before installing a package, are pointed at a fake registry on 127.0.0.1
// (e2e/support/fake-registry.ts): nothing is read from or installed from the real one.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { test, expect } from './support/fixtures.ts';
import { expectAllSaved, inspector, inspectorTab, openApp, openChain, saveState, selectBlock } from './support/app.ts';
import { startFakeRegistry, type FakePackage, type FakeRegistry } from './support/fake-registry.ts';
import { REPO, fixtureFile, readProjectFile } from './support/studio.ts';

const CHAIN_FILE = 'chains/retries-and-timeouts.json';
const MAIL = '@runnerty/notifier-mail';
const IMMEDIATE = '@runnerty/trigger-immediate';
const SFTP = '@acme/executor-sftp';
const PAD = 'acme-left-pad';

function schema(title: string, config: Record<string, unknown>, params: Record<string, unknown>) {
  return JSON.stringify({
    title,
    definitions: {
      config: { type: 'object', required: ['id', 'type'], properties: { id: {}, type: {}, ...config } },
      params: { type: 'object', required: ['id'], properties: { id: {}, ...params } }
    }
  });
}

/** Small stand-ins of the official modules: what the Studio reads of them (schema, sample). */
const FAKE_MAIL: FakePackage = {
  name: MAIL,
  version: '4.0.0-alpha.0',
  files: {
    'schema.json': schema(
      '@runnerty-notifier-mail',
      { password: { type: 'string' } },
      {
        to: { type: 'array' },
        subject: { type: 'string' },
        message: { type: 'string' }
      }
    ),
    'scaffold/config.json': JSON.stringify({
      notifiers: [{ id: 'mail_default', type: '@runnerty-notifier-mail', host: 'smtp.example.com', password: 'secret' }]
    })
  }
};
const FAKE_IMMEDIATE: FakePackage = {
  name: IMMEDIATE,
  version: '4.0.0-alpha.0',
  files: {
    'schema.json': schema('@runnerty-trigger-immediate', {}, {}),
    'scaffold/config.json': JSON.stringify({
      triggers: [{ id: 'immediate_default', type: '@runnerty-trigger-immediate' }]
    })
  }
};
/** A package outside the list that is a Runnerty executor. */
const FAKE_SFTP: FakePackage = {
  name: SFTP,
  version: '1.2.0',
  publishedAt: '2026-11-02T09:30:00.000Z',
  manifest: {
    description: 'Runs SFTP transfers for Runnerty',
    license: 'MIT',
    author: { name: 'Acme Ops', email: 'ops@example.com' },
    maintainers: [{ name: 'acme-ops', email: 'ops@example.com' }],
    repository: { type: 'git', url: 'git+https://example.com/acme/executor-sftp.git' },
    keywords: ['runnerty', 'executor', 'sftp'],
    // (no dependencies: npm would ask the fake registry for them)
    // npm runs it (setup.js does nothing): what the dialog warns about.
    scripts: { postinstall: 'node setup.js' }
  },
  files: {
    'setup.js': '// Nothing to set up.\n',
    'schema.json': schema('@acme-executor-sftp', { host: { type: 'string' } }, { command: { type: 'string' } }),
    'scaffold/config.json': JSON.stringify({
      executors: [{ id: 'sftp_default', type: '@acme-executor-sftp', host: 'sftp.example.com' }]
    })
  }
};
/** A name one letter away from the official scope. */
const FAKE_TYPO: FakePackage = {
  name: '@runerty/executor-shell',
  version: '4.0.0',
  manifest: { description: 'Shell', keywords: ['runnerty'] },
  files: {}
};
/** A package outside the list that is not a Runnerty module. */
const FAKE_PAD: FakePackage = {
  name: PAD,
  version: '2.0.1',
  manifest: { description: 'Pads strings on the left', license: 'ISC' },
  files: { 'index.js': 'module.exports = (s, n) => String(s).padStart(n);\n' }
};

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Axe on an open list or dialog (Radix hides the rest of the page from assistive technology while it is open). */
async function expectNoAxeViolations(page: Page, selector: string): Promise<void> {
  await page.waitForTimeout(250);
  const result = await new AxeBuilder({ page }).withTags(TAGS).include(selector).analyze();
  const found = result.violations
    // The declared modules are named by their id, and their hint (the module) is extra text, as in every select of
    // the app with hints.
    .filter(v => v.id !== 'label-content-name-mismatch')
    .flatMap(v => v.nodes.map(n => `${v.id}: ${n.target.join(' ')}`));
  expect(found).toEqual([]);
}

/** The npm_config_* variables of the Studio started by the next tests (its runnerty add and reads inherit them). */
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

async function saveAll(page: Page) {
  await page.keyboard.press('ControlOrMeta+S');
  const anyway = page.getByRole('dialog').getByRole('button', { name: 'Save anyway' });
  await expect(saveState(page).or(anyway)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expectAllSaved(page);
}

test.describe('the notifier and trigger pickers install an official module', () => {
  test.use({ studioArgs: ['--offline'] });
  let registry: FakeRegistry;
  test.beforeAll(async () => {
    registry = await startFakeRegistry([FAKE_MAIL, FAKE_IMMEDIATE]);
  });
  test.afterAll(async () => registry.close());
  useNpmEnv(() => registry.env);

  test('a notifier, from the Notify tab of a process', async ({ page, studio }) => {
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await selectBlock(page, 'FALLBACK');
    await inspectorTab(page, 'Notify');
    const select = inspector(page).getByRole('combobox', { name: 'Notifier' }).first();
    await select.click();
    const list = page.getByRole('listbox');
    await expect(list.getByRole('group', { name: 'Declared in config.json' })).toBeVisible();
    const official = list.getByRole('group', { name: 'Official, not installed' });
    await expect(official.getByRole('option', { name: /^Mail/ })).toBeVisible();
    // Only notifiers: no executor nor trigger is offered here; the installed console notifier is not offered again.
    await expect(official.getByRole('option', { name: /^HTTP/ })).toHaveCount(0);
    await expect(official.getByRole('option', { name: /^Console/ })).toHaveCount(0);
    await expect(list.getByRole('option', { name: /^Other npm package/ })).toBeVisible();
    await expectNoAxeViolations(page, '[role="listbox"]');

    await official.getByRole('option', { name: /^Mail/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Install Mail as a notifier' });
    await expect(dialog).toContainText(`This adds ${MAIL} as a dependency of the project.`);
    await expect(dialog).toContainText('uses it in this notification');
    await expectNoAxeViolations(page, '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Install and use' }).click();
    await expect(dialog).toContainText('Declared mail_default in config.json and used it in the notification.', {
      timeout: 120_000
    });
    await expect(dialog).toContainText('MAIL_PASSWORD');
    await expectNoAxeViolations(page, '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(dialog).toHaveCount(0);
    await expect(select).toBeFocused();
    await expect(select).toHaveText('mail_default');
    await expect(saveState(page)).toHaveText('2 unsaved files');
    expect(readProjectFile(studio.dir, 'config.json')).toBe(fixtureFile('config.json'));

    await saveAll(page);
    const config = JSON.parse(readProjectFile(studio.dir, 'config.json')) as { notifiers: unknown[] };
    expect(config.notifiers.at(-1)).toEqual({
      id: 'mail_default',
      type: '@runnerty-notifier-mail',
      host: 'smtp.example.com',
      password: '@ENV(MAIL_PASSWORD)'
    });
    expect(readProjectFile(studio.dir, CHAIN_FILE)).toContain('"id": "mail_default"');
  });

  test('a trigger, from the Starts tab of a chain that has none', async ({ page, studio }) => {
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await page.getByRole('button', { name: 'Chain settings' }).click();
    await inspectorTab(page, 'Starts');
    const add = inspector(page).getByRole('combobox', { name: 'Add trigger' });
    await add.click();
    const list = page.getByRole('listbox');
    await expect(list.getByRole('group', { name: 'Declared in config.json' })).toBeVisible();
    const official = list.getByRole('group', { name: 'Official, not installed' });
    await expect(official.getByRole('option', { name: /^Immediate/ })).toBeVisible();
    await expect(official.getByRole('option', { name: /^Mail/ })).toHaveCount(0);
    await expectNoAxeViolations(page, '[role="listbox"]');
    await official.getByRole('option', { name: /^Immediate/ }).click();

    const dialog = page.getByRole('dialog', { name: 'Install Immediate as a trigger' });
    await expect(dialog).toContainText('adds a trigger with it to RETRIES_AND_TIMEOUTS');
    // The demo has an HTTP server already: none is added.
    await expect(dialog).not.toContainText('general.servers');
    await dialog.getByRole('button', { name: 'Install and use' }).click();
    await expect(dialog).toContainText(
      'Declared immediate_default in config.json and added a trigger with it to RETRIES_AND_TIMEOUTS.',
      { timeout: 120_000 }
    );
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(inspector(page).getByRole('combobox', { name: 'Trigger', exact: true })).toHaveText(
      'immediate_default'
    );
    await expect(saveState(page)).toHaveText('2 unsaved files');

    await saveAll(page);
    const chain = JSON.parse(readProjectFile(studio.dir, CHAIN_FILE)) as { triggers: unknown[] };
    expect(chain.triggers).toEqual([{ id: 'immediate_default' }]);
  });
});

test.describe('a package outside the official list', () => {
  // Online (so the registry is read), with the list of official modules read from the repo's file: no network.
  test.use({ studioArgs: ['--catalog', path.join(REPO, 'catalog', 'modules.json')] });
  let registry: FakeRegistry;
  test.beforeAll(async () => {
    registry = await startFakeRegistry([FAKE_SFTP, FAKE_PAD, FAKE_TYPO]);
  });
  test.afterAll(async () => registry.close());
  useNpmEnv(() => registry.env);

  test('from the Modules page: shows what the registry says, asks for the name, installs it, then declares it', async ({
    page,
    studio,
    consoleErrors
  }) => {
    // The refusals below are answers of the server (400, 409, 404), shown in the dialog.
    consoleErrors.allow(/\/api\/modules\/package\b/);
    await openApp(page, studio, '/modules');
    const opener = page.getByRole('button', { name: 'Other npm package…' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Install an npm package' });
    // The warning is there from the start; nothing can be installed yet.
    await expect(dialog).toContainText('This package is not official');
    await expect(dialog).toContainText('which can run code from it on this machine, with your permissions');
    await expect(dialog).toContainText('package-lock.json');
    const install = dialog.getByRole('button', { name: 'Install', exact: true });
    await expect(install).toBeDisabled();
    await expectNoAxeViolations(page, '[role="dialog"]');

    // Refused by the server: a range, and an official module.
    const spec = dialog.getByRole('textbox', { name: 'Package' });
    await spec.fill('acme-left-pad@^2');
    await dialog.getByRole('button', { name: 'Look up' }).click();
    await expect(dialog).toContainText('no range, path, URL');
    await spec.fill('@runnerty/executor-http');
    await dialog.getByRole('button', { name: 'Look up' }).click();
    await expect(dialog).toContainText('@runnerty/executor-http is an official module');
    // A name close to an official one is flagged.
    await spec.fill('@runerty/executor-shell');
    await dialog.getByRole('button', { name: 'Look up' }).click();
    await expect(dialog).toContainText(
      'Its name is close to the official module @runnerty/executor-shell: check that it is the package you mean.'
    );
    await spec.fill('@acme/executor-none');
    await dialog.getByRole('button', { name: 'Look up' }).click();
    await expect(dialog).toContainText('@acme/executor-none is not in the npm registry');

    const asked = registry.requests.length;
    await spec.fill(SFTP);
    await dialog.getByRole('button', { name: 'Look up' }).click();
    const meta = dialog.getByRole('region', { name: `What the npm registry says of ${SFTP}` });
    await expect(meta).toContainText(`${SFTP}@1.2.0`);
    await expect(meta).toContainText('Runs SFTP transfers for Runnerty');
    await expect(meta).toContainText('MIT');
    await expect(meta).toContainText('Acme Ops');
    await expect(meta).toContainText('acme-ops');
    // Emails are not shown.
    await expect(meta).not.toContainText('ops@example.com');
    await expect(meta).toContainText('https://example.com/acme/executor-sftp');
    await expect(meta).toContainText('2026');
    await expect(meta).toContainText('postinstall: node setup.js');
    await expect(meta).toContainText('It looks like a Runnerty module');
    await expect(meta.locator('code', { hasText: 'runnerty add' })).toHaveText(
      `runnerty add ${SFTP}@1.2.0 --without_scaffold`
    );
    expect(registry.requests.slice(asked)).toEqual([`/${SFTP}`]);
    await expectNoAxeViolations(page, '[role="dialog"]');

    // The name typed must be the package's exactly.
    const confirm = dialog.getByRole('textbox', { name: `Type ${SFTP} to confirm` });
    await confirm.fill('@acme/executor-sft');
    await expect(install).toBeDisabled();
    await confirm.fill('@ACME/executor-sftp');
    await expect(install).toBeDisabled();
    await confirm.fill(SFTP);
    await expect(install).toBeEnabled();
    expect(readProjectFile(studio.dir, 'package.json')).not.toContain(SFTP);

    await install.click();
    await expect(dialog.getByRole('log', { name: 'Output of the command' })).toBeVisible();
    await expect(dialog).toContainText(`${SFTP} is installed and is a Runnerty executor module.`, {
      timeout: 120_000
    });
    expect(registry.requests.slice(asked).some(request => request.endsWith('.tgz'))).toBe(true);
    expect(JSON.parse(readProjectFile(studio.dir, 'package.json')).dependencies).toHaveProperty(SFTP);
    expect(readProjectFile(studio.dir, 'config.json')).toBe(fixtureFile('config.json'));
    await expectNoAxeViolations(page, '[role="dialog"]');

    // Declared like an official one: the declare form, from the module's sample.
    await dialog.getByRole('button', { name: 'Declare it' }).click();
    const declare = page.getByRole('dialog', { name: `Declare ${SFTP}` });
    await expect(declare).toContainText('sftp.example.com');
    await expect(declare.getByRole('textbox', { name: /^Id/ })).toHaveValue('sftp_default');
  });

  test('from the executor picker: a package that is not a Runnerty module is installed and nothing is declared', async ({
    page,
    studio
  }) => {
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await selectBlock(page, 'CLOSE');
    await inspectorTab(page, 'Exec');
    const select = inspector(page).getByRole('combobox', { name: 'Executor' });
    await select.click();
    await page
      .getByRole('listbox')
      .getByRole('option', { name: /^Other npm package/ })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Install an npm package as an executor' });
    await dialog.getByRole('textbox', { name: 'Package' }).fill(PAD);
    await dialog.getByRole('button', { name: 'Look up' }).click();
    await expect(dialog).toContainText('Nothing says it is a Runnerty module');
    await expect(dialog).toContainText('It declares no install script');
    const install = dialog.getByRole('button', { name: 'Install and use' });
    await expect(install).toBeDisabled();
    await dialog.getByRole('textbox', { name: `Type ${PAD} to confirm` }).fill(PAD);
    await install.click();
    await expect(dialog).toContainText(`${PAD} is installed, but it does not look like a Runnerty module`, {
      timeout: 120_000
    });
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(dialog).toHaveCount(0);
    await expect(select).toBeFocused();
    await expect(select).toHaveText('shell_default');
    await expectAllSaved(page);
    expect(JSON.parse(readProjectFile(studio.dir, 'package.json')).dependencies).toHaveProperty(PAD);
    expect(readProjectFile(studio.dir, 'config.json')).toBe(fixtureFile('config.json'));
  });
});

test.describe('a package outside the official list, offline', () => {
  test.use({ studioArgs: ['--offline'] });

  test('the registry is not read: the Studio says why', async ({ page, studio, consoleErrors }) => {
    consoleErrors.allow(/\/api\/modules\/package\b/);
    await openApp(page, studio, '/modules');
    await page.getByRole('button', { name: 'Other npm package…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Install an npm package' });
    await dialog.getByRole('textbox', { name: 'Package' }).fill(SFTP);
    await dialog.getByRole('button', { name: 'Look up' }).click();
    await expect(dialog).toContainText('--offline');
    await expect(dialog.getByRole('button', { name: 'Install', exact: true })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Other npm package…' })).toBeFocused();
  });
});
