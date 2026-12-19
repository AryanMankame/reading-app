import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/** Show the reader's controls if they are hidden (they hide a few seconds after a book opens). */
async function showTools(page: Page) {
  if ((await page.locator('.reader.show-chrome').count()) > 0) return;
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.reader.show-chrome')).toHaveCount(1);
}

const SAMPLE = fileURLToPath(new URL('../public/samples/field-guide.pdf', import.meta.url));
const NO_OUTLINE = fileURLToPath(new URL('./fixtures/field-guide-no-outline.pdf', import.meta.url));

test.use({ viewport: { width: 900, height: 900 } });

async function open(page: Page, file: string) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(file);
  await page.getByTestId('book-title').click();
  // Wait for the background analysis too: it trims the margins, which lays
  // the page out again (and would clear a selection made before it).
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0 && !!window.__reader?.engine.currentPages.current[0]);
}

const analysed = (page: Page) => page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0, null, { timeout: 30_000 });

async function locate(page: Page, text: string) {
  await expect.poll(() => page.evaluate((t) => window.__reader!.locate(t), text)).not.toBeNull();
  return (await page.evaluate((t) => window.__reader!.locate(t), text))!;
}

test('the book is analysed once, in the background, and the result is kept', async ({ page }) => {
  await open(page, SAMPLE);
  await analysed(page);
  await expect(page.getByTestId('analysis-status')).toBeHidden();
  await page.reload();
  // Wait for the background analysis too: it trims the margins, which lays
  // the page out again (and would clear a selection made before it).
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0 && !!window.__reader?.engine.currentPages.current[0]);
  // Loaded from the database, not parsed again.
  await analysed(page);
  await expect(page.getByTestId('analysis-status')).toHaveCount(0);
});

test('a selection across a column break follows the reading order', async ({ page }) => {
  await open(page, SAMPLE);
  await showTools(page);
  await page.getByTestId('goto-input').fill('29');
  await page.getByTestId('goto-input').press('Enter');
  await expect(page.getByTestId('goto-input')).toHaveValue('29');

  // From the end of the left column to the top of the right column.
  const a = await locate(page, 'cites another paper, write\ndown why, not just');
  const b = await locate(page, 'When a chapter cites another');
  const box = (await page.locator('.reader').boundingBox())!;
  await page.mouse.move(box.x + a.x0, box.y + a.y0);
  await page.mouse.down();
  await page.mouse.move(box.x + b.x1, box.y + b.y1, { steps: 10 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Highlight yellow' }).click();
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  // Just those words, not everything between them on the page.
  await expect(page.getByTestId('note-item').first().locator('.q')).toHaveText(
    'cites another paper, write down why, not just When a chapter cites another',
  );
});

test('a PDF without an outline gets contents from detected headings', async ({ page }) => {
  await open(page, NO_OUTLINE);
  await analysed(page);
  await showTools(page);
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  const panel = page.getByRole('complementary', { name: 'Contents and bookmarks' });
  await expect(panel).toContainText('headings found in its text');
  await expect(panel).toContainText('Why Technical Books Are Hard');
  await panel.getByRole('button', { name: /Two-Column Papers/ }).click();
  await expect(page.getByTestId('goto-input')).toHaveValue('28');
});
