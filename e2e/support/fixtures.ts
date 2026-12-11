// The test fixtures: a Studio server on a fresh copy of a fixture project for every test (the demo unless the test
// asks for another with `test.use({ project })`), engines started by a test and stopped after it, and a check that
// no test leaves an error in the browser console or an uncaught page error.
import { test as base, expect } from '@playwright/test';
import { copyFixture, startEngine } from './engine.ts';
import type { Engine, FixtureName } from './engine.ts';
import { createProjectCopy, processesMentioning, startStudio } from './studio.ts';
import type { Studio } from './studio.ts';

export interface ConsoleErrors {
  list: string[];
  /** Errors matching one of these are expected by the test (e.g. a 401 when there is no session). */
  allow(pattern: RegExp): void;
}

export interface Engines {
  /** `runnerty run` in a project copy; stopped (its whole process tree) after the test. */
  start(dir: string, args?: string[]): Engine;
}

export const test = base.extend<{
  project: FixtureName;
  studioArgs: string[];
  studio: Studio;
  engines: Engines;
  consoleErrors: ConsoleErrors;
}>({
  project: ['demo', { option: true }],
  studioArgs: [[], { option: true }],
  studio: async ({ project, studioArgs }, use, testInfo) => {
    const studio = await startStudio(project === 'demo' ? createProjectCopy() : copyFixture(project), studioArgs);
    try {
      await use(studio);
    } finally {
      if (testInfo.status !== testInfo.expectedStatus)
        await testInfo.attach('studio-output.txt', { body: studio.output(), contentType: 'text/plain' });
      await studio.stop();
    }
  },
  // Depends on the Studio so that the engines stop before its copy is removed.
  engines: async ({ studio }, use, testInfo) => {
    const started: Engine[] = [];
    try {
      await use({
        start: (dir, args) => {
          const engine = startEngine(dir, args);
          started.push(engine);
          return engine;
        }
      });
    } finally {
      for (const engine of started) {
        if (testInfo.status !== testInfo.expectedStatus)
          await testInfo.attach(`engine-${engine.pid}.txt`, { body: engine.output(), contentType: 'text/plain' });
        await engine.stop(15_000);
      }
      // Nothing of them is left: no process but the Studio names the copies.
      for (const dir of new Set(started.map(engine => engine.dir))) {
        const left = (await processesMentioning(dir)).filter(p => p.pid !== studio.pid);
        expect(left, `processes of ${dir}`).toEqual([]);
      }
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
