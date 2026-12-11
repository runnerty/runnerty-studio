// End-to-end tests of the languages (phase 5): the setting (System / English / Español) in the sidebar and the
// command palette, kept across reloads; System following the browser's languages; `<html lang>` set by the
// blocking script of <head> before the first paint; the shell in Spanish (sidebar, top bar, palette, shortcuts, a
// toast, an announcement, the document title); dates of the Overview in Spanish; a page that is not translated
// yet working in English inside the Spanish shell; and axe on a few states in Spanish. The other suites pin
// `locale: 'en-US'` (playwright.config.ts) and test English.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { openApp, saveState } from './support/app.ts';
import projectMessages from '../src/web/i18n/messages/en/project.ts';

function sidebar(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Studio' });
}

/** The radio of a language in the sidebar: `Sistema` / `System`, `English`, `Español`. */
function languageRadio(page: Page, group: 'Idioma' | 'Language', name: string): Locator {
  return sidebar(page).getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true });
}

function stored(page: Page): Promise<string | null> {
  return page.evaluate(() => window.localStorage.getItem('studio.language'));
}

function announcer(page: Page): Locator {
  return page.locator('[data-announcer]');
}

/** "Todo guardado" or "N ficheros sin guardar": the top bar once the documents are loaded, in Spanish. */
function saveStateEs(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /^(Todo guardado|\d+ ficheros? sin guardar)$/ });
}

async function openAppEs(page: Page, studio: { base: string; token: string }, path = '/'): Promise<void> {
  await page.goto(`${studio.base}/?token=${studio.token}`);
  await expect(saveStateEs(page)).toBeVisible({ timeout: 30_000 });
  if (path !== '/') {
    await page.goto(`${studio.base}${path}`);
    await expect(saveStateEs(page)).toBeVisible({ timeout: 30_000 });
  }
}

/** A chain page, in-app (keeps the session), once its heading is there. */
async function openChainEs(page: Page, studio: { base: string }, chain: string): Promise<void> {
  await page.goto(`${studio.base}/chains/${chain}`);
  await expect(saveStateEs(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: chain, exact: true })).toBeVisible();
}

test.describe('a browser in Spanish', () => {
  test.use({ locale: 'es-ES' });

  test('System follows the browser; the setting is kept across reloads and changes at once', async ({
    page,
    studio
  }) => {
    await openAppEs(page, studio);
    // Nothing chosen: System, and the browser asks for Spanish.
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(languageRadio(page, 'Idioma', 'Sistema')).toHaveAttribute('aria-checked', 'true');
    await expect(sidebar(page).getByRole('link', { name: 'Resumen', exact: true })).toBeVisible();
    expect(await stored(page)).toBeNull();

    // English, chosen: at once, without a reload, and said in English.
    await languageRadio(page, 'Idioma', 'English').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(sidebar(page).getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
    await expect(saveState(page)).toHaveText('All saved');
    await expect(announcer(page)).toHaveText('Language: English');
    expect(await stored(page)).toBe('en');
    await page.reload();
    await expect(saveState(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(languageRadio(page, 'Language', 'English')).toHaveAttribute('aria-checked', 'true');

    // Back to System from the command palette, found by the Spanish word in the English page.
    await page.keyboard.press('ControlOrMeta+K');
    await page.keyboard.type('idioma');
    await expect(page.getByRole('option', { name: /Language: System/ })).toBeVisible();
    await page.getByRole('option', { name: /Language: System/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(announcer(page)).toHaveText('Idioma: Sistema (Español)');
    expect(await stored(page)).toBeNull();
    await expect(languageRadio(page, 'Idioma', 'Sistema')).toHaveAttribute('aria-checked', 'true');
  });

  test('the shell is in Spanish: sidebar, top bar, palette, shortcuts, a toast, the title', async ({
    page,
    studio
  }) => {
    await openAppEs(page, studio);
    for (const name of ['Resumen', 'Cadenas', 'Mapa', 'Programación', 'Planificador', 'Ejecuciones', 'Configuración'])
      await expect(sidebar(page).getByRole('link', { name, exact: true })).toBeVisible();
    await expect(sidebar(page).getByRole('navigation', { name: 'Principal' })).toBeVisible();
    await expect(sidebar(page).getByRole('button', { name: 'Nueva cadena', exact: true })).toBeVisible();
    await expect(sidebar(page).getByRole('radiogroup', { name: 'Tema' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Ruta de navegación' })).toContainText('Resumen');

    // The command palette.
    await page.keyboard.press('ControlOrMeta+K');
    const search = page.getByRole('combobox', { name: 'Buscar cadenas, procesos, pantallas y acciones' });
    await expect(search).toBeFocused();
    await expect(page.getByRole('option', { name: /Nueva cadena…/ })).toBeVisible();
    await expect(page.getByRole('option', { name: /Guardar todos los cambios/ })).toBeVisible();
    // "ejecutar …" lists the chains to run, as "run …" does.
    await page.keyboard.type('ejecutar orders');
    await expect(page.getByRole('option', { name: /Ejecutar ORDERS_PIPELINE…/ })).toBeVisible();
    await page.keyboard.press('Escape');

    // The shortcuts, with the names of the keys of a Spanish keyboard.
    await page.keyboard.press('Shift+?');
    const dialog = page.getByRole('dialog', { name: 'Atajos de teclado' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('row', { name: /Guardar todos los ficheros cambiados/ })).toBeVisible();
    await expect(dialog.getByRole('row', { name: /Ir a Inicio/ })).toContainText('Inicio');
    await expect(dialog.getByRole('row', { name: /Eliminar el bloque o el enlace/ })).toContainText('Supr');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // A toast (and its region).
    await sidebar(page)
      .getByRole('button', { name: /runnerty 4/ })
      .click();
    await page.getByRole('menuitem', { name: 'Copiar ruta' }).click();
    await expect(page.getByRole('region', { name: /Notificaciones/ })).toContainText('Ruta copiada');

    // The title of a detail page names its area in Spanish.
    await openChainEs(page, studio, 'ORDERS_PIPELINE');
    await expect(page).toHaveTitle('ORDERS_PIPELINE · Cadena · Runnerty Studio');
    await expect(page.getByRole('navigation', { name: 'Ruta de navegación' })).toContainText('Cadenas');
  });

  test('dates of the Overview are written in Spanish', async ({ page, studio }) => {
    await openAppEs(page, studio);
    const main = page.getByRole('main');
    // The next occurrences of the chains table (`vie, 11 dic, 10:00`) and their distance (`dentro de 8 min`).
    await expect(
      main
        .getByText(
          /^(lun|mar|mié|jue|vie|sáb|dom), \d{1,2} (ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic), \d\d:\d\d$/
        )
        .first()
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      main.getByText(/^dentro de (menos de un minuto|\d+ (min|h)|\d+ h \d+ min|\d+ días)$/).first()
    ).toBeVisible();
    await expect(
      main.getByText(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/)
    ).toHaveCount(0);
    await expect(main.getByText(/^in \d+/)).toHaveCount(0);
  });

  test('a page not translated yet works, in English, inside the Spanish shell', async ({
    page,
    studio,
    consoleErrors
  }) => {
    void consoleErrors;
    await openAppEs(page, studio, '/environment');
    await expect(sidebar(page).getByRole('link', { name: 'Entorno', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    const heading = page.getByRole('main').getByRole('heading', { level: 1 });
    await expect(heading).toBeVisible();
    // While features/project has no messages its page is English; once it is translated, it is Spanish.
    if (Object.keys(projectMessages).length === 0) await expect(heading).toHaveText('Environment');
    else await expect(heading).not.toHaveText('Environment');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('axe finds nothing in the Spanish shell', async ({ page, studio }, testInfo) => {
    const violations: string[] = [];
    const scan = async (state: string) => {
      await page.waitForTimeout(250);
      const result = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      for (const v of result.violations)
        violations.push(`${state} · ${v.id}: ${v.help}\n    ${v.nodes.map(n => n.target.join(' ')).join('\n    ')}`);
    };
    await openAppEs(page, studio);
    await scan('Resumen');
    for (const theme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.keyboard.press('ControlOrMeta+K');
      await expect(page.getByRole('combobox')).toBeFocused();
      await scan(`${theme} · paleta`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift+?');
      await expect(page.getByRole('dialog', { name: 'Atajos de teclado' })).toBeVisible();
      await scan(`${theme} · atajos`);
      await page.keyboard.press('Escape');
    }
    await openChainEs(page, studio, 'ORDERS_PIPELINE');
    await scan('Cadena');
    if (violations.length)
      await testInfo.attach('axe-violations.txt', { body: violations.join('\n'), contentType: 'text/plain' });
    expect(violations, 'axe violations').toEqual([]);
  });
});

test('<html lang> is set before the first paint, by the script the CSP allows', async ({ page, studio }) => {
  // An English browser with Spanish chosen: what is on <html> when the attribute first changes?
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('studio.language', 'es');
    } catch {
      // about:blank
    }
    const record = window as unknown as { __lang?: { lang: string; body: boolean; paints: number } };
    new MutationObserver(() => {
      const lang = document.documentElement?.getAttribute('lang');
      if (lang && !record.__lang)
        record.__lang = { lang, body: document.body !== null, paints: performance.getEntriesByType('paint').length };
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['lang'] });
  });
  await page.goto(`${studio.base}/?token=${studio.token}`);
  await expect(saveStateEs(page)).toBeVisible({ timeout: 30_000 });
  const first = await page.evaluate(() => (window as unknown as { __lang?: unknown }).__lang);
  // Set while <head> was parsed: no <body> yet, nothing painted.
  expect(first).toEqual({ lang: 'es', body: false, paints: 0 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(sidebar(page).getByRole('link', { name: 'Resumen', exact: true })).toBeVisible();
});

test('an English browser gets English, and the setting to Spanish applies at once', async ({ page, studio }) => {
  await openApp(page, studio);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(languageRadio(page, 'Language', 'System')).toHaveAttribute('aria-checked', 'true');
  await languageRadio(page, 'Language', 'Español').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(saveStateEs(page)).toHaveText('Todo guardado');
  await expect(announcer(page)).toHaveText('Idioma: Español');
  expect(await stored(page)).toBe('es');
});
