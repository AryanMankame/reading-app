import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Show the reader's controls if they are hidden (they hide a few seconds after a book opens). */
async function showTools(page: Page) {
  if ((await page.locator('.reader.show-chrome').count()) > 0) return;
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.reader.show-chrome')).toHaveCount(1);
}

const SAMPLE = fileURLToPath(new URL('../public/samples/field-guide.pdf', import.meta.url));

test.use({ viewport: { width: 900, height: 900 } });

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await page.getByTestId('book-title').click();
  // Wait for the background analysis too: it trims the margins, which lays
  // the page out again (and would clear a selection made before it).
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0 && !!window.__reader?.engine.currentPages.current[0]);
}

/** Drag-select a phrase on the visible page with the mouse. */
async function select(page: Page, text: string) {
  let at = null as Awaited<ReturnType<NonNullable<typeof window.__reader>['locate']>>;
  await expect
    .poll(async () => {
      at = await page.evaluate((t) => window.__reader!.locate(t), text);
      return at !== null;
    })
    .toBe(true);
  const box = (await page.locator('.reader').boundingBox())!;
  await page.mouse.move(box.x + at!.x0, box.y + at!.y0);
  await page.mouse.down();
  await page.mouse.move(box.x + at!.x1, box.y + at!.y1, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('ann-menu')).toBeVisible();
  return { box, at: at! };
}

/** Colours along the middle line of a located phrase, read back from the page texture. */
async function colorsAlong(page: Page, at: { x0: number; y0: number; x1: number }) {
  const points = Array.from({ length: 12 }, (_, i) => ({ x: at.x0 + ((at.x1 - at.x0) * (i + 0.5)) / 12, y: at.y0 - 4 }));
  return page.evaluate((pts) => window.__reader!.engine.debugReadPixels(pts)!, points);
}

const notes = (page: Page) => page.getByTestId('note-item');

test('highlight a phrase: it is painted on the page and listed in the notes', async ({ page }) => {
  await openSample(page);
  const { at } = await select(page, 'clearest statement of a result');
  await page.getByRole('button', { name: 'Highlight yellow' }).click();
  await expect(page.getByTestId('ann-menu')).toBeHidden();

  // The page texture now has yellow marker behind the words.
  await expect
    .poll(async () => (await colorsAlong(page, at)).filter(([r, g, b]) => r > 200 && g > 180 && b < 160).length)
    .toBeGreaterThan(6);

  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  await expect(notes(page)).toHaveCount(1);
  await expect(notes(page).first()).toContainText('clearest statement of a result');
});

test('underline, strike-through and a note survive a reload', async ({ page }) => {
  await openSample(page);
  await select(page, 'A note written in your own');
  await page.getByRole('button', { name: 'Underline' }).click();
  await select(page, 'copied sentences');
  await page.getByRole('button', { name: 'Strike through' }).click();
  await select(page, 'Every definition is a promise');
  await page.getByRole('button', { name: 'Add note' }).click();
  await page.getByTestId('note-input').fill('Definitions are contracts.');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.reload();
  // Wait for the background analysis too: it trims the margins, which lays
  // the page out again (and would clear a selection made before it).
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0 && !!window.__reader?.engine.currentPages.current[0]);
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  await expect(notes(page)).toHaveCount(3);
  await expect(page.getByTestId('notes-panel')).toContainText('Underline');
  await expect(page.getByTestId('notes-panel')).toContainText('Strike-through');
  await expect(page.getByTestId('notes-panel')).toContainText('Definitions are contracts.');
});

test('tap a highlight to recolour or delete it', async ({ page }) => {
  await openSample(page);
  const { box, at } = await select(page, 'clearest statement of a result');
  await page.getByRole('button', { name: 'Highlight green' }).click();
  await page.waitForTimeout(300);
  await page.mouse.click(box.x + (at.x0 + at.x1) / 2, box.y + at.y0);
  await expect(page.getByRole('toolbar', { name: 'Edit highlight' })).toBeVisible();
  await page.getByRole('button', { name: 'Colour purple' }).click();
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  // The quote in the list is marked with the purple marker colour.
  await expect(notes(page).first().locator('.mark')).toHaveCSS('background-color', 'rgb(208, 191, 255)');
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();

  await page.mouse.click(box.x + (at.x0 + at.x1) / 2, box.y + at.y0);
  await page.getByRole('button', { name: 'Delete highlight' }).click();
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  await expect(notes(page)).toHaveCount(0);
});

test('export notes to Markdown', async ({ page }) => {
  await openSample(page);
  await select(page, 'clearest statement of a result');
  await page.getByRole('button', { name: 'Add note' }).click();
  await page.getByTestId('note-input').fill('Read the caption first.');
  await page.getByRole('button', { name: 'Save' }).click();
  await showTools(page);
  await page.getByRole('button', { name: 'Notes and highlights' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('a-short-field-guide-to-reading-technical-books-notes.md');
  const md = readFileSync((await file.path())!, 'utf8');
  expect(md).toContain('# A Short Field Guide to Reading Technical Books');
  expect(md).toContain('## 1. Why Technical Books Are Hard');
  expect(md).toContain('> clearest statement of a result');
  expect(md).toContain('Read the caption first.');
});

test('copy puts the selected text on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSample(page);
  await select(page, 'clearest statement of a result');
  await page.getByRole('button', { name: 'Copy text' }).click();
  await expect(page.getByTestId('toast')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('clearest statement of a result');
});

test('search in the book and jump to a result', async ({ page }) => {
  await openSample(page);
  await showTools(page);
  await page.getByRole('button', { name: 'Search in this book' }).click();
  await page.getByTestId('search-input').fill('two-column');
  await expect(page.getByTestId('search-status')).toHaveText(/\d+ results?/);
  const hits = page.getByTestId('search-hit');
  await expect(hits.first()).toContainText('Two-Column');
  await hits.first().click();
  await expect(page.getByTestId('goto-input')).toHaveValue('28');
  await expect(page.locator('.flash-rect').first()).toBeVisible();
});

test('once the book is analysed, search leaves out running headers', async ({ page }) => {
  await openSample(page);
  await page.waitForFunction(() => (window.__reader?.blocks() ?? 0) > 0);
  await showTools(page);
  await page.getByRole('button', { name: 'Search in this book' }).click();
  await page.getByTestId('search-input').fill('two-column');
  await expect(page.getByTestId('search-status')).toHaveText(/\d+ results?/);
  // The header "A Short Field Guide to Reading Technical Books • Two-Column
  // Papers" is on every page of chapter 5; it is neither a hit nor in a snippet.
  for (const text of await page.getByTestId('search-hit').allTextContents()) {
    expect(text).not.toContain('Field Guide to Reading');
  }
});

test('a tap outside a panel closes it without turning the page', async ({ page }) => {
  await openSample(page);
  await showTools(page);
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await expect(page.getByRole('complementary', { name: 'Contents and bookmarks' })).toBeVisible();
  const box = (await page.locator('.reader').boundingBox())!;
  // The right edge, below the panel: without the panel this turns the page.
  await page.mouse.click(box.x + box.width - 20, box.y + box.height * 0.8);
  await expect(page.getByRole('complementary', { name: 'Contents and bookmarks' })).toBeHidden();
  await expect(page.getByTestId('goto-input')).toHaveValue('1');
});

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('press and hold selects a word, dragging extends it, then highlight', async ({ page }) => {
    await openSample(page);
    await expect.poll(() => page.evaluate(() => window.__reader!.locate('clearest statement'))).not.toBeNull();
    const at = (await page.evaluate(() => window.__reader!.locate('clearest statement')))!;
    const box = (await page.locator('.reader').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + x, y: box.y + y }],
      });
    // Hold on "clearest" ...
    await touch('touchStart', at.x0 + 10, at.y0);
    await page.waitForTimeout(650);
    // ... then drag to the end of "statement".
    for (let i = 1; i <= 6; i++) await touch('touchMove', at.x0 + 10 + ((at.x1 - at.x0 - 10) * i) / 6, at.y0);
    await touch('touchEnd', at.x1, at.y0);
    await expect(page.getByTestId('ann-menu')).toBeVisible();
    // The page did not turn.
    await expect(page.getByTestId('goto-input')).toHaveValue('1');
    await page.getByRole('button', { name: 'Highlight blue' }).click();
    await showTools(page);
    await page.getByRole('button', { name: 'Notes and highlights' }).click();
    await expect(notes(page).first()).toContainText('clearest statement');
  });
});
