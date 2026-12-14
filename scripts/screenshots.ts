// The screenshots of the documentation (docs/site/img/ and the README), taken from the built Studio on a temp copy
// of the demo fixture, with the system Chrome: 1440×900, device scale factor 2, dark theme.
//
//   npm run build && node scripts/screenshots.ts [--only <name,...>] [--out <dir>]
//
// Self-contained and repeatable: a fresh copy of the fixture, a fixed week for the schedules, a fixed time zone
// (Europe/Madrid) and no network (--offline). Relative times ("in 3 min") follow the clock of the machine. The run shown is a real run of RETRIES_AND_TIMEOUTS (shell and wait: no database).
// Exit code 1 when a step fails or the browser console shows errors.
import { chromium } from '@playwright/test';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';

const REPO = path.resolve(import.meta.dirname, '..');
const FIXTURE = path.join(REPO, 'test', 'fixtures', 'demo');
const CLI = path.join(REPO, 'dist', 'cli.js');
/** The week shown by the schedules (a date in the URL, so the picture does not depend on the day it is taken). */
const WEEK = '2026-12-14';

const { values: args } = parseArgs({ options: { only: { type: 'string' }, out: { type: 'string' } } });
const OUT = path.resolve(args.out ?? path.join(REPO, 'docs', 'site', 'img'));
const only = args.only ? new Set(args.only.split(',')) : null;

if (!existsSync(CLI)) {
  console.error('dist/cli.js is missing: run npm run build first.');
  process.exit(1);
}

// ───────────── the project and the server ─────────────

/** A copy of the demo fixture under .tmp/ (its modules and runnerty resolve from this repo's node_modules). */
function projectCopy(): string {
  const dir = path.join(REPO, '.tmp', `screenshots-${randomBytes(5).toString('hex')}`, 'demo');
  mkdirSync(dir, { recursive: true });
  cpSync(FIXTURE, dir, {
    recursive: true,
    filter: source => !path.relative(FIXTURE, source).split(path.sep).includes('.runnerty')
  });
  copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'));
  // Its scripts are CommonJS: without a package.json of its own, the repo's ("type": "module") would apply.
  writeFileSync(path.join(dir, 'package.json'), '{ "name": "shop-demo", "private": true, "type": "commonjs" }\n');
  return dir;
}

function portIsFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

async function freePort(): Promise<number> {
  for (let i = 0; i < 200; i++) {
    const port = 4600 + Math.floor(Math.random() * 1000);
    if (await portIsFree(port)) return port;
  }
  throw new Error('No free port in 4600-5599');
}

interface Server {
  child: ChildProcess;
  base: string;
  token: string;
  output: () => string;
}

async function startServer(dir: string): Promise<Server> {
  const token = randomBytes(16).toString('hex');
  const port = await freePort();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    STUDIO_TOKEN: token,
    NO_COLOR: '1',
    XDG_CACHE_HOME: path.join(path.dirname(dir), 'cache')
  };
  delete env.FORCE_COLOR;
  delete env.STUDIO_DEV_ORIGIN;
  let output = '';
  const child = spawn(process.execPath, [CLI, dir, `--port=${port}`, '--no-open', '--offline'], {
    cwd: dir,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout?.on('data', chunk => (output += String(chunk)));
  child.stderr?.on('data', chunk => (output += String(chunk)));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode === null) {
    const printed = /Server\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(output);
    if (printed) {
      try {
        if ((await fetch(`${printed[1]}/`)).ok) return { child, base: printed[1], token, output: () => output };
      } catch {
        // Not listening yet.
      }
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  child.kill('SIGTERM');
  throw new Error(`The Studio did not start:\n${output}`);
}

function stopServer(server: Server): Promise<void> {
  if (server.child.exitCode !== null || server.child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      server.child.kill('SIGKILL');
      resolve();
    }, 30_000);
    server.child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    server.child.kill('SIGTERM');
  });
}

// ───────────── the browser ─────────────

const errors: string[] = [];

async function newPage(context: BrowserContext, server: Server): Promise<Page> {
  const page = await context.newPage();
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`${page.url()}: ${message.text()}`);
  });
  page.on('pageerror', error => errors.push(`${page.url()}: ${error.message}`));
  page.on('dialog', dialog => void dialog.accept());
  await page.goto(`${server.base}/?token=${server.token}`);
  await saveState(page).waitFor({ timeout: 30_000 });
  return page;
}

function saveState(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /^(All saved|\d+ unsaved files?)$/ });
}

/** In-app navigation (keeps the drafts, which a reload would drop). */
async function go(page: Page, href: string): Promise<void> {
  await page.evaluate(to => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, href);
  await settle(page);
  // The page moves the focus to its <h1>; navigating by script (no click) makes Chrome draw that focus as if it came
  // from the keyboard. A click in the sidebar would not show it: take it away so the shot looks like a click.
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches('#main h1')) active.blur();
  });
}

async function settle(page: Page, ms = 600): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function openChain(page: Page, chain: string): Promise<void> {
  await go(page, `/chains/${chain}`);
  await page.getByRole('group', { name: 'Start of the chain' }).waitFor();
  await settle(page, 900);
}

function block(page: Page, key: string): Locator {
  return page.getByRole('group', { name: `Process ${key}`, exact: true });
}

async function selectBlock(page: Page, key: string): Promise<void> {
  await block(page, key).click({ position: { x: 60, y: 14 } });
  await page.getByRole('complementary', { name: 'Inspector' }).waitFor();
  await settle(page, 400);
}

const taken: string[] = [];
async function shot(page: Page, name: string): Promise<void> {
  // The pointer away from the content (no hover state), and no caret blinking in a field.
  await page.mouse.move(1439, 899);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), caret: 'hide', animations: 'disabled' });
  taken.push(name);
  console.log(`  ${name}.png`);
}

type Step = { name: string; take: (page: Page) => Promise<void> };

async function fit(page: Page): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: 'Fit', exact: true }).click();
  await settle(page, 700);
}

/** Pictures by name, in the order they are taken. Each one starts from a new page with no drafts. */
const STEPS: Step[] = [
  {
    name: 'studio-overview',
    take: async page => {
      await go(page, '/');
      await shot(page, 'studio-overview');
    }
  },
  {
    name: 'studio-chain',
    take: async page => {
      await openChain(page, 'ORDERS_PIPELINE');
      await fit(page);
      await shot(page, 'studio-chain');
    }
  },
  {
    name: 'studio-inspector',
    take: async page => {
      await openChain(page, 'ORDERS_PIPELINE');
      await selectBlock(page, 'GET_PENDING');
      await fit(page);
      await shot(page, 'studio-inspector');
    }
  },
  {
    name: 'studio-dataflow',
    take: async page => {
      await openChain(page, 'CUSTOMER_SEGMENTS');
      await page.getByRole('main').getByRole('button', { name: 'Data flow', exact: true }).click();
      await fit(page);
      await shot(page, 'studio-dataflow');
    }
  },
  {
    name: 'studio-rename',
    take: async page => {
      await openChain(page, 'ORDERS_PIPELINE');
      await selectBlock(page, 'PER_ORDER/SAVE');
      await page.getByRole('complementary', { name: 'Inspector' }).getByRole('button', { name: 'Rename SAVE' }).click();
      await page.getByRole('dialog').getByLabel('New id').fill('SAVE_ORDER');
      await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('dialog', { name: 'Rename SAVE to SAVE_ORDER' }).waitFor();
      await settle(page, 400);
      await shot(page, 'studio-rename');
    }
  },
  {
    name: 'studio-config',
    take: async page => {
      await go(page, '/config');
      await shot(page, 'studio-config');
    }
  },
  {
    name: 'studio-modules',
    take: async page => {
      await go(page, '/modules');
      await shot(page, 'studio-modules');
    }
  },
  {
    name: 'studio-schedules',
    take: async page => {
      await go(page, `/schedules?view=week&date=${WEEK}`);
      await shot(page, 'studio-schedules');
    }
  },
  {
    name: 'studio-run',
    take: async page => {
      await openChain(page, 'RETRIES_AND_TIMEOUTS');
      await page.getByRole('main').getByRole('button', { name: 'Run chain' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Run RETRIES_AND_TIMEOUTS' });
      await dialog
        .getByRole('region', { name: 'Preview' })
        .getByText(/^Runs \(\d+\)$/)
        .waitFor({ timeout: 30_000 });
      await settle(page, 300);
      await shot(page, 'studio-run-dialog');
      await dialog.getByRole('button', { name: 'Run', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      const panel = page.getByRole('tabpanel', { name: 'Run' });
      await panel.getByText('Took', { exact: true }).first().waitFor({ timeout: 90_000 });
      // The panel of the run has opened below the canvas: fit the graph in what is left.
      await settle(page, 800);
      await fit(page);
      await shot(page, 'studio-run');
    }
  },
  {
    name: 'studio-tests',
    take: async page => {
      await go(page, '/tests');
      await page.getByRole('main').getByRole('button', { name: 'Run all' }).click();
      // The Passed figure of the summary, once every case has run: "9 of 9".
      await page
        .getByRole('main')
        .locator('dt', { hasText: /^Passed$/ })
        .locator('xpath=following-sibling::dd[1]')
        .filter({ hasText: /^(\d+)\s*of \1$/ })
        .waitFor({ timeout: 120_000 });
      await settle(page, 400);
      await shot(page, 'studio-tests');
    }
  },
  {
    name: 'studio-test-case',
    take: async page => {
      await go(page, `/tests?file=${encodeURIComponent('tests/retries-and-timeouts.test.json')}&case=0`);
      await page.getByRole('region', { name: 'Graph of the case' }).waitFor();
      await page.getByRole('main').getByRole('button', { name: 'Run case' }).first().click();
      await page
        .getByRole('main')
        .getByText(/^passed$/i)
        .first()
        .waitFor({ timeout: 60_000 });
      await settle(page, 600);
      await shot(page, 'studio-test-case');
    }
  },
  {
    name: 'studio-map',
    take: async page => {
      await go(page, '/map');
      await shot(page, 'studio-map');
    }
  }
];

// ───────────── main ─────────────

mkdirSync(OUT, { recursive: true });
const dir = projectCopy();
let server: Server | null = null;
let failed = false;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  server = await startServer(dir);
  console.log(`Screenshots from ${server.base} into ${path.relative(process.cwd(), OUT) || '.'}`);
  for (const step of STEPS) {
    if (only && !only.has(step.name)) continue;
    // A context per picture: the state of one does not leak into the next (selection, dialogs, scroll).
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      locale: 'en-US',
      timezoneId: 'Europe/Madrid',
      permissions: ['clipboard-read', 'clipboard-write']
    });
    try {
      const page = await newPage(context, server);
      await step.take(page);
    } catch (error) {
      failed = true;
      console.error(`  ✖ ${step.name}: ${(error as Error).message.split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
} catch (error) {
  failed = true;
  console.error((error as Error).message);
} finally {
  await browser.close();
  if (server) await stopServer(server);
  rmSync(path.dirname(dir), { recursive: true, force: true });
}
if (errors.length) {
  failed = true;
  console.error(`Errors in the browser console:\n  ${errors.join('\n  ')}`);
}
process.exitCode = failed ? 1 : 0;
