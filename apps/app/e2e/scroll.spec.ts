import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const SAMPLE = fileURLToPath(new URL('../public/samples/field-guide.pdf', import.meta.url));
const view = (page: Page) => page.getByTestId('scroll-view');
const field = (page: Page) => page.getByTestId('goto-input');
const top = (page: Page) => view(page).evaluate((el) => el.scrollTop);
const PHRASE = 'clearest statement of a result';

async function showTools(page: Page) {
  if ((await page.locator('.reader.show-chrome').count()) > 0) return;
  const box = (await view(page).boundingBox())!;
  // A tap while the page is still gliding only stops it, so let it settle.
  let last = -1;
  await expect
    .poll(async () => {
      const now = await top(page);
      const still = now === last;
      last = now;
      return still;
    }, { intervals: [250] })
    .toBe(true);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.92);
  await expect(page.locator('.reader.show-chrome')).toHaveCount(1);
}

async function ready(page: Page) {
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0);
}

/** Has page `n` (1-based) been drawn? Reads a few pixels for ink. */
const drawn = (page: Page, n: number) =>
  page.evaluate((k) => {
    const c = document.querySelector<HTMLCanvasElement>(`.scroll-page[data-page="${k}"]`);
    if (!c || c.width < 301) return false;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! < 100) ink++;
    return ink > 500;
  }, n);

async function openScrolling(page: Page) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await page.getByTestId('book-title').click();
  await ready(page);
  if ((await page.locator('.reader.show-chrome').count()) === 0) await page.getByTestId('reader-host').click();
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByRole('button', { name: 'Scroll', exact: true }).click();
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await expect(view(page)).toBeVisible();
  await expect.poll(() => drawn(page, 1)).toBe(true);
}

async function find(page: Page, text: string) {
  await expect.poll(() => page.evaluate((t) => window.__reader!.locate(t), text)).not.toBeNull();
  return (await page.evaluate((t) => window.__reader!.locate(t), text))!;
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  async function touches(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    return (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  }

  test('a finger scrolls the book, the page number follows, and the place is kept', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openScrolling(page);
    const touch = await touches(page);
    for (let n = 0; n < 4; n++) {
      await touch('touchStart', 195, 700);
      for (let i = 1; i <= 10; i++) await touch('touchMove', 195, 700 - i * 50);
      await touch('touchEnd');
    }
    expect(await top(page)).toBeGreaterThan(1200);
    await expect(page.locator('.reader.show-chrome')).toHaveCount(0);
    await expect(field(page)).not.toHaveValue('1');

    await showTools(page);
    await field(page).fill('20');
    await field(page).press('Enter');
    await expect(field(page)).toHaveValue('20');
    await expect.poll(() => drawn(page, 20)).toBe(true);
    // Only pages near the screen have a canvas.
    expect(await page.locator('.scroll-page').count()).toBeLessThanOrEqual(5);

    await page.waitForTimeout(600);
    await page.reload();
    await ready(page);
    await expect(view(page)).toBeVisible();
    await expect(field(page)).toHaveValue('20');
    await expect.poll(() => drawn(page, 20)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('press and hold selects text without scrolling; the highlight is drawn', async ({ page }) => {
    await openScrolling(page);
    const at = await find(page, PHRASE);
    const touch = await touches(page);
    const before = await top(page);
    await touch('touchStart', at.x0 + 10, at.y0);
    await page.waitForTimeout(600);
    // Drag along the line and well down the page: it must extend, not scroll.
    for (let i = 1; i <= 8; i++) await touch('touchMove', at.x0 + 10 + i * 5, at.y0 + i * 12);
    expect(await top(page)).toBe(before);
    for (let i = 1; i <= 8; i++) await touch('touchMove', at.x0 + 50 + ((at.x1 - at.x0 - 50) * i) / 8, at.y0);
    await touch('touchEnd');
    await expect(page.getByTestId('ann-menu')).toBeVisible();
    await page.getByRole('button', { name: 'Highlight yellow' }).click();
    const yellow = () =>
      page.evaluate((p) => {
        const c = document.elementsFromPoint(p.x, p.y).find((e) => e.className === 'scroll-page') as HTMLCanvasElement;
        const b = c.getBoundingClientRect();
        const k = c.width / b.width;
        const d = c.getContext('2d')!.getImageData((p.x - b.left) * k, (p.y - b.top) * k, 40, 8).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i]! > 200 && d[i + 1]! > 180 && d[i + 2]! < 160) n++;
        return n;
      }, { x: at.x0 + 20, y: at.y0 - 4 });
    await expect.poll(yellow).toBeGreaterThan(50);
    await showTools(page);
    await page.getByRole('button', { name: 'Notes and highlights' }).click();
    await expect(page.getByTestId('note-item')).toContainText('clearest statement of a result');
  });

  test('double-tap zooms; going back to Turn left keeps the page', async ({ page }) => {
    await openScrolling(page);
    await field(page).fill('9');
    await field(page).press('Enter');
    await expect.poll(() => drawn(page, 9)).toBe(true);
    await page.waitForTimeout(300);
    await page.touchscreen.tap(200, 480);
    await page.touchscreen.tap(200, 480);
    await expect(page.getByTestId('zoom-layer')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('zoom-layer')).toBeHidden();
    await expect(field(page)).toHaveValue('9');
    await showTools(page);
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('button', { name: 'Turn left', exact: true }).click();
    await expect(view(page)).toBeHidden();
    await expect(field(page)).toHaveValue('9');
    await page.waitForFunction(() => !!window.__reader!.engine.currentPages.current[0]);
  });
});

test.describe('on a laptop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('wheel and keys scroll; a search result is brought into view; dark theme', async ({ page }) => {
    await openScrolling(page);
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => top(page)).toBeGreaterThan(500);
    const y = await top(page);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => top(page)).toBeGreaterThan(y + 60);
    await page.keyboard.press('Space');
    await expect.poll(() => top(page)).toBeGreaterThan(y + 600);
    await page.keyboard.press('Home');
    await expect.poll(() => top(page)).toBe(0);

    await showTools(page);
    await page.getByRole('button', { name: 'Search in this book' }).click();
    await page.getByTestId('search-input').fill('two-column');
    await page.getByTestId('search-hit').first().click();
    await expect(field(page)).toHaveValue('28');
    const flash = page.locator('.flash-rect').first();
    await expect(flash).toBeVisible();
    await expect(flash).toBeInViewport();

    await showTools(page);
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    const paper = () =>
      page.evaluate(() => [...document.querySelector<HTMLCanvasElement>('.scroll-page[data-page="28"]')!.getContext('2d')!.getImageData(3, 3, 1, 1).data].slice(0, 3));
    // The same dark paper as the page-turn engine and --paper (#21201f).
    await expect.poll(async () => (await paper()).every((v, i) => Math.abs(v - [0x21, 0x20, 0x1f][i]!) <= 1)).toBe(true);
  });
});
