import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildEpub } from '../../../scripts/make-sample-epub.mjs';

const SAMPLE = fileURLToPath(new URL('../public/samples/field-notes.epub', import.meta.url));
const PDF = fileURLToPath(new URL('../public/samples/field-guide.pdf', import.meta.url));
const TITLE = 'Field Notes on Slow Reading';
const field = (page: Page) => page.getByTestId('goto-input');
const total = async (page: Page) => Number((await page.locator('.page-total').textContent())!.replace(/\D/g, ''));

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** All pages are made, and the ones on screen are drawn. */
const ready = (page: Page) =>
  page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0 && (!!window.__reader?.engine.currentPages.current[0] || !!document.querySelector('.scroll-page')));

async function showTools(page: Page) {
  if ((await page.locator('.reader.show-chrome').count()) > 0) return;
  await page.locator('.reader').click({ position: { x: 195, y: 422 } });
  await expect(page.locator('.reader.show-chrome')).toHaveCount(1);
}

async function open(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer } = SAMPLE) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(file);
  await page.getByTestId('book-title').click();
}

async function settings(page: Page, click: () => Promise<void>) {
  await showTools(page);
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await click();
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await expect(page.locator('.panel')).toHaveCount(0);
}

async function goTo(page: Page, n: number) {
  await showTools(page);
  await field(page).fill(String(n));
  await field(page).press('Enter');
  await expect(field(page)).toHaveValue(String(n));
}

const locate = (page: Page, text: string) => page.evaluate((t) => window.__reader!.locate(t), text);
async function find(page: Page, text: string) {
  await expect.poll(() => locate(page, text)).not.toBeNull();
  return (await locate(page, text))!;
}

/** A long word that is on the current page once (one word never wraps). */
async function longWord(page: Page) {
  const words = (await page.evaluate(() => window.__reader!.pageWords())).match(/[a-z]{7,}/g)!;
  return words.filter((w) => words.filter((x) => x.includes(w)).length === 1).sort((a, b) => b.length - a.length)[0]!;
}

async function holdAndDrag(page: Page, at: { x0: number; y0: number; x1: number }) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: at.y0 }] });
  await touch('touchStart', at.x0 + 8);
  await page.waitForTimeout(600);
  for (let i = 1; i <= 6; i++) await touch('touchMove', at.x0 + 8 + ((at.x1 - at.x0 - 8) * i) / 6);
  await touch('touchEnd');
  await expect(page.getByTestId('ann-menu')).toBeVisible();
}

test('import an EPUB: title, author and cover; it opens with real pages and contents', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('book-title')).toHaveText(TITLE);
  await expect(page.getByTestId('book')).toContainText('Reader Sample Press');
  await expect(page.getByTestId('book').locator('.cover img')).toBeVisible();
  await page.getByTestId('book-title').click();
  await ready(page);
  await expect(page.getByTestId('chapter-label')).toHaveText('The Shape of a Hard Page');
  expect(await total(page)).toBeGreaterThan(15);
  // There is ink where the first words are said to be.
  const at = await find(page, 'sample book');
  const dark = () =>
    page.evaluate((p) => {
      const pts = Array.from({ length: 60 }, (_, i) => ({ x: p.x0 + ((p.x1 - p.x0) * i) / 60, y: p.y0 }));
      return window.__reader!.engine.debugReadPixels(pts)!.filter(([r]) => r! < 120).length;
    }, at);
  await expect.poll(dark).toBeGreaterThan(8);

  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('button', { name: /Code on the Page/ }).click();
  await expect(page.getByTestId('chapter-label')).toHaveText('Code on the Page');
  await find(page, 'def next_review(days, remembered):');
  expect(errors).toEqual([]);
});

test('changing the text size keeps your place, bookmark and highlight, also after a reload', async ({ page }) => {
  await open(page);
  await ready(page);
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('button', { name: /Notes That Last/ }).click();
  await expect(page.getByTestId('chapter-label')).toHaveText('Notes That Last');
  const first = Number(await field(page).inputValue());
  await goTo(page, first + 1);
  await page.getByTestId('bookmark-toggle').click();
  const mark = await longWord(page);
  await holdAndDrag(page, await find(page, mark));
  await page.getByRole('button', { name: 'Highlight yellow' }).click();
  const pages = await total(page);

  await settings(page, async () => {
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Larger text' }).click();
    await page.getByRole('button', { name: 'Geist', exact: true }).click();
  });
  await expect.poll(() => total(page)).toBeGreaterThan(pages * 1.4);
  await showTools(page);

  const check = async () => {
    const at = await find(page, mark);
    const yellow = () =>
      page.evaluate((p) => {
        const pts = Array.from({ length: 40 }, (_, i) => ({ x: p.x0 + ((p.x1 - p.x0) * i) / 40, y: p.y0 - 9 }));
        return window.__reader!.engine.debugReadPixels(pts)!.filter(([r, g, b]) => r! > 200 && g! > 180 && b! < 170).length;
      }, at);
    await expect.poll(yellow).toBeGreaterThan(10);
    await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');
  };
  await check();
  await page.waitForTimeout(600);
  await page.reload();
  await ready(page);
  await check();

  // And back: exactly the page we started on.
  await settings(page, async () => {
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Smaller text' }).click();
    await page.getByRole('button', { name: 'Literata', exact: true }).click();
  });
  await expect.poll(() => total(page)).toBe(pages);
  await expect(field(page)).toHaveValue(String(first + 1));
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  await expect(page.getByTestId('note-item')).toContainText(mark);
});

test('a note link is followed, even near the edge, and there is a way back', async ({ page }) => {
  await open(page);
  await ready(page);
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('button', { name: /Forgetting, Measured/ }).click();
  const from = await field(page).inputValue();
  const at = await find(page, 'slowly.1');
  await page.touchscreen.tap(at.x1 - 2, at.y1);
  await find(page, 'Hermann Ebbinghaus');
  await page.getByRole('button', { name: `Back to page ${from}` }).click();
  await expect(field(page)).toHaveValue(from);
});

test('search, and Scroll mode with a selection', async ({ page }) => {
  await open(page);
  await ready(page);
  await page.getByRole('button', { name: 'Search in this book' }).click();
  await page.getByTestId('search-input').fill('someone who did not ask');
  await expect(page.getByTestId('search-status')).toHaveText('1 result');
  await page.getByTestId('search-hit').click();
  await expect(page.locator('.flash-rect').first()).toBeVisible();

  await settings(page, () => page.getByRole('button', { name: 'Scroll', exact: true }).click());
  await expect(page.getByTestId('scroll-view')).toBeVisible();
  await ready(page);
  const mark = await longWord(page);
  await holdAndDrag(page, await find(page, mark));
  await page.getByRole('button', { name: 'Highlight green' }).click();
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  await expect(page.getByTestId('note-item')).toContainText(mark);
});

test('a very long book can be read while the rest of its pages are made', async ({ page }) => {
  test.setTimeout(90_000);
  const cdp = await page.context().newCDPSession(page);
  await open(page, { name: 'long.epub', mimeType: 'application/epub+zip', buffer: buildEpub(60) });
  await ready(page);
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('button', { name: 'Code on the Page (31)' }).click();
  const n = await field(page).inputValue();
  await page.waitForTimeout(600);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.reload();
  // The chapter is there before the page numbers are.
  await page.waitForFunction(() => !!window.__reader?.engine.currentPages.current[0]);
  await expect(page.getByTestId('making-pages')).toBeVisible();
  expect(await page.evaluate(() => window.__reader!.blocks())).toBe(0);
  await expect(page.getByTestId('chapter-label')).toHaveText('Code on the Page (31)');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('making-pages')).toBeHidden({ timeout: 60_000 });
  await expect(field(page)).toHaveValue(String(Number(n) + 1));
});

test('files that cannot be opened say why; the library tells formats apart', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles({ name: 'broken.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('this is not a zip file at all, sorry') });
  await expect(page.getByTestId('toast').last()).toContainText('This EPUB is damaged');
  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('book')).toHaveCount(1);
  await page.getByTestId('import-input').setInputFiles(PDF);
  await expect(page.getByTestId('book')).toHaveCount(2);
  await page.getByRole('button', { name: 'Display' }).click();
  await page.getByRole('button', { name: 'EPUB', exact: true }).first().click();
  await expect(page.getByTestId('book')).toHaveCount(1);
  await expect(page.getByTestId('book-title')).toHaveText(TITLE);
});

test('sharp zoom, Swipe up, and two pages on a wide screen', async ({ page }) => {
  await open(page);
  await ready(page);
  await settings(page, () => page.getByRole('button', { name: 'Swipe up', exact: true }).click());
  await ready(page);
  await page.keyboard.press('ArrowDown');
  await expect(field(page)).toHaveValue('2');

  await page.touchscreen.tap(200, 420);
  await page.touchscreen.tap(200, 420);
  await expect(page.locator('.zoom-sharp')).toHaveCSS('visibility', 'visible');
  // Sharp text, not an empty layer.
  const ink = await page.locator('.zoom-sharp').evaluate((c) => {
    const el = c as HTMLCanvasElement;
    const d = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! < 80) n++;
    return n / (d.length / 4);
  });
  expect(ink).toBeGreaterThan(0.02);
  await page.getByRole('button', { name: 'Done' }).click();

  // Turned to a wide screen: two pages, and the same words are still there.
  const mark = await longWord(page);
  await settings(page, () => page.getByRole('button', { name: 'Turn left', exact: true }).click());
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(field(page)).toHaveValue(/\d+–\d+/);
  await find(page, mark);
});
