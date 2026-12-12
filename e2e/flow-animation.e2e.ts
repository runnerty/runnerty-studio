// End-to-end tests of the motion of the canvas: selecting a block (click or keyboard) marks its cascade on the
// blocks and links (attributes, not pixels), its light plays (CSS animations exist) unless the system asks for
// reduced motion (then nothing on the canvas animates and the same cascade is shown still), the descriptions say
// the cascade in words, and a chain of ~150 processes keeps its frames short while the cascade plays.
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './support/fixtures.ts';
import { block, container, openChain, selectBlock } from './support/app.ts';
import { readProjectFile, writeProjectFile } from './support/studio.ts';

const start = (page: Page) => page.getByRole('group', { name: 'Start of the chain' });
const edge = (page: Page, id: string) =>
  page.getByRole('region', { name: 'Chain' }).locator(`.react-flow__edge[data-id="${id}"]`);
const canvas = (page: Page) => page.locator('.rs-canvas');

/** The CSS animations of the canvas that are running or waiting to run (its pseudo-elements included). */
function canvasAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter(animation => {
        if (animation.playState !== 'running') return false;
        const target = (animation.effect as KeyframeEffect | null)?.target;
        return target instanceof Element && Boolean(target.closest('.rs-canvas'));
      })
      .map(animation => (animation as CSSAnimation).animationName ?? 'transition')
  );
}

async function expectCascadeOfGetPending(page: Page): Promise<void> {
  await expect(canvas(page)).toHaveAttribute('data-cascade', 'true');
  await expect(block(page, 'GET_PENDING')).toHaveAttribute('data-cascade', 'origin');
  // Downstream: the for_each and its rows, what waits for it, and the process after rows.
  for (const key of ['PER_ORDER/SCORE', 'PER_ORDER/SAVE', 'PER_ORDER/ALERT', 'NOTHING_TO_DO', 'REPORT', 'RECORD_RUN'])
    await expect(block(page, key)).toHaveAttribute('data-cascade', 'down');
  await expect(container(page, 'PER_ORDER')).toHaveAttribute('data-cascade', 'down');
  // Upstream: Start.
  await expect(start(page)).toHaveAttribute('data-cascade', 'up');
  await expect(edge(page, 'rows:GET_PENDING->PER_ORDER')).toHaveAttribute('data-cascade', 'down');
  await expect(edge(page, 'rows:GET_PENDING->PER_ORDER')).toHaveAttribute('data-cascade-tone', 'rows');
  await expect(edge(page, 'dependency:PER_ORDER->REPORT')).toHaveAttribute('data-cascade', 'down');
  await expect(edge(page, 'start:@start->GET_PENDING')).toHaveAttribute('data-cascade', 'up');
}

test('selecting a block marks what it sets in motion and what it waits for, and its light flows while it is selected', async ({
  page,
  studio
}) => {
  await openChain(page, studio, 'ORDERS_PIPELINE');
  await expect(canvas(page)).not.toHaveAttribute('data-cascade');
  await expect(block(page, 'GET_PENDING')).not.toHaveAttribute('data-cascade');

  await selectBlock(page, 'GET_PENDING');
  await expectCascadeOfGetPending(page);
  // The light travels the links: one per link of the cascade downstream, with its tone.
  await expect(edge(page, 'dependency:PER_ORDER->REPORT').locator('.rs-cascade-spark')).toHaveCount(1);
  await expect(edge(page, 'rows:GET_PENDING->PER_ORDER').locator('.rs-cascade-spark')).toHaveAttribute(
    'data-tone',
    'rows'
  );
  // The light runs later the deeper the link (REPORT → RECORD_RUN after GET_PENDING → PER_ORDER).
  const delay = (locator: Locator) =>
    locator.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--rs-cascade-delay')));
  expect(await delay(edge(page, 'dependency:REPORT->RECORD_RUN').locator('.rs-cascade-spark'))).toBeGreaterThan(
    await delay(edge(page, 'rows:GET_PENDING->PER_ORDER').locator('.rs-cascade-spark'))
  );
  expect(await canvasAnimations(page)).toEqual(expect.arrayContaining(['rs-cascade-spark-loop']));
  // It does not stop while the block is selected: a whole cycle later the light is still running.
  await page.waitForTimeout(4_000);
  expect(await canvasAnimations(page)).toEqual(expect.arrayContaining(['rs-cascade-spark-loop']));
  // Without a selection, nothing of the canvas is animating any more.
  await page.keyboard.press('Escape');
  await expect(canvas(page)).not.toHaveAttribute('data-cascade');
  await expect.poll(() => canvasAnimations(page), { timeout: 3_000 }).toEqual([]);

  // The links outside the cascade recede; the blocks outside it keep their text as it was.
  await selectBlock(page, 'PER_ORDER/SAVE');
  await expect(block(page, 'PER_ORDER/SAVE')).toHaveAttribute('data-cascade', 'origin');
  await expect(block(page, 'PER_ORDER/SCORE')).toHaveAttribute('data-cascade', 'up');
  await expect(container(page, 'PER_ORDER')).toHaveAttribute('data-cascade', 'up');
  await expect(block(page, 'NOTHING_TO_DO')).toHaveAttribute('data-cascade', 'down');
  await expect(edge(page, 'dependency:PER_ORDER/SAVE->PER_ORDER/ALERT')).toHaveAttribute('data-cascade', 'down');
  await expect(edge(page, 'start:@start->GET_PENDING')).toHaveAttribute('data-cascade', 'up');
  await expect
    .poll(() => edge(page, 'dependency:PER_ORDER/SAVE->PER_ORDER/ALERT').evaluate(e => getComputedStyle(e).opacity))
    .toBe('1');

  // The descriptions say it in words, for every block.
  await expect(block(page, 'GET_PENDING')).toHaveAccessibleDescription(/Sets 7 processes in motion\.$/);
  await expect(block(page, 'RECORD_RUN')).toHaveAccessibleDescription(/6 processes run before it\.$/);

  // Clicking the pane: no cascade.
  await canvas(page)
    .locator('.react-flow__pane')
    .click({ position: { x: 30, y: 30 } });
  await expect(canvas(page)).not.toHaveAttribute('data-cascade');
  await expect(block(page, 'PER_ORDER/SAVE')).not.toHaveAttribute('data-cascade');
});

test('a block that runs only if the selected one fails is marked so', async ({ page, studio }) => {
  await openChain(page, studio, 'RETRIES_AND_TIMEOUTS');
  await selectBlock(page, 'SLOW');
  await expect(block(page, 'FALLBACK')).toHaveAttribute('data-cascade', 'down');
  await expect(block(page, 'FALLBACK')).toHaveAttribute('data-cascade-outcome', 'fail');
  await expect(block(page, 'CLOSE')).toHaveAttribute('data-cascade-outcome', 'fail');
  await expect(block(page, 'FLAKY')).toHaveAttribute('data-cascade', 'none');
  await expect(edge(page, 'dependency:SLOW->FALLBACK')).toHaveAttribute('data-cascade-tone', 'fail');
  await expect(block(page, 'SLOW')).toHaveAccessibleDescription(/Sets 2 processes in motion, 2 only if it fails\.$/);
});

test('reduced motion: the same cascade, still', async ({ page, studio }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openChain(page, studio, 'ORDERS_PIPELINE');
  await selectBlock(page, 'GET_PENDING');
  await expectCascadeOfGetPending(page);
  // Nothing animates on the canvas: no light, no ring fading in, no transition.
  expect(await canvasAnimations(page)).toEqual([]);
  const spark = edge(page, 'dependency:PER_ORDER->REPORT').locator('.rs-cascade-spark');
  await expect(spark).toBeHidden();
  // The ring of a block of the cascade is there at once.
  const ring = await block(page, 'REPORT').evaluate(node => {
    const style = getComputedStyle(node.querySelector('.rs-card')!, '::after');
    return { animation: style.animationName, opacity: style.opacity, shadow: style.boxShadow };
  });
  expect(ring).toMatchObject({ animation: 'none', opacity: '1' });
  expect(ring.shadow).not.toBe('none');
  // And the links of the cascade have their colour at once.
  const lit = await edge(page, 'dependency:PER_ORDER->REPORT')
    .locator('.react-flow__edge-path')
    .evaluate(path => ({
      stroke: getComputedStyle(path).stroke,
      transition: getComputedStyle(path).transitionDuration
    }));
  expect(lit.transition).toMatch(/^0s/);
  expect(lit.stroke).not.toBe('rgba(255, 255, 255, 0.4)');
});

test('selecting with the keyboard shows the same cascade', async ({ page, studio }) => {
  await openChain(page, studio, 'ORDERS_PIPELINE');
  // Tab to the canvas's one tab stop (Start), → to the next block: it is selected.
  const stop = page.locator('.react-flow__node[tabindex="0"]');
  for (let i = 0; i < 80 && !(await stop.evaluate(el => el === document.activeElement).catch(() => false)); i++)
    await page.keyboard.press('Tab');
  await expect(stop).toBeFocused();
  await expect(start(page)).toHaveAttribute('data-cascade', 'origin');
  await expect(block(page, 'GET_PENDING')).toHaveAttribute('data-cascade', 'down');
  await page.keyboard.press('ArrowRight');
  await expect(block(page, 'GET_PENDING')).toBeFocused();
  await expectCascadeOfGetPending(page);
  expect(await canvasAnimations(page)).toEqual(expect.arrayContaining(['rs-cascade-spark-loop']));
});

/** A chain of 150 processes: 15 layers of 10, each waiting for one or two of the layer before. */
function bigChain(): string {
  const exec = { id: 'shell_default', command: 'echo' };
  const processes: Record<string, unknown>[] = [];
  for (let layer = 0; layer < 15; layer++)
    for (let i = 0; i < 10; i++) {
      const id = `P${layer}_${i}`;
      const waits =
        layer === 0 ? [] : [`P${layer - 1}_${i}`, ...(i % 3 === 0 ? [`P${layer - 1}_${(i + 1) % 10}`] : [])];
      processes.push({ id, exec, ...(waits.length ? { depends_process: waits } : {}) });
    }
  return JSON.stringify({ id: 'BIG', name: 'A chain of 150 processes', processes }, null, 2) + '\n';
}

/** Frame intervals (ms) while `act` runs and for `ms` after it. */
async function frames(page: Page, act: () => Promise<void>, ms: number): Promise<number[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __stop: boolean };
    w.__frames = [];
    w.__stop = false;
    let last = performance.now();
    const tick = (now: number) => {
      w.__frames.push(now - last);
      last = now;
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __stop: boolean };
    w.__stop = true;
    return w.__frames.slice(1);
  });
}

function stats(intervals: number[]): { frames: number; fps: number; p95: number; max: number } {
  const sorted = [...intervals].sort((a, b) => a - b);
  const total = intervals.reduce((a, b) => a + b, 0);
  return {
    frames: intervals.length,
    fps: Math.round((intervals.length / total) * 1000),
    p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
    max: Math.round(sorted[sorted.length - 1] ?? 0)
  };
}

test('the cascade of a chain of 150 processes keeps the frames short', async ({ page, studio }, testInfo) => {
  writeProjectFile(studio.dir, 'chains/big.json', bigChain());
  const plan = JSON.parse(readProjectFile(studio.dir, 'plan.json')) as { chains: unknown[] };
  plan.chains.push({ chain_path: 'chains/big.json' });
  writeProjectFile(studio.dir, 'plan.json', JSON.stringify(plan, null, 2) + '\n');

  for (const [chain, key] of [
    ['ORDERS_PIPELINE', 'GET_PENDING'],
    ['BIG', 'P0_0']
  ] as const) {
    await openChain(page, studio, chain);
    await expect(block(page, key)).toBeVisible();
    await page.waitForTimeout(1_000);
    // The first selection opens the inspector (layout of the page): measure a second one, the cascade alone.
    await selectBlock(page, key);
    await page.waitForTimeout(3_000);
    const other = chain === 'BIG' ? 'P0_1' : 'PER_ORDER/SCORE';
    const intervals = await frames(page, () => block(page, other).click({ position: { x: 60, y: 14 } }), 2_600);
    const result = stats(intervals);
    testInfo.annotations.push({ type: `frames ${chain}`, description: JSON.stringify(result) });
    console.log(`frames while the cascade of ${other} in ${chain} plays: ${JSON.stringify(result)}`);
    await expect(block(page, other)).toHaveAttribute('data-cascade', 'origin');
    // (a loose bound, for any machine: no frame anywhere near a visible stall)
    expect(result.max).toBeLessThan(120);
  }
});
