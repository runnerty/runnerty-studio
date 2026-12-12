// Driving the Studio's web app: opening it with the session token, the blocks of the canvas, the inspector,
// the save state, links by dragging and the text of the JSON view.
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Studio } from './studio.ts';

/** Opens the app with the token (which becomes the session cookie), then `path`. */
export async function openApp(page: Page, studio: Studio, path = '/'): Promise<void> {
  await page.goto(`${studio.base}/?token=${studio.token}`);
  await expect(saveState(page)).toBeVisible({ timeout: 30_000 });
  if (path !== '/') {
    await page.goto(`${studio.base}${path}`);
    await expect(saveState(page)).toBeVisible({ timeout: 30_000 });
  }
}

/** The chain page, once its canvas shows its blocks. */
export async function openChain(page: Page, studio: Studio, chain: string): Promise<void> {
  await openApp(page, studio, `/chains/${chain}`);
  await expect(page.getByRole('heading', { level: 1, name: chain, exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Start of the chain' })).toBeVisible();
}

/** In-app navigation through a link of the sidebar (keeps the drafts, which a reload would drop). */
export async function sidebarLink(page: Page, name: string): Promise<void> {
  await page.getByRole('complementary', { name: 'Studio' }).getByRole('link', { name, exact: true }).click();
}

/** "All saved" or "N unsaved file(s)" in the top bar. */
export function saveState(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /^(All saved|\d+ unsaved files?)$/ });
}

export async function expectAllSaved(page: Page): Promise<void> {
  await expect(saveState(page)).toHaveText('All saved');
}

/**
 * In the picker fixtures npm creates a local node_modules with just the fake package. The engine can then
 * report a missing demo module from the parent project. Wait for the save outcome before checking the dialog.
 */
export async function saveAfterTestInstall(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+S');
  const dialog = page.getByRole('dialog');
  const anyway = dialog.getByRole('button', { name: 'Save anyway' });
  await expect(
    saveState(page)
      .filter({ hasText: /^All saved$/ })
      .or(anyway)
  ).toBeVisible();
  if (await anyway.isVisible()) {
    await expect(dialog).toContainText(/Module @runnerty\/[a-z-]+ not found/);
    await anyway.click();
  }
  await expectAllSaved(page);
}

export async function expectUnsaved(page: Page): Promise<void> {
  await expect(saveState(page)).toHaveText('1 unsaved file');
  await expect(page.getByRole('main').getByText('unsaved', { exact: true })).toBeVisible();
}

/** The block of a process on the canvas: `GET_PENDING`, or `PER_ORDER/SAVE` for a row process. */
export function block(page: Page, key: string): Locator {
  return page.getByRole('group', { name: `Process ${key}`, exact: true });
}

/** The container of a for_each with its own processes. */
export function container(page: Page, id: string): Locator {
  return page.getByRole('group', { name: `for_each ${id}`, exact: true });
}

/** The keys of the process blocks and the ids of the for_each containers on the canvas. */
export async function canvasBlocks(page: Page): Promise<{ processes: string[]; containers: string[] }> {
  const names = await page
    .getByRole('region', { name: 'Chain' })
    .getByRole('group')
    .evaluateAll(groups => groups.map(g => g.getAttribute('aria-label') ?? ''));
  return {
    processes: names.filter(n => n.startsWith('Process ')).map(n => n.slice('Process '.length)),
    containers: names.filter(n => n.startsWith('for_each ')).map(n => n.slice('for_each '.length))
  };
}

/** Selects a block by clicking its card (away from its buttons). */
export async function selectBlock(page: Page, key: string): Promise<void> {
  await block(page, key).click({ position: { x: 60, y: 14 } });
  await expect(inspector(page).getByRole('heading', { level: 2 }).first()).toHaveText(key.split('/').pop()!);
}

/** The inspector (it shows when a block is selected). */
export function inspector(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Inspector' });
}

export async function inspectorTab(page: Page, name: string): Promise<void> {
  await inspector(page).getByRole('tab', { name, exact: true }).click();
}

/** Replaces the text of a field (an input or a code editor) as a user does: select all, then type. */
export async function replaceText(page: Page, field: Locator, text: string): Promise<void> {
  await field.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(text);
}

/** Fits the graph in view (blocks out of view cannot be dragged). */
export async function fit(page: Page): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: 'Fit', exact: true }).click();
  await stableBox(page.getByRole('group', { name: 'Start of the chain' }));
}

type Box = { x: number; y: number; width: number; height: number };

/** The box of an element once it stops moving (the canvas animates its view when it fits or reveals). */
export async function stableBox(locator: Locator): Promise<Box> {
  let last: Box | null = null;
  let box: Box | null = null;
  await expect
    .poll(
      async () => {
        last = box;
        box = await locator.boundingBox();
        return Boolean(box && last && JSON.stringify(box) === JSON.stringify(last));
      },
      { intervals: [100], timeout: 10_000 }
    )
    .toBe(true);
  return box!;
}

/** Drags a link from the output port of `source` onto the block `target`. */
export async function link(page: Page, source: string, target: string): Promise<void> {
  const port = page.getByRole('region', { name: 'Chain' }).locator(`[aria-label="Link from ${source}"]`);
  const to = await stableBox(block(page, target));
  const from = await stableBox(port);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 10, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
}

/** Clicks an edge of the canvas (by its accessible name) at the middle of its path. */
export async function clickEdge(page: Page, name: string): Promise<void> {
  const edge = page.getByRole('group', { name, exact: true });
  await stableBox(page.getByRole('group', { name: 'Start of the chain' }));
  const point = await edge
    .locator('path')
    .first()
    .evaluate(path => {
      const svgPath = path as SVGPathElement;
      const middle = svgPath.getPointAtLength(svgPath.getTotalLength() / 2);
      const matrix = svgPath.getScreenCTM()!;
      return {
        x: middle.x * matrix.a + middle.y * matrix.c + matrix.e,
        y: middle.x * matrix.b + middle.y * matrix.d + matrix.f
      };
    });
  await page.mouse.click(point.x, point.y);
}

/** The radio of the toolbar that switches the chain page between Canvas and JSON. */
export async function view(page: Page, name: 'Canvas' | 'JSON'): Promise<void> {
  await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name }).click();
}

/** The JSON editor of the chain page. */
export function jsonEditor(page: Page, chain: string): Locator {
  return page.getByRole('textbox', { name: `JSON of ${chain}` });
}

/**
 * The text the Studio holds for the chain's file (its draft, or the disk text): through the JSON view, select all
 * and copy, as a user would. Leaves the page on the canvas.
 */
export async function draftText(page: Page, chain: string): Promise<string> {
  await view(page, 'JSON');
  const editor = jsonEditor(page, chain);
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+C');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  await view(page, 'Canvas');
  await expect(page.getByRole('group', { name: 'Start of the chain' })).toBeVisible();
  return text;
}

/** Replaces the whole text of the chain's file in the JSON view (one edit), then goes back to the canvas. */
export async function setJsonText(page: Page, chain: string, text: string, back = true): Promise<void> {
  await view(page, 'JSON');
  await replaceText(page, jsonEditor(page, chain), text);
  if (back) await view(page, 'Canvas');
}
