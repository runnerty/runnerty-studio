// End-to-end tests of Runnerty Studio: the built server on a temp copy of test/fixtures/demo, the system Chrome,
// and the project's own runnerty CLI to check what the Studio wrote. See e2e/support/.
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import {
  block,
  canvasBlocks,
  clickEdge,
  container,
  draftText,
  expectAllSaved,
  expectUnsaved,
  fit,
  inspector,
  inspectorTab,
  link,
  openApp,
  openChain,
  replaceText,
  selectBlock,
  setJsonText,
  sidebarLink
} from './support/app.ts';
import {
  FIXTURE,
  fixtureFile,
  gitDiffNoIndex,
  inspect,
  listDir,
  portIsOpen,
  processesMentioning,
  readProjectFile,
  runnerty,
  runTests,
  startStudio,
  validate,
  writeProjectFile
} from './support/studio.ts';
import type { Studio } from './support/studio.ts';

const CHAINS = [
  'ORDERS_PIPELINE',
  'CUSTOMER_SEGMENTS',
  'STOCK_ALERTS',
  'RETRIES_AND_TIMEOUTS',
  'WEBHOOK_NEW_ORDER',
  'DEMO_RESET'
];
const RETRIES_FILE = 'chains/retries-and-timeouts.json';
const ORDERS_FILE = 'chains/orders-pipeline.json';
const ORDERS_TEST_FILE = 'tests/orders-pipeline.test.json';

interface ChainProcess {
  id: string;
  depends_process?: unknown;
  exec?: { id?: string; command?: string };
  for_each?: { processes?: ChainProcess[] };
}

function processOf(text: string, id: string): ChainProcess | undefined {
  const find = (list: ChainProcess[] | undefined): ChainProcess | undefined => {
    for (const item of list ?? []) {
      if (item.id === id) return item;
      const inner = find(item.for_each?.processes);
      if (inner) return inner;
    }
    return undefined;
  };
  const chain = JSON.parse(text) as { processes?: ChainProcess[]; sequence?: ChainProcess[] };
  return find(chain.processes) ?? find(chain.sequence);
}

async function expectProjectValid(dir: string): Promise<void> {
  const result = await validate(dir);
  expect(result.diagnostics.filter(d => d.level === 'error')).toEqual([]);
}

async function expectProjectTestsPass(dir: string): Promise<void> {
  const result = await runTests(dir);
  expect(result.tests).toHaveLength(9);
  expect(result.failed).toBe(0);
  expect(result.passed).toBe(9);
}

test('1. opens the project: six chains in the sidebar and the overview', async ({ page, studio }) => {
  await openApp(page, studio);
  const sidebar = page.getByRole('complementary', { name: 'Studio' });
  const chainLinks = sidebar.getByRole('list').filter({ has: page.getByRole('link', { name: /^ORDERS_PIPELINE/ }) });
  await expect(chainLinks.getByRole('link')).toHaveCount(6);
  for (const chain of CHAINS) {
    await expect(sidebar.getByRole('link', { name: new RegExp(`^${chain}\\b`) })).toHaveAttribute(
      'href',
      `/chains/${chain}`
    );
  }
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  // The first figure of the overview: its heading, then the number.
  const chains = main.getByRole('heading', { level: 2, name: 'Chains', exact: true }).first();
  await expect(chains).toBeVisible();
  await expect(chains.locator('xpath=../following-sibling::p[1]')).toHaveText('6');
  const table = main.getByRole('table');
  for (const chain of CHAINS) await expect(table.getByRole('link', { name: new RegExp(`^${chain} `) })).toBeVisible();
  // The demo has the durable scheduler on and no registry yet (the engine never ran): nothing to look at, so no
  // scheduler strip, and above all no error.
  await expect(main.getByText('No problems', { exact: true })).toBeVisible();
  await expect(main.getByRole('heading', { level: 2, name: 'Scheduler', exact: true })).toHaveCount(0);
});

test('2. every chain renders as a graph that matches runnerty inspect', async ({ page, studio }) => {
  const inspected = await inspect(studio.dir);
  expect(inspected.diagnostics.filter(d => d.level === 'error')).toEqual([]);
  await openApp(page, studio);
  for (const chain of CHAINS) {
    const main = inspected.chains.find(c => c.id === chain);
    expect(main, `inspect lists ${chain}`).toBeDefined();
    // The engine lists the rows of a for_each as a chain CHAIN__PROCESS.
    const forEach = inspected.chains
      .filter(c => c.id.startsWith(`${chain}__`))
      .map(c => ({ id: c.id.slice(chain.length + 2), rows: c.processes.map(p => p.id) }));

    await page.goto(`${studio.base}/chains/${chain}`);
    await expect(page.getByRole('group', { name: 'Start of the chain' })).toBeVisible();
    await expect(block(page, main!.processes[0].id)).toBeVisible();
    const { processes, containers } = await canvasBlocks(page);

    // A for_each with its own processes is a container whose rows are keyed CONTAINER/ROW; a for_each with an
    // exec of its own is one block marked "per row".
    const expectedMain = main!.processes.map(p => p.id);
    const singleExec = forEach.filter(f => !containers.includes(f.id)).map(f => f.id);
    const canvasMain = processes.filter(key => !key.includes('/') && !singleExec.includes(key));
    expect(canvasMain.sort(), `${chain}: processes of the main chain`).toEqual([...expectedMain].sort());
    expect(containers.sort(), `${chain}: for_each containers`).toEqual(
      forEach
        .filter(f => !singleExec.includes(f.id))
        .map(f => f.id)
        .sort()
    );
    for (const f of forEach) {
      if (singleExec.includes(f.id)) {
        expect(f.rows, `${chain}: rows of ${f.id}`).toEqual([f.id]);
        await expect(block(page, f.id)).toContainText('per row');
      } else {
        const rows = processes.filter(key => key.startsWith(`${f.id}/`)).map(key => key.slice(f.id.length + 1));
        expect(rows.sort(), `${chain}: rows of ${f.id}`).toEqual([...f.rows].sort());
        await expect(container(page, f.id)).toBeVisible();
      }
    }
    // No row process outside a for_each the engine knows.
    const strays = processes.filter(key => key.includes('/') && !forEach.some(f => key.startsWith(`${f.id}/`)));
    expect(strays, `${chain}: row blocks of no for_each`).toEqual([]);
  }
});

test('3. an edit on the canvas is saved to the file, adding lines only', async ({ page, studio }) => {
  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  await fit(page);
  // Add a shell process after CLOSE with the + of its block.
  await block(page, 'CLOSE').hover();
  await page.getByRole('button', { name: 'Add a process after CLOSE' }).click();
  await page.getByRole('menuitem', { name: /shell_default/ }).click();
  await expect(block(page, 'NEW_PROCESS')).toBeVisible();
  await expectUnsaved(page);
  // With the inspector closed the canvas keeps its size while dragging.
  await page.keyboard.press('Escape');
  await expect(inspector(page)).toHaveCount(0);
  await fit(page);
  // The project's tests simulate every process that runs: make it run only when CLOSE fails (the edge toolbar),
  // so that no test case of the fixture runs it.
  await clickEdge(page, 'NEW_PROCESS after CLOSE, end');
  await page.getByRole('toolbar', { name: 'Edge CLOSE to NEW_PROCESS' }).getByRole('radio', { name: 'fail' }).click();
  await expect(page.getByRole('button', { name: /^Edge CLOSE to NEW_PROCESS: / })).toBeVisible();
  await page.keyboard.press('Escape');
  // Link FLAKY to it by dragging.
  await link(page, 'FLAKY', 'NEW_PROCESS');
  await expect(page.getByRole('group', { name: /^NEW_PROCESS after FLAKY, end/ })).toBeAttached();
  // Its command, in the inspector's Exec tab.
  await selectBlock(page, 'NEW_PROCESS');
  await inspectorTab(page, 'Exec');
  await replaceText(page, inspector(page).getByRole('textbox', { name: /^Command/ }), 'echo studio-e2e');
  await expect(block(page, 'NEW_PROCESS')).toContainText('echo studio-e2e');
  await expectUnsaved(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+S');
  await expectAllSaved(page);
  await expect(page.getByRole('main').getByText('unsaved', { exact: true })).toHaveCount(0);

  const saved = readProjectFile(studio.dir, RETRIES_FILE);
  const added = processOf(saved, 'NEW_PROCESS');
  expect(added?.exec).toMatchObject({ id: 'shell_default', command: 'echo studio-e2e' });
  expect(added?.depends_process).toEqual({ $and: [{ $fail: 'CLOSE' }, { $end: 'FLAKY' }] });

  // Only added lines: every line of the original is still there, in order.
  const diff = await gitDiffNoIndex(path.join(FIXTURE, RETRIES_FILE), path.join(studio.dir, RETRIES_FILE));
  const changed = diff.split('\n').filter(line => /^[-+]/.test(line) && !/^(---|\+\+\+) /.test(line));
  expect(changed.filter(line => line.startsWith('-'))).toEqual([]);
  expect(changed.some(line => line.includes('NEW_PROCESS'))).toBe(true);
  const original = fixtureFile(RETRIES_FILE).split('\n');
  const lines = saved.split('\n');
  let at = 0;
  for (const line of original) {
    at = lines.indexOf(line, at);
    expect(at, `original line kept in order: ${line}`).toBeGreaterThanOrEqual(0);
    at++;
  }

  await expectProjectValid(studio.dir);
  await expectProjectTestsPass(studio.dir);
});

test('4. a parameter changed with the form is saved', async ({ page, studio }) => {
  await openChain(page, studio, 'ORDERS_PIPELINE');
  await selectBlock(page, 'NOTHING_TO_DO');
  await inspectorTab(page, 'Exec');
  const command = inspector(page).getByRole('textbox', { name: /^Command/ });
  await expect(command).toContainText('No pending orders');
  await replaceText(page, command, "echo 'Nothing pending (studio-e2e)'");
  await expect(block(page, 'NOTHING_TO_DO')).toContainText('Nothing pending (studio-e2e)');
  await expectUnsaved(page);
  await page.getByRole('main').getByRole('button', { name: /^Save/ }).click();
  await expectAllSaved(page);

  const saved = readProjectFile(studio.dir, ORDERS_FILE);
  expect(processOf(saved, 'NOTHING_TO_DO')?.exec?.command).toBe("echo 'Nothing pending (studio-e2e)'");
  // Nothing else changed: the file is the original with that one line replaced.
  expect(saved).toBe(
    fixtureFile(ORDERS_FILE).replace(
      "echo 'No pending orders: run npm run reset to have them again'",
      "echo 'Nothing pending (studio-e2e)'"
    )
  );
  await expectProjectValid(studio.dir);
  await expectProjectTestsPass(studio.dir);
});

test('5. undo and redo', async ({ page, studio }) => {
  const original = fixtureFile(RETRIES_FILE);
  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  const undo = page.getByRole('main').getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('main').getByRole('button', { name: 'Redo', exact: true });
  await expect(undo).toBeDisabled();

  // Two edits: the command of CLOSE, then the one of FALLBACK.
  await selectBlock(page, 'CLOSE');
  await inspectorTab(page, 'Exec');
  await replaceText(page, inspector(page).getByRole('textbox', { name: /^Command/ }), 'echo first-edit');
  await expect(block(page, 'CLOSE')).toContainText('echo first-edit');
  await selectBlock(page, 'FALLBACK');
  await inspectorTab(page, 'Exec');
  await replaceText(page, inspector(page).getByRole('textbox', { name: /^Command/ }), 'echo second-edit');
  await expect(block(page, 'FALLBACK')).toContainText('echo second-edit');
  await expectUnsaved(page);
  await page.keyboard.press('Escape');

  await undo.click();
  await expect(block(page, 'FALLBACK')).not.toContainText('echo second-edit');
  await expect(block(page, 'CLOSE')).toContainText('echo first-edit');
  await expectUnsaved(page);
  await undo.click();
  await expect(block(page, 'CLOSE')).toContainText('echo closed');
  // Back to the disk text: no draft, "All saved", nothing to save.
  await expectAllSaved(page);
  await expect(undo).toBeDisabled();
  await expect(page.getByRole('main').getByRole('button', { name: /^Save/ })).toBeDisabled();
  expect(await draftText(page, 'RETRIES_AND_TIMEOUTS')).toBe(original);

  await redo.click();
  await expect(block(page, 'CLOSE')).toContainText('echo first-edit');
  await expectUnsaved(page);
  await redo.click();
  await expect(block(page, 'FALLBACK')).toContainText('echo second-edit');
  await expect(redo).toBeDisabled();
  const redone = await draftText(page, 'RETRIES_AND_TIMEOUTS');
  expect(processOf(redone, 'CLOSE')?.exec?.command).toBe('echo first-edit');
  expect(processOf(redone, 'FALLBACK')?.exec?.command).toBe('echo second-edit');
  // Nothing was written.
  expect(readProjectFile(studio.dir, RETRIES_FILE)).toBe(original);
});

test('cancelling Save and run while saving finishes the save without starting a run', async ({ page, studio }) => {
  const chain = 'RETRIES_AND_TIMEOUTS';
  await openChain(page, studio, chain);
  await setJsonText(page, chain, fixtureFile(RETRIES_FILE).replace('echo closed', 'echo edited'));
  await expectUnsaved(page);

  const save = Promise.withResolvers<void>();
  await page.route('**/api/save', async route => {
    await save.promise;
    await route.continue();
  });
  let runs = 0;
  await page.route('**/api/runs', route => {
    if (route.request().method() !== 'POST') return route.continue();
    runs++;
    return route.abort();
  });
  const open = page.getByRole('main').getByRole('button', { name: 'Run chain' }).first();
  const dialog = page.getByRole('dialog', { name: `Run ${chain}` });
  try {
    await open.click();
    const started = page.waitForRequest('**/api/save');
    await dialog.getByRole('button', { name: 'Save and run' }).click();
    await started;
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await open.click();
    await expect(dialog).toBeVisible();
  } finally {
    save.resolve();
  }
  await expect(dialog.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expectAllSaved(page);
  expect(readProjectFile(studio.dir, RETRIES_FILE)).toContain('echo edited');
  expect(runs).toBe(0);
});

test('6. save is refused when validate finds a new error, and can be fixed', async ({ page, studio }) => {
  const original = fixtureFile(RETRIES_FILE);
  const closeExec = '"exec": { "id": "shell_default", "command": "echo closed" }';
  expect(original).toContain(closeExec);
  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  await setJsonText(
    page,
    'RETRIES_AND_TIMEOUTS',
    original.replace(closeExec, '"exec": { "id": "missing_executor", "command": "echo closed" }')
  );
  await expectUnsaved(page);
  await page.getByRole('main').getByRole('button', { name: /^Save/ }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('This change brings a new error');
  await expect(dialog).toContainText('missing_executor');
  await expect(dialog.getByRole('button', { name: 'Save anyway' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toHaveCount(0);
  await expectUnsaved(page);
  expect(readProjectFile(studio.dir, RETRIES_FILE)).toBe(original);

  // Fixed: a valid executor (and a new command) saves without asking.
  const fixed = original.replace(
    closeExec,
    '"exec": { "id": "shell_default", "command": "echo closed by studio-e2e" }'
  );
  await setJsonText(page, 'RETRIES_AND_TIMEOUTS', fixed);
  await page.getByRole('main').getByRole('button', { name: /^Save/ }).click();
  await expectAllSaved(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(readProjectFile(studio.dir, RETRIES_FILE)).toBe(fixed);
  await expectProjectValid(studio.dir);
});

/** The chain text with one more shell process at the end of `processes` (as a hand edit would add it). */
function withProcess(text: string, id: string): string {
  const end = text.lastIndexOf('  ]\n}');
  expect(end).toBeGreaterThan(0);
  const before = text.slice(0, end).replace(/\s*$/, '');
  return `${before},\n    { "id": "${id}", "exec": { "id": "shell_default", "command": "echo ${id}" } }\n  ]\n}\n`;
}

test('7. a hand edit of the file shows up, and a conflict asks which version to keep', async ({ page, studio }) => {
  const original = fixtureFile(RETRIES_FILE);
  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  await expectAllSaved(page);
  // A mark in the page: it is still there at the end only if the page was never reloaded.
  await page.evaluate(() => ((window as unknown as { e2eMark: string }).e2eMark = 'not reloaded'));

  // No unsaved changes: the page follows the disk.
  writeProjectFile(studio.dir, RETRIES_FILE, withProcess(original, 'HAND_ADDED'));
  await expect(block(page, 'HAND_ADDED')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('retries-and-timeouts.json reloaded from disk').first()).toBeVisible();
  await expectAllSaved(page);

  // An unsaved change, then the disk changes: the conflict banner.
  await selectBlock(page, 'CLOSE');
  await inspectorTab(page, 'Exec');
  await replaceText(page, inspector(page).getByRole('textbox', { name: /^Command/ }), 'echo mine');
  await expect(block(page, 'CLOSE')).toContainText('echo mine');
  await expectUnsaved(page);
  const disk = withProcess(withProcess(original, 'HAND_ADDED'), 'HAND_SECOND');
  writeProjectFile(studio.dir, RETRIES_FILE, disk);
  const banner = page.getByRole('alert').filter({ hasText: 'changed on disk while you were editing it' });
  await expect(banner).toBeVisible({ timeout: 10_000 });
  await expect(banner.getByRole('button', { name: 'Keep mine' })).toBeVisible();
  await banner.getByRole('button', { name: 'Load disk version' }).click();
  await expect(banner).toHaveCount(0);
  await expect(block(page, 'HAND_SECOND')).toBeVisible();
  await expect(block(page, 'CLOSE')).toContainText('echo closed');
  await expectAllSaved(page);
  expect(await draftText(page, 'RETRIES_AND_TIMEOUTS')).toBe(disk);
  expect(readProjectFile(studio.dir, RETRIES_FILE)).toBe(disk);
  expect(await page.evaluate(() => (window as unknown as { e2eMark?: string }).e2eMark)).toBe('not reloaded');
});

test('8. a rename reaches every file that names the id, previewed first', async ({ page, studio }) => {
  const original = fixtureFile(ORDERS_FILE);
  const originalTest = fixtureFile(ORDERS_TEST_FILE);
  await openChain(page, studio, 'ORDERS_PIPELINE');
  await selectBlock(page, 'PER_ORDER/SAVE');
  await inspector(page).getByRole('button', { name: 'Rename SAVE' }).click();
  const ask = page.getByRole('dialog');
  await ask.getByLabel('New id').fill('SAVE_ORDER');
  await ask.getByRole('button', { name: 'Continue' }).click();

  // The preview names the chain and the test file (line 87 holds `"process": "SAVE"`).
  const preview = page.getByRole('dialog', { name: 'Rename SAVE to SAVE_ORDER' });
  await expect(preview).toBeVisible();
  await expect(preview.getByText(ORDERS_FILE)).toBeVisible();
  await expect(preview.getByText(ORDERS_TEST_FILE)).toBeVisible();
  await expect(preview.getByText(':87', { exact: true })).toBeVisible();

  // Cancel changes nothing.
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectAllSaved(page);
  expect(await draftText(page, 'ORDERS_PIPELINE')).toBe(original);

  // Rename, save: both files change, validate and the 9 cases still pass.
  await inspector(page).getByRole('button', { name: 'Rename SAVE' }).click();
  await page.getByRole('dialog').getByLabel('New id').fill('SAVE_ORDER');
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('dialog', { name: 'Rename SAVE to SAVE_ORDER' }).getByRole('button', { name: 'Rename' }).click();
  await expect(block(page, 'PER_ORDER/SAVE_ORDER')).toBeVisible();
  await expect(block(page, 'PER_ORDER/SAVE')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+S');
  await expectAllSaved(page);

  const chain = readProjectFile(studio.dir, ORDERS_FILE);
  const tests = readProjectFile(studio.dir, ORDERS_TEST_FILE);
  expect(chain).toContain('"id": "SAVE_ORDER"');
  expect(chain).not.toMatch(/"SAVE"/);
  expect(tests).toContain('"process": "SAVE_ORDER"');
  expect(tests).not.toMatch(/"SAVE"/);
  // Only lines that named SAVE changed: same number of lines in both files.
  expect(chain.split('\n').length).toBe(original.split('\n').length);
  expect(tests.split('\n').length).toBe(originalTest.split('\n').length);
  expect((await validate(studio.dir)).diagnostics.filter(d => d.level === 'error')).toEqual([]);
  const results = await runTests(studio.dir);
  expect(results.failed).toBe(0);
  expect(results.passed).toBe(9);
});

test('9. schedules shows the next 20 and the limit of the CLI', async ({ page, studio }) => {
  await openApp(page, studio, '/schedules?view=list');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Schedules' })).toBeVisible();
  const card = main
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'ORDERS_PIPELINE', exact: true }) });
  const footer = card.locator('footer');
  await expect(footer).toContainText(/Next 20 · covers until \S/);
  await expect(card.getByRole('table').getByRole('row')).toHaveCount(21);
  const more = footer.getByRole('button', { name: 'Show more' });
  for (let shown = 40; shown <= 100; shown += 20) {
    await more.click();
    await expect(footer).toContainText(`Next ${shown} · covers until`);
  }
  await expect(more).toHaveCount(0);
  await expect(footer).toContainText('The CLI returns at most 100 occurrences per chain.');
  await expect(card.getByRole('table').getByRole('row')).toHaveCount(101);
});

test('9b. relative times of the schedule never say "60 min"', async ({ page, studio }) => {
  // Regression: the minutes were rounded after the hours were floored, so 1 h 59 min 40 s read "in 1 h 60 min"
  // (and 59 min 40 s "in 60 min"). With the browser's clock 20 s after a ten-minute mark, every occurrence of
  // ORDERS_PIPELINE (*/10) a whole number of hours later would show it.
  const tenMinutes = 10 * 60_000;
  const mark = Math.floor(Date.now() / tenMinutes) * tenMinutes;
  await page.clock.setFixedTime(new Date(mark + 20_000));
  await openApp(page, studio, '/schedules?view=list');
  const card = page
    .getByRole('main')
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'ORDERS_PIPELINE', exact: true }) });
  const rows = card.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(21);
  const when = await rows.evaluateAll(list => list.slice(1).map(row => row.children[2]?.textContent ?? ''));
  expect(when.length).toBe(20);
  expect(when.filter(text => /\b60 min\b/.test(text))).toEqual([]);
});

test('10. problems lists a problem of a draft and opens its block', async ({ page, studio }) => {
  const original = fixtureFile(RETRIES_FILE);
  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  await setJsonText(
    page,
    'RETRIES_AND_TIMEOUTS',
    original.replace(
      '"exec": { "id": "shell_default", "command": "echo closed" }',
      '"exec": { "id": "missing_executor", "command": "echo closed" }'
    )
  );
  await expectUnsaved(page);
  await sidebarLink(page, 'Problems');
  const main = page.getByRole('main');
  const problem = main.getByRole('button').filter({ hasText: 'missing_executor' });
  await expect(problem).toHaveCount(1);
  await expect(problem).toContainText('CLOSE');
  await problem.click();
  await expect(page).toHaveURL(/\/chains\/RETRIES_AND_TIMEOUTS\?process=CLOSE/);
  await expect(inspector(page).getByRole('heading', { level: 2 }).first()).toHaveText('CLOSE');
  await expect(page.locator('.react-flow__node.selected')).toHaveAttribute('data-id', 'CLOSE');
  // The draft is still there.
  await expectUnsaved(page);
});

// ── Runs against the demo database (127.0.0.1:13306) ──

const DB_PORT = 13306;
/** Set when a test changed the database and has not run DEMO_RESET since. */
let databaseDirty = false;

test.afterAll(async () => {
  if (!databaseDirty) return;
  // A test that ran ORDERS_PIPELINE failed before its own DEMO_RESET: reset the database from a fresh copy.
  const studio = await startStudio();
  try {
    const result = await runnerty(studio.dir, ['run', '-f', 'DEMO_RESET', '--end'], 120_000);
    if (result.code !== 0) throw new Error(`DEMO_RESET failed:\n${result.stdout}\n${result.stderr}`);
    databaseDirty = false;
  } finally {
    await studio.stop();
  }
});

/** The Run tab of the chain page's bottom panel. */
function runPanel(page: Page): Locator {
  return page.getByRole('tabpanel', { name: 'Run' });
}

function runRow(page: Page, name: RegExp): Locator {
  return runPanel(page).getByRole('table', { name: 'Processes of the run' }).getByRole('row', { name });
}

/** The state the block of a process shows in a run (`Run state: ended · started …`). */
function runState(page: Page, key: string): Locator {
  return block(page, key).locator('[aria-label^="Run state: "]');
}

/** Run chain → the dialog with its preview → Run (with custom values when given). Returns the dialog's preview. */
async function runChain(page: Page, chain: string, customValues?: string): Promise<string[]> {
  await page.getByRole('main').getByRole('button', { name: 'Run chain' }).first().click();
  const dialog = page.getByRole('dialog', { name: `Run ${chain}` });
  const preview = dialog.getByRole('region', { name: 'Preview' });
  await expect(preview.getByText(/^Runs \(\d+\)$/)).toBeVisible({ timeout: 30_000 });
  const runs = await preview
    .getByRole('list')
    .first()
    .getByRole('listitem')
    .evaluateAll(items => items.map(item => (item.textContent ?? '').trim()));
  if (customValues !== undefined) {
    // (the values form shows when the chain reads values: the JSON view takes the text as it is)
    await dialog
      .getByRole('radiogroup', { name: 'Edit the custom values as' })
      .getByRole('radio', { name: 'JSON' })
      .click();
    await replaceText(page, dialog.getByRole('textbox', { name: 'Custom values' }), customValues);
  }
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  return runs;
}

/** Waits for the run shown in the panel to be over, and returns its status (Ended, Error, Stopped…). */
async function runEnds(page: Page, timeout = 90_000): Promise<string> {
  const panel = runPanel(page);
  await expect(panel.getByText('Took', { exact: true })).toBeVisible({ timeout });
  return (
    (await panel
      .getByText(/^(Ended|Error|Stopped|Unknown|Failed to start)$/)
      .first()
      .textContent()) ?? ''
  );
}

async function runDemoReset(page: Page, studio: Studio): Promise<void> {
  await openChain(page, studio, 'DEMO_RESET');
  const preview = await runChain(page, 'DEMO_RESET');
  expect(preview).toEqual(['ORDERS_PENDING', 'REMOVE_WEBHOOK_ORDERS', 'EMPTY_RUNS', 'EMPTY_ALERTS']);
  expect(await runEnds(page)).toBe('Ended');
  for (const id of preview) await expect(runRow(page, new RegExp(`^${id} Ended`))).toBeVisible();
}

test('11. a manual run against the database, followed live', async ({ page, studio }) => {
  test.skip(!(await portIsOpen(DB_PORT)), `The demo MySQL is not listening on 127.0.0.1:${DB_PORT}`);
  databaseDirty = true;
  await openApp(page, studio);
  await runDemoReset(page, studio);

  // First run: the 8 sample orders are pending.
  await openChain(page, studio, 'ORDERS_PIPELINE');
  const preview = await runChain(page, 'ORDERS_PIPELINE');
  expect(preview).toEqual([
    'GET_PENDING',
    'PER_ORDER › SCORE',
    'PER_ORDER › SAVE',
    'PER_ORDER › ALERT',
    'NOTHING_TO_DO',
    'REPORT',
    'RECORD_RUN'
  ]);
  expect(await runEnds(page)).toBe('Ended');
  await expect(runRow(page, /^GET_PENDING Ended/)).toBeVisible();
  await expect(runRow(page, /^NOTHING_TO_DO Ignored .*when condition was not met/)).toBeVisible();
  const perOrder = runRow(page, /^PER_ORDER for_each/);
  await expect(perOrder).toHaveAccessibleName(/^PER_ORDER for_each 8 \/ 8 rows Ended/);
  await expect(perOrder).not.toHaveAccessibleName(/failed/);
  await expect(runRow(page, /^REPORT Ended/)).toBeVisible();
  await expect(runRow(page, /^RECORD_RUN Ended/)).toBeVisible();
  // The blocks of the canvas carry the states.
  await expect(runState(page, 'GET_PENDING')).toHaveAttribute('aria-label', /^Run state: ended/);
  await expect(runState(page, 'NOTHING_TO_DO')).toHaveAttribute('aria-label', /^Run state: ignored · when/);
  await expect(container(page, 'PER_ORDER')).toContainText('rows 8/8');
  await expect(container(page, 'PER_ORDER')).not.toContainText('failed');
  await expect(runState(page, 'PER_ORDER/SCORE')).toHaveAttribute('aria-label', /^Run state: ended/);
  await expect(runState(page, 'PER_ORDER/SAVE')).toHaveAttribute('aria-label', /^Run state: ended/);
  await expect(runState(page, 'REPORT')).toHaveAttribute('aria-label', /^Run state: ended/);
  await expect(runState(page, 'RECORD_RUN')).toHaveAttribute('aria-label', /^Run state: ended/);
  // An output and the report file in the details of the processes.
  await runPanel(page)
    .getByRole('table', { name: 'Processes of the run' })
    .getByText('GET_PENDING', { exact: true })
    .click();
  await expect(runPanel(page).getByRole('row', { name: 'count 8', exact: true })).toBeVisible();
  await runPanel(page)
    .getByRole('table', { name: 'Processes of the run' })
    .getByText('REPORT', { exact: true })
    .click();
  await expect(
    runPanel(page)
      .getByText(/orders_report\.csv/)
      .first()
  ).toBeVisible();
  // The log has the chain's "ended" line.
  await runPanel(page).getByRole('tab', { name: /^Log/ }).click();
  await expect(runPanel(page).getByRole('log')).toContainText('✔ ORDERS_PIPELINE ended');
  await runPanel(page).getByRole('tab', { name: 'Processes' }).click();

  // Second run: no pending orders. NOTHING_TO_DO ends, the for_each has no rows, REPORT is left out by its
  // `when` (count > 0) and RECORD_RUN, which depends on REPORT, does not run either.
  const again = await runChain(page, 'ORDERS_PIPELINE');
  expect(again).toHaveLength(7);
  await expect(runPanel(page).getByRole('combobox', { name: 'Run to show' })).toBeVisible();
  expect(await runEnds(page)).toBe('Ended');
  await expect(runRow(page, /^GET_PENDING Ended/)).toBeVisible();
  await expect(runRow(page, /^NOTHING_TO_DO Ended/)).toBeVisible();
  await expect(runRow(page, /^PER_ORDER for_each/)).toHaveAccessibleName(/^PER_ORDER for_each 0 \/ 0 rows Ended/);
  await expect(runRow(page, /^REPORT Ignored .*when condition was not met/)).toBeVisible();
  await expect(runRow(page, /^RECORD_RUN Ignored/)).toBeVisible();
  await expect(runState(page, 'NOTHING_TO_DO')).toHaveAttribute('aria-label', /^Run state: ended/);
  await expect(runState(page, 'REPORT')).toHaveAttribute('aria-label', /^Run state: ignored · when/);
  await expect(runState(page, 'RECORD_RUN')).toHaveAttribute('aria-label', /^Run state: ignored/);
  await expect(container(page, 'PER_ORDER')).toContainText('rows 0/0');
  await expect(runState(page, 'PER_ORDER/SCORE')).toHaveCount(0);
  await runPanel(page)
    .getByRole('table', { name: 'Processes of the run' })
    .getByText('GET_PENDING', { exact: true })
    .click();
  await expect(runPanel(page).getByRole('row', { name: 'count 0', exact: true })).toBeVisible();

  // Leave the database as it was found.
  await runDemoReset(page, studio);
  databaseDirty = false;
});

test('12. a run is stopped, and nothing of it is left', async ({ page, studio }) => {
  // SLOW waits @GV(WAIT) but has a timeout of 2s, so no value of WAIT keeps it running: the copy gets a longer
  // timeout (10m), then the run asks WAIT = 60s through its custom values.
  const original = fixtureFile(RETRIES_FILE);
  const timeout = '"timeout": { "delay": "2s", "action": "error" }';
  expect(original).toContain(timeout);
  writeProjectFile(
    studio.dir,
    RETRIES_FILE,
    original.replace(timeout, '"timeout": { "delay": "10m", "action": "error" }')
  );

  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  await runChain(page, 'RETRIES_AND_TIMEOUTS', '{"WAIT": "60s"}');
  await expect(runRow(page, /^SLOW Running/)).toBeVisible({ timeout: 30_000 });
  await expect(runState(page, 'SLOW')).toHaveAttribute('aria-label', /^Run state: running/);
  const engine = (await processesMentioning(studio.dir)).filter(p => p.pid !== studio.pid);
  expect(engine.length, 'the engine of the run is alive').toBeGreaterThan(0);
  expect(listDir(studio.dir, '.runnerty/studio/runs')).toHaveLength(1);

  await runPanel(page).getByRole('button', { name: 'Stop', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop run' }).click();
  expect(await runEnds(page, 60_000)).toBe('Stopped');
  await expect(runRow(page, /^SLOW Stopped/)).toBeVisible();
  await expect(runState(page, 'SLOW')).toHaveAttribute('aria-label', /^Run state: stopped/);

  await expect
    .poll(async () => (await processesMentioning(studio.dir)).filter(p => p.pid !== studio.pid), { timeout: 20_000 })
    .toEqual([]);
  await expect.poll(() => listDir(studio.dir, '.runnerty/studio/runs'), { timeout: 20_000 }).toEqual([]);
});

test('13. without the session there is no project data', async ({ browser, studio }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${studio.base}/`);
    await expect(page.getByText('Session expired')).toBeVisible();
    await expect(page.getByText('ORDERS_PIPELINE')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /ORDERS_PIPELINE/ })).toHaveCount(0);
    const res = await page.request.get(`${studio.base}/api/project`);
    expect(res.status()).toBe(401);
    const body = await res.text();
    expect(body).not.toContain('ORDERS_PIPELINE');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
