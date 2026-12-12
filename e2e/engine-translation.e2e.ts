// End-to-end tests of translating what runnerty says (lib/engine-translation.ts). The browser's Translator API
// is replaced by a stand-in (an automated Chrome cannot download its model), so these tests pin the Studio's part:
// the button only where the API is, the text marked as English and its code as not to be translated, the code
// coming back exactly as runnerty wrote it (also when a translation loses the marks), the choice kept across
// reloads, Show original, and a download that can be stopped.
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { openApp } from './support/app.ts';
import { fixtureFile, validate, writeProjectFile } from './support/studio.ts';

/** Problems, in Spanish, once the documents are loaded. */
async function openProblemsEs(page: Page, studio: { base: string; token: string }): Promise<void> {
  const loaded = page.getByRole('status').filter({ hasText: /^(Todo guardado|\d+ ficheros? sin guardar)$/ });
  await page.goto(`${studio.base}/?token=${studio.token}`);
  await expect(loaded).toBeVisible({ timeout: 30_000 });
  await page.goto(`${studio.base}/problems`);
  await expect(loaded).toBeVisible({ timeout: 30_000 });
}

const ORDERS_FILE = 'chains/orders-pipeline.json';

/** A condition-ignored warning: its message names `@GV(CHAIN_ID)` and quotes JSON. */
async function plantWarning(dir: string): Promise<void> {
  const original = fixtureFile(ORDERS_FILE);
  const anchor = '"id": "RECORD_RUN",\n      "depends_process": ["REPORT"],';
  expect(original).toContain(anchor);
  writeProjectFile(
    dir,
    ORDERS_FILE,
    original.replace(
      anchor,
      `${anchor}\n      "when": { "@OUT(GET_PENDING, count)": { "$gt": 0 }, "@GV(CHAIN_ID)": { "$eq": "ORDERS_PIPELINE" } },`
    )
  );
  const planted = await validate(dir);
  expect(planted.diagnostics.filter(d => d.code === 'condition-ignored')).toHaveLength(1);
}

type Mode = 'keeps-marks' | 'loses-marks' | 'never-ready';

/** A stand-in for the browser's Translator: "translates" by prefixing ES·, keeping (or losing) the marks. */
async function fakeTranslator(page: Page, mode: Mode): Promise<void> {
  await page.addInitScript(mode => {
    // The model stays downloaded across reloads, as in the browser.
    const isReady = (): boolean => window.localStorage.getItem('fake-translator-model') === 'yes';
    (globalThis as Record<string, unknown>).Translator = {
      availability: async () => (isReady() ? 'available' : 'downloadable'),
      create: (options: { monitor?: (m: EventTarget) => void; signal?: AbortSignal }) => {
        const monitor = new EventTarget();
        options.monitor?.(monitor);
        if (mode === 'never-ready')
          return new Promise((_, reject) =>
            options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
          );
        monitor.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 1 }));
        window.localStorage.setItem('fake-translator-model', 'yes');
        return Promise.resolve({
          translate: async (text: string) =>
            mode === 'loses-marks' && /\[\d+\]/.test(text) ? `ES· ${text.replace(/\[\d+\]/g, '')}` : `ES· ${text}`
        });
      }
    };
  }, mode);
}

function problemsList(page: Page) {
  return page.getByRole('main').locator('li').filter({ hasText: 'condition-ignored' }).first();
}

test.describe('translating what runnerty says', () => {
  test.use({ locale: 'es-ES' });

  test('translates the messages, keeps the code as it is, and is kept across a reload', async ({ page, studio }) => {
    await plantWarning(studio.dir);
    await fakeTranslator(page, 'keeps-marks');
    await openProblemsEs(page, studio);
    const row = problemsList(page);
    await expect(row).toBeVisible({ timeout: 30_000 });

    // Before: English, its code marked as not to be translated.
    const message = row.locator('span[lang="en"]').first();
    await expect(message).toBeVisible();
    await expect(message.locator('[translate="no"]').filter({ hasText: '@GV(CHAIN_ID)' }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Traducir' }).click();
    await expect(page.getByRole('button', { name: 'Ver original' })).toHaveAttribute('aria-pressed', 'true');
    const translated = row.locator('span[lang="es"]').first();
    await expect(translated).toContainText('ES·');
    // The code is back, whole, and still marked.
    await expect(translated.locator('[translate="no"]').filter({ hasText: '@GV(CHAIN_ID)' }).first()).toBeVisible();
    expect(await translated.innerText()).not.toMatch(/\[\d+\]/);

    await page.reload();
    await expect(page.getByRole('button', { name: 'Ver original' })).toBeVisible({ timeout: 30_000 });
    await expect(problemsList(page).locator('span[lang="es"]').first()).toContainText('ES·');

    await page.getByRole('button', { name: 'Ver original' }).click();
    await expect(page.getByRole('button', { name: 'Traducir' })).toBeVisible();
    await expect(problemsList(page).locator('span[lang="es"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('studio.translateEngine'))).toBeNull();
  });

  test('when a translation loses the marks, each piece of prose is translated alone and the code stays', async ({
    page,
    studio
  }) => {
    await plantWarning(studio.dir);
    await fakeTranslator(page, 'loses-marks');
    await openProblemsEs(page, studio);
    await expect(problemsList(page)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Traducir' }).click();
    const translated = problemsList(page).locator('span[lang="es"]').first();
    await expect(translated).toContainText('ES·');
    await expect(translated.locator('[translate="no"]').filter({ hasText: '@GV(CHAIN_ID)' }).first()).toBeVisible();
  });

  test('a download that never ends can be stopped, and the messages stay in English', async ({ page, studio }) => {
    await plantWarning(studio.dir);
    await fakeTranslator(page, 'never-ready');
    await openProblemsEs(page, studio);
    await expect(problemsList(page)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Traducir' }).click();
    const preparing = page.getByRole('button', { name: /Preparando|Descargando/ });
    await expect(preparing).toHaveAttribute('aria-busy', 'true');
    await preparing.click();
    await expect(page.getByRole('button', { name: 'Traducir' })).toBeVisible();
    await expect(problemsList(page).locator('span[lang="es"]')).toHaveCount(0);
  });

  test('there is no button where the browser has no Translator API', async ({ page, studio }) => {
    await plantWarning(studio.dir);
    await page.addInitScript(() => {
      delete (globalThis as Record<string, unknown>).Translator;
    });
    await openProblemsEs(page, studio);
    await expect(problemsList(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Traducir' })).toHaveCount(0);
  });
});

test('there is no button with the Studio in English', async ({ page, studio }) => {
  await plantWarning(studio.dir);
  await fakeTranslator(page, 'keeps-marks');
  await openApp(page, studio, '/problems');
  await expect(page.getByRole('main').locator('li').filter({ hasText: 'condition-ignored' }).first()).toBeVisible({
    timeout: 30_000
  });
  await expect(page.getByRole('button', { name: 'Translate' })).toHaveCount(0);
});
