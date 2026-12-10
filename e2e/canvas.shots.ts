// Screenshots and scripted checks of the chain canvas against the mock API (not a test suite).
//   VITE_MOCK=1 node_modules/.bin/vite --port 5201 --strictPort &
//   node e2e/canvas.shots.ts [baseUrl] [outDir]
// Uses the system Chrome (channel 'chrome'); exits 1 on console errors or failed checks.
import { chromium } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:5201';
const out = process.argv[3] ?? '.tmp/shots-canvas';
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
// The app's own module instances: Vite adds `?t=` to the URLs of modules changed while it runs.
await page.addInitScript(() => {
  (globalThis as any).__appModule = (path: string) => {
    const names = performance.getEntriesByType('resource').map(entry => entry.name);
    const url = names.filter(name => new URL(name).pathname === path).pop();
    return import(/* @vite-ignore */ url ?? path);
  };
});
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));
page.on('dialog', dialog => void dialog.accept());

function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

async function settle(p: Page, ms = 700): Promise<void> {
  await p.waitForLoadState('networkidle').catch(() => undefined);
  await p.waitForTimeout(ms);
}

async function shot(name: string): Promise<void> {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`     ${name}.png`);
}

async function clip(name: string): Promise<void> {
  const box = (await page.locator('.rs-canvas').boundingBox())!;
  await page.screenshot({ path: `${out}/${name}.png`, clip: box });
  console.log(`     ${name}.png`);
}
async function zoomIn(times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.locator('.react-flow__controls-zoomin').click();
  await page.waitForTimeout(300);
}

async function open(chain: string, query = ''): Promise<void> {
  await page.goto(`${base}/chains/${chain}${query}`);
  await page.locator('.react-flow__node').first().waitFor({ timeout: 10_000 });
  await settle(page);
  // The outline is closed by default (a preference of the browser): these checks use it.
  if ((await page.locator('nav[aria-label="Outline"]').count()) === 0) {
    await page.getByRole('main').getByRole('button', { name: 'Outline', exact: true }).click();
    await page.waitForTimeout(300);
  }
}

const node = (key: string): Locator => page.locator(`.react-flow__node[data-id="${key}"]`);

/** The current text of the chain's file, through the JSON view. */
async function draftText(fileId: string): Promise<string> {
  return page.evaluate(async id => {
    const mod = await (globalThis as any).__appModule('/store/documents.ts');
    const state = mod.useDocuments.getState();
    return state.drafts[id] ?? state.docs[id]?.text ?? '';
  }, fileId);
}

/** Drags a link from the output handle of `source` onto the block `target`. */
async function link(source: string, target: string, midShot?: string): Promise<void> {
  const handle = node(source).locator('.react-flow__handle.source').first();
  const from = await handle.boundingBox();
  const to = await node(target).locator('.rs-card').boundingBox();
  if (!from || !to) throw new Error(`No box for ${source} or ${target}`);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 10, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 + 10, { steps: 12 });
  await page.waitForTimeout(120);
  if (midShot) {
    check(
      'while dragging, blocks that cannot be linked are marked',
      (await page.locator('.rs-node.link-invalid').count()) > 0
    );
    await shot(midShot);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
}

await page.goto(`${base}/?token=dev-token`);
await settle(page);

// ── 1. The six demo chains ──
const chains = [
  ['01-orders-pipeline', 'ORDERS_PIPELINE'],
  ['02-customer-segments', 'CUSTOMER_SEGMENTS'],
  ['03-stock-alerts', 'STOCK_ALERTS'],
  ['04-retries-and-timeouts', 'RETRIES_AND_TIMEOUTS'],
  ['05-webhook-new-order', 'WEBHOOK_NEW_ORDER'],
  ['06-demo-reset', 'DEMO_RESET']
];
for (const [name, chain] of chains) {
  await open(chain);
  await shot(name);
}

// A detail at zoom ~1 (the blocks as they are designed).
async function detail(name: string, chain: string, pan: { x: number; y: number } = { x: 0, y: 0 }): Promise<void> {
  await open(chain);
  for (let i = 0; i < 3; i++) await page.locator('.react-flow__controls-zoomin').click();
  await page.waitForTimeout(400);
  if (pan.x || pan.y) {
    const box = (await page.locator('.react-flow__pane').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + pan.x, box.y + box.height / 2 + pan.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
  }
  const box = (await page.locator('.rs-canvas').boundingBox())!;
  await page.screenshot({ path: `${out}/${name}.png`, clip: box });
  console.log(`     ${name}.png`);
}
await detail('07-detail-orders-left', 'ORDERS_PIPELINE');
await detail('08-detail-orders-right', 'ORDERS_PIPELINE', { x: -600, y: 0 });
async function detailOf(name: string, chain: string, key: string): Promise<void> {
  await open(chain);
  await zoomIn(2);
  await page.locator('nav[aria-label="Outline"] button', { hasText: key }).first().click();
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  await clip(name);
}
await detailOf('08b-detail-stock-alerts-per-row', 'STOCK_ALERTS', 'SAVE_ALERT');
await detailOf('08c-detail-customer-segments-sequence', 'CUSTOMER_SEGMENTS', 'SEGMENT');

// ── 2. Interactions, asserted on the draft text ──
const ORDERS = 'chains/orders-pipeline.json';
const RETRIES = 'chains/retries-and-timeouts.json';

async function selection(): Promise<unknown> {
  return page.evaluate(async () => {
    const mod = await (globalThis as any).__appModule('/features/chain-editor/selection.ts');
    return mod.useEditorSelection.getState().selection;
  });
}
async function fitView(): Promise<void> {
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await page.waitForTimeout(450);
}
async function outline(key: string): Promise<void> {
  await page.locator('nav[aria-label="Outline"] button', { hasText: key }).first().click();
  await page.waitForTimeout(450);
}
async function undo(): Promise<void> {
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForTimeout(300);
}
const parsed = async (id: string) => JSON.parse(await draftText(id));
const proc = (chain: any, id: string) => chain.processes.find((p: any) => p.id === id);

// Select a node from the outline (selects and reveals it)
await open('ORDERS_PIPELINE');
await outline('GET_PENDING');
const sel1 = (await selection()) as { kind: string; key?: string };
check('outline click selects the node', sel1.kind === 'node' && sel1.key === 'GET_PENDING', JSON.stringify(sel1));
check('selected block has the ring', (await node('GET_PENDING').locator('.rs-process.is-selected').count()) === 1);
await shot('09-selected-node');

// Select an edge: its toolbar; change its status; undo
await fitView();
await page.locator('.rs-edge-label[aria-label^="Edge PER_ORDER to REPORT"]').click();
await page.waitForTimeout(300);
await shot('10-selected-edge');
const toolbar = page.getByRole('toolbar', { name: 'Edge PER_ORDER to REPORT' });
check('edge toolbar shows', (await toolbar.count()) === 1);
await toolbar.getByRole('radio', { name: 'fail' }).click();
await page.waitForTimeout(300);
check(
  'status selector writes {"$fail": "PER_ORDER"}',
  JSON.stringify(proc(await parsed(ORDERS), 'REPORT').depends_process) === '{"$fail":"PER_ORDER"}',
  JSON.stringify(proc(await parsed(ORDERS), 'REPORT').depends_process)
);
await shot('11-edge-status-fail');
await undo();
check(
  'undo restores $finalized',
  JSON.stringify(proc(await parsed(ORDERS), 'REPORT').depends_process) === '{"$finalized":"PER_ORDER"}'
);

// A structural edge explains why it cannot be edited
await page.locator('.rs-edge-label[aria-label^="Edge GET_PENDING to PER_ORDER"]').click();
await page.waitForTimeout(300);
check(
  'rows edge explains it is structural',
  (await page.getByRole('toolbar', { name: 'Edge GET_PENDING to PER_ORDER' }).innerText()).includes('rows')
);
await shot('12-structural-edge');

// Delete an edge with the Delete key; undo restores it
await page.locator('.rs-edge-label[aria-label^="Edge PER_ORDER to REPORT"]').click();
await page.waitForTimeout(200);
await page.keyboard.press('Delete');
await page.waitForTimeout(400);
check('Delete removes the dependency', proc(await parsed(ORDERS), 'REPORT').depends_process === undefined);
await page.keyboard.press('ControlOrMeta+z');
await page.waitForTimeout(400);
check(
  'Cmd+Z restores it',
  JSON.stringify(proc(await parsed(ORDERS), 'REPORT').depends_process) === '{"$finalized":"PER_ORDER"}'
);

// Add a process from the + of a block: the picker, then shell → NEW_PROCESS after GET_PENDING, selected
await outline('GET_PENDING');
await node('GET_PENDING').hover();
await node('GET_PENDING').locator('.rs-plus').click();
await page.waitForTimeout(300);
await shot('13-add-process-picker');
await page.getByRole('menuitem', { name: /shell_default/ }).click();
await page.waitForTimeout(900);
const added = proc(await parsed(ORDERS), 'NEW_PROCESS');
check(
  'the + adds NEW_PROCESS depending on GET_PENDING with a shell command',
  added && JSON.stringify(added.depends_process) === '["GET_PENDING"]' && added.exec?.command === 'echo hello',
  JSON.stringify(added)
);
const sel2 = (await selection()) as { kind: string; key?: string };
check('the new process is selected', sel2.kind === 'node' && sel2.key === 'NEW_PROCESS', JSON.stringify(sel2));
await shot('14-process-added');
// A second one gets a unique id
await page.locator('nav[aria-label="Outline"]').getByRole('button', { name: 'Add process' }).click();
await page.getByRole('menuitem', { name: /mysql_shop/ }).click();
await page.waitForTimeout(900);
const second = proc(await parsed(ORDERS), 'NEW_PROCESS_2');
check(
  'outline "Add process" adds NEW_PROCESS_2 with SELECT 1',
  second && second.exec?.command === 'SELECT 1' && second.depends_process === undefined,
  JSON.stringify(second)
);
await undo();
await undo();
check('undo removes both', !proc(await parsed(ORDERS), 'NEW_PROCESS') && !proc(await parsed(ORDERS), 'NEW_PROCESS_2'));

// Link by dragging: NOTHING_TO_DO → RECORD_RUN
await fitView();
await link('NOTHING_TO_DO', 'RECORD_RUN');
check(
  'dragging a link adds the dependency',
  JSON.stringify(proc(await parsed(ORDERS), 'RECORD_RUN').depends_process) === '["REPORT","NOTHING_TO_DO"]',
  JSON.stringify(proc(await parsed(ORDERS), 'RECORD_RUN').depends_process)
);
await shot('15-linked');
await undo();

// A refused link: across the border of the for_each → the model's explanation in a toast
await link('GET_PENDING', 'PER_ORDER/SAVE', '16a-dragging-link');
await page.waitForTimeout(200);
const toastText = await page.evaluate(async () => {
  const mod = await (globalThis as any).__appModule('/ui/Toast.tsx');
  return mod.useToasts
    .getState()
    .items.map(t => `${t.title}: ${String(t.description)}`)
    .join(' | ');
});
check('a refused link shows the explanation', toastText.includes('Not possible'), toastText);
check(
  'a refused link changes nothing',
  JSON.stringify(proc(await parsed(ORDERS), 'PER_ORDER').for_each.processes[1].depends_process) === '["SCORE"]'
);
await shot('16-refused-link');

// Delete a process: the confirmation lists what references it; confirm; undo
await page.keyboard.press('Escape');
await outline('REPORT');
await page.keyboard.press('Delete');
await page.waitForTimeout(400);
await shot('17-delete-dialog');
await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
await page.waitForTimeout(600);
const afterDelete = await parsed(ORDERS);
check(
  'delete removes REPORT and the dependency of RECORD_RUN on it',
  !proc(afterDelete, 'REPORT') && proc(afterDelete, 'RECORD_RUN').depends_process === undefined
);
await shot('18-after-delete');
await undo();
check('undo brings REPORT back', Boolean(proc(await parsed(ORDERS), 'REPORT')));

// Keyboard: arrows move the selection in graph order, Escape clears it
await outline('GET_PENDING');
await node('GET_PENDING').focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(300);
const sel3 = (await selection()) as { kind: string; key?: string };
check('ArrowRight selects the next block', sel3.kind === 'node' && sel3.key === 'NOTHING_TO_DO', JSON.stringify(sel3));
await page.keyboard.press('Escape');
const sel4 = (await selection()) as { kind: string };
check('Escape selects the chain', sel4.kind === 'chain');

// JSON view: a link made on the canvas is in the text of the JSON editor
await open('RETRIES_AND_TIMEOUTS');
await fitView();
await link('FLAKY', 'FALLBACK');
check(
  'link FLAKY → FALLBACK wraps the $fail in a $and',
  JSON.stringify(proc(await parsed(RETRIES), 'FALLBACK').depends_process) ===
    '{"$and":[{"$fail":"SLOW"},{"$end":"FLAKY"}]}',
  JSON.stringify(proc(await parsed(RETRIES), 'FALLBACK').depends_process)
);
await page.getByRole('radio', { name: 'JSON' }).click();
await page.waitForTimeout(500);
// CodeMirror renders what is in view: read it while scrolling down.
const jsonEditor = page.getByRole('textbox', { name: 'JSON of RETRIES_AND_TIMEOUTS' });
const scroller = page.locator('.cm-scroller', { has: jsonEditor });
let jsonText = '';
for (let i = 0; i < 12; i++) {
  jsonText += await jsonEditor.innerText();
  await scroller.evaluate(el => (el.scrollTop += 300));
  await page.waitForTimeout(80);
}
check('the JSON view shows the new dependency', /"\$end":\s*"FLAKY"/.test(jsonText), jsonText.slice(0, 80));
await shot('19-json-view');
await page.getByRole('radio', { name: 'Canvas' }).click();
await page.waitForTimeout(500);
await undo();
check(
  'undo restores the $fail of FALLBACK',
  JSON.stringify(proc(await parsed(RETRIES), 'FALLBACK').depends_process) === '{"$fail":"SLOW"}'
);

// URL focus: ?process=&path= selects the node and passes the path
await page.goto(`${base}/chains/ORDERS_PIPELINE?process=REPORT&path=when`);
await page.locator('.react-flow__node').first().waitFor();
await settle(page, 900);
const focus = await page.evaluate(async () => {
  const mod = await (globalThis as any).__appModule('/features/chain-editor/selection.ts');
  const s = mod.useEditorSelection.getState();
  return { selection: s.selection, focusPath: s.focusPath };
});
check(
  'URL focus selects REPORT with focusPath [when]',
  JSON.stringify(focus) === '{"selection":{"kind":"node","key":"REPORT"},"focusPath":["when"]}',
  JSON.stringify(focus)
);
await shot('20-url-focus');

// ── 3. Run overlay: a fake run of every state, put in the run store ──
const at = (s: number) => new Date(Date.now() - s * 1000).toISOString();
type P = { id: string; status: string; reason?: string; retries?: number; retriesCount?: number };
const row = (index: number, status: string, processes: P[]) => ({
  index,
  key: String(1000 + index),
  status,
  startedAt: at(60),
  processes: processes.map(p => ({ startedAt: at(50), ...p }))
});
async function injectRun(run: Record<string, unknown>): Promise<void> {
  await page.evaluate(async snapshot => {
    const mod = await (globalThis as any).__appModule('/features/run/store.ts');
    mod.useRunStore.getState().upsert(snapshot as never);
  }, run);
  await page.waitForTimeout(500);
}
const runBase = { status: 'running', observation: 'api', startedAt: at(90), revision: 1, log: [] };

await open('ORDERS_PIPELINE');
await injectRun({
  ...runBase,
  id: 'canvas-shot-1',
  chain: 'ORDERS_PIPELINE',
  processes: [
    { id: 'GET_PENDING', status: 'end', startedAt: at(88), endedAt: at(86) },
    { id: 'NOTHING_TO_DO', status: 'ignored', reason: 'when: @OUT(GET_PENDING, count) = 0 is false' },
    { id: 'REPORT', status: 'waiting' },
    { id: 'RECORD_RUN', status: 'waiting' }
  ],
  forEach: [
    {
      id: 'PER_ORDER',
      from: 'GET_PENDING',
      status: 'running',
      total: 8,
      pending: 3,
      failed: 1,
      rows: [
        row(0, 'end', [
          { id: 'SCORE', status: 'end' },
          { id: 'SAVE', status: 'end' },
          { id: 'ALERT', status: 'ignored' }
        ]),
        row(1, 'end', [
          { id: 'SCORE', status: 'end' },
          { id: 'SAVE', status: 'end' },
          { id: 'ALERT', status: 'end' }
        ]),
        row(2, 'error', [
          { id: 'SCORE', status: 'end' },
          { id: 'SAVE', status: 'error', reason: 'expect: affected rows = 0' },
          { id: 'ALERT', status: 'skipped' }
        ]),
        row(3, 'running', [
          { id: 'SCORE', status: 'end' },
          { id: 'SAVE', status: 'retrying', retries: 3, retriesCount: 2 }
        ]),
        row(4, 'running', [{ id: 'SCORE', status: 'running' }])
      ]
    }
  ]
});
check('the overlay paints the blocks', (await page.locator('.rs-node.run-end').count()) > 0);
check('a row process shows its per-state counts', (await node('PER_ORDER/SAVE').locator('.rs-count').count()) >= 2);
await shot('21-overlay-orders');
await fitView();
await shot('21b-overlay-orders-fit');
await zoomIn(4);
await outline('SAVE');
await clip('22-overlay-orders-container');
await outline('GET_PENDING');
await clip('22b-overlay-orders-left');

await open('RETRIES_AND_TIMEOUTS');
await injectRun({
  ...runBase,
  id: 'canvas-shot-2',
  chain: 'RETRIES_AND_TIMEOUTS',
  processes: [
    { id: 'FLAKY', status: 'retrying', retries: 2, retriesCount: 1, startedAt: at(20) },
    { id: 'SLOW', status: 'running', startedAt: at(12) },
    { id: 'FALLBACK', status: 'queued' },
    { id: 'CLOSE', status: 'unknown', reason: 'The engine API stopped answering before this process was read.' }
  ],
  forEach: []
});
check(
  'unknown is painted as unknown',
  (await node('CLOSE').locator('.rs-run-chip[data-status="unknown"]').count()) === 1
);
check('the overlay makes the canvas read only', (await page.locator('.rs-canvas[data-editable]').count()) === 0);
await shot('23-overlay-retries');
await zoomIn(2);
await outline('FALLBACK');
await clip('23b-overlay-retries-detail');

await open('DEMO_RESET');
await injectRun({
  ...runBase,
  status: 'stopped',
  id: 'canvas-shot-3',
  chain: 'DEMO_RESET',
  processes: [
    { id: 'ORDERS_PENDING', status: 'end', startedAt: at(40), endedAt: at(39) },
    { id: 'REMOVE_WEBHOOK_ORDERS', status: 'error', reason: 'ER_LOCK_WAIT_TIMEOUT: lock wait timeout exceeded' },
    { id: 'EMPTY_RUNS', status: 'stopped', reason: 'stopped by the user' },
    { id: 'EMPTY_ALERTS', status: 'skipped', reason: 'until EMPTY_RUNS' }
  ],
  forEach: []
});
await shot('24-overlay-demo-reset');
await zoomIn(2);
await outline('EMPTY_RUNS');
await clip('24b-overlay-demo-reset-detail');

// ── 4. Edge cases: $or, a value condition, a key the engine does not read, a legacy form, statuses, problems ──
await open('RETRIES_AND_TIMEOUTS');
await page.evaluate(async () => {
  const mod = await (globalThis as any).__appModule('/features/run/store.ts');
  mod.useRunStore.getState().setHidden('RETRIES_AND_TIMEOUTS', true);
});
await page.evaluate(
  async ({ text }) => {
    const mod = await (globalThis as any).__appModule('/store/documents.ts');
    mod.useDocuments.getState().applyChange('chains/retries-and-timeouts.json', text, { label: 'edge cases' });
  },
  {
    text: '{\n  "id": "RETRIES_AND_TIMEOUTS",\n  "name": "Edge cases of dependencies",\n  "processes": [\n    {\n      "id": "A",\n      "exec": {\n        "id": "shell_default",\n        "command": "echo a"\n      }\n    },\n    {\n      "id": "B",\n      "name": "Second source",\n      "exec": {\n        "id": "wait_default",\n        "time": "1s"\n      }\n    },\n    {\n      "id": "ANY_OF",\n      "depends_process": {\n        "$or": [\n          {\n            "$end": "A"\n          },\n          {\n            "$fail": "B"\n          }\n        ]\n      },\n      "exec": {\n        "id": "shell_default",\n        "command": "echo any"\n      }\n    },\n    {\n      "id": "WITH_VALUE",\n      "depends_process": {\n        "$and": [\n          {\n            "$end": "A"\n          },\n          {\n            "@GV(MODE)": "full"\n          }\n        ]\n      },\n      "exec": {\n        "id": "shell_default",\n        "command": "echo value"\n      }\n    },\n    {\n      "id": "SECOND_KEY",\n      "depends_process": {\n        "$running": "A",\n        "$end": "B"\n      },\n      "exec": {\n        "id": "shell_default",\n        "command": "echo second"\n      }\n    },\n    {\n      "id": "LEGACY",\n      "depends_process": {\n        "$end": [\n          "A",\n          "B"\n        ]\n      },\n      "exec": {\n        "id": "shell_default",\n        "command": "echo legacy"\n      }\n    },\n    {\n      "id": "ON_STOP",\n      "depends_process": {\n        "$stopped": "ANY_OF"\n      },\n      "exec": {\n        "id": "shell_default",\n        "command": "echo stop"\n      }\n    },\n    {\n      "id": "ON_IGNORE",\n      "depends_process": {\n        "$ignored": "WITH_VALUE"\n      },\n      "exec": {\n        "id": "shell_default",\n        "command": "echo ign"\n      }\n    },\n    {\n      "id": "GHOST_USER",\n      "depends_process": [\n        "GHOST"\n      ],\n      "exec": {\n        "id": "shell_default",\n        "command": "echo ghost"\n      }\n    },\n    {\n      "id": "LOOP_1",\n      "depends_process": [\n        "LOOP_2"\n      ],\n      "exec": {\n        "id": "shell_default",\n        "command": "echo 1"\n      }\n    },\n    {\n      "id": "LOOP_2",\n      "depends_process": [\n        "LOOP_1"\n      ],\n      "exec": {\n        "id": "nope",\n        "command": "echo 2"\n      }\n    }\n  ]\n}\n'
  }
);
await page.waitForTimeout(900);
await shot('25-edge-cases');
await zoomIn(2);
await outline('SECOND_KEY');
await clip('26-edge-cases-detail');
await outline('ANY_OF');
await clip('26b-edge-cases-any');
await outline('LOOP_1');
await clip('27-edge-cases-problems');
await outline('LEGACY');
await page.locator('.rs-edge-label[aria-label^="Edge A to LEGACY"]').click();
await page.waitForTimeout(300);
await clip('28-legacy-edge-selected');

// ── 5. Invalid JSON: the JSON editor with the parse error instead of the canvas ──
await open('DEMO_RESET');
await page.evaluate(async () => {
  const mod = await (globalThis as any).__appModule('/store/documents.ts');
  const state = mod.useDocuments.getState();
  const text = state.drafts['chains/demo-reset.json'] ?? state.docs['chains/demo-reset.json'].text;
  state.applyChange('chains/demo-reset.json', text.replace('"id"', '"id" "'), { label: 'break' });
});
await page.waitForTimeout(900);
check(
  'invalid JSON shows the JSON editor',
  (await page.getByRole('textbox', { name: 'JSON of DEMO_RESET' }).count()) === 1
);
check('invalid JSON hides the canvas', (await page.locator('.rs-canvas').count()) === 0);
await shot('29-invalid-json');
await undo();

// ── 6. A read-only chain file ──
await open('WEBHOOK_NEW_ORDER');
await page.evaluate(async () => {
  const mod = await (globalThis as any).__appModule('/store/documents.ts');
  mod.useDocuments.setState(state => ({
    docs: {
      ...state.docs,
      'chains/webhook-new-order.json': {
        ...state.docs['chains/webhook-new-order.json'],
        writable: false,
        readOnlyReason: 'the file is outside the project'
      }
    }
  }));
});
await page.waitForTimeout(500);
check('read only: no + on blocks', (await page.locator('.rs-plus').count()) === 0);
check('read only: no Add process', (await page.getByRole('button', { name: 'Add process' }).count()) === 0);
await outline('INSERT_ORDER');
await shot('30-read-only');

await browser.close();
console.log(`\n${failures.length} failed checks, ${errors.length} console errors.`);
for (const e of errors) console.log(`  ${e}`);
process.exit(failures.length || errors.length ? 1 : 0);
