// End-to-end accessibility tests (phase 5): axe (WCAG 2.0/2.1 A and AA, 2.2 AA, best practices) on every page and
// the main states of the app in both themes, and tasks done with the keyboard alone. See docs/accessibility.md.
// A11Y_REPORT=<file> writes every violation found (by state and rule) to that file as JSON, for an audit.
import { appendFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import {
  block,
  clickEdge,
  expectAllSaved,
  inspector,
  inspectorTab,
  openApp,
  openChain,
  selectBlock,
  setJsonText,
  view
} from './support/app.ts';
import { engineTime } from './support/engine.ts';
import { readProjectFile, validate } from './support/studio.ts';
import type { Studio } from './support/studio.ts';

type Theme = 'dark' | 'light';

interface Found {
  state: string;
  theme: Theme;
  rule: string;
  impact: string;
  help: string;
  /** How many elements fail the rule in that state. */
  nodes: number;
  targets: string[];
}

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * Exclusions, as narrow as possible, each with its reason. Every entry is a CSS selector that axe skips.
 * (None of the app's own markup is excluded.)
 */
const EXCLUDE: { selector: string; reason: string }[] = [];

/**
 * Violations of one rule that are not counted, only where `where` matches (an ancestor of the failing element).
 * - region (a best practice, not a WCAG criterion): menus, popovers and tooltips are portalled to the end of
 *   <body>, outside the landmarks. They are only there while open, and the focus moves into them and back.
 */
const IGNORE: { rule: string; where: string; reason: string }[] = [
  { rule: 'region', where: '[data-radix-popper-content-wrapper]', reason: 'open menus and popovers are portalled' },
  // - color-contrast on the Map, only for the chains it dims (to 40 %) while another chain is selected: a design
  //   decision (focus on what is related), listed in docs/accessibility.md as a known limit.
  { rule: 'color-contrast', where: '.rs-map .react-flow__node.rs-dim', reason: 'unrelated chains dimmed on purpose' }
];

/** Collects the violations of the states of one test; `done()` fails the test if there were any. */
function audit(testInfo: TestInfo) {
  const found: Found[] = [];
  return {
    found,
    async scan(page: Page, state: string, theme: Theme): Promise<void> {
      // Transitions and the canvas's view animation settle first (axe reads computed colours).
      await page.waitForTimeout(250);
      let builder = new AxeBuilder({ page }).withTags(TAGS);
      for (const entry of EXCLUDE) builder = builder.exclude(entry.selector);
      const result = await builder.analyze();
      for (const v of result.violations) {
        const ignore = IGNORE.filter(i => i.rule === v.id);
        if (ignore.length) {
          const kept = [];
          for (const n of v.nodes) {
            const selector = n.target.join(' ');
            const inside = await page
              .locator(selector)
              .first()
              .evaluate(
                (el, wheres) => wheres.some(w => el.closest(w)),
                ignore.map(i => i.where)
              )
              .catch(() => false);
            if (!inside) kept.push(n);
          }
          v.nodes = kept;
          if (kept.length === 0) continue;
        }
        found.push({
          state,
          theme,
          rule: v.id,
          impact: v.impact ?? '',
          help: v.help,
          nodes: v.nodes.length,
          targets: v.nodes
            .slice(0, process.env.A11Y_REPORT ? 1000 : 6)
            .map(n => `${n.target.join(' ')} :: ${n.failureSummary?.split('\n')[1] ?? ''}`)
        });
      }
    },
    async done(): Promise<void> {
      const report = process.env.A11Y_REPORT;
      if (report) appendFileSync(report, `${JSON.stringify({ test: testInfo.title, found })}\n`);
      if (found.length)
        await testInfo.attach('axe-violations.json', {
          body: JSON.stringify(found, null, 2),
          contentType: 'application/json'
        });
      expect(
        found.map(f => `${f.theme} · ${f.state} · ${f.rule}: ${f.help}\n    ${f.targets.join('\n    ')}`),
        'axe violations'
      ).toEqual([]);
    }
  };
}

async function setTheme(page: Page, theme: Theme): Promise<void> {
  // The setting is System (nothing stored): the theme follows the emulated system preference.
  await page.emulateMedia({ colorScheme: theme });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function goTo(page: Page, studio: Studio, path: string): Promise<void> {
  await page.goto(`${studio.base}${path}`);
  await expect(page.getByRole('main')).toBeVisible({ timeout: 30_000 });
  await expect.soft(page.getByRole('heading', { level: 1 }), `one h1 on ${path}`).toHaveCount(1, { timeout: 15_000 });
}

async function closeDialog(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

function main(page: Page): Locator {
  return page.getByRole('main');
}

// ───────────────────────────── axe: the demo project ─────────────────────────────

test.describe('axe', () => {
  test.use({ studioArgs: ['--offline'] });

  test('pages and states of the demo, in both themes', async ({ page, studio }, testInfo) => {
    test.setTimeout(600_000);
    const a = audit(testInfo);
    await openApp(page, studio);
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(page, theme);
      const scan = (state: string) => a.scan(page, state, theme);

      await goTo(page, studio, '/');
      await scan('Overview');
      await goTo(page, studio, '/chains');
      await scan('Chains');

      // A chain editor: the canvas, a block selected with each inspector tab, the panels, Outline, Data flow.
      await openChain(page, studio, 'ORDERS_PIPELINE');
      await scan('Chain: canvas');
      await selectBlock(page, 'GET_PENDING');
      for (const tab of ['General', 'Exec', 'Flow', 'Data', 'Notify', 'JSON']) {
        await inspectorTab(page, tab);
        await scan(`Chain: block, ${tab} tab`);
      }
      await clickEdge(page, (await edgeNames(page))[0]);
      await expect(inspector(page)).toBeVisible();
      await scan('Chain: edge selected');
      await main(page).getByRole('button', { name: 'Chain settings', exact: true }).click();
      await scan('Chain: chain settings');
      await main(page).getByRole('button', { name: 'Outline', exact: true }).click();
      await expect(page.getByRole('navigation', { name: 'Outline' })).toBeVisible();
      await scan('Chain: outline');
      await main(page).getByRole('button', { name: 'Outline', exact: true }).click();
      await main(page).getByRole('button', { name: 'Data flow', exact: true }).click();
      await scan('Chain: data flow');
      await main(page).getByRole('button', { name: 'Data flow', exact: true }).click();
      for (const tab of ['Problems', 'Run', 'Next runs', 'Tests']) {
        await main(page)
          .getByRole('tablist', { name: 'Chain panels' })
          .getByRole('tab', { name: new RegExp(`^${tab}`) })
          .click();
        await scan(`Chain: ${tab} panel`);
      }
      await block(page, 'GET_PENDING').click({ button: 'right', position: { x: 60, y: 14 } });
      await expect(page.getByRole('menu')).toBeVisible();
      await scan('Chain: context menu');
      await page.keyboard.press('Escape');
      await main(page).getByRole('button', { name: 'Chain actions' }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await scan('Chain: dropdown menu');
      await page.keyboard.press('Escape');
      await main(page).getByRole('button', { name: 'Run chain', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Run ORDERS_PIPELINE' })).toBeVisible();
      await expect(page.getByRole('dialog').getByRole('region', { name: 'Preview' })).toBeVisible({ timeout: 30_000 });
      await scan('Dialog: Run chain');
      await closeDialog(page);
      await view(page, 'JSON');
      await expect(page.getByRole('textbox', { name: 'JSON of ORDERS_PIPELINE' })).toBeVisible();
      await scan('Chain: JSON view');
      await view(page, 'Canvas');

      // The command palette.
      await page.keyboard.press('ControlOrMeta+K');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.type('orders');
      await scan('Command palette');
      await closeDialog(page);

      // New chain, and its preview of the changes.
      await page.getByRole('complementary', { name: 'Studio' }).getByRole('button', { name: 'New chain' }).click();
      await page.getByRole('dialog').getByLabel('Id', { exact: true }).fill('A11Y_CHAIN');
      await scan('Dialog: New chain');
      await page.getByRole('dialog').getByRole('button', { name: 'Review changes' }).click();
      await expect(page.getByRole('dialog').getByRole('button', { name: 'Create chain' })).toBeVisible();
      await scan('Dialog: Changes preview');
      await closeDialog(page);

      // The save review: a change that brings a new error.
      await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
      await setJsonText(
        page,
        'RETRIES_AND_TIMEOUTS',
        readProjectFile(studio.dir, 'chains/retries-and-timeouts.json').replace(
          '"id": "shell_default"',
          '"id": "missing_executor"'
        ),
        false
      );
      await main(page).getByRole('button', { name: /^Save/ }).click();
      await expect(page.getByRole('dialog')).toContainText('new error', { timeout: 30_000 });
      await scan('Dialog: Save review');
      await page.getByRole('dialog').getByRole('button', { name: 'Keep editing' }).click();
      await page.getByRole('main').getByRole('button', { name: 'Undo', exact: true }).click();

      await goTo(page, studio, '/map');
      await scan('Map');
      await goTo(page, studio, '/map?chain=ORDERS_PIPELINE');
      await scan('Map: chain selected');
      for (const v of ['list', 'day', 'week', 'month']) {
        await goTo(page, studio, `/schedules?view=${v}&date=2026-11-18&tz=Europe/Madrid`);
        if (v !== 'list') await expect(page.getByRole('status', { name: 'Coverage' })).toBeVisible({ timeout: 30_000 });
        await scan(`Schedules: ${v}`);
      }
      await goTo(page, studio, '/scheduler');
      await scan('Scheduler (not durable)');
      await goTo(page, studio, '/runs');
      await scan('Runs (empty)');
      await goTo(page, studio, '/watch');
      await scan('Watch (not connected)');

      await goTo(page, studio, '/tests');
      await scan('Tests');
      await goTo(page, studio, '/tests?tab=coverage');
      await scan('Tests: coverage');
      await goTo(page, studio, '/tests?file=tests%2Fretries-and-timeouts.test.json&case=0');
      await expect(page.getByRole('region', { name: 'Graph of the case' })).toBeVisible();
      await scan('Tests: case');
      for (const tab of ['Simulate', 'Expect']) {
        await page
          .getByRole('complementary', { name: 'Case editor' })
          .getByRole('tab', { name: new RegExp(`^${tab}`) })
          .click();
        await scan(`Tests: case editor, ${tab}`);
      }
      await main(page).getByRole('button', { name: 'Run case' }).first().click();
      await expect(page.getByText('Changed since this run: run it again')).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByText('Passed', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
      await scan('Tests: case run');

      for (const section of [
        'executors',
        'notifiers',
        'triggers',
        'global-values',
        'defaults',
        'queues',
        'scheduler',
        'calendars',
        'files',
        'servers',
        'api',
        'other',
        'json'
      ]) {
        await goTo(page, studio, `/config#${section}`);
        await scan(`Config: ${section}`);
      }
      await goTo(page, studio, '/modules');
      await scan('Modules');
      await page.getByRole('textbox', { name: 'Search modules' }).fill('http');
      await page
        .getByRole('listitem')
        .filter({ has: page.getByText('@runnerty/executor-http', { exact: true }) })
        .getByRole('button', { name: 'Add' })
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await scan('Dialog: Add module');
      await closeDialog(page);
      await goTo(page, studio, '/environment');
      await scan('Environment');
      await goTo(page, studio, '/problems');
      await scan('Problems');
      await goTo(page, studio, '/nowhere');
      await scan('Not found');
    }
    await a.done();
  });
});

async function edgeNames(page: Page): Promise<string[]> {
  return page
    .getByRole('region', { name: 'Chain' })
    .locator('.react-flow__edge[aria-label]')
    .evaluateAll(edges => edges.map(e => e.getAttribute('aria-label') ?? ''));
}

// ───────────────────────────── axe: runs, the scheduler's registry ─────────────────────────────

test.describe('axe, runs', () => {
  test.use({ project: 'run-project', studioArgs: ['--offline'] });

  test('a run on the graph, the runs and a run detail, in both themes', async ({ page, studio }, testInfo) => {
    test.setTimeout(300_000);
    const a = audit(testInfo);
    await openChain(page, studio, 'FEATURES');
    await main(page).getByRole('button', { name: 'Run chain' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Run FEATURES' });
    await expect(dialog.getByRole('region', { name: 'Preview' }).getByText(/^Runs \(\d+\)$/)).toBeVisible({
      timeout: 30_000
    });
    await dialog.getByRole('button', { name: 'Run', exact: true }).click();
    const panel = page.getByRole('tabpanel', { name: 'Run' });
    await expect(panel.getByText('Took', { exact: true }).first()).toBeVisible({ timeout: 90_000 });
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(page, theme);
      await a.scan(page, 'Chain: run shown', theme);
      await goTo(page, studio, '/runs');
      await a.scan(page, 'Runs', theme);
      await page
        .getByRole('table', { name: 'Runs' })
        .getByRole('link', { name: 'FEATURES', exact: true })
        .first()
        .click();
      await expect(page).toHaveURL(/\/runs\/[^/?]+$/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await a.scan(page, 'Run detail', theme);
      await openChain(page, studio, 'FEATURES');
    }
    await a.done();
  });
});

test.describe('axe, scheduler', () => {
  test.use({ project: 'scheduler-project', studioArgs: ['--offline'] });

  test('the registry and a firing, in both themes', async ({ page, studio, engines }, testInfo) => {
    test.setTimeout(300_000);
    const a = audit(testInfo);
    const engine = engines.start(studio.dir);
    await engineTime(12_000);
    await engine.stop();
    await openApp(page, studio, '/scheduler');
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(page, theme);
      for (const tab of ['status', 'firings', 'deadlines']) {
        await goTo(page, studio, `/scheduler?tab=${tab}`);
        await a.scan(page, `Scheduler: ${tab}`, theme);
      }
      await goTo(page, studio, '/scheduler?tab=firings');
      await page
        .getByRole('table', { name: 'Firings' })
        .getByRole('link', { name: /^#\d+$/ })
        .first()
        .click();
      await expect(page.getByRole('heading', { level: 1, name: /^Firing #/ })).toBeVisible();
      await a.scan(page, 'Scheduler: firing', theme);
      await goTo(page, studio, '/scheduler?tab=firings');
      const backfill = main(page)
        .getByRole('button', { name: /^Backfill/ })
        .first();
      if (await backfill.isVisible()) {
        await backfill.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await a.scan(page, 'Dialog: Backfill', theme);
        await closeDialog(page);
      }
    }
    // The page asks the CLI for the firings while it is open: leave it, and let the last query end, before the
    // fixture checks that no process of the project is left.
    await page.goto('about:blank');
    await page.waitForTimeout(3_000);
    await a.done();
  });
});

// ───────────────────────────── The keyboard alone ─────────────────────────────
// Every step is a key press (the page is only loaded by its address): no click, no hover, no drag.

/** The element that has the focus. */
function focused(page: Page): Locator {
  return page.locator('*:focus');
}

/** Presses Tab (or Shift+Tab) until `target` has the focus. */
async function tabTo(page: Page, target: Locator, options: { back?: boolean; max?: number } = {}): Promise<void> {
  const max = options.max ?? 120;
  for (let i = 0; i < max; i++) {
    if (
      await target
        .first()
        .evaluate(el => el === document.activeElement, undefined, { timeout: 2_000 })
        .catch(() => false)
    )
      return;
    // A code editor keeps Tab (it indents): Escape first, then Tab leaves it, as its hint says.
    if (await page.evaluate(() => Boolean(document.activeElement?.closest('.cm-editor'))))
      await page.keyboard.press('Escape');
    await page.keyboard.press(options.back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

/** Presses `key` until the focused element's accessible name matches `name`. */
async function pressUntil(page: Page, key: string, name: RegExp, max = 30): Promise<void> {
  const label = (): Promise<string> =>
    focused(page)
      .first()
      .evaluate(el => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim())
      .catch(() => '');
  for (let i = 0; i < max; i++) {
    const before = await label();
    if (name.test(before)) return;
    await page.keyboard.press(key);
    // The canvas moves the focus on the next frame: wait for it to land before reading it again, or a fast loop
    // reads the old block, presses once more and walks past the one it wanted.
    await expect
      .poll(label, { timeout: 1_000 })
      .not.toBe(before)
      .catch(() => undefined);
  }
  throw new Error(`${key} never reached ${name}`);
}

/** The focused block of the canvas. */
function focusedBlock(page: Page): Locator {
  return page.locator('.react-flow__node:focus');
}

test.describe('keyboard', () => {
  test('a. from the Overview to a chain, then along its blocks, hearing what each is', async ({ page, studio }) => {
    await openApp(page, studio, '/');
    const link = page.getByRole('complementary', { name: 'Studio' }).getByRole('link', { name: /^ORDERS_PIPELINE\b/ });
    await tabTo(page, link);
    await page.keyboard.press('Enter');
    // The new page: its title is said, and the focus is on its heading.
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(page).toHaveTitle(/ · Chain · Runnerty Studio$/);
    await expect(page.getByRole('group', { name: 'Start of the chain' })).toBeVisible();

    // Tab reaches the canvas once: its one tab stop is Start.
    await tabTo(page, page.locator('.react-flow__node[tabindex="0"]'));
    await expect(focusedBlock(page)).toHaveAccessibleName('Start of the chain');
    await page.keyboard.press('ArrowRight');
    await expect(focusedBlock(page)).toHaveAccessibleName('Process GET_PENDING');
    await expect(focusedBlock(page)).toHaveAccessibleDescription(/^Executor \S+.*Runs when the chain starts/);
    await page.keyboard.press('ArrowRight');
    await expect(focusedBlock(page)).toHaveAccessibleName('Process NOTHING_TO_DO');
    await expect(focusedBlock(page)).toHaveAccessibleDescription(/Waits for GET_PENDING/);
    // ↓: the sibling (it waits for the same block), a for_each; → enters it.
    await page.keyboard.press('ArrowDown');
    await expect(focusedBlock(page)).toHaveAccessibleName('for_each PER_ORDER');
    await expect(focusedBlock(page)).toHaveAccessibleDescription(/once per row of GET_PENDING/);
    await page.keyboard.press('ArrowRight');
    await expect(focusedBlock(page)).toHaveAccessibleName('Process PER_ORDER/SCORE');
    await expect(focusedBlock(page)).toHaveAccessibleDescription(/Row process 1 of for_each PER_ORDER/);
    await page.keyboard.press('ArrowLeft');
    await expect(focusedBlock(page)).toHaveAccessibleName('for_each PER_ORDER');
    // Enter: the inspector of the block; Escape: back on the block.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('complementary', { name: 'Inspector' }).locator('*:focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(focusedBlock(page)).toHaveAccessibleName('for_each PER_ORDER');
    await page.keyboard.press('Home');
    await expect(focusedBlock(page)).toHaveAccessibleName('Start of the chain');
  });

  test('b. add a process after a block, fill it, link it, change the link, save', async ({ page, studio }) => {
    await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
    await tabTo(page, page.locator('.react-flow__node[tabindex="0"]'));
    await pressUntil(page, 'ArrowDown', /^Process CLOSE$/);
    // A: add a process after it, with the executor picked in the menu.
    await page.keyboard.press('a');
    await expect(page.getByRole('menu', { name: 'Add a process after' })).toBeVisible();
    await pressUntil(page, 'ArrowDown', /shell_default/);
    await page.keyboard.press('Enter');
    await expect(focusedBlock(page)).toHaveAccessibleName('Process NEW_PROCESS', { timeout: 5_000 });
    await expect(page.locator('[data-announcer]')).toHaveText(/Added NEW_PROCESS/);

    // Enter: the inspector; its Exec tab; the command; back to the canvas (Escape and Shift+Tab leave the
    // editor, Escape in the inspector goes back to the block).
    await page.keyboard.press('Enter');
    const inspectorPanel = page.getByRole('complementary', { name: 'Inspector' });
    await expect(inspectorPanel.getByRole('tab', { selected: true })).toBeFocused();
    await pressUntil(page, 'ArrowRight', /^Exec/);
    const command = inspectorPanel.getByRole('textbox', { name: /^Command/ });
    await tabTo(page, command);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('echo studio-a11y');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+Tab');
    await expect(command).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(focusedBlock(page)).toHaveAccessibleName('Process NEW_PROCESS');

    // L on FLAKY: make NEW_PROCESS wait for it too (no drag). The focus goes to the new link.
    await pressUntil(page, 'ArrowUp', /^Process FLAKY$/);
    await page.keyboard.press('l');
    await expect(page.getByRole('menu', { name: 'Link to' })).toBeVisible();
    await pressUntil(page, 'ArrowDown', /^NEW_PROCESS$/);
    await page.keyboard.press('Enter');
    const link = page.locator('.react-flow__edge:focus');
    await expect(link).toHaveAccessibleName('NEW_PROCESS after FLAKY, end', { timeout: 5_000 });
    // Its menu (Shift+F10): it waits for FLAKY to fail.
    await page.keyboard.press('Shift+F10');
    await pressUntil(page, 'ArrowDown', /^Waits for it to/);
    await page.keyboard.press('ArrowRight');
    await pressUntil(page, 'ArrowDown', /^fail$/);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-announcer]')).toHaveText('NEW_PROCESS after FLAKY, fail');
    await expect(page.locator('.react-flow__edge:focus')).toHaveAccessibleName(/^NEW_PROCESS after FLAKY, fail/);

    await page.keyboard.press('ControlOrMeta+S');
    await expectAllSaved(page);
    const saved = JSON.parse(readProjectFile(studio.dir, 'chains/retries-and-timeouts.json')) as {
      processes: { id: string; exec?: { command?: string }; depends_process?: unknown }[];
    };
    const added = saved.processes.find(p => p.id === 'NEW_PROCESS');
    expect(added?.exec).toMatchObject({ id: 'shell_default', command: 'echo studio-a11y' });
    expect(JSON.stringify(added?.depends_process)).toContain('{"$fail":"FLAKY"}');
    const checked = await validate(studio.dir);
    expect(checked.diagnostics.filter(d => d.level === 'error')).toEqual([]);
  });

  test('c. open Run chain, read its preview, cancel', async ({ page, studio }) => {
    await openChain(page, studio, 'ORDERS_PIPELINE');
    const run = main(page).getByRole('button', { name: 'Run chain', exact: true });
    await tabTo(page, run);
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Run ORDERS_PIPELINE' });
    await expect(dialog).toBeVisible();
    const preview = dialog.getByRole('region', { name: 'Preview' });
    await expect(preview.getByText(/^Runs \(\d+\)$/)).toBeVisible({ timeout: 30_000 });
    await tabTo(page, preview.getByRole('list', { name: 'Runs' }));
    await expect(focused(page)).toContainText('GET_PENDING');
    await tabTo(page, dialog.getByRole('button', { name: 'Cancel' }));
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(run).toBeFocused();
  });

  test('d. switch the Schedules view and reach an occurrence', async ({ page, studio }) => {
    await openApp(page, studio, '/schedules?date=2026-11-18&tz=Europe/Madrid');
    const views = main(page).getByRole('radiogroup', { name: 'View' });
    await tabTo(page, views.getByRole('radio', { checked: true }));
    await pressUntil(page, 'ArrowRight', /Week$/);
    await page.keyboard.press('Space');
    await expect(views.getByRole('radio', { name: /Week$/ })).toHaveAttribute('aria-checked', 'true');
    const occurrence = main(page)
      .getByRole('table', { name: 'Occurrences per day of the week' })
      .getByRole('button', { name: /on Wed 18 Nov, occurrences/ })
      .first();
    await tabTo(page, occurrence);
    await expect(occurrence).toHaveAccessibleName(/^\S+ on Wed 18 Nov, occurrences/);
    await page.keyboard.press('Enter');
    await expect(views.getByRole('radio', { name: /Day$/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('e. open a test case, break an expectation and reach its failure', async ({ page, studio }) => {
    test.setTimeout(150_000);
    await openApp(page, studio, '/tests');
    const caseLink = main(page)
      .getByRole('table', { name: 'Cases of tests/retries-and-timeouts.test.json' })
      .getByRole('link')
      .first();
    await tabTo(page, caseLink);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Graph of the case' })).toBeVisible();
    const tabs = page.getByRole('complementary', { name: 'Case editor' });
    await tabTo(page, tabs.getByRole('tab', { selected: true }));
    await pressUntil(page, 'ArrowRight', /^Expect/);
    const attempts = main(page).getByRole('textbox', { name: 'attempts of FLAKY' });
    await tabTo(page, attempts);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    await tabTo(page, main(page).getByRole('button', { name: 'Run case' }).first());
    await page.keyboard.press('Enter');
    const failures = main(page).getByRole('list', { name: 'Failures' });
    await expect(failures).toBeVisible({ timeout: 90_000 });
    const failure = failures.getByRole('button').first();
    await tabTo(page, failure);
    await expect(failure).toHaveAccessibleName(/^processes\.FLAKY\.attempts: expected 3, but it is 2/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'FLAKY', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  test('f. switch the theme from the sidebar, and open the shortcuts', async ({ page, studio }) => {
    await openApp(page, studio, '/');
    const theme = page.getByRole('complementary', { name: 'Studio' }).getByRole('radiogroup', { name: 'Theme' });
    await tabTo(page, theme.getByRole('radio', { checked: true }));
    // ? lists the shortcuts (from the same table the keys use); Escape gives the focus back.
    await page.keyboard.press('Shift+?');
    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('row', { name: /Go to Start/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(theme.getByRole('radio', { checked: true })).toBeFocused();
    await tabTo(page, theme.getByRole('radio', { checked: true }));
    await pressUntil(page, 'ArrowRight', /^Light$/);
    await page.keyboard.press('Space');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await pressUntil(page, 'ArrowLeft', /^Dark$/);
    await page.keyboard.press('Space');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
