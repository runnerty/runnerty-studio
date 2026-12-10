// Screenshots and scripted checks of phase 2 of the chain canvas (not a test suite): structural editing of
// for_each and sequence, the context menu, the selection, the data-flow layer and quick fixes on the graph.
//
//   Against the mock API (checks on the drafts):
//     VITE_MOCK=1 node_modules/.bin/vite --port 5223 --strictPort &
//     node e2e/canvas2.shots.ts http://127.0.0.1:5223 .tmp/shots-canvas2
//   Against the real server on a copy of the demo (checks on the files after saving, each followed by
//   `runnerty validate --json`):
//     node e2e/canvas2.shots.ts http://127.0.0.1:4523 .tmp/shots-canvas2 <token> <project dir>
//
// Uses the system Chrome (channel 'chrome'); exits 1 on console errors or failed checks.
import { chromium } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:5223';
const out = process.argv[3] ?? '.tmp/shots-canvas2';
const token = process.argv[4] ?? 'dev-token';
const dir = process.argv[5] ? path.resolve(process.argv[5]) : null;
const real = Boolean(dir);
const RUNNERTY = path.resolve(import.meta.dirname, '..', 'node_modules', '.bin', 'runnerty');
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const failures: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark'
});
const page = await context.newPage();
await page.addInitScript(() => {
  (globalThis as any).__appModule = (p: string) => {
    const names = performance.getEntriesByType('resource').map(entry => entry.name);
    const url = names.filter(name => new URL(name).pathname === p).pop();
    return import(/* @vite-ignore */ url ?? p);
  };
});
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));

function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

async function settle(ms = 700): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}

const prefix = real ? 'real-' : '';
async function shot(name: string): Promise<void> {
  await page.screenshot({ path: `${out}/${prefix}${name}.png` });
  console.log(`     ${prefix}${name}.png`);
}
async function clip(name: string): Promise<void> {
  const box = (await page.locator('.rs-canvas').boundingBox())!;
  await page.screenshot({ path: `${out}/${prefix}${name}.png`, clip: box });
  console.log(`     ${prefix}${name}.png`);
}

async function open(chain: string): Promise<void> {
  await page.goto(`${base}/chains/${chain}`);
  await page.locator('.react-flow__node').first().waitFor({ timeout: 15_000 });
  await settle();
  await closeOutline();
}
const node = (key: string): Locator => page.locator(`.react-flow__node[data-id="${key}"]`);
const main = () => page.getByRole('main');

async function fitView(): Promise<void> {
  await main().getByRole('button', { name: 'Fit', exact: true }).click();
  await page.waitForTimeout(500);
}
async function outline(key: string): Promise<void> {
  await page.locator('nav[aria-label="Outline"] button', { hasText: key }).first().click();
  await page.waitForTimeout(450);
}
/** Clears the selection with a click on an empty spot of the canvas (the inspector closes). */
async function deselect(): Promise<void> {
  await page.locator('.react-flow__pane').click({ position: { x: 12, y: 260 } });
  await page.waitForTimeout(300);
}
async function closeOutline(): Promise<void> {
  if (await page.locator('nav[aria-label="Outline"]').count())
    await main().getByRole('button', { name: 'Outline', exact: true }).click();
  await deselect();
}
async function ensureOutline(): Promise<void> {
  if ((await page.locator('nav[aria-label="Outline"]').count()) === 0)
    await main().getByRole('button', { name: 'Outline', exact: true }).click();
  await page.waitForTimeout(200);
}
async function dataFlow(on: boolean): Promise<void> {
  const button = main().getByRole('button', { name: 'Data flow', exact: true });
  if (((await button.getAttribute('aria-pressed')) === 'true') !== on) await button.click();
  await page.waitForTimeout(500);
}

/** The text of a file: the draft (mock) or, on the real server, the file on disk. */
async function textOf(fileId: string): Promise<string> {
  if (real) return readFileSync(path.join(dir!, fileId), 'utf8');
  return page.evaluate(async id => {
    const mod = await (globalThis as any).__appModule('/store/documents.ts');
    const state = mod.useDocuments.getState();
    return state.drafts[id] ?? state.docs[id]?.text ?? '';
  }, fileId);
}
const parsed = async (id: string) => JSON.parse(await textOf(id));
const proc = (chain: any, id: string) => (chain.processes ?? []).find((p: any) => p.id === id);

async function selectionKey(): Promise<string | undefined> {
  if (real) {
    const heading = page.getByRole('complementary', { name: 'Inspector' }).getByRole('heading', { level: 2 }).first();
    return (await heading.count()) ? (await heading.innerText()).trim() : undefined;
  }
  return page.evaluate(async () => {
    const mod = await (globalThis as any).__appModule('/features/chain-editor/selection.ts');
    const s = mod.useEditorSelection.getState().selection;
    return s.kind === 'node' ? s.key : undefined;
  });
}

async function toastText(): Promise<string> {
  return (await page.locator('[role="region"] li, [data-radix-toast-announce-exclude]').allInnerTexts()).join(' | ');
}

/** Saves (real server) and checks `runnerty validate --json` of the copy: no errors. */
async function saveAndValidate(what: string): Promise<void> {
  if (!real) return;
  await main().getByRole('button', { name: /^Save/ }).click();
  await page
    .getByRole('status')
    .filter({ hasText: /^All saved$/ })
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(300);
  let json = '';
  try {
    json = execFileSync(RUNNERTY, ['validate', '--json'], { cwd: dir!, encoding: 'utf8' });
  } catch (error) {
    json = (error as { stdout?: string }).stdout ?? '';
  }
  const result = JSON.parse(json) as { diagnostics: { level: string; code: string; message: string }[] };
  const errs = result.diagnostics.filter(d => d.level === 'error');
  check(
    `${what}: saved, runnerty validate has no errors`,
    errs.length === 0,
    errs.map(d => `${d.code}: ${d.message}`).join(' | ')
  );
}

/** Drags a block by its card to a point of the screen (a shot while it is over the target). */
async function dragBlock(key: string, to: { x: number; y: number }, midShot?: string): Promise<void> {
  const box = (await node(key).locator('.rs-card').boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + Math.min(14, box.height / 4) };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 14 });
  await page.waitForTimeout(250);
  if (midShot) await shot(midShot);
  await page.mouse.up();
  await page.waitForTimeout(900);
}

async function center(locator: Locator, dy = 0): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 + dy };
}

await page.goto(`${base}/?token=${token}`);
await settle();
const ORDERS = 'chains/orders-pipeline.json';
const SEGMENTS = 'chains/customer-segments.json';
const RETRIES = 'chains/retries-and-timeouts.json';
const STOCK = 'chains/stock-alerts.json';

// ── 1. The data-flow layer ──
await open('ORDERS_PIPELINE');
await dataFlow(true);
check('data flow: lines are drawn', (await page.locator('.react-flow__edge-data').count()) > 0);
await fitView();
await shot('01-dataflow-orders');
await clip('01b-dataflow-orders-canvas');
for (let i = 0; i < 2; i++) await page.locator('.react-flow__controls-zoomin').click();
await page.waitForTimeout(400);
await ensureOutline();
await outline('SAVE');
await page.keyboard.press('Escape');
await page.mouse.move(0, 0);
await page.waitForTimeout(300);
await clip('02-dataflow-orders-rows');
// Hover a label: where it is read
const label = page.locator('.rs-data-label').first();
await label.hover();
await page.waitForTimeout(600);
await clip('02b-dataflow-hover');
// Click a read: the reader is selected on its field
const part = page.locator('.rs-data-part').first();
const partName = (await part.getAttribute('aria-label')) ?? '';
await part.click();
await page.waitForTimeout(500);
const reader = partName.split(' read by ')[1]?.split(' in ')[0] ?? '';
const selected = await selectionKey();
check(
  'clicking a data read selects its reader',
  Boolean(selected && reader.endsWith(selected.split('/').pop()!)),
  `${partName} → ${selected}`
);
await shot('02c-dataflow-click-selects-reader');
await page.keyboard.press('Escape');

await open('CUSTOMER_SEGMENTS');
await dataFlow(true);
await fitView();
await shot('03-dataflow-segments');
await clip('03b-dataflow-segments-canvas');
await dataFlow(false);

await open('STOCK_ALERTS');
await dataFlow(true);
check('data flow: @ITEM chips on a per-row process', (await node('SAVE_ALERT').locator('.rs-item').count()) > 0);
await fitView();
await clip('03c-dataflow-stock-items');
await dataFlow(false);

// ── 2. The menu of the chain (header "…"), the context menu (right click, Shift+F10) ──
await open('ORDERS_PIPELINE');
await main().getByRole('button', { name: 'Chain actions' }).click();
await page.waitForTimeout(300);
const chainMenu = page.getByRole('menu');
check(
  'the chain menu has Rename, Duplicate and Delete',
  (await chainMenu.getByRole('menuitem', { name: /^(Rename|Duplicate|Delete) chain/ }).count()) === 3
);
await shot('03d-chain-menu');
await chainMenu.getByRole('menuitem', { name: 'Rename chain…' }).click();
await page.waitForTimeout(500);
check('Rename chain opens its dialog', (await page.getByRole('dialog').count()) === 1);
await shot('03e-rename-chain-dialog');
await page.keyboard.press('Escape');
await page.waitForTimeout(400);

await open('ORDERS_PIPELINE');
await dataFlow(false);
await fitView();
await node('GET_PENDING')
  .locator('.rs-card')
  .click({ button: 'right', position: { x: 60, y: 14 } });
await page.waitForTimeout(300);
check('right click opens the actions menu', (await page.getByRole('menu', { name: 'Actions' }).count()) === 1);
await shot('04-context-menu-process');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await node('PER_ORDER')
  .locator('.rs-container-head')
  .click({ button: 'right', position: { x: 160, y: 12 } });
await page.waitForTimeout(300);
await shot('04b-context-menu-container');
await page.keyboard.press('Escape');
await node('PER_ORDER')
  .locator('.rs-container-head')
  .click({ position: { x: 160, y: 12 } });
await page.waitForTimeout(300);
check(
  'a selected for_each has Unwrap and Add row process in its toolbar',
  (await page
    .getByRole('toolbar', { name: 'Selection' })
    .getByRole('button', { name: /^(Unwrap|Add row process)$/ })
    .count()) === 2
);
await shot('04c-container-toolbar');
await deselect();
await node('NOTHING_TO_DO').focus();
await page.keyboard.press('Shift+F10');
await page.waitForTimeout(300);
check('Shift+F10 opens the actions menu', (await page.getByRole('menu', { name: 'Actions' }).count()) === 1);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// ── 3. Drag into / out of a for_each (mock: indicator shots, then undo) ──
if (!real) {
  await open('ORDERS_PIPELINE');
  await closeOutline();
  await dragBlock(
    'NOTHING_TO_DO',
    await center(node('PER_ORDER').locator('.rs-container-head'), 60),
    '05-drag-into-for-each'
  );
  const orders = await parsed(ORDERS);
  check(
    'dragging NOTHING_TO_DO onto PER_ORDER makes it a row',
    !proc(orders, 'NOTHING_TO_DO') &&
      proc(orders, 'PER_ORDER').for_each.processes.some((p: any) => p.id === 'NOTHING_TO_DO')
  );
  check('the moved block stays selected', (await selectionKey()) === 'PER_ORDER/NOTHING_TO_DO');
  await shot('05b-after-drag-into');
  // …and out again: a process that runs once, after GET_PENDING
  await deselect();
  const startBox = (await node('@start').boundingBox())!;
  await dragBlock(
    'PER_ORDER/NOTHING_TO_DO',
    { x: startBox.x + 120, y: startBox.y + startBox.height + 150 },
    '07-drag-out-ok'
  );
  const afterOut = await parsed(ORDERS);
  check(
    'dragging NOTHING_TO_DO out of the rows makes it a process after GET_PENDING',
    JSON.stringify(proc(afterOut, 'NOTHING_TO_DO')?.depends_process) === '["GET_PENDING"]',
    JSON.stringify(proc(afterOut, 'NOTHING_TO_DO'))
  );
  await shot('07b-after-drag-out');
  await main().getByRole('button', { name: 'Undo', exact: true }).click();
  await main().getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForTimeout(700);
  await deselect();
  // A refused drop: SCORE cannot leave the rows (SAVE waits for it)
  await dragBlock(
    'PER_ORDER/SCORE',
    { x: startBox.x + 80, y: startBox.y + startBox.height + 120 },
    '06-drag-out-refused'
  );
  check(
    'a refused drop changes nothing',
    proc(await parsed(ORDERS), 'PER_ORDER').for_each.processes[0].id === 'SCORE' &&
      Boolean(proc(await parsed(ORDERS), 'NOTHING_TO_DO'))
  );
  await page.waitForTimeout(300);
  await shot('06b-refused-toast');
}

// ── 4. Unwrap PER_ORDER (context menu) ──
await open('ORDERS_PIPELINE');
await fitView();
await node('PER_ORDER')
  .locator('.rs-container-head')
  .click({ button: 'right', position: { x: 160, y: 12 } });
await page.getByRole('menuitem', { name: /^Unwrap/ }).click();
await page.waitForTimeout(1000);
await shot('08-unwrapped');
await saveAndValidate('unwrap PER_ORDER');
{
  const orders = await parsed(ORDERS);
  check(
    'unwrap: SCORE, SAVE, ALERT are processes after GET_PENDING; no PER_ORDER',
    !proc(orders, 'PER_ORDER') &&
      JSON.stringify(proc(orders, 'SCORE')?.depends_process) === '["GET_PENDING"]' &&
      Boolean(proc(orders, 'SAVE')) &&
      Boolean(proc(orders, 'ALERT')),
    JSON.stringify(orders.processes.map((p: any) => [p.id, p.depends_process]))
  );
  check(
    'unwrap: REPORT waits for the last rows instead',
    JSON.stringify(proc(orders, 'REPORT')?.depends_process).includes('ALERT'),
    JSON.stringify(proc(orders, 'REPORT')?.depends_process)
  );
}

// ── 5. Sequence: drag a step (mock), Alt+↑ (real); insert a step; move out of the sequence ──
await open('CUSTOMER_SEGMENTS');
await fitView();
if (!real) {
  const target = await center(node('SEGMENT').locator('.rs-card'));
  await dragBlock('SHOW', { x: target.x - 120, y: target.y }, '09-drag-step');
  const steps = (await parsed(SEGMENTS)).sequence.map((p: any) => p.id);
  check('dragging SHOW in the lane moves it to step 2', steps.join(',') === 'GET_CUSTOMERS,SHOW,SEGMENT,TO_CSV', steps);
  await shot('09b-after-step-move');
  // SHOW now runs before TO_CSV, whose file it reads: the data-flow layer marks the read in red
  await dataFlow(true);
  check('a read that does not wait is red', (await page.locator('.rs-data-label.is-warning').count()) > 0);
  await clip('09c-dataflow-not-waiting');
  await page.locator('.rs-data-label.is-warning').first().hover();
  await page.waitForTimeout(600);
  await clip('09d-dataflow-not-waiting-hover');
  await dataFlow(false);
  await main().getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForTimeout(700);
  // Insert a step before SEGMENT (context menu → executor)
  await node('SEGMENT')
    .locator('.rs-card')
    .click({ button: 'right', position: { x: 60, y: 14 } });
  await page.getByRole('menuitem', { name: 'Insert a step before' }).hover();
  await page.waitForTimeout(300);
  await shot('10-insert-step-menu');
  await page.getByRole('menuitem', { name: /shell_default/ }).click();
  await page.waitForTimeout(900);
  const inserted = (await parsed(SEGMENTS)).sequence.map((p: any) => p.id);
  check(
    'insert a step before SEGMENT',
    inserted.join(',') === 'GET_CUSTOMERS,NEW_PROCESS,SEGMENT,TO_CSV,SHOW',
    inserted
  );
  await main().getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForTimeout(500);
  // A step that is not the last cannot leave the sequence: the explanation
  await node('SEGMENT')
    .locator('.rs-card')
    .click({ button: 'right', position: { x: 60, y: 14 } });
  const refused = page.getByRole('menuitem', { name: /^Move out of the sequence \(not possible/ });
  check('"Move out of the sequence" of a middle step says why not', (await refused.count()) === 1);
  await shot('11-step-menu-refused');
  await page.keyboard.press('Escape');
}
await ensureOutline();
await outline('TO_CSV');
await node('TO_CSV').focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(900);
await shot('12-step-moved-alt-up');
await saveAndValidate('move step TO_CSV');
{
  const steps = (await parsed(SEGMENTS)).sequence.map((p: any) => p.id);
  check('Alt+↑ moves TO_CSV to step 2', steps.join(',') === 'GET_CUSTOMERS,TO_CSV,SEGMENT,SHOW', steps);
}

// ── 6. Wrap two blocks of RETRIES_AND_TIMEOUTS in a for_each (shift-click, the toolbar, the dialog) ──
await open('RETRIES_AND_TIMEOUTS');
await fitView();
await node('SLOW')
  .locator('.rs-card')
  .click({ position: { x: 60, y: 14 } });
await node('FALLBACK')
  .locator('.rs-card')
  .click({ position: { x: 60, y: 14 }, modifiers: ['Shift'] });
await page.waitForTimeout(300);
const bar = page.getByRole('toolbar', { name: 'Selection' });
check('shift-click selects two blocks', (await bar.innerText()).includes('2 blocks selected'), await bar.innerText());
await shot('13-two-selected');
await bar.getByRole('button', { name: 'Run per row' }).click();
await page.waitForTimeout(400);
const dialog = page.getByRole('dialog');
await shot('14-wrap-dialog');
await dialog.getByLabel('Item key').fill('id');
await dialog.getByLabel('Rows at a time').fill('2');
await page.waitForTimeout(200);
await shot('14b-wrap-dialog-filled');
await dialog.getByRole('button', { name: 'Wrap in for_each' }).click();
await page.waitForTimeout(1000);
await shot('15-wrapped');
await saveAndValidate('wrap SLOW and FALLBACK');
{
  const retries = await parsed(RETRIES);
  const container = proc(retries, 'PER_ROW');
  check(
    'wrap: PER_ROW each row of FLAKY with SLOW and FALLBACK',
    container?.for_each?.from === 'FLAKY' &&
      container.for_each.item_key === 'id' &&
      container.for_each.max_parallel === 2 &&
      container.for_each.processes.map((p: any) => p.id).join(',') === 'SLOW,FALLBACK',
    JSON.stringify(container)
  );
  check(
    'wrap: CLOSE waits for PER_ROW',
    JSON.stringify(proc(retries, 'CLOSE').depends_process).includes('PER_ROW'),
    JSON.stringify(proc(retries, 'CLOSE').depends_process)
  );
}

// ── 7. Reorder a process in the file (outline drag) ──
await ensureOutline();
const closeItem = page.locator('nav[aria-label="Outline"] button', { hasText: 'CLOSE' }).first();
const flakyItem = page.locator('nav[aria-label="Outline"] button', { hasText: 'FLAKY' }).first();
await closeItem.dragTo(flakyItem, { targetPosition: { x: 40, y: 4 } });
await page.waitForTimeout(900);
await shot('16-reordered-outline');
await saveAndValidate('reorder CLOSE');
{
  const ids = (await parsed(RETRIES)).processes.map((p: any) => p.id);
  check('outline drag puts CLOSE first in the file', ids[0] === 'CLOSE', ids.join(','));
}

// ── 8. Marquee selection ──
await open('RETRIES_AND_TIMEOUTS');
await fitView();
{
  const a = (await page.locator('.react-flow__pane').boundingBox())!;
  await page.keyboard.down('Shift');
  await page.mouse.move(a.x + 24, a.y + 24);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width - 210, a.y + a.height - 130, { steps: 10 });
  await page.waitForTimeout(150);
  await shot('17-marquee');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.waitForTimeout(300);
  check('the marquee selects the blocks inside', (await page.locator('.rs-node.is-selected').count()) >= 2);
  await shot('17b-marquee-selected');
  await page.keyboard.press('Escape');
}

// ── 9. Quick fixes on the graph (real server: planted condition-ignored and outside-value-in-shell-command) ──
await open('STOCK_ALERTS');
await fitView();
const marker = node('SUMMARY').locator('button.rs-issue');
if (real) {
  await marker.waitFor({ timeout: 20_000 });
  await marker.click();
  await page.waitForTimeout(300);
  await shot('18-quick-fix-popover');
  const popover = page.locator('[aria-label="Problems of SUMMARY"]');
  await popover.getByRole('button', { name: /^Fix: .*\$and/ }).click();
  await page.waitForTimeout(600);
  await page.waitForFunction(
    () =>
      !document
        .querySelector('.react-flow__node[data-id="SUMMARY"] button.rs-issue')
        ?.getAttribute('aria-label')
        ?.includes('first key'),
    undefined,
    { timeout: 15_000 }
  );
  check('fix condition-ignored: its diagnostic is gone', true);
  await marker.click();
  await page.waitForTimeout(300);
  await popover.getByRole('button', { name: /^Fix: .*env/i }).click();
  await page.waitForTimeout(600);
  await page.waitForFunction(
    () => !document.querySelector('.react-flow__node[data-id="SUMMARY"] button.rs-issue'),
    undefined,
    {
      timeout: 15_000
    }
  );
  check('fix outside-value-in-shell-command: the marker is gone', (await marker.count()) === 0);
  await shot('19-fixed');
  await saveAndValidate('two quick fixes');
  const summary = proc(await parsed(STOCK), 'SUMMARY');
  check(
    'fixes on disk: a $and, the value in env',
    JSON.stringify(summary.depends_process).startsWith('{"$and"') &&
      !summary.exec.command.includes('@OUT') &&
      Object.values(summary.exec.env ?? {}).includes('@OUT(GET_LOW_STOCK, count)'),
    JSON.stringify(summary)
  );
  let json = '';
  try {
    json = execFileSync(RUNNERTY, ['validate', '--json'], { cwd: dir!, encoding: 'utf8' });
  } catch (error) {
    json = (error as { stdout?: string }).stdout ?? '';
  }
  const codes = (JSON.parse(json).diagnostics as { code: string }[]).map(d => d.code);
  check(
    'validate no longer reports them',
    !codes.includes('condition-ignored') && !codes.includes('outside-value-in-shell-command'),
    codes.join(',')
  );
} else if (await page.locator('button.rs-issue').count()) {
  await page.locator('button.rs-issue').first().click();
  await page.waitForTimeout(300);
  await shot('18-issues-popover');
  await page.keyboard.press('Escape');
}

console.log(`toasts: ${await toastText()}`);
await browser.close();
console.log(`\n${failures.length} failed checks, ${errors.length} console errors.`);
for (const e of errors) console.log(`  ${e}`);
process.exit(failures.length || errors.length ? 1 : 0);
