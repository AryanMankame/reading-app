import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
test.use({ viewport: { width: 390, height: 844 } });

const PDF = join(import.meta.dirname, '../public/samples/field-guide.pdf');
const EPUB = join(import.meta.dirname, '../public/samples/field-notes.epub');

/** Every problem axe-core finds, as "rule: element". */
async function problems(page: Page): Promise<string[]> {
  // Let fades finish: text that is half faded in has too little contrast.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.evaluate(AXE);
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (o: object) => Promise<{ violations: { id: string; nodes: { html: string; failureSummary?: string }[] }[] }> } }).axe;
    const r = await axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 140)} ${n.failureSummary?.split('\n')[1]?.trim() ?? ''}`));
  });
}

async function open(page: Page, file: string): Promise<void> {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(file);
  await page.getByTestId('book-title').click();
  await expect.poll(() => page.evaluate(() => !!window.__reader?.engine.currentPages.current[0]), { timeout: 30_000 }).toBe(true);
}

for (const theme of ['Light', 'Sepia', 'Dark']) {
  test(`axe-core finds nothing in the library, reader and panels (${theme})`, async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
    expect(await problems(page), 'empty library').toEqual([]);
    await open(page, EPUB);
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme }).click();
    await page.getByText('Advanced').click();
    await page.getByLabel('Show performance numbers').check();
    expect(await problems(page), 'settings').toEqual([]);
    await page.keyboard.press('Escape');
    for (const name of ['Contents and bookmarks', 'Search in this book', 'Notes and highlights']) {
      await page.getByRole('button', { name }).click();
      await expect(page.locator('.panel')).toBeVisible();
      expect(await problems(page), name).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('.panel')).toHaveCount(0);
    }
    expect(await problems(page), 'reader').toEqual([]);
    await page.goto('/');
    await expect(page.getByTestId('book-title')).toBeVisible();
    expect(await problems(page), 'library').toEqual([]);
  });
}

for (const [kind, file] of [['PDF', PDF], ['EPUB', EPUB]] as const) {
  test(`a screen reader finds the words of the page and hears page changes (${kind})`, async ({ page }) => {
    await open(page, file);
    await expect(page).toHaveTitle(/.+ – Reader$/);
    const text = page.getByTestId('page-text');
    const said = page.getByTestId('page-announcement');
    await expect(text).toContainText(/\w+ \w+ \w+/, { timeout: 20_000 });
    await expect(said).toContainText(/^Page 1(–2)? of \d+/);
    // The headings come with the background analysis; the plain words are there before it.
    await expect.poll(() => page.evaluate(() => window.__reader!.blocks())).toBeGreaterThan(0);
    await expect(text.getByRole('heading')).not.toHaveCount(0);
    const first = await text.textContent();

    await page.getByRole('button', { name: 'Next page' }).focus();
    await page.keyboard.press('Enter');
    await expect(said).not.toContainText(/^Page 1(–2)? of/);
    await expect(text).not.toHaveText(first!);
    await expect(text).toBeFocused(); // reading goes on at the top of the new page
    await page.getByRole('button', { name: 'Previous page' }).focus();
    await page.keyboard.press('Enter');
    await expect(said).toContainText(/^Page 1(–2)? of/);
    await expect(text).toHaveText(first!);
  });
}

test('the words read out are those of the visible page, no more', async ({ page }) => {
  await open(page, EPUB);
  await expect(page.getByTestId('page-text')).toContainText(/\w/);
  // One page on screen at a time, compared with the text the page was laid out from.
  const squash = (s: string) => s.replace(/\s+/g, '');
  for (let i = 0; i < 4; i++) {
    const want = await page.evaluate(() => window.__reader!.pageWords());
    await expect.poll(async () => squash((await page.getByTestId('page-text').textContent()) ?? '')).toBe(squash(want));
    const label = await page.getByTestId('page-announcement').textContent();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('page-announcement')).not.toHaveText(label!);
  }
});

test('panels take the keyboard focus and give it back; Space presses buttons', async ({ page }) => {
  await open(page, PDF);
  const before = await page.evaluate(() => window.__reader!.page());
  const button = page.getByRole('button', { name: 'Contents and bookmarks' });
  for (let i = 0; i < 20 && !(await button.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press('Space');
  const panel = page.getByRole('complementary', { name: 'Contents and bookmarks' });
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight'); // a key in the panel does not turn the page behind it
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => window.__reader!.page())).toBe(before);
});

test('Space still turns the page after a mouse click on a button', async ({ page }) => {
  await open(page, PDF);
  const bookmark = page.getByTestId('bookmark-toggle');
  await bookmark.click();
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.__reader!.page())).toBe(1);
  await expect(page.getByTestId('page-announcement')).toContainText('Page 2 of');
  await page.keyboard.press('ArrowLeft');
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
});

test('performance numbers show measured frames', async ({ page }) => {
  await open(page, PDF);
  await expect(page.getByTestId('debug-overlay')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByText('Advanced').click();
  await page.getByLabel('Show performance numbers').check();
  await page.keyboard.press('Escape');
  const box = page.getByTestId('debug-overlay');
  await expect(box).toContainText('nothing measured yet');
  await page.keyboard.press('ArrowRight');
  await expect(box).toContainText(/\d+ dropped of [1-9]\d*/);
  await expect(box).toContainText(/Draw a page[1-9]\d* ms/);
  await box.getByRole('button', { name: 'Reset' }).click();
  await expect(box).toContainText('nothing measured yet');
});
