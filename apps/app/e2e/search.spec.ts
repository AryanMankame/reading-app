import { expect, test, type Page } from '@playwright/test';

const PDF = 'public/samples/field-guide.pdf';
const EPUB = 'public/samples/field-notes.epub';

/** Import both samples and wait until the library has prepared them. */
async function library(page: Page) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles([PDF, EPUB]);
  await expect(page.getByTestId('book-title')).toHaveCount(2);
  await expect(page.getByTestId('preparing')).toBeVisible();
  await expect(page.getByTestId('preparing')).toBeHidden({ timeout: 30_000 });
}
const type = (page: Page, text: string) => page.getByTestId('library-search').fill(text);
const field = (page: Page) => page.getByTestId('goto-input');

/** The words under the coloured marks that show a search result on the page. */
async function flashed(page: Page) {
  const mark = page.locator('.flash-rect').first();
  await expect(mark).toBeVisible();
  return (await mark.boundingBox())!;
}

test('search inside all books, never opened before, and open at the passage', async ({ page }) => {
  await library(page);
  await type(page, 'forget');
  const book = page.getByRole('region', { name: 'Field Notes on Slow Reading' });
  await expect(book.getByTestId('text-hit').first()).toContainText('Forgetting, Measured');
  await expect(book.locator('mark').first()).toHaveText(/^forget/i);

  // Two words, in the PDF. The best passage is about both.
  await type(page, 'two-column papers');
  const pdf = page.getByRole('region', { name: /Field Guide/ });
  await expect(pdf.getByTestId('text-hit').first()).toContainText('p. 28');
  await pdf.getByTestId('text-hit').first().click();
  await expect(field(page)).toHaveValue(/28/);

  // Back: the same results. A reload of the book does not jump again.
  await page.goBack();
  await expect(page.getByTestId('library-search')).toHaveValue('two-column papers');
  await expect(pdf.getByTestId('text-hit').first()).toBeVisible();

  // The mark lies on the words (this caption is on the page once), also
  // after the margins are trimmed, which happens a moment after opening.
  await type(page, 'figure 28 minutes');
  await pdf.getByTestId('text-hit').first().click();
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0);
  await page.waitForTimeout(300);
  const mark = await flashed(page);
  const words = (await page.evaluate(() => window.__reader!.locate('Figure 28. Minutes')))!;
  expect(Math.abs(mark.x - words.x0)).toBeLessThan(8);
  expect(Math.abs(mark.y + mark.height / 2 - words.y0)).toBeLessThan(8);
});

test('an EPUB opens at the passage; its search ranks, or lists every place in order', async ({ page }) => {
  await library(page);
  await type(page, 'code on the page');
  const book = page.getByRole('region', { name: 'Field Notes on Slow Reading' });
  await expect(book.getByTestId('text-hit').first()).toContainText('Code on the Page');
  await book.getByTestId('text-hit').first().click();
  await flashed(page);
  expect(await page.evaluate(() => window.__reader!.locate('Code on the Page'))).not.toBeNull();
  expect(page.url()).not.toContain('?');

  // Straight after a tap on the page, which must not close the panel.
  await page.mouse.click(640, 400);
  await page.getByRole('button', { name: 'Search in this book' }).click();
  await expect(page.getByTestId('search-input')).toHaveValue('code on the page');
  await expect(page.getByTestId('search-hit').first()).toContainText('Code on the Page');

  await page.getByTestId('search-input').fill('reading');
  await expect(page.getByTestId('search-status')).toHaveText(/results/);
  await page.getByRole('button', { name: 'In order' }).click();
  await expect(page.getByTestId('search-status')).toHaveText(/results/);
  const pages = (await page.getByTestId('search-hit').allTextContents()).map((t) => Number(/p\. (\d+)/.exec(t)![1]));
  expect(pages).toEqual([...pages].sort((a, b) => a - b));

  // Part of a word: the index has nothing, so it is looked for letter by letter.
  await page.getByRole('button', { name: 'Best', exact: true }).click();
  await page.getByTestId('search-input').fill('xt_review');
  await expect(page.getByTestId('search-hit').first()).toContainText('next_review');
});

test('more in this book, no results, and removed books', async ({ page }) => {
  await library(page);
  await type(page, 'page');
  const more = page.getByRole('link', { name: 'More in this book' }).first();
  await more.click();
  await expect(page.getByTestId('search-panel')).toBeVisible();
  await expect(page.getByTestId('search-input')).toHaveValue('page');
  await expect(page.getByTestId('search-hit').nth(3)).toBeVisible();
  await page.goBack();

  await type(page, 'qwxzjk');
  await expect(page.getByTestId('text-status')).toContainText('Nothing inside your books');

  await type(page, 'Field Notes');
  await page.getByTestId('book').getByRole('button').first().click();
  await page.getByRole('menuitem', { name: /Remove|Delete/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Remove|Delete/ }).click();
  await type(page, 'forgetting measured');
  await expect(page.getByRole('region', { name: 'Field Notes on Slow Reading' })).toHaveCount(0);
});
