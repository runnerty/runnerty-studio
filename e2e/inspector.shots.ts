// Screenshots of the inspector, and scripted edits asserted on the draft text, against the mock API.
//   VITE_MOCK=1 node_modules/.bin/vite --port 5202 --strictPort &
//   node e2e/inspector.shots.ts [baseUrl] [outDir] [--only=shots|edits]
// Uses the system Chrome (channel 'chrome'); prints console errors and failed checks, exits 1 when there are any.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const only = process.argv.find(arg => arg.startsWith('--only='))?.slice(7);
const base = args[0] ?? 'http://127.0.0.1:5202';
const out = args[1] ?? '.tmp/shots-inspector';
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const failures: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1280, height: 1000 },
  deviceScaleFactor: 2,
  colorScheme: 'dark'
});
const page = await context.newPage();
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));
page.on('dialog', dialog => void dialog.accept());

const ORDERS = 'chains/orders-pipeline.json';

async function open(query: string): Promise<void> {
  await page.goto(`${base}/features/inspector/dev/harness.html?${query}`);
  await page.waitForSelector('[data-testid="inspector"] h2', { timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function tab(name: string): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(350);
}

/** The inspector only, at its full height (its scroll area grown to show everything). */
async function shot(name: string): Promise<void> {
  const inspector = page.locator('[data-testid="inspector"]');
  const extra = await page.evaluate(() => {
    const scroll = document.querySelector<HTMLElement>('[data-testid="inspector"] [data-inspector-scroll]');
    return scroll ? scroll.scrollHeight - scroll.clientHeight : 0;
  });
  if (extra > 0) await page.setViewportSize({ width: 1280, height: Math.min(1000 + extra, 6000) });
  await page.waitForTimeout(250);
  await inspector.screenshot({ path: `${out}/${name}.png` });
  if (extra > 0) await page.setViewportSize({ width: 1280, height: 1000 });
  console.log(`${name}.png`);
}

async function text(fileId: string): Promise<string> {
  return page.evaluate(
    id => (window as unknown as { __harness: { text(id: string): string } }).__harness.text(id),
    fileId
  );
}

async function select(chain: string, selection: unknown, focus?: (string | number)[]): Promise<void> {
  await page.evaluate(
    ([c, s, f]) =>
      (window as unknown as { __harness: { select(c: string, s: unknown, f?: unknown): void } }).__harness.select(
        c as string,
        s,
        f ?? undefined
      ),
    [chain, selection, focus] as const
  );
  await page.waitForTimeout(400);
}

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  ok  ${name}`);
  else {
    failures.push(`${name} ${detail}`);
    console.log(`  FAIL ${name} ${detail}`);
  }
}

if (only !== 'edits' && only !== 'popovers') {
  const tabsOf = ['General', 'Exec', 'Flow', 'Data', 'Notify', 'JSON'];
  const cases: [string, string, string[]][] = [
    ['get-pending', 'chain=ORDERS_PIPELINE&sel=node:GET_PENDING', tabsOf],
    ['score', 'chain=ORDERS_PIPELINE&sel=node:PER_ORDER/SCORE', tabsOf],
    ['alert', 'chain=ORDERS_PIPELINE&sel=node:PER_ORDER/ALERT', tabsOf],
    ['report', 'chain=ORDERS_PIPELINE&sel=node:REPORT', tabsOf],
    ['per-order', 'chain=ORDERS_PIPELINE&sel=node:PER_ORDER', ['General', 'Flow', 'Notify', 'JSON']],
    ['close-and', 'chain=RETRIES_AND_TIMEOUTS&sel=node:CLOSE', ['General', 'Exec', 'Flow', 'Notify']],
    ['close-or-true', 'fixture=plan-reference&chain=ORDER_EXPORT&sel=node:CLOSE', ['Flow', 'JSON']],
    ['send-to-crm', 'fixture=plan-reference&chain=ORDER_EXPORT&sel=node:SEND_TO_CRM', ['Flow']],
    ['edge-finalized', 'chain=ORDERS_PIPELINE&sel=edge:dependency:PER_ORDER->REPORT', []],
    ['edge-after-rows', 'chain=ORDERS_PIPELINE&sel=edge:dependency:GET_PENDING->NOTHING_TO_DO', []],
    ['chain', 'chain=ORDERS_PIPELINE&sel=chain', ['General', 'Starts', 'Defaults', 'Notify', 'More', 'JSON']],
    ['chain-webhook', 'chain=WEBHOOK_NEW_ORDER&sel=chain', ['Starts']],
    ['alert-diagnostic', 'chain=ORDERS_PIPELINE&sel=node:PER_ORDER/ALERT&diag=1', ['Exec', 'General']],
    ['slow-silenced', 'chain=RETRIES_AND_TIMEOUTS&sel=node:SLOW', ['Notify', 'Flow']]
  ];
  for (const [name, query, tabs] of cases) {
    await open(query);
    if (tabs.length === 0) await shot(name);
    for (const t of tabs) {
      await tab(t);
      await shot(`${name}-${t.toLowerCase()}`);
    }
  }
}

if (only === 'popovers') {
  // Against the real server through a non-mock Vite (pass its base and add the session token in the query).
  await page.goto(
    `${base}/features/inspector/dev/harness.html?token=${process.env.STUDIO_TOKEN ?? ''}&chain=ORDERS_PIPELINE&sel=node:PER_ORDER/ALERT`
  );
  await page.waitForSelector('[data-testid="inspector"] h2', { timeout: 15_000 });
  await tab('Exec');
  const value = page.getByRole('textbox', { name: 'Value of CUSTOMER' });
  await value.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('@GV(shop_currency) @ITEM(customer) @GV(TYPO) @UPPER(@GV(CHAIN_ID))');
  await page.waitForTimeout(500);
  await page.locator('[data-field-path="exec.env"] [aria-label="Resolves to"]').nth(1).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/popover-resolves-to.png` });
  console.log('popover-resolves-to.png');
  await page.keyboard.press('Escape');
  const command = page.getByRole('textbox', { name: /^Command/ });
  await command.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' @OU');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/popover-autocomplete.png` });
  console.log('popover-autocomplete.png');
  await page.keyboard.press('Escape');
  await page.locator('[data-field-path="exec.command"] [aria-label="Function catalog"]').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/popover-catalog.png` });
  console.log('popover-catalog.png');
  await page.keyboard.press('Escape');
}

if (only !== 'shots' && only !== 'popovers') {
  console.log('\nedits');
  const PLANTED = [
    '"x_chain_keep": true',
    '"x_process_keep": { "note": "planted" }',
    '"x_exec_keep": 1',
    '"x_row_keep": [1, 2]'
  ];
  const plantsKept = (draft: string) => PLANTED.every(plant => draft.includes(plant));
  const processOf = (draft: string, id: string): Record<string, unknown> => {
    const find = (list: unknown): Record<string, unknown> | undefined => {
      for (const item of (Array.isArray(list) ? list : []) as Record<string, unknown>[]) {
        if (item.id === id) return item;
        const inner = find((item.for_each as { processes?: unknown } | undefined)?.processes);
        if (inner) return inner;
      }
      return undefined;
    };
    const chain = JSON.parse(draft) as { processes?: unknown; sequence?: unknown };
    return find(chain.processes) ?? find(chain.sequence) ?? {};
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const afterEdit = async (name: string, test: (draft: string) => boolean, file = ORDERS) => {
    await page.waitForTimeout(650);
    const draft = await text(file);
    check(name, test(draft));
    if (file === ORDERS) check(`${name}: planted keys kept`, plantsKept(draft));
  };
  const field = (name: RegExp | string) => page.getByRole('textbox', { name }).first();
  const typeInto = async (name: RegExp | string, value: string) => {
    await field(name).click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(value);
  };
  const choose = async (combobox: RegExp | string, option: RegExp | string) => {
    await page.getByRole('combobox', { name: combobox }).first().click();
    await page.getByRole('option', { name: option }).first().click();
  };

  await open('chain=ORDERS_PIPELINE&sel=node:PER_ORDER/ALERT&plant=1');
  const original = await text(ORDERS);
  check('fixture has the planted keys', plantsKept(original));

  // 1. A shell command
  await tab('Exec');
  await typeInto(/^Command/, 'echo "$ORDER_ID" done');
  await afterEdit(
    'shell command changed',
    d =>
      processOf(d, 'ALERT').exec !== undefined &&
      (processOf(d, 'ALERT').exec as Record<string, unknown>).command === 'echo "$ORDER_ID" done'
  );

  // 2. An env variable
  await page.getByRole('button', { name: 'Add variable' }).click();
  await page.waitForTimeout(400);
  await typeInto('Value of NAME', '@ITEM(sku)');
  await afterEdit(
    'env variable added',
    d => (processOf(d, 'ALERT').exec as { env: Record<string, unknown> }).env.NAME === '@ITEM(sku)'
  );
  await shot('edit-alert-env');

  // 3. values[1] of SAVE
  await select('ORDERS_PIPELINE', { kind: 'node', key: 'PER_ORDER/SAVE' });
  await tab('Exec');
  await typeInto('Value of ?2', '@ITEM(amount)');
  await afterEdit('values[1] changed', d =>
    same((processOf(d, 'SAVE').exec as { values: unknown[] }).values, [
      '@OUT(SCORE, decision)',
      '@ITEM(amount)',
      '@ITEM(id)'
    ])
  );

  // 4. mysql Query → SQL file, and back with undo
  await select('ORDERS_PIPELINE', { kind: 'node', key: 'GET_PENDING' });
  await tab('Exec');
  await page.getByRole('radio', { name: 'SQL file' }).click();
  await afterEdit('mysql switched to SQL file', d => {
    const exec = processOf(d, 'GET_PENDING').exec as Record<string, unknown>;
    return (
      exec.command === undefined && exec.command_file === '' && same(exec.values, ['pending']) && exec.x_exec_keep === 1
    );
  });
  await shot('edit-get-pending-sql-file');
  await page.evaluate(() => (window as unknown as { __harness: { undo(): void } }).__harness.undo());
  await afterEdit(
    'undo brings the query back',
    d => typeof (processOf(d, 'GET_PENDING').exec as Record<string, unknown>).command === 'string'
  );

  // 5. Add and remove a dependency term
  await select('ORDERS_PIPELINE', { kind: 'node', key: 'RECORD_RUN' });
  await tab('Flow');
  await choose('Add a dependency', 'GET_PENDING');
  await afterEdit('dependency added', d => same(processOf(d, 'RECORD_RUN').depends_process, ['REPORT', 'GET_PENDING']));
  await page.getByRole('button', { name: 'Remove REPORT' }).click();
  await afterEdit('dependency removed', d => same(processOf(d, 'RECORD_RUN').depends_process, ['GET_PENDING']));

  // 6. when = @OUT(GET_PENDING, count) $gt 0
  await page.getByRole('button', { name: 'Add condition' }).first().click();
  await page.waitForTimeout(300);
  await typeInto('Expression', '@OUT(GET_PENDING, count)');
  await page.waitForTimeout(300);
  await choose('Operator', '> greater');
  await typeInto('Value', '0');
  await afterEdit('when built', d => same(processOf(d, 'RECORD_RUN').when, { '@OUT(GET_PENDING, count)': { $gt: 0 } }));
  await shot('edit-record-run-flow');

  // 7. An output
  await select('ORDERS_PIPELINE', { kind: 'node', key: 'GET_PENDING' });
  await tab('Data');
  await page.getByRole('button', { name: 'Add output' }).click();
  await page.waitForTimeout(400);
  await typeInto('Expression of name', '@GV(PROCESS_EXEC_DB_FIRSTROW_ID)');
  await page.getByRole('textbox', { name: 'Name of name' }).fill('first_id');
  await page.getByRole('textbox', { name: 'Name of first_id' }).count();
  await page.keyboard.press('Enter');
  await afterEdit('output added', d =>
    same(processOf(d, 'GET_PENDING').outputs, {
      count: '@GV(PROCESS_EXEC_DB_COUNTROWS)',
      first_id: '@GV(PROCESS_EXEC_DB_FIRSTROW_ID)'
    })
  );

  // 8. Silence the inherited on_fail
  await tab('Notify');
  await page.getByRole('button', { name: 'Silence' }).click();
  await afterEdit('inherited on_fail silenced', d =>
    same((processOf(d, 'GET_PENDING').notifications as Record<string, unknown>).on_fail, [])
  );
  await shot('edit-get-pending-notify');

  // 9. The JSON tab
  await tab('JSON');
  const before = processOf(await text(ORDERS), 'GET_PENDING');
  const nothingBefore = JSON.stringify(processOf(await text(ORDERS), 'NOTHING_TO_DO'));
  await page.locator('[data-testid="inspector"] .cm-content').click({ position: { x: 40, y: 12 } });
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(JSON.stringify({ ...before, priority: 5 }, null, 2));
  await afterEdit(
    'JSON tab edit',
    d => processOf(d, 'GET_PENDING').priority === 5 && JSON.stringify(processOf(d, 'NOTHING_TO_DO')) === nothingBefore
  );
  await page.keyboard.insertText('{');
  await page.waitForTimeout(400);
  check('invalid JSON shows the error', (await page.getByText('Not valid JSON, nothing written').count()) > 0);
  await afterEdit('invalid JSON writes nothing', d => processOf(d, 'GET_PENDING').priority === 5);
  await page.keyboard.press('Backspace');

  // 10. Rename SAVE: the preview lists every file (the test too); Cancel changes nothing
  await select('ORDERS_PIPELINE', { kind: 'node', key: 'PER_ORDER/SAVE' });
  const beforeRename = await text(ORDERS);
  await page.getByRole('button', { name: 'Rename SAVE' }).click();
  await page.getByLabel('New id').fill('SAVE_ORDER');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(500);
  const preview = page.getByRole('dialog', { name: 'Rename SAVE to SAVE_ORDER' });
  check('rename preview lists the test file', (await preview.getByText('tests/orders-pipeline.test.json').count()) > 0);
  await page.screenshot({ path: `${out}/edit-rename-preview.png` });
  console.log('edit-rename-preview.png');
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForTimeout(300);
  check('cancelled rename changed nothing', (await text(ORDERS)) === beforeRename);

  // 12. Undo everything
  for (let n = 0; n < 200; n++) {
    const left = await page.evaluate(
      () => (window as unknown as { __harness: { past(): string[] } }).__harness.past().length
    );
    if (left === 0) break;
    await page.evaluate(() => (window as unknown as { __harness: { undo(): void } }).__harness.undo());
  }
  await page.waitForTimeout(300);
  check('undo restores the original text', (await text(ORDERS)) === original);

  // 13. ORDER_EXPORT CLOSE: $or + $true, a change keeps the rest as written
  await open('fixture=plan-reference&chain=ORDER_EXPORT&sel=node:CLOSE&plant=1');
  await tab('Flow');
  await page.getByRole('radio', { name: 'is false' }).click();
  await page.waitForTimeout(600);
  const exportText = await text('chains/order-export.json');
  check(
    '$true → $false in the $or',
    same(processOf(exportText, 'CLOSE').depends_process, {
      $or: [{ $finalized: 'SEND_TO_CRM' }, { $false: '@GV(FORCE_CLOSE)' }]
    })
  );
  check('planted key of CLOSE kept', exportText.includes('"x_close_keep": "planted"'));

  // 14. Rename EXPORT: the preview, then apply; references follow
  await select('ORDER_EXPORT', { kind: 'node', key: 'EXPORT' });
  await page.getByRole('button', { name: 'Rename EXPORT' }).click();
  await page.getByLabel('New id').fill('EXTRACT');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/edit-rename-summary.png` });
  console.log('edit-rename-summary.png');
  await page
    .getByRole('dialog', { name: 'Rename EXPORT to EXTRACT' })
    .getByRole('button', { name: 'Rename', exact: true })
    .click();
  await page.waitForTimeout(600);
  const renamed = await text('chains/order-export.json');
  check(
    'EXPORT renamed with its references',
    Object.keys(processOf(renamed, 'EXTRACT')).length > 0 &&
      same(processOf(renamed, 'RESTORE').depends_process, { $fail: 'EXTRACT' }) &&
      same(processOf(renamed, 'SEND_TO_CRM').depends_process, ['EXTRACT']) &&
      renamed.includes('@OUT(EXTRACT, rows)') &&
      !renamed.includes('"EXPORT"')
  );
  check(
    'selection follows the renamed process',
    (await page.locator('[data-testid="inspector"] h2').first().textContent()) === 'EXTRACT'
  );
}

await browser.close();
if (errors.length) {
  console.log(`\n${errors.length} console errors:`);
  for (const e of errors) console.log(`  ${e}`);
}
if (failures.length) console.log(`\n${failures.length} failed checks`);
process.exitCode = errors.length || failures.length ? 1 : 0;
