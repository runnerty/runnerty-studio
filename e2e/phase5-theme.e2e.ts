// End-to-end tests of the light and dark themes (phase 5): the setting (System / Light / Dark) in the sidebar and
// the command palette, kept across reloads; System following the system preference live; `data-theme` set by the
// blocking script of <head> before the first paint, under the server's CSP; and the canvas, its edges, the JSON
// editor and a dialog really changing colour (computed styles). The other suites pin the dark scheme.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { block, jsonEditor, openApp, openChain, saveState, view } from './support/app.ts';

type Setting = 'System' | 'Light' | 'Dark';

function themeControl(page: Page, name: Setting): Locator {
  return page
    .getByRole('complementary', { name: 'Studio' })
    .getByRole('radiogroup', { name: 'Theme' })
    .getByRole('radio', { name, exact: true });
}

function html(page: Page): Locator {
  return page.locator('html');
}

function stored(page: Page): Promise<string | null> {
  return page.evaluate(() => window.localStorage.getItem('studio.theme'));
}

function colorScheme(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
}

/** Relative luminance of a computed `rgb()` / `rgba()` colour (alpha ignored). */
function luminance(color: string): number {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

interface Look {
  card: string;
  cardBorder: string;
  edge: string;
  editor: string;
  editorString: string;
  dialog: string;
  dialogText: string;
}

/** The computed colours of a block, an edge, the JSON editor and the Run dialog of the chain page. */
async function look(page: Page, chain: string): Promise<Look> {
  const card = await block(page, 'GET_PENDING').evaluate(node => {
    const element = (node.querySelector('.rs-card') ?? node) as HTMLElement;
    const style = getComputedStyle(element);
    return { image: style.backgroundImage, border: style.borderTopColor };
  });
  const edge = await page
    .getByRole('region', { name: 'Chain' })
    .locator('.react-flow__edge-path')
    .first()
    .evaluate(path => getComputedStyle(path).stroke);
  await view(page, 'JSON');
  const editor = jsonEditor(page, chain);
  await expect(editor).toBeVisible();
  const text = await editor.evaluate(content => {
    // The value of "id": a string of the JSON, in the syntax colour of strings.
    const spans = [...content.querySelectorAll('.cm-line span')];
    const string = spans.find(span => span.textContent === `"${content.getAttribute('aria-label')?.slice(8)}"`);
    return {
      color: getComputedStyle(content).color,
      string: string ? getComputedStyle(string).color : 'none'
    };
  });
  await view(page, 'Canvas');
  await expect(block(page, 'GET_PENDING')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Run chain', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const box = await dialog.evaluate(element => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color };
  });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  return {
    card: card.image,
    cardBorder: card.border,
    edge,
    editor: text.color,
    editorString: text.string,
    dialog: box.background,
    dialogText: box.color
  };
}

test('the setting is kept across reloads; System follows the system preference live', async ({ page, studio }) => {
  await openApp(page, studio);
  // Nothing chosen: System, and the emulated system is dark (playwright.config.ts).
  await expect(themeControl(page, 'System')).toHaveAttribute('aria-checked', 'true');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  expect(await colorScheme(page)).toBe('dark');
  expect(await stored(page)).toBeNull();

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  expect(await colorScheme(page)).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');

  // Light, chosen: kept after a reload and whatever the system says.
  await themeControl(page, 'Light').click();
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  expect(await stored(page)).toBe('light');
  await page.reload();
  await expect(saveState(page)).toBeVisible({ timeout: 30_000 });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await expect(themeControl(page, 'Light')).toHaveAttribute('aria-checked', 'true');
  expect(await colorScheme(page)).toBe('light');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');

  // Dark, from the command palette, then System again.
  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('theme dark');
  await page.keyboard.press('Enter');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  expect(await stored(page)).toBe('dark');
  await expect(themeControl(page, 'Dark')).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(saveState(page)).toBeVisible({ timeout: 30_000 });
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');

  await page.keyboard.press('ControlOrMeta+K');
  await page.keyboard.type('theme system');
  await page.keyboard.press('Enter');
  await expect(themeControl(page, 'System')).toHaveAttribute('aria-checked', 'true');
  expect(await stored(page)).toBeNull();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(saveState(page)).toBeVisible({ timeout: 30_000 });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
});

test('data-theme is set before the first paint, by a script the CSP allows', async ({ page, studio }) => {
  // The server's policy is unchanged: no inline script may run.
  const response = await page.request.get(`${studio.base}/`);
  const policy = response.headers()['content-security-policy'] ?? '';
  expect(policy).toContain("default-src 'self'");
  expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);

  // A light setting with a dark system: what is on <html> when the attribute first appears?
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('studio.theme', 'light');
    } catch {
      // about:blank
    }
    const record = window as unknown as { __theme?: { theme: string; body: boolean; paints: number } };
    new MutationObserver(() => {
      const theme = document.documentElement?.getAttribute('data-theme');
      if (theme && !record.__theme)
        record.__theme = {
          theme,
          body: document.body !== null,
          paints: performance.getEntriesByType('paint').length
        };
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] });
  });
  await openApp(page, studio);
  const first = await page.evaluate(() => (window as unknown as { __theme?: unknown }).__theme);
  // Set while <head> was parsed: no <body> yet, nothing painted.
  expect(first).toEqual({ theme: 'light', body: false, paints: 0 });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  const paints = await page.evaluate(() => performance.getEntriesByType('paint').map(entry => entry.name));
  expect(paints).toContain('first-paint');
  // The background of the page is the light one from the start.
  const background = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(luminance(background)).toBeGreaterThan(0.75);
});

test('a block, an edge, the JSON editor and a dialog change colour with the theme', async ({ page, studio }) => {
  await openChain(page, studio, 'ORDERS_PIPELINE');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  const dark = await look(page, 'ORDERS_PIPELINE');

  // Switched live, without a reload.
  await themeControl(page, 'Light').click();
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  const light = await look(page, 'ORDERS_PIPELINE');

  for (const key of Object.keys(dark) as (keyof Look)[])
    expect(light[key], `${key} is the same in both themes: ${light[key]}`).not.toBe(dark[key]);
  expect(dark.editorString).not.toBe('none');
  // Dark surfaces with light text, and the other way round.
  expect(luminance(dark.dialog)).toBeLessThan(0.05);
  expect(luminance(dark.dialogText)).toBeGreaterThan(0.8);
  expect(luminance(light.dialog)).toBeGreaterThan(0.85);
  expect(luminance(light.dialogText)).toBeLessThan(0.05);
  expect(luminance(dark.editor)).toBeGreaterThan(0.8);
  expect(luminance(light.editor)).toBeLessThan(0.05);
});
