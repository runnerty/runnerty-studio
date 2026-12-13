// End-to-end tests of the write-only env file: the Environment page (create .env from .env.example, fill in a
// value, change it, a refused value, .gitignore and .env.example, each change previewed first), the last step of
// declaring a module (the @ENV names it reads, filled in the same dialog), and the Environment page in Spanish
// (no English left, axe in both themes). A value is typed once and must never come back from the server.
import { rmSync, statSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Response } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { expectAllSaved, openApp, saveState } from './support/app.ts';
import { englishLeftovers, projectStrings } from './support/english.ts';
import { readProjectFile, startStudio, writeProjectFile } from './support/studio.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** The ⓘ next to the title of the page, which holds what the page says about itself. */
function pageInfo(page: Page) {
  return page.getByRole('main').locator('header').first().getByRole('button', { name: 'About Environment' });
}

/** Every answer of /api the page gets (the event stream aside), to check that a value never comes back. */
function collectAnswers(page: Page): () => Promise<string> {
  const answers: Response[] = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.pathname.startsWith('/api/') && url.pathname !== '/api/events') answers.push(response);
  });
  return async () => (await Promise.all(answers.map(answer => answer.text().catch(() => '')))).join('\n');
}

async function expectNoAxeViolations(page: Page, selector?: string): Promise<void> {
  await page.waitForTimeout(250);
  const builder = new AxeBuilder({ page }).withTags(TAGS);
  const result = await (selector ? builder.include(selector) : builder).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

const envMode = (dir: string) => statSync(path.join(dir, '.env')).mode & 0o777;

test.describe('the Environment page', () => {
  test.use({ studioArgs: ['--offline'] });

  test('creates .env from the example, fills in and changes values, never showing them', async ({
    page,
    studio,
    consoleErrors
  }) => {
    // The refused value below is a 400 answer.
    consoleErrors.allow(/status of 400 .*\/api\/env\/value/);
    const SECRET = 'pa ss#word $1 «ü»';
    rmSync(path.join(studio.dir, '.env'));
    const answers = collectAnswers(page);
    await openApp(page, studio, '/environment');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Environment' })).toBeVisible();
    await expect(
      main.getByText('.env does not exist yet: saving a value creates it, readable by you only.')
    ).toBeVisible();
    await expect(
      main.getByText('The project has no .gitignore: .env and its values could end up in version control.')
    ).toBeVisible();
    await expectNoAxeViolations(page);

    // Create from .env.example: a preview first; the example's values only when asked, and never shown.
    const create = main.getByRole('button', { name: 'Create from .env.example…' });
    await create.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Names from .env.example to .env' })).toBeVisible();
    const lines = dialog.getByRole('list', { name: 'Lines added to .env' });
    await expect(lines).toContainText('MYSQL_PASSWORD=');
    await expect(lines).not.toContainText('value of .env.example');
    await dialog.getByRole('checkbox', { name: 'Copy the values of .env.example too' }).click();
    await expect(lines.getByText('value of .env.example').first()).toBeVisible();
    await expect(lines).not.toContainText('change-me-demo-key');
    await expectNoAxeViolations(page, '[role="dialog"]');
    await dialog.getByRole('checkbox', { name: 'Copy the values of .env.example too' }).click();
    await expect(lines).not.toContainText('value of .env.example');
    await dialog.getByRole('button', { name: 'Create .env' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(create).toHaveCount(0);
    expect(envMode(studio.dir)).toBe(0o600);
    expect(readProjectFile(studio.dir, '.env')).toContain('MYSQL_PASSWORD=\n');
    expect(readProjectFile(studio.dir, '.env')).not.toContain('change-me-demo-key');
    await expect(main.getByText('7 names the project reads have no value: fill them in below.')).toBeVisible();

    // Fill in a value: written at once, the field empties and the row says "set"; the focus goes to "Change value".
    const field = main.getByRole('textbox', { name: 'Value of MYSQL_PASSWORD' });
    await expect(field).toHaveAttribute('type', 'password');
    await field.fill(SECRET);
    await field.press('Enter');
    const change = main.getByRole('button', { name: 'Change value of MYSQL_PASSWORD' });
    await expect(change).toBeFocused();
    await expect(main.getByText('6 names the project reads have no value: fill them in below.')).toBeVisible();
    await expect.poll(() => readProjectFile(studio.dir, '.env')).toContain(`MYSQL_PASSWORD='${SECRET}'\n`);
    // Not a change of the draft: nothing to save, nothing to undo.
    await expectAllSaved(page);
    expect(await page.content()).not.toContain('pa ss#word');

    // Change it: in place, one line.
    await change.click();
    const again = main.getByRole('textbox', { name: 'Value of MYSQL_PASSWORD' });
    await expect(again).toBeFocused();
    await expect(again).toHaveValue('');
    await again.fill('second-value');
    await main
      .getByRole('row', { name: /MYSQL_PASSWORD/ })
      .getByRole('button', { name: 'Save', exact: true })
      .click();
    await expect(change).toBeFocused();
    await expect.poll(() => readProjectFile(studio.dir, '.env')).toContain('MYSQL_PASSWORD=second-value\n');
    expect(readProjectFile(studio.dir, '.env')).not.toContain('pa ss#word');

    // A value dotenv cannot read back is refused, with the reason and not the value.
    const user = main.getByRole('textbox', { name: 'Value of MYSQL_USER' });
    await user.fill(`a'b\`c"d`);
    await user.press('Enter');
    await expect(main.getByRole('alert')).toContainText('three kinds of quote');
    await expect(user).toHaveAttribute('aria-invalid', 'true');
    expect(readProjectFile(studio.dir, '.env')).toContain('MYSQL_USER=\n');

    // A variable the project does not read yet.
    await main.getByRole('button', { name: 'New variable' }).click();
    await main.getByRole('textbox', { name: 'Name of the new variable' }).fill('LOCAL_TOKEN');
    await main.getByRole('textbox', { name: 'Value of LOCAL_TOKEN' }).fill('local-token-value');
    await main.getByRole('textbox', { name: 'Value of LOCAL_TOKEN' }).press('Enter');
    await expect(main.getByRole('row', { name: /LOCAL_TOKEN/ })).toContainText('Not read by the project files.');
    expect(readProjectFile(studio.dir, '.env')).toContain('LOCAL_TOKEN=local-token-value\n');

    // .env.example gets the new name, never its value.
    await main.getByRole('button', { name: 'Update .env.example…' }).click();
    await expect(dialog.getByRole('list', { name: 'Lines added to .env.example' })).toHaveText('LOCAL_TOKEN=');
    await expectNoAxeViolations(page, '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Add to .env.example' }).click();
    await expect(dialog).toHaveCount(0);
    expect(readProjectFile(studio.dir, '.env.example').endsWith('LOCAL_TOKEN=\n')).toBe(true);
    expect(readProjectFile(studio.dir, '.env.example')).not.toContain('local-token-value');

    // .gitignore: previewed, created, and the warning is gone.
    const gitignore = main.getByRole('button', { name: 'Add .env to .gitignore…' });
    await gitignore.click();
    await expect(dialog.getByRole('list', { name: 'Lines added to .gitignore' })).toHaveText('.env');
    await dialog.getByRole('button', { name: 'Create .gitignore' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(gitignore).toHaveCount(0);
    expect(readProjectFile(studio.dir, '.gitignore')).toBe('.env\n');

    await expectNoAxeViolations(page);
    // No answer of the server carried a value typed here.
    const all = await answers();
    for (const value of [SECRET, 'second-value', 'local-token-value']) expect(all).not.toContain(value);
  });

  test('does not name --env-file when it was not given', async ({ page, studio }) => {
    await openApp(page, studio, '/environment');
    // What the page says about its values is behind the ⓘ of its title.
    await pageInfo(page).click();
    const about = page.getByRole('dialog', { name: 'About Environment' });
    await expect(
      about.getByText('Fields are write only: a value is never shown again.', { exact: false })
    ).toBeVisible();
    await expect(about.getByText('given with --env-file')).toHaveCount(0);
  });
});

test.describe('the env file given at start', () => {
  test.use({ studioArgs: ['--offline'] });

  test('is named on the Environment page, and written', async ({ page, studio }) => {
    // A Studio of its own on the same copy, given its env file. (An absolute path: node itself also looks at a
    // `--env-file` of the command line, from the folder it starts in.)
    const own = await startStudio(studio.dir, ['--offline', `--env-file=${path.join(studio.dir, '.env')}`]);
    try {
      await openApp(page, own, '/environment');
      const main = page.getByRole('main');
      await pageInfo(page).click();
      await expect(
        page
          .getByRole('dialog', { name: 'About Environment' })
          .getByText(/Values are written to .env, the env file given with --env-file/)
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await main.getByRole('button', { name: 'Change value of WEBHOOK_PORT' }).click();
      await main.getByRole('textbox', { name: 'Value of WEBHOOK_PORT' }).fill('9099');
      await main.getByRole('textbox', { name: 'Value of WEBHOOK_PORT' }).press('Enter');
      await expect.poll(() => readProjectFile(studio.dir, '.env')).toContain('WEBHOOK_PORT=9099\n');
    } finally {
      await page.goto('about:blank');
      await own.stop({ keepDir: true });
    }
  });
});

test.describe('declaring a module', () => {
  test.use({ studioArgs: ['--offline'] });

  test('asks for the values its declaration reads, in the same dialog', async ({ page, studio }) => {
    const before = readProjectFile(studio.dir, '.env');
    writeProjectFile(studio.dir, '.env', before.replace(/^MYSQL_PASSWORD=.*\n/m, ''));
    const answers = collectAnswers(page);
    await openApp(page, studio, '/config#executors');
    const add = page.getByRole('main').getByRole('button', { name: 'Add executor' }).first();
    await add.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Module' }).click();
    await page.getByRole('option', { name: /^mysql/ }).click();
    await expect(dialog.getByText(/No value in the env file yet: MYSQL_PASSWORD\./)).toBeVisible();
    await dialog.getByRole('button', { name: 'Declare', exact: true }).click();

    // The last step: the names without a value, each with its field; the first one has the focus.
    await expect(dialog.getByRole('heading', { name: /^Connect mysql_default/ })).toBeVisible();
    const field = dialog.getByRole('textbox', { name: 'Value of MYSQL_PASSWORD' });
    await expect(field).toBeFocused();
    await expectNoAxeViolations(page, '[role="dialog"]');
    await field.fill('db-secret-42');
    await field.press('Enter');
    await expect(dialog.getByRole('heading', { name: 'Every value its declaration reads is set' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Change value of MYSQL_PASSWORD' })).toBeFocused();
    await expect.poll(() => readProjectFile(studio.dir, '.env')).toContain('MYSQL_PASSWORD=db-secret-42\n');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(add).toBeFocused();

    // The declaration is a draft (unsaved); the value went to .env at once.
    await expect(saveState(page)).toHaveText('1 unsaved file');
    expect(readProjectFile(studio.dir, 'config.json')).not.toContain('mysql_default');
    expect(await answers()).not.toContain('db-secret-42');
  });
});

test.describe('the Environment page in Spanish', () => {
  test.use({ locale: 'es-ES', studioArgs: ['--offline'] });

  test('no English left, and axe finds nothing, with names to fill in and each dialog', async ({ page, studio }) => {
    rmSync(path.join(studio.dir, '.env'));
    const allowed = projectStrings(studio.dir);
    const leftovers: string[] = [];
    const violations: string[] = [];
    const check = async (state: string, selector?: string) => {
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(300);
      for (const left of await englishLeftovers(page, allowed))
        leftovers.push(`${state} · ${left.where}: «${left.text}» (${left.words.join(', ')})`);
      for (const theme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.waitForTimeout(150);
        const builder = new AxeBuilder({ page }).withTags(TAGS);
        const result = await (selector ? builder.include(selector) : builder).analyze();
        for (const v of result.violations)
          violations.push(`${theme} · ${state} · ${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
      }
      await page.emulateMedia({ colorScheme: 'dark' });
    };

    await page.goto(`${studio.base}/?token=${studio.token}`);
    await expect(page.getByRole('status').filter({ hasText: /^Todo guardado$/ })).toBeVisible({ timeout: 30_000 });
    await page.goto(`${studio.base}/environment`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Entorno' })).toBeVisible();
    await expect(main.getByText('.env aún no existe: guardar un valor lo crea, legible solo por ti.')).toBeVisible();
    await check('Entorno sin .env');

    await main.getByRole('button', { name: 'Crear desde .env.example…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: 'Copiar también los valores de .env.example' }).click();
    await expect(dialog.getByText('valor de .env.example').first()).toBeVisible();
    await check('Crear desde .env.example', '[role="dialog"]');
    await dialog.getByRole('checkbox', { name: 'Copiar también los valores de .env.example' }).click();
    await dialog.getByRole('button', { name: 'Crear .env' }).click();
    await expect(dialog).toHaveCount(0);

    const field = main.getByRole('textbox', { name: 'Valor de MYSQL_PASSWORD' });
    await field.fill('secreto');
    await field.press('Enter');
    await expect(main.getByRole('button', { name: 'Cambiar valor de MYSQL_PASSWORD' })).toBeFocused();
    await main.getByRole('button', { name: 'Variable nueva' }).click();
    await main.getByRole('textbox', { name: 'Nombre de la variable nueva' }).fill('LOCAL_TOKEN');
    await check('Entorno con valores por rellenar');
    await main.getByRole('textbox', { name: 'Valor de LOCAL_TOKEN' }).fill('local');
    await main.getByRole('textbox', { name: 'Valor de LOCAL_TOKEN' }).press('Enter');
    await expect(main.getByRole('button', { name: 'Cambiar valor de LOCAL_TOKEN' })).toBeVisible();

    await main.getByRole('button', { name: 'Actualizar .env.example…' }).click();
    await expect(dialog.getByRole('heading', { name: 'Actualizar .env.example' })).toBeVisible();
    await check('Actualizar .env.example', '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();

    await main.getByRole('button', { name: 'Añadir .env a .gitignore…' }).click();
    await expect(dialog.getByRole('list', { name: 'Líneas añadidas a .gitignore' })).toHaveText('.env');
    await check('.gitignore', '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();

    expect(leftovers, 'English on a Spanish screen').toEqual([]);
    expect(violations, 'axe violations').toEqual([]);
  });
});
