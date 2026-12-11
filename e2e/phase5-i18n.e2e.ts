// End-to-end tests of the languages (phase 5): the setting (System / English / Español) in the sidebar and the
// command palette, kept across reloads; System following the browser's languages; `<html lang>` set by the
// blocking script of <head> before the first paint; the shell in Spanish (sidebar, top bar, palette, shortcuts, a
// toast, an announcement, the document title); dates of the Overview in Spanish; a page that is not translated
// yet working in English inside the Spanish shell; and axe on a few states in Spanish. The other suites pin
// `locale: 'en-US'` (playwright.config.ts) and test English.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { openApp, saveState } from './support/app.ts';
import { engineTime } from './support/engine.ts';
import { engineStrings, englishLeftovers, projectStrings, registryDetails } from './support/english.ts';
import { validate } from './support/studio.ts';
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

// ───────────────────────────── One screen of every area, in Spanish ─────────────────────────────
// No English left in the visible text and the accessible names (e2e/support/english.ts says what is not checked,
// and why), and axe in both themes. I18N_SHOTS=<dir> also saves a screenshot of each state (I18N_WIDTH sets the
// width of the window: 1440 by default), to read the pages in Spanish.

const WIDTH = Number(process.env.I18N_WIDTH ?? 1440);
const SHOTS = process.env.I18N_SHOTS;

/** Checks the states of one test: leftovers of English and axe, collected and asserted at the end. */
function spanishWalk(allowed: string[]) {
  const leftovers: string[] = [];
  const violations: string[] = [];
  return {
    async check(page: Page, state: string): Promise<void> {
      // Transitions, the canvas's view animation and late answers settle first.
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(400);
      for (const left of await englishLeftovers(page, allowed))
        leftovers.push(`${state} · ${left.where}: «${left.text}» (${left.words.join(', ')})`);
      for (const theme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.waitForTimeout(150);
        const result = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
          .analyze();
        for (const v of result.violations) {
          // Open menus and popovers are portalled outside the landmarks (as in e2e/phase5-a11y.e2e.ts).
          const nodes = v.nodes.filter(
            n => !(v.id === 'region' && n.target.join(' ').includes('data-radix-popper-content-wrapper'))
          );
          if (nodes.length)
            violations.push(
              `${theme} · ${state} · ${v.id}: ${v.help}\n    ${nodes.map(n => n.target.join(' ')).join('\n    ')}`
            );
        }
        if (SHOTS)
          await page.screenshot({
            path: `${SHOTS}/${theme}-${WIDTH}-${state.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.png`,
            animations: 'disabled',
            caret: 'hide'
          });
      }
      await page.emulateMedia({ colorScheme: 'dark' });
    },
    done(): void {
      expect(leftovers, 'English on a Spanish screen').toEqual([]);
      expect(violations, 'axe violations').toEqual([]);
    }
  };
}

/** A page of the app by its address, once its h1 is there. */
async function goEs(page: Page, studio: { base: string }, path: string): Promise<void> {
  await page.goto(`${studio.base}${path}`);
  await expect(saveStateEs(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible();
}

/** Every tab of the inspector, one after the other. */
async function eachInspectorTab(page: Page, walk: ReturnType<typeof spanishWalk>, state: string): Promise<void> {
  const tabs = page.getByRole('complementary', { name: 'Inspector' }).getByRole('tab');
  const names = await tabs.allTextContents();
  expect(names.length).toBeGreaterThan(1);
  for (const name of names) {
    await page.getByRole('complementary', { name: 'Inspector' }).getByRole('tab', { name, exact: true }).click();
    await walk.check(page, `${state} · ${name}`);
  }
}

test.describe('every area in Spanish', () => {
  test.use({ locale: 'es-ES', studioArgs: ['--offline'], viewport: { width: WIDTH, height: 900 } });

  test('no English left, and axe finds nothing, on one screen of every area', async ({ page, studio }) => {
    test.setTimeout(600_000);
    // Two problems, so that the Problems page (and the Overview's count) has something to say: a dependency on a
    // process that does not exist and an executor that is not declared.
    const file = path.join(studio.dir, 'chains', 'stock-alerts.json');
    const chain = JSON.parse(readFileSync(file, 'utf8')) as { processes: Record<string, unknown>[] };
    chain.processes[0].depends_process = ['NOT_THERE'];
    (chain.processes[1].exec as { id: string }).id = 'mysql_nowhere';
    writeFileSync(file, `${JSON.stringify(chain, null, 2)}\n`);
    const { diagnostics } = await validate(studio.dir);
    expect(diagnostics.length).toBeGreaterThan(0);
    const walk = spanishWalk([...projectStrings(studio.dir), ...engineStrings(diagnostics)]);
    await openAppEs(page, studio);
    await walk.check(page, 'Resumen');

    await goEs(page, studio, '/chains');
    await walk.check(page, 'Cadenas');

    await goEs(page, studio, '/chains/ORDERS_PIPELINE');
    await expect(page.getByRole('group', { name: 'Inicio de la cadena' })).toBeVisible();
    await walk.check(page, 'Cadena');
    await page.getByRole('group', { name: 'Proceso GET_PENDING', exact: true }).click({ position: { x: 60, y: 14 } });
    await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
    await eachInspectorTab(page, walk, 'Proceso');
    await page.getByRole('main').getByRole('button', { name: 'Ajustes', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Inspector' }).getByRole('tab').first()).toBeVisible();
    await eachInspectorTab(page, walk, 'Ajustes de la cadena');

    await goEs(page, studio, '/map');
    await walk.check(page, 'Mapa');
    await goEs(page, studio, '/schedules?view=week&date=2026-12-14');
    await expect(page.getByRole('table', { name: 'Ocurrencias por día de la semana' })).toBeVisible({
      timeout: 60_000
    });
    await walk.check(page, 'Programación, semana');
    await goEs(page, studio, '/scheduler');
    await walk.check(page, 'Planificador');
    await goEs(page, studio, '/runs');
    await walk.check(page, 'Ejecuciones');
    await goEs(page, studio, '/tests');
    await walk.check(page, 'Tests');
    await goEs(page, studio, `/tests?file=${encodeURIComponent('tests/retries-and-timeouts.test.json')}&case=0`);
    await expect(page.getByRole('region', { name: 'Grafo del caso' })).toBeVisible();
    await walk.check(page, 'Caso de test');
    await goEs(page, studio, '/config');
    const sections = page.getByRole('navigation', { name: 'Secciones de la configuración' }).getByRole('link');
    const count = await sections.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      // A section's link also shows how many entries it has: its name is taken from the page.
      const name = (await sections.nth(i).innerText()).split('\n')[0].trim();
      await sections.nth(i).click();
      await walk.check(page, `Configuración · ${name}`);
    }
    await goEs(page, studio, '/modules');
    await walk.check(page, 'Módulos');
    await goEs(page, studio, '/environment');
    await walk.check(page, 'Entorno');
    await goEs(page, studio, '/problems');
    await expect(page.getByRole('main').getByText('NOT_THERE').first()).toBeVisible();
    await walk.check(page, 'Problemas');
    await goEs(page, studio, '/chains/STOCK_ALERTS');
    await page.getByRole('group', { name: 'Proceso GET_LOW_STOCK', exact: true }).click({ position: { x: 60, y: 14 } });
    await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
    await walk.check(page, 'Proceso con problemas');
    walk.done();
  });
});

test.describe('the scheduler in Spanish', () => {
  test.use({
    locale: 'es-ES',
    project: 'scheduler-project',
    studioArgs: ['--offline'],
    viewport: { width: WIDTH, height: 900 }
  });

  test('no English left, and axe finds nothing, on the registry and a firing', async ({ page, studio, engines }) => {
    test.setTimeout(300_000);
    const engine = engines.start(studio.dir);
    await engineTime(12_000);
    await engine.stop();
    const { diagnostics } = await validate(studio.dir);
    const allowed = [...projectStrings(studio.dir), ...engineStrings(diagnostics)];
    // The details of the registry's deadline checks are written by the engine: shown as they come.
    page.on('response', response => {
      if (!response.url().includes('/api/scheduler/')) return;
      response
        .json()
        .then((body: unknown) => allowed.push(...registryDetails(body)))
        .catch(() => undefined);
    });
    const walk = spanishWalk(allowed);
    await openAppEs(page, studio, '/scheduler');
    for (const [tab, name] of [
      ['status', 'Estado'],
      ['firings', 'Disparos'],
      ['deadlines', 'Plazos']
    ]) {
      await goEs(page, studio, `/scheduler?tab=${tab}`);
      await walk.check(page, `Planificador · ${name}`);
    }
    await goEs(page, studio, '/scheduler?tab=firings');
    await page
      .getByRole('table', { name: 'Disparos' })
      .getByRole('link', { name: /^#\d+$/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { level: 1, name: /^Disparo #/ })).toBeVisible();
    await walk.check(page, 'Disparo');
    // The page asks the CLI for the firings while it is open: leave it before the fixture checks the processes.
    await page.goto('about:blank');
    await page.waitForTimeout(3_000);
    walk.done();
  });
});
