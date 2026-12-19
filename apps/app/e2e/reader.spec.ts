import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const SAMPLE = fileURLToPath(new URL('../public/samples/field-guide.pdf', import.meta.url));
const TITLE = 'A Short Field Guide to Reading Technical Books';

test.use({ viewport: { width: 390, height: 844 } });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function importSample(page: Page) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('book-title')).toHaveText(TITLE);
}

async function openBook(page: Page) {
  await page.getByTestId('book-title').click();
  await page.waitForFunction(() => !!window.__reader?.engine.currentPages.next?.[0]);
}

/** The page number field in the bottom bar. */
const pageField = (page: Page) => page.getByTestId('goto-input');

/** Tap the middle of the page to show or hide the controls. */
async function showChrome(page: Page) {
  const header = page.locator('.chrome.top');
  if (await header.evaluate((el) => getComputedStyle(el).opacity === '1')) return;
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(header).toHaveCSS('opacity', '1');
}

async function tapEdge(page: Page, side: 'left' | 'right') {
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  await page.mouse.click(side === 'right' ? box.x + box.width - 12 : box.x + 12, box.y + box.height * 0.6);
  await page.waitForFunction(() => !window.__reader!.engine.busy);
}

test('import a PDF, recognise a duplicate, open and turn pages', async ({ page }) => {
  const errors = watchErrors(page);
  await importSample(page);
  await expect(page.getByTestId('book')).toContainText('40 pages');

  // Same file again: recognised, not added twice.
  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('toast').last()).toContainText('already in your library');
  await expect(page.getByTestId('book')).toHaveCount(1);

  await openBook(page);
  await expect(pageField(page)).toHaveValue('1');
  await tapEdge(page, 'right');
  await expect(pageField(page)).toHaveValue('2');
  await tapEdge(page, 'left');
  await expect(pageField(page)).toHaveValue('1');
  expect(errors).toEqual([]);
});

test('go to page, contents, bookmarks, and the position survive a reload', async ({ page }) => {
  await importSample(page);
  await openBook(page);

  await showChrome(page);
  await pageField(page).fill('20');
  await pageField(page).press('Enter');
  await expect(pageField(page)).toHaveValue('20');
  await expect(pageField(page)).not.toBeFocused();

  // Escape keeps the page; a number past the end goes to the last page.
  await pageField(page).fill('7');
  await pageField(page).press('Escape');
  await expect(pageField(page)).toHaveValue('20');
  await pageField(page).fill('999');
  await pageField(page).press('Enter');
  await expect(pageField(page)).toHaveValue('40');

  // G puts the cursor in the field.
  await page.locator('body').press('g');
  await expect(pageField(page)).toBeFocused();
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await expect(pageField(page)).toHaveValue('20');

  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('button', { name: /Two-Column Papers/ }).click();
  await expect(pageField(page)).toHaveValue('28');
  await expect(page.getByTestId('chapter-label')).toHaveText('5. Two-Column Papers');

  await page.getByTestId('bookmark-toggle').click();
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');

  // Leave and come back: same page, bookmark still there.
  await page.waitForTimeout(600); // position is saved after a short pause
  await page.reload();
  await page.waitForFunction(() => !!window.__reader?.engine.currentPages.current[0]);
  await expect(pageField(page)).toHaveValue('28');
  await showChrome(page);
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('tab', { name: /Bookmarks \(1\)/ }).click();
  await expect(page.locator('.bm-list')).toContainText('p. 28');
});

test('wide screens show two pages and turn them as a spread', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importSample(page);
  await openBook(page);
  await expect.poll(() => page.evaluate(() => window.__reader!.layout())).toBe('spread');
  await expect(pageField(page)).toHaveValue('1–2');
  await tapEdge(page, 'right');
  await expect(pageField(page)).toHaveValue('3–4');
  await tapEdge(page, 'left');
  await expect(pageField(page)).toHaveValue('1–2');
});

test('dark theme darkens the page', async ({ page }) => {
  await importSample(page);
  await openBook(page);
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  const probe = { x: box.width / 2, y: box.height * 0.88 }; // page margin, below the text
  const read = () => page.evaluate((p) => window.__reader!.engine.debugReadPixels([p])![0]!, probe);
  expect((await read())[0]).toBeGreaterThan(200);
  await showChrome(page);
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect.poll(async () => (await read())[0]).toBeLessThan(60);
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the settings say pages slide instead of curling', async ({ page }) => {
    await importSample(page);
    await openBook(page);
    expect(await page.evaluate(() => window.__reader!.engine.effectiveMode())).toBe('slide');
    await showChrome(page);
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await expect(page.getByTestId('reduced-motion-note')).toBeVisible();
  });
});

test('double-tap zooms in, Done zooms out', async ({ page }) => {
  await importSample(page);
  await openBook(page);
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId('zoom-layer')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__reader!.zoomed())).toBe(true);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('zoom-layer')).toBeHidden();
});

test('delete asks first; importing the file again restores its bookmarks', async ({ page }) => {
  await importSample(page);
  await openBook(page);
  await showChrome(page);
  await page.getByTestId('bookmark-toggle').click();
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Back to the library' }).click();

  await page.getByRole('button', { name: `More for ${TITLE}` }).click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();

  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('toast').last()).toContainText('Restored');
  await openBook(page);
  await showChrome(page);
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');
});

test('the sample book opens from the empty library', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a sample book' }).click();
  await page.waitForFunction(() => !!window.__reader?.engine.currentPages.current[0]);
  await expect(pageField(page)).toHaveValue('1');
});

test('ctrl + scroll (trackpad pinch) zooms on desktop, and the zoomed text is re-rendered sharp', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await importSample(page);
  await openBook(page);
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
  await page.keyboard.down('Control');
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -60);
  await page.keyboard.up('Control');
  await expect(page.getByTestId('zoom-layer')).toBeVisible();
  await expect(page.locator('.zoom-sharp')).toHaveCSS('visibility', 'visible');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('zoom-layer')).toBeHidden();
});
