import { expect, test, type Page } from '@playwright/test';

async function openDemo(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/pageturn');
  await expect(page.getByTestId('renderer')).toHaveText('webgl2');
  // Wait until the neighbours are pre-rendered (the engine can turn forward).
  await page.waitForFunction(() => {
    return !!window.__pageturn?.engine.currentPages.next;
  });
  const box = (await page.getByTestId('pageturn-host').boundingBox())!;
  return { box, errors };
}

const pageIndex = (page: Page) => page.getByTestId('page-index');
const events = (page: Page) => page.evaluate(() => window.__pageturn!.events.slice());

async function drag(page: Page, from: [number, number], to: [number, number], steps = 20) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps });
  await page.mouse.up();
}

test('tapping the edges turns pages forward and back', async ({ page }) => {
  const { box, errors } = await openDemo(page);
  await page.mouse.click(box.x + box.width * 0.92, box.y + box.height * 0.8);
  await expect(pageIndex(page)).toHaveText('2');
  await page.waitForFunction(() => !window.__pageturn!.engine.busy);
  await page.mouse.click(box.x + box.width * 0.08, box.y + box.height * 0.8);
  await expect(pageIndex(page)).toHaveText('1');
  expect(errors).toEqual([]);
});

test('a long drag turns the page, a short slow one falls back', async ({ page }) => {
  const { box } = await openDemo(page);
  const y = box.y + box.height * 0.9;
  await drag(page, [box.x + box.width * 0.95, y], [box.x + box.width * 0.3, y - 40]);
  await expect(pageIndex(page)).toHaveText('2');
  await page.waitForFunction(() => !window.__pageturn!.engine.busy);

  // Short and slow: 15% of the width over many steps, then a pause.
  await page.mouse.move(box.x + box.width * 0.95, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 30 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForFunction(() => !window.__pageturn!.engine.busy);
  await expect(pageIndex(page)).toHaveText('2');
  expect(await events(page)).toEqual(['turned:forward', 'cancelled:forward']);
});

test('dragging from the left side turns back', async ({ page }) => {
  const { box } = await openDemo(page);
  await page.keyboard.press('ArrowRight');
  await expect(pageIndex(page)).toHaveText('2');
  await page.waitForFunction(() => {
    const e = window.__pageturn!.engine;
    return !e.busy && !!e.currentPages.previous;
  });
  const y = box.y + box.height * 0.5;
  await drag(page, [box.x + 10, y], [box.x + box.width * 0.75, y]);
  await expect(pageIndex(page)).toHaveText('1');
});

test('the next page shows through while the page curls', async ({ page }) => {
  const { box } = await openDemo(page);
  // A point in page 1's red heading band, near the right edge.
  const probe = { x: box.width * 0.85, y: 0.08 * box.width * 1.15 + Math.max(28, box.height * 0.075) / 2 };
  const read = () =>
    page.evaluate((p) => window.__pageturn!.engine.debugReadPixels([p])![0]!, probe);

  const before = await read();
  expect(before[0]).toBeGreaterThan(before[1] + 50); // red: page 1's band

  // Grab the middle of the right edge and drag left: the fold is vertical and
  // uncovers the right side, where page 2's band is yellow.
  const y = box.y + box.height * 0.5;
  await page.mouse.move(box.x + box.width - 4, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, y, { steps: 20 });
  const during = await read();
  expect(during[1]).toBeGreaterThan(before[1] + 40); // much more green: yellow band
  await page.mouse.up();
});

test('reduced motion switches the curl to a slide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDemo(page);
  await expect(page.getByTestId('mode')).toHaveText('slide');
  await page.keyboard.press('ArrowRight');
  await expect(pageIndex(page)).toHaveText('2');
});
