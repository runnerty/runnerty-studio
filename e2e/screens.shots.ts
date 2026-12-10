// Screenshots of every screen against the mock API, for visual review (not a test).
//   VITE_MOCK=1 node_modules/.bin/vite --port 5199 --strictPort &
//   node e2e/screens.shots.ts [baseUrl] [outDir]
// Uses the system Chrome (channel 'chrome'); prints console errors and exits 1 when there are any.
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:5199';
const out = process.argv[3] ?? '.tmp/shots';
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark'
});
const page = await context.newPage();
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));
page.on('dialog', dialog => void dialog.accept()); // the beforeunload guard of a dirty page

async function settle(p: Page, ms = 900): Promise<void> {
  await p.waitForLoadState('networkidle').catch(() => undefined);
  await p.waitForTimeout(ms);
}

async function shot(
  name: string,
  path: string,
  options: { full?: boolean; before?: (p: Page) => Promise<void> } = {}
): Promise<void> {
  await page.goto(base + path);
  await settle(page);
  if (options.before) {
    await options.before(page);
    await settle(page, 500);
  }
  if (options.full) {
    // The page scrolls inside <main>: grow the viewport to the height of its content.
    const extra = await page.evaluate(() => {
      const main = document.getElementById('main');
      return main ? main.scrollHeight - main.clientHeight : 0;
    });
    await page.setViewportSize({ width: 1440, height: 900 + Math.max(0, extra) });
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: `${out}/${name}.png` });
  if (options.full) await page.setViewportSize({ width: 1440, height: 900 });
  console.log(`${name}.png  ${path}`);
}

await page.goto(`${base}/?token=dev-token`);
await settle(page);

await shot('01-overview', '/');
await shot('01-overview-full', '/', { full: true });
await shot('02-chains', '/chains');
await shot('03-chain', '/chains/ORDERS_PIPELINE');
await shot('03-chain-focus', '/chains/ORDERS_PIPELINE?process=REPORT&path=when');
await shot('04-schedules', '/schedules');
await shot('04-schedules-full', '/schedules', { full: true });
await shot('05-problems', '/problems');
await shot('06-config', '/config', { full: true });
await shot('07-modules', '/modules');
await shot('08-environment', '/environment');
await shot('09-runs', '/runs');
await shot('10-kit', '/_kit', { full: true });

// Editing states: a dirty chain, then a change made outside → conflict band.
await shot('11-chain-dirty', '/chains/STOCK_ALERTS', {
  before: async p => {
    await p.locator('.cm-content').first().click();
    await p.keyboard.press('ControlOrMeta+End');
    await p.keyboard.type(' ');
  }
});
await shot('12-chain-conflict', '/chains/STOCK_ALERTS', {
  before: async p => {
    await p.locator('.cm-content').first().click();
    await p.keyboard.press('ControlOrMeta+End');
    await p.keyboard.type(' ');
    await p.waitForTimeout(300);
    await p.evaluate(() =>
      (window as unknown as { __studioMock: { touch: (id: string) => Promise<string> } }).__studioMock.touch(
        'chains/stock-alerts.json'
      )
    );
  }
});
// A draft that is not valid JSON → Save → the validation dialog.
await shot('13-save-review', '/chains/DEMO_RESET', {
  before: async p => {
    await p.locator('.cm-content').first().click();
    await p.keyboard.press('ControlOrMeta+Home');
    await p.keyboard.type('x');
    await p.waitForTimeout(700);
    await p.keyboard.press('ControlOrMeta+s');
  }
});
await page.keyboard.press('Escape');
await shot('14-palette', '/', {
  before: async p => {
    await p.keyboard.press('ControlOrMeta+k');
    await p.keyboard.type('ord');
  }
});
await page.keyboard.press('Escape');
await shot('15-disconnected', '/', {
  before: async p => {
    await p.evaluate(() =>
      (window as unknown as { __studioMock: { disconnect: (ms: number) => void } }).__studioMock.disconnect(60000)
    );
  }
});

await browser.close();
if (errors.length) {
  console.log(`\n${errors.length} console errors:`);
  for (const e of errors) console.log(`  ${e}`);
  process.exit(1);
}
console.log('\nNo console errors.');
