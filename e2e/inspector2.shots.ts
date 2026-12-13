// Phase 2 of the inspector, against the mock API: rename everywhere with its preview, the schedule builder,
// quick fixes and the security nudge, inherited notifications, contextual expression help. Screenshots and
// scripted edits asserted on the draft texts.
//   VITE_MOCK=1 node_modules/.bin/vite --port 5224 --strictPort &
//   node e2e/inspector2.shots.ts [baseUrl] [outDir]
// Against the real server (the built app on a copy of the demo, with a condition-ignored planted in RECORD_RUN's
// when), saving and asserting on disk, with runnerty validate / test / explain run in the copy:
//   node e2e/inspector2.shots.ts --real=http://127.0.0.1:4524 --token=<STUDIO_TOKEN> --dir=<copy> [outDir]
// Uses the system Chrome (channel 'chrome'); prints console errors and failed checks, exits 1 when there are any.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const flag = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const real = flag('real');
const base = args[0] ?? 'http://127.0.0.1:5224';
const out = args[1] ?? '.tmp/shots-inspector2';
mkdirSync(out, { recursive: true });

const errors: string[] = [];
const failures: string[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
  viewport: { width: 1280, height: 1000 },
  deviceScaleFactor: 2,
  colorScheme: 'dark',
  timezoneId: 'Europe/Madrid'
});
const page = await context.newPage();
page.on('console', msg => {
  if (msg.type() === 'error') errors.push(`${page.url()}: ${msg.text()}`);
});
page.on('pageerror', err => errors.push(`${page.url()}: ${err.message}`));

const ORDERS = 'chains/orders-pipeline.json';
const ORDERS_TEST = 'tests/orders-pipeline.test.json';
type Harness = {
  select(c: string, s: unknown, f?: unknown): void;
  text(id: string): string;
  setText(id: string, text: string): void;
  undo(): void;
};

async function open(query: string): Promise<void> {
  await page.goto(`${base}/features/inspector/dev/harness.html?${query}`);
  await page.waitForSelector('[data-testid="inspector"] h2', { timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function tab(name: string): Promise<void> {
  await page.locator('[data-testid="inspector"]').getByRole('tab', { name, exact: true }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(350);
}

/** The inspector only, at its full height. */
async function shot(name: string): Promise<void> {
  const inspector = page.locator('[data-testid="inspector"]');
  const extra = await page.evaluate(() => {
    const scroll = document.querySelector<HTMLElement>('[data-testid="inspector"] [data-inspector-scroll]');
    return scroll ? scroll.scrollHeight - scroll.clientHeight : 0;
  });
  if (extra > 0) await page.setViewportSize({ width: 1280, height: Math.min(1000 + extra, 6000) });
  await page.waitForTimeout(300);
  await inspector.screenshot({ path: `${out}/${name}.png` });
  if (extra > 0) await page.setViewportSize({ width: 1280, height: 1000 });
  console.log(`${name}.png`);
}

async function screen(name: string): Promise<void> {
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${name}.png`);
}

const harness = <T>(fn: (h: Harness, arg: string[]) => T, arg: string[] = []) =>
  page.evaluate(
    ([source, values]) => {
      const h = (window as unknown as { __harness: Harness }).__harness;
      return new Function('h', 'arg', `return (${source})(h, arg)`)(h, values) as T;
    },
    [fn.toString(), arg] as const
  );
const text = (fileId: string) => harness((h, [id]) => h.text(id), [fileId]);
const setText = (fileId: string, value: string) => harness((h, [id, t]) => h.setText(id, t), [fileId, value]);
const select = async (chain: string, selection: unknown) => {
  await page.evaluate(([c, s]) => (window as unknown as { __harness: Harness }).__harness.select(c as string, s), [
    chain,
    selection
  ] as const);
  await page.waitForTimeout(400);
};

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  ok  ${name}`);
  else {
    failures.push(`${name} ${detail}`);
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function processOf(draft: string, id: string): Record<string, unknown> {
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
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const settle = () => page.waitForTimeout(700);

/** Types at the end of a code field (its accessible name). */
async function typeAtEnd(name: RegExp | string, value: string): Promise<void> {
  await page.getByRole('textbox', { name }).first().click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(value, { delay: 15 });
}

// ───────────────────────────── Real server ─────────────────────────────

if (real) {
  const token = flag('token') ?? '';
  const dir = path.resolve(flag('dir') ?? '');
  const runnerty = path.resolve('node_modules/.bin/runnerty');
  const cli = (...cliArgs: string[]): unknown => {
    let output: string;
    try {
      output = execFileSync(runnerty, cliArgs, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (error) {
      output = String((error as { stdout?: string }).stdout ?? '');
    }
    return JSON.parse(output);
  };
  const disk = (file: string) => readFileSync(path.join(dir, file), 'utf8');
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const status = page.getByRole('status').filter({ hasText: /^(All saved|\d+ unsaved files?)$/ });
  const saveAll = async () => {
    await page.waitForTimeout(400);
    await page.keyboard.press('ControlOrMeta+s');
    await status.filter({ hasText: 'All saved' }).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(500);
  };
  const block = async (key: string) => {
    await page.getByRole('group', { name: `Process ${key}`, exact: true }).click({ position: { x: 60, y: 14 } });
    await page.waitForTimeout(400);
  };
  const realTab = async (name: string) => {
    await inspector.getByRole('tab', { name, exact: true }).click();
    await page.waitForTimeout(400);
  };
  const shotInspector = async (name: string) => {
    await inspector.screenshot({ path: `${out}/${name}.png` });
    console.log(`${name}.png`);
  };

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${real}/?token=${token}`);
  await status.waitFor({ timeout: 30_000 });
  await page.goto(`${real}/chains/ORDERS_PIPELINE`);
  await page.getByRole('group', { name: 'Start of the chain' }).waitFor({ timeout: 30_000 });

  // 1. Rename SAVE → SAVE_ORDER through the preview, then save
  console.log('\nrename (real)');
  await block('PER_ORDER/SAVE');
  await inspector.getByRole('button', { name: 'Rename SAVE' }).click();
  await page.getByLabel('New id').fill('SAVE_ORDER');
  await page.getByRole('button', { name: 'Continue' }).click();
  const realPreview = page.getByRole('dialog', { name: 'Rename SAVE to SAVE_ORDER' });
  await realPreview.waitFor();
  await page.waitForTimeout(400);
  await screen('real-rename-preview');
  await realPreview.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.waitForTimeout(600);
  check(
    'selection follows',
    (await inspector.getByRole('heading', { level: 2 }).first().textContent()) === 'SAVE_ORDER'
  );
  await saveAll();
  const chainOnDisk = disk('chains/orders-pipeline.json');
  const testOnDisk = disk(ORDERS_TEST);
  check('disk: chain renamed', chainOnDisk.includes('"id": "SAVE_ORDER"') && !chainOnDisk.includes('"SAVE"'));
  check('disk: ALERT depends on SAVE_ORDER', same(processOf(chainOnDisk, 'ALERT').depends_process, ['SAVE_ORDER']));
  check('disk: test renamed', testOnDisk.includes('"process": "SAVE_ORDER"') && !/"SAVE"/.test(testOnDisk));
  const validated = cli('validate', '--json') as { diagnostics: { level: string; code: string }[] };
  check(
    'runnerty validate: no errors',
    !validated.diagnostics.some(d => d.level === 'error'),
    JSON.stringify(validated.diagnostics.map(d => d.code))
  );
  const tested = cli('test', '--json') as { passed: number; failed: number; tests: unknown[] };
  check(
    'runnerty test: all pass',
    tested.failed === 0 && tested.passed === tested.tests.length,
    `${tested.passed}/${tested.tests.length}`
  );
  console.log(`  runnerty test: ${tested.passed}/${tested.tests.length}`);

  // 2. Schedule: weekdays at 07:30 in Europe/Madrid
  console.log('\nschedule (real)');
  await page.getByRole('button', { name: 'Chain settings' }).click();
  await page.waitForTimeout(500);
  await realTab('Starts');
  await inspector.getByRole('radio', { name: 'Weekdays' }).click();
  await page.waitForTimeout(500);
  await inspector.getByLabel('Schedule: time').fill('07:30');
  await page.waitForTimeout(2500);
  const shownDraft = await inspector
    .getByRole('region', { name: 'Next occurrences' })
    .locator('tbody tr td:first-child')
    .allTextContents();
  await shotInspector('real-schedule-draft');
  await saveAll();
  const savedTrigger = (JSON.parse(disk('chains/orders-pipeline.json')) as { triggers: Record<string, unknown>[] })
    .triggers[0];
  check(
    'disk: rule and tz',
    same(savedTrigger.schedule_interval, { rule: '30 7 * * 1-5', tz: 'Europe/Madrid' }),
    JSON.stringify(savedTrigger.schedule_interval)
  );
  const explained = cli('explain', 'ORDERS_PIPELINE', '--next', '10', '--json') as {
    triggers: { occurrences: { at: string }[] }[];
  };
  // (the inspector lists the first five)
  const expected = explained.triggers[0].occurrences.slice(0, 5).map(o =>
    new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Europe/Madrid'
    }).format(new Date(o.at))
  );
  await page.waitForTimeout(1500);
  const shownSaved = await inspector
    .getByRole('region', { name: 'Next occurrences' })
    .locator('tbody tr td:first-child')
    .allTextContents();
  check(
    'occurrences shown (draft) = runnerty explain',
    same(shownDraft, expected),
    `${JSON.stringify(shownDraft)} vs ${JSON.stringify(expected)}`
  );
  check('occurrences shown (saved) = runnerty explain', same(shownSaved, expected));
  console.log(`  first: ${expected[0]} … ${expected.at(-1)}`);

  // 3. Inherited on_fail of GET_PENDING: silence, then restore
  console.log('\nnotifications (real)');
  await block('GET_PENDING');
  await realTab('Notify');
  const realOnFail = inspector.getByRole('group', { name: 'Event on_fail' });
  await realOnFail.getByRole('button', { name: 'Silence' }).click();
  await saveAll();
  const notifications = () =>
    processOf(disk('chains/orders-pipeline.json'), 'GET_PENDING').notifications as Record<string, unknown>;
  check('disk: on_fail silenced', same(notifications().on_fail, []));
  await shotInspector('real-notify-silenced');
  await realOnFail.getByRole('button', { name: 'Restore inheritance' }).click();
  await saveAll();
  check('disk: on_fail inherited again', notifications().on_fail === undefined);

  // 4. Problems: the planted condition-ignored, fixed from the list
  console.log('\nproblems (real)');
  await page.goto(`${real}/problems`);
  await page.getByRole('heading', { level: 1, name: 'Problems' }).waitFor();
  await page.waitForTimeout(1500);
  await page.getByRole('radio', { name: 'Kind' }).click();
  await page.waitForTimeout(400);
  await screen('real-problems');
  await page.getByRole('button', { name: 'Fix: Read every part (wrap in $and)' }).first().click();
  await page.waitForTimeout(800);
  await saveAll();
  const whenOnDisk = processOf(disk('chains/orders-pipeline.json'), 'RECORD_RUN').when;
  check(
    'disk: when wrapped in $and',
    same(whenOnDisk, {
      $and: [{ '@OUT(GET_PENDING, count)': { $gt: 0 } }, { '@GV(CHAIN_ID)': { $eq: 'ORDERS_PIPELINE' } }]
    }),
    JSON.stringify(whenOnDisk)
  );
  const after = cli('validate', '--json') as { diagnostics: { code: string }[] };
  check('runnerty validate: condition-ignored gone', !after.diagnostics.some(d => d.code === 'condition-ignored'));
  await page.waitForTimeout(1500);
  await screen('real-problems-after');
  const testedAfter = cli('test', '--json') as { passed: number; failed: number; tests: unknown[] };
  check(
    'runnerty test after everything',
    testedAfter.failed === 0,
    `${testedAfter.passed}/${testedAfter.tests.length}`
  );
  console.log(`  runnerty test: ${testedAfter.passed}/${testedAfter.tests.length}`);

  await browser.close();
  if (errors.length) {
    console.log(`\n${errors.length} console errors:`);
    for (const e of errors) console.log(`  ${e}`);
  } else console.log('\nno console errors');
  if (failures.length) console.log(`\n${failures.length} failed checks`);
  process.exit(errors.length || failures.length ? 1 : 0);
}

// ───────────────────────────── 1. Rename everywhere ─────────────────────────────
console.log('\nrename');
await open('chain=ORDERS_PIPELINE&sel=node:PER_ORDER/SAVE');
await page.getByRole('button', { name: 'Rename SAVE' }).click();
await page.getByLabel('New id').fill('SAVE_ORDER');
await page.waitForTimeout(200);
await screen('rename-ask');
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForTimeout(600);
const preview = page.getByRole('dialog', { name: 'Rename SAVE to SAVE_ORDER' });
check('preview dialog open', (await preview.count()) === 1);
check('preview lists the test file', (await preview.getByText(ORDERS_TEST).count()) > 0);
await screen('rename-preview');
await preview.getByRole('button', { name: 'Rename', exact: true }).click();
await settle();
const renamedChain = await text(ORDERS);
const renamedTest = await text(ORDERS_TEST);
check('chain: id and dependency renamed', same(processOf(renamedChain, 'ALERT').depends_process, ['SAVE_ORDER']));
check('chain: no "SAVE" left', !renamedChain.includes('"SAVE"'));
check('test: notification process renamed', renamedTest.includes('"process": "SAVE_ORDER"'));
check('test: no "SAVE" key left', !/"SAVE"\s*:/.test(renamedTest));
check(
  'selection follows SAVE_ORDER',
  (await page.locator('[data-testid="inspector"] h2').first().textContent()) === 'SAVE_ORDER'
);
await harness(h => h.undo());
await settle();
check(
  'one undo restores both files',
  !(await text(ORDERS)).includes('SAVE_ORDER') && !(await text(ORDERS_TEST)).includes('SAVE_ORDER')
);

// Duplicate id: refused in the first dialog
await select('ORDERS_PIPELINE', { kind: 'node', key: 'PER_ORDER/SAVE' });
await page.getByRole('button', { name: 'Rename SAVE' }).click();
await page.getByLabel('New id').fill('ALERT');
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForTimeout(300);
check(
  'duplicate id refused in place',
  (await page
    .getByRole('dialog', { name: 'Rename SAVE' })
    .getByText(/already/)
    .count()) > 0
);
await screen('rename-duplicate');
await page.getByRole('button', { name: 'Cancel' }).click();

// ───────────────────────────── 2. Schedule builder ─────────────────────────────
console.log('\nschedule');
await open('chain=ORDERS_PIPELINE&sel=chain');
await tab('Starts');
await page.waitForTimeout(800);
await shot('schedule-initial');
await page.getByRole('radio', { name: 'Weekdays' }).click();
await settle();
const time = page.getByRole('textbox', { name: 'Schedule: time' }).or(page.getByLabel('Schedule: time'));
await time.first().fill('07:30');
await settle();
const interval = () =>
  text(ORDERS).then(
    t => (JSON.parse(t) as { triggers: { schedule_interval: unknown }[] }).triggers[0].schedule_interval
  );
check(
  'weekdays at 07:30, tz kept',
  same(await interval(), { rule: '30 7 * * 1-5', tz: 'Europe/Madrid' }),
  JSON.stringify(await interval())
);
check(
  'reading in words',
  (await page.getByLabel('Schedule in words').first().textContent())?.includes('At 07:30, Monday to Friday') ?? false
);
await page.waitForTimeout(1200);
const firstOccurrence = await page
  .getByRole('region', { name: 'Next occurrences' })
  .locator('tbody tr')
  .first()
  .textContent();
check('next occurrences of the draft at 07:30', firstOccurrence?.includes('07:30') ?? false, firstOccurrence ?? '');
await shot('schedule-weekdays');

await page.getByRole('radio', { name: 'Weekly' }).click();
await settle();
await page.getByRole('button', { name: 'Fri', exact: true }).click();
await settle();
check(
  'weekly keeps the time and adds Friday',
  same(await interval(), { rule: '30 7 * * 1,5', tz: 'Europe/Madrid' }),
  JSON.stringify(await interval())
);

await page.getByRole('radio', { name: 'Custom' }).click();
await page.waitForTimeout(300);
const minute = page.getByRole('textbox', { name: 'Schedule: minute' });
await minute.fill('61');
await page.waitForTimeout(300);
check(
  'custom: minute 61 explained',
  (await page.getByText('The minute goes from 0 to 59: 61 is out of it.').count()) > 0
);
await shot('schedule-custom-invalid');
await minute.fill('15');
await settle();
check(
  'custom: rule written',
  same(await interval(), { rule: '15 7 * * 1,5', tz: 'Europe/Madrid' }),
  JSON.stringify(await interval())
);

const zone = page.getByRole('combobox', { name: 'Time zone' }).first();
await zone.click();
await page.keyboard.type('tokyo');
await page.waitForTimeout(300);
await screen('schedule-tz-search');
await page.keyboard.press('Enter');
await settle();
check(
  'tz chosen from the search',
  same(await interval(), { rule: '15 7 * * 1,5', tz: 'Asia/Tokyo' }),
  JSON.stringify(await interval())
);
await page.getByRole('button', { name: 'Clear Time zone' }).first().click();
await settle();
check(
  'tz removed keeps the object form',
  same(await interval(), { rule: '15 7 * * 1,5' }),
  JSON.stringify(await interval())
);
check('no-tz warning shown', (await page.getByText(/No time zone: it runs in the zone of the machine/).count()) > 0);
await shot('schedule-no-tz');
await page.getByRole('button', { name: 'Add deadline' }).click();
await settle();
await shot('schedule-deadline');
check('deadline added', (await text(ORDERS)).includes('"deadlines"'));

// ───────────────────────────── 3. Notifications ─────────────────────────────
console.log('\nnotifications');
await open('chain=ORDERS_PIPELINE&sel=node:GET_PENDING');
await tab('Notify');
await shot('notify-inherited');
const onFail = page.getByRole('group', { name: 'Event on_fail' });
await onFail.getByRole('button', { name: 'Silence' }).click();
await settle();
check(
  'on_fail silenced',
  same((processOf(await text(ORDERS), 'GET_PENDING').notifications as Record<string, unknown>).on_fail, [])
);
await shot('notify-silenced');
await onFail.getByRole('button', { name: 'Restore inheritance' }).click();
await settle();
check(
  'on_fail inherited again',
  (processOf(await text(ORDERS), 'GET_PENDING').notifications as Record<string, unknown>).on_fail === undefined
);
const original = await text(ORDERS);
await setText(ORDERS, original.replace('"on_fail_childs"', '"on_fail_child"'));
await page.waitForTimeout(500);
await shot('notify-unknown-event');
await page.getByRole('button', { name: 'Fix: rename to on_fail_childs' }).click();
await settle();
check('unknown event renamed', (await text(ORDERS)) === original);
await open('chain=ORDERS_PIPELINE&sel=chain');
await tab('Notify');
await shot('notify-chain');

// ───────────────────────────── 4. Quick fixes and the nudge ─────────────────────────────
console.log('\nfixes');
await open('chain=ORDERS_PIPELINE&sel=node:PER_ORDER/SAVE');
await tab('Exec');
await typeAtEnd(/^Query/, ' AND sku = @ITEM(sku)');
await page.keyboard.press('Escape');
await settle();
check(
  'sql nudge shown',
  (await page.getByText(/is data \(a field of the row of the for_each\): pass it as a \? parameter/).count()) > 0
);
await shot('nudge-sql');
await page.getByRole('button', { name: /^Fix: Give @ITEM\(sku\) as a parameter/ }).click();
await settle();
const save = processOf(await text(ORDERS), 'SAVE').exec as { command: string; values: unknown[] };
check(
  'sql fix: ? and values',
  save.command.endsWith('AND sku = ?') && same(save.values.at(-1), '@ITEM(sku)'),
  JSON.stringify(save)
);

await select('ORDERS_PIPELINE', { kind: 'node', key: 'NOTHING_TO_DO' });
await tab('Exec');
await page
  .getByRole('textbox', { name: /^Command/ })
  .first()
  .click();
await page.keyboard.press('ControlOrMeta+A');
await page.keyboard.type('echo @OUT(GET_PENDING, count) pending', { delay: 15 });
await page.keyboard.press('Escape');
await settle();
check('shell nudge shown', (await page.getByText(/pass it through env/).count()) > 0);
await shot('nudge-shell');
await page.getByRole('button', { name: /^Fix: Give @OUT\(GET_PENDING, count\) in env/ }).click();
await settle();
const nothing = processOf(await text(ORDERS), 'NOTHING_TO_DO').exec as {
  command: string;
  env?: Record<string, string>;
};
check(
  'shell fix: env and "$NAME"',
  nothing.command === 'echo "$GET_PENDING_COUNT" pending' &&
    nothing.env?.GET_PENDING_COUNT === '@OUT(GET_PENDING, count)',
  JSON.stringify(nothing)
);

// A validate diagnostic on a field, with its fix (diag=1 adds one on ALERT's command)
await open('chain=ORDERS_PIPELINE&sel=node:PER_ORDER/ALERT&diag=1');
const alert = await text(ORDERS);
await setText(ORDERS, alert.replace(`\\"$CUSTOMER\\" \\"$DECISION`, `@ITEM(customer) \\"$DECISION`));
await tab('Exec');
await page.waitForTimeout(1200);
await shot('fix-on-field');
const fieldFix = page
  .locator('[data-field-path="exec.command"]')
  .getByRole('button', { name: /^Fix: Give @ITEM\(customer\) in env/ });
check('field diagnostic has a fix', (await fieldFix.count()) > 0);
await fieldFix.first().click();
await settle();
const fixedAlert = processOf(await text(ORDERS), 'ALERT').exec as { command: string; env: Record<string, string> };
check(
  'field fix applied (existing CUSTOMER reused)',
  fixedAlert.command.includes('"$CUSTOMER" \\"') || fixedAlert.command.includes('"$CUSTOMER"'),
  fixedAlert.command
);

// ───────────────────────────── 5. Expression help ─────────────────────────────
console.log('\nexpressions');
await open('chain=ORDERS_PIPELINE&sel=node:NOTHING_TO_DO');
await tab('Exec');
await typeAtEnd(/^Command/, ' @');
await page.waitForTimeout(600);
await screen('complete-at');
const options = await page.locator('.cm-tooltip-autocomplete li').allTextContents();
check(
  'completion offers the output it waits for',
  options.some(o => o.includes('@OUT(GET_PENDING, count)'))
);
check(
  'completion marks what it does not wait for',
  options.some(o => o.includes('@FILE(REPORT, report)') && o.includes('does not wait'))
);
await page.keyboard.press('Escape');
await page.keyboard.type('FILE(REPORT, report)', { delay: 10 });
await page.waitForTimeout(500);
check('inline warning: does not wait', (await page.getByText(/does not wait for REPORT/).count()) > 0);
await shot('inline-not-waiting');
await select('ORDERS_PIPELINE', { kind: 'node', key: 'PER_ORDER/SAVE' });
await tab('Notify');
const message = page.getByRole('textbox', { name: /^Message/ }).first();
await message.click();
await page.keyboard.press('ControlOrMeta+End');
await page.keyboard.type(' @ITEM(', { delay: 15 });
await page.waitForTimeout(600);
await screen('complete-item');
const items = await page.locator('.cm-tooltip-autocomplete li').allTextContents();
check('row fields offered', items.some(o => o.includes('@ITEM(amount)')) && items.some(o => o.includes('@ITEM(id)')));
await page.keyboard.press('Escape');
await select('ORDERS_PIPELINE', { kind: 'node', key: 'GET_PENDING' });
await tab('Notify');
const onEnd = page
  .getByRole('group', { name: 'Event on_end' })
  .getByRole('textbox', { name: /^Message/ })
  .first();
await onEnd.click();
await page.keyboard.press('ControlOrMeta+End');
await page.keyboard.type(' @ITEM(id)', { delay: 10 });
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
check('inline warning: @ITEM outside rows', (await page.getByText(/reads nothing here/).count()) > 0);
await shot('inline-item-outside');

await browser.close();
if (errors.length) {
  console.log(`\n${errors.length} console errors:`);
  for (const e of errors) console.log(`  ${e}`);
}
if (failures.length) console.log(`\n${failures.length} failed checks`);
process.exitCode = errors.length || failures.length ? 1 : 0;
