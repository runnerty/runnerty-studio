// The test fixtures: a Studio server on a fresh copy of the demo project for every test, and a check that no
// test leaves an error in the browser console or an uncaught page error.
import { test as base, expect } from '@playwright/test';
import { startStudio } from './studio.ts';
import type { Studio } from './studio.ts';

export interface ConsoleErrors {
  list: string[];
  /** Errors matching one of these are expected by the test (e.g. a 401 when there is no session). */
  allow(pattern: RegExp): void;
}

export const test = base.extend<{ studio: Studio; consoleErrors: ConsoleErrors }>({
  studio: async ({}, use, testInfo) => {
    const studio = await startStudio();
    try {
      await use(studio);
    } finally {
      if (testInfo.status !== testInfo.expectedStatus)
        await testInfo.attach('studio-output.txt', { body: studio.output(), contentType: 'text/plain' });
      await studio.stop();
    }
  },
  context: async ({ context }, use) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await use(context);
  },
  // The page depends on the server so that it closes before the server stops (no errors of a stopped server).
  page: async ({ page, studio }, use) => {
    void studio;
    await use(page);
  },
  consoleErrors: [
    async ({ page }, use) => {
      const list: string[] = [];
      const allowed: RegExp[] = [];
      page.on('console', message => {
        if (message.type() === 'error') list.push(`console: ${message.text()} (${message.location().url})`);
      });
      page.on('pageerror', error => list.push(`pageerror: ${error.message}`));
      await use({ list, allow: pattern => allowed.push(pattern) });
      const unexpected = list.filter(entry => !allowed.some(pattern => pattern.test(entry)));
      expect(unexpected, 'errors in the browser console').toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };
