// End-to-end test of the logos of the executors: a block of a MySQL or JavaScript executor shows the mark of its
// technology and names it; an executor without a known logo keeps the icon of its kind.
import { test, expect } from './support/fixtures.ts';
import { block, openChain } from './support/app.ts';

test('blocks show the logo of the technology of their executor', async ({ page, studio }) => {
  await openChain(page, studio, 'ORDERS_PIPELINE');

  const mysql = block(page, 'GET_PENDING').getByRole('img', { name: 'MySQL executor' });
  await expect(mysql).toBeVisible();
  await expect(mysql).toHaveAttribute('data-brand', 'mysql');
  await expect(mysql.locator('svg path')).toHaveCount(1);

  const js = block(page, 'PER_ORDER/SCORE').getByRole('img', { name: 'JavaScript executor' });
  await expect(js).toHaveAttribute('data-brand', 'javascript');

  // The colour of the mark is the brand's for the theme, not the colour of the kind.
  const dark = await mysql.evaluate(node => getComputedStyle(node).color);
  await page.evaluate(() => window.localStorage.setItem('studio.theme', 'light'));
  await page.reload();
  await expect(mysql).toBeVisible();
  const light = await mysql.evaluate(node => getComputedStyle(node).color);
  expect(light).not.toBe(dark);

  const shell = block(page, 'NOTHING_TO_DO').getByRole('img', { name: 'shell executor' });
  await expect(shell).toBeVisible();
  await expect(shell).not.toHaveAttribute('data-brand');
});
