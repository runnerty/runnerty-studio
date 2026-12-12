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

test('each chain of the sidebar shows how it starts as an icon that says it', async ({ page, studio }) => {
  await openApp(page, studio);
  const link = (chain: string) => sidebar(page).getByRole('link', { name: new RegExp(`^${chain}\\b`) });

  await expect(link('ORDERS_PIPELINE').getByRole('img')).toHaveAccessibleName(
    'Runs on a schedule: schedule */10 * * * * (Europe/Madrid)'
  );
  await expect(link('WEBHOOK_NEW_ORDER').getByRole('img')).toHaveAccessibleName(/^Starts with an HTTP request/);
  await expect(link('DEMO_RESET').getByRole('img')).toHaveAccessibleName(/^On demand/);
  // The words of before are gone.
  await expect(link('ORDERS_PIPELINE')).not.toContainText('cron');
  await expect(link('DEMO_RESET')).not.toContainText('manual');

  // The description on hover; the actions button shows beside the icon, not over it.
  const icon = link('ORDERS_PIPELINE').getByRole('img');
  await icon.hover();
  await expect(page.getByRole('tooltip')).toContainText('Runs on a schedule');
  const actions = sidebar(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: /^ORDERS_PIPELINE\b/ }) })
    .getByRole('button');
  await expect(actions).toBeVisible();
  const [iconBox, actionsBox] = [await icon.boundingBox(), await actions.boundingBox()];
  expect(actionsBox!.x + actionsBox!.width).toBeLessThanOrEqual(iconBox!.x);
});
