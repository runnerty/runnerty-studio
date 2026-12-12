// End-to-end tests of the webhook wizard (Starts tab › Add webhook) on the demo fixture: on the server the demo
// already has, and on a new server (with the server trigger declared by the wizard). The call to copy names the
// env variables, never their values; "Try it now" runs the chain with the body as values and opens no port.
// npm is pointed at a fake registry (e2e/support/fake-registry.ts): @runnerty/trigger-server is a dependency of
// runnerty, so it is installed already and nothing is asked of the registry.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { expectAllSaved, inspector, inspectorTab, openChain, saveState } from './support/app.ts';
import { englishLeftovers, projectStrings } from './support/english.ts';
import { startFakeRegistry, type FakeRegistry } from './support/fake-registry.ts';
import { freePort, portIsOpen, readProjectFile, validate, writeProjectFile } from './support/studio.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const DEMO_KEY = 'change-me-demo-key';

/** axe on the open dialog, in both themes. */
async function axeDialog(page: Page, state: string, found: string[]): Promise<void> {
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.waitForTimeout(200);
    const result = await new AxeBuilder({ page }).withTags(TAGS).include('[role="dialog"]').analyze();
    for (const v of result.violations)
      found.push(`${theme} · ${state} · ${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
}

async function openWizard(page: Page, chain: string): Promise<Locator> {
  await page.getByRole('button', { name: 'Chain settings' }).click();
  await inspectorTab(page, 'Starts');
  await inspector(page).getByRole('button', { name: 'Add webhook…' }).click();
  const dialog = page.getByRole('dialog', { name: `Add a webhook to ${chain}` });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Every answer of the Studio server to the browser, to check that no value of the env file is in one. */
function recordAnswers(page: Page): () => Promise<string> {
  const bodies: Promise<string>[] = [];
  page.on('response', response => {
    // (JSON answers only: the event stream never ends)
    if (new URL(response.url()).pathname.startsWith('/api/') && response.headers()['content-type']?.includes('json'))
      bodies.push(response.text().catch(() => ''));
  });
  return async () => (await Promise.all(bodies)).join('\n');
}

test.describe('the webhook wizard', () => {
  test.use({ studioArgs: ['--offline'] });
  let registry: FakeRegistry;
  const saved: Record<string, string | undefined> = {};
  test.beforeAll(async () => {
    registry = await startFakeRegistry([]);
    for (const [key, value] of Object.entries(registry.env)) {
      saved[key] = process.env[key];
      process.env[key] = value;
    }
  });
  test.afterAll(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await registry.close();
  });

  test('on the server the demo has: route checked, key generated, the call names the env variables', async ({
    page,
    studio
  }) => {
    const answers = recordAnswers(page);
    const violations: string[] = [];
    await openChain(page, studio, 'WEBHOOK_NEW_ORDER');
    const dialog = await openWizard(page, 'WEBHOOK_NEW_ORDER');

    // 1. The server: the demo's `webhooks`, with its api key from the env file.
    await expect(dialog.getByRole('list', { name: 'Steps' }).getByRole('listitem').first()).toHaveAttribute(
      'aria-current',
      'step'
    );
    await expect(dialog.getByRole('combobox', { name: 'Server of general.servers' })).toContainText('webhooks');
    await expect(dialog).toContainText('read from WEBHOOK_APIKEY (header x-api-key)');
    await axeDialog(page, 'server', violations);
    await dialog.getByRole('button', { name: 'Next' }).click();

    // 2. The route: the one WEBHOOK_NEW_ORDER has is taken; a query is refused.
    await expect(dialog.getByRole('heading', { name: 'Route and method' })).toBeFocused();
    const pathField = dialog.getByRole('textbox', { name: 'Path' });
    await expect(pathField).toHaveValue('/webhook-new-order');
    await pathField.fill('/orders');
    await expect(dialog).toContainText('WEBHOOK_NEW_ORDER already listens on POST /orders of this server.');
    await expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
    await pathField.fill('/orders?x=1');
    await expect(pathField).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
    await pathField.fill('/orders-v2');
    await expect(dialog).toContainText('requests go to /hooks/orders-v2');
    await axeDialog(page, 'route', violations);
    await dialog.getByRole('button', { name: 'Next' }).click();

    // 3. The env values: both set (the demo's .env); a new key is generated on the server, never shown.
    const values = dialog.getByRole('list', { name: 'Names the server reads' });
    await expect(values.getByRole('listitem')).toHaveCount(2);
    await expect(values.getByRole('listitem').filter({ hasText: 'WEBHOOK_APIKEY' })).toContainText('set');
    await axeDialog(page, 'values', violations);
    await dialog.getByRole('button', { name: 'Generate a new key' }).click();
    await expect.poll(() => /WEBHOOK_APIKEY=(.*)/.exec(readProjectFile(studio.dir, '.env'))?.[1]).not.toBe(DEMO_KEY);
    const generated = /WEBHOOK_APIKEY=(.*)/.exec(readProjectFile(studio.dir, '.env'))?.[1] ?? '';
    expect(generated).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await dialog.getByRole('button', { name: 'Next' }).click();

    // 4. The review, then one unsaved change.
    await expect(dialog.getByRole('figure', { name: 'Trigger added to WEBHOOK_NEW_ORDER' })).toContainText(
      '"path": "/orders-v2"'
    );
    await expect(dialog.getByRole('figure', { name: 'Server added to general.servers' })).toHaveCount(0);
    await axeDialog(page, 'review', violations);
    await dialog.getByRole('button', { name: 'Add webhook' }).click();

    // The call: env names, never a value; the body from what the chain reads.
    const call = dialog.locator('pre').filter({ hasText: 'curl' });
    await expect(call).toContainText('curl -X POST "http://127.0.0.1:${WEBHOOK_PORT}/hooks/orders-v2"');
    await expect(call).toContainText('-H "x-api-key: $WEBHOOK_APIKEY"');
    await expect(call).toContainText('"order_id":""', { timeout: 30_000 });
    for (const name of ['customer_id', 'quantity', 'country', 'sku']) await expect(call).toContainText(`"${name}":`);
    await dialog.getByRole('textbox', { name: 'order_id', exact: true }).fill('A-9');
    await expect(call).toContainText('"order_id":"A-9"');
    await dialog.getByRole('button', { name: 'Copy' }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('$WEBHOOK_APIKEY');
    expect(copied).toContain('"order_id":"A-9"');
    await axeDialog(page, 'call', violations);
    expect(violations).toEqual([]);

    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(saveState(page)).toHaveText('1 unsaved file');
    await page.keyboard.press('ControlOrMeta+S');
    await expectAllSaved(page);
    const chain = JSON.parse(readProjectFile(studio.dir, 'chains/webhook-new-order.json')) as { triggers: unknown[] };
    expect(chain.triggers).toEqual([
      { id: 'server_default', server: { id: 'webhooks', path: '/orders', method: 'post' } },
      { id: 'server_default', server: { id: 'webhooks', path: '/orders-v2', method: 'post' } }
    ]);
    // No value of the env file reached the browser.
    const all = await answers();
    expect(all).not.toContain(DEMO_KEY);
    expect(all).not.toContain(generated);
    expect(await page.content()).not.toContain(generated);
    expect(registry.requests).toEqual([]);
  });

  test('on a new server, declaring the server trigger, then Try it now runs the chain with the body', async ({
    page,
    studio
  }) => {
    // A chain that reads one value, and a config that does not declare the server trigger yet.
    writeProjectFile(
      studio.dir,
      'chains/hello-hook.json',
      `${JSON.stringify(
        {
          id: 'HELLO_HOOK',
          processes: [
            {
              id: 'GREET',
              exec: {
                id: 'shell_default',
                command: 'echo "hello $NAME"',
                env: { NAME: '@REQUIRED(@GV(name), name)' }
              }
            }
          ]
        },
        null,
        2
      )}\n`
    );
    const plan = JSON.parse(readProjectFile(studio.dir, 'plan.json')) as { chains: unknown[] };
    plan.chains.push({ chain_path: 'chains/hello-hook.json' });
    writeProjectFile(studio.dir, 'plan.json', `${JSON.stringify(plan, null, 2)}\n`);
    const config = readProjectFile(studio.dir, 'config.json');
    writeProjectFile(
      studio.dir,
      'config.json',
      config.replace(',\n    { "id": "server_default", "type": "@runnerty-trigger-server" }', '')
    );
    expect(readProjectFile(studio.dir, 'config.json')).not.toContain('server_default');
    const answers = recordAnswers(page);
    const violations: string[] = [];

    await openChain(page, studio, 'HELLO_HOOK');
    const dialog = await openWizard(page, 'HELLO_HOOK');
    await dialog.getByRole('radio', { name: 'Create a new server' }).click();
    await expect(dialog.getByRole('figure', { name: 'The new server' })).toContainText(
      '"apikey": "@ENV(HOOKS_APIKEY)"'
    );
    await expect(dialog).toContainText('config.json does not declare the server trigger yet');
    await axeDialog(page, 'new server', violations);
    await dialog.getByRole('button', { name: 'Next' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Path' })).toHaveValue('/hello-hook');
    await dialog.getByRole('button', { name: 'Next' }).click();

    // The port and the key go to the env file: typed (the port) and generated (the key).
    const port = await freePort();
    const portField = dialog.getByRole('textbox', { name: 'Value of HOOKS_PORT' });
    await portField.fill(String(port));
    await portField.press('Enter');
    await dialog.getByRole('button', { name: 'Generate a key' }).click();
    const values = dialog.getByRole('list', { name: 'Names the server reads' });
    await expect(values.getByRole('listitem').filter({ hasText: 'HOOKS_APIKEY' })).toContainText('set');
    await expect(values.getByRole('listitem').filter({ hasText: 'HOOKS_PORT' })).toContainText('set');
    const env = readProjectFile(studio.dir, '.env');
    expect(env).toContain(`HOOKS_PORT=${port}`);
    const key = /HOOKS_APIKEY=(.*)/.exec(env)?.[1] ?? '';
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await axeDialog(page, 'values set', violations);
    await dialog.getByRole('button', { name: 'Next' }).click();

    await expect(dialog.getByRole('figure', { name: 'Server added to general.servers' })).toContainText(
      '"id": "hooks"'
    );
    await expect(dialog.getByRole('figure', { name: 'Trigger declared in config.json' })).toContainText(
      '"id": "server_default"'
    );
    await dialog.getByRole('button', { name: 'Add webhook' }).click();
    await expect(dialog.getByRole('heading', { name: 'Call it' })).toBeFocused();
    const call = dialog.locator('pre').filter({ hasText: 'curl' });
    await expect(call).toContainText('curl -X POST "http://127.0.0.1:${HOOKS_PORT}/hooks/hello-hook"');
    await expect(call).toContainText('-H "x-api-key: $HOOKS_APIKEY"');
    await expect(dialog).toContainText('It reads HOOKS_PORT, HOOKS_APIKEY from your shell');
    // (the chain is not on disk yet: its reads come once it is saved)
    await dialog.getByRole('radio', { name: 'JSON' }).click();
    const json = dialog.getByRole('textbox', { name: 'Custom values' });
    await json.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('{ "name": "Ada" }');
    await expect(call).toContainText(`-d '{"name":"Ada"}'`);
    await axeDialog(page, 'call', violations);
    expect(violations).toEqual([]);

    // Try it now: saved first, then a forced run with the body as custom values.
    const started = page.waitForRequest(
      request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/runs'
    );
    await dialog.getByRole('button', { name: 'Save and try it now' }).click();
    expect((await started).postDataJSON()).toEqual({ chain: 'HELLO_HOOK', customValues: { name: 'Ada' } });
    await expect(dialog).toHaveCount(0);
    const panel = page.getByRole('tabpanel', { name: 'Run' });
    await expect(panel.getByText('Took', { exact: true })).toBeVisible({ timeout: 90_000 });
    await expect(panel.getByText(/^Ended$/).first()).toBeVisible();
    // No port was opened: the run moved the server to a socket.
    expect(await portIsOpen(port)).toBe(false);

    await expectAllSaved(page);
    const saved = JSON.parse(readProjectFile(studio.dir, 'config.json')) as {
      general: { servers: { id: string }[] };
      triggers: { id: string }[];
    };
    expect(saved.general.servers.map(server => server.id)).toEqual(['webhooks', 'hooks']);
    expect(saved.triggers.map(trigger => trigger.id)).toContain('server_default');
    expect(JSON.parse(readProjectFile(studio.dir, 'chains/hello-hook.json')).triggers).toEqual([
      { id: 'server_default', server: { id: 'hooks', path: '/hello-hook', method: 'post' } }
    ]);
    // Nothing was asked of the registry (the test's own runnerty below checks for updates there).
    expect(registry.requests).toEqual([]);
    const check = await validate(studio.dir);
    expect(check.diagnostics.filter(d => d.level === 'error')).toEqual([]);
    // The key never reached the browser; the run's log is the chain's.
    expect(await answers()).not.toContain(key);
    expect(readFileSync(path.join(studio.dir, '.env'), 'utf8')).toContain(`HOOKS_APIKEY=${key}`);
  });
});

test.describe('the webhook wizard in Spanish', () => {
  test.use({ locale: 'es-ES', studioArgs: ['--offline'] });

  test('no English left, and axe finds nothing, in each step', async ({ page, studio }) => {
    const allowed = projectStrings(studio.dir);
    const leftovers: string[] = [];
    const violations: string[] = [];
    const check = async (state: string) => {
      await page.waitForTimeout(300);
      for (const left of await englishLeftovers(page, allowed))
        leftovers.push(`${state} · ${left.where}: «${left.text}» (${left.words.join(', ')})`);
      await axeDialog(page, state, violations);
    };
    await page.goto(`${studio.base}/?token=${studio.token}`);
    await expect(page.getByRole('status').filter({ hasText: /^Todo guardado$/ })).toBeVisible({ timeout: 30_000 });
    await page.goto(`${studio.base}/chains/WEBHOOK_NEW_ORDER`);
    await expect(page.getByRole('heading', { level: 1, name: 'WEBHOOK_NEW_ORDER', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await inspectorTab(page, 'Arranque');
    await inspector(page).getByRole('button', { name: 'Añadir webhook…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Añadir un webhook a WEBHOOK_NEW_ORDER' });
    await check('servidor');
    await dialog.getByRole('radio', { name: 'Crear un servidor nuevo' }).click();
    await check('servidor nuevo');
    await dialog.getByRole('button', { name: 'Siguiente' }).click();
    await check('ruta');
    await dialog.getByRole('button', { name: 'Siguiente' }).click();
    await check('valores');
    await dialog.getByRole('button', { name: 'Siguiente' }).click();
    await check('revisión');
    // Hold the response so axe checks the loading state even on a fast machine.
    const reads = Promise.withResolvers<void>();
    await page.route('**/api/chains/WEBHOOK_NEW_ORDER/reads', async route => {
      await reads.promise;
      await route.continue();
    });
    const loading = dialog.getByRole('status', { name: 'Leyendo qué lee la cadena' });
    try {
      await dialog.getByRole('button', { name: 'Añadir webhook' }).click();
      await expect(loading).toBeVisible();
      await check('cargando valores');
    } finally {
      reads.resolve();
    }
    await expect(loading).toBeHidden();
    await expect(dialog.locator('pre').filter({ hasText: 'curl' })).toContainText('$HOOKS_APIKEY');
    await check('llamada');
    expect(leftovers).toEqual([]);
    expect(violations).toEqual([]);
  });
});
