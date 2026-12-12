// End-to-end test of hiding the sidebar: the toggle of the top bar, ⌘B / Ctrl+B and the command palette; hidden it
// is out of the tab order and of the accessibility tree, the main panel takes the width, and the choice survives a
// reload.
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { openApp } from './support/app.ts';

function toggle(page: Page) {
  return page.locator('#studio-sidebar-toggle');
}

function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Studio' });
}

async function panelLeft(page: Page): Promise<number> {
  return (await page.locator('#main').boundingBox())!.x;
}

test('the sidebar hides and shows from the top bar, the keyboard and the palette, and stays as left', async ({
  page,
  studio
}) => {
  await openApp(page, studio);
  await expect(sidebar(page)).toBeVisible();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle(page)).toHaveAccessibleName('Hide the sidebar');
  const shownLeft = await panelLeft(page);

  // The toggle: the sidebar leaves the accessibility tree, the panel moves to the left edge.
  await toggle(page).click();
  await expect(sidebar(page)).toHaveCount(0);
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle(page)).toHaveAccessibleName('Show the sidebar');
  await expect.poll(() => panelLeft(page)).toBeLessThan(shownLeft - 200);
  expect(await page.evaluate(() => window.localStorage.getItem('studio.sidebar'))).toBe('hidden');

  // Hidden, Tab never lands inside it.
  await page.locator('#main').focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#studio-sidebar'))).toBe(false);
  }

  // Kept across a reload.
  await page.reload();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar(page)).toHaveCount(0);

  // ⌘B (Ctrl+B elsewhere) brings it back and hides it again.
  await page.locator('#main').focus();
  await page.keyboard.press('ControlOrMeta+b');
  await expect(sidebar(page)).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('studio.sidebar'))).toBeNull();
  await page.keyboard.press('ControlOrMeta+b');
  await expect(sidebar(page)).toHaveCount(0);

  // The command palette.
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('show the sidebar');
  await page.getByRole('option', { name: /Show the sidebar/ }).click();
  await expect(sidebar(page)).toBeVisible();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
});

test('hiding with the focus inside the sidebar moves it to the toggle', async ({ page, studio }) => {
  await openApp(page, studio);
  await sidebar(page).getByRole('link', { name: 'Chains', exact: true }).focus();
  await page.keyboard.press('ControlOrMeta+b');
  await expect(sidebar(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
});
