import { defineConfig } from '@playwright/test';

// End-to-end tests of the Studio: the built server (dist/cli.js) on a temp copy of test/fixtures/demo,
// driven with the system Chrome. See e2e/support/.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  globalSetup: './e2e/support/global-setup.ts',
  outputDir: '.tmp/e2e-results',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    channel: 'chrome',
    // The reference look: the Studio follows the system theme, and Playwright's default scheme is light.
    // e2e/phase5-theme.e2e.ts switches it where it tests the themes.
    colorScheme: 'dark',
    // The Studio follows the browser's languages: the suites test English, the source. e2e/phase5-i18n.e2e.ts sets
    // a Spanish locale where it tests Spanish.
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000
  }
});
