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
  // Also wait for the background analysis: it trims the margins, which lays
  // the pages out again (and leaves zoom).
  await page.waitForFunction(
    () => (window.__reader?.blocks() ?? 0) > 0 && !!window.__reader?.engine.currentPages.next?.[0] && !!window.__reader?.engine.currentPages.current?.[0],
  );
}

/** The page number field in the bottom bar. */
const pageField = (page: Page) => page.getByTestId('goto-input');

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

  await showTools(page);
  await pageField(page).fill('20');
  await pageField(page).press('Enter');
  await expect(pageField(page)).toHaveValue('20');
  await expect(pageField(page)).not.toBeFocused();

  // Escape keeps the page; a number past the end goes to the last page.
  await showTools(page);
  await pageField(page).fill('7');
  await pageField(page).press('Escape');
  await expect(pageField(page)).toHaveValue('20');
  await showTools(page);
  await pageField(page).fill('999');
  await pageField(page).press('Enter');
  await expect(pageField(page)).toHaveValue('40');

  // G puts the cursor in the field.
  await page.locator('body').press('g');
  await expect(pageField(page)).toBeFocused();
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await expect(pageField(page)).toHaveValue('20');

  await showTools(page);
  await page.getByRole('button', { name: 'Contents and bookmarks' }).click();
  await page.getByRole('button', { name: /Two-Column Papers/ }).click();
  await expect(pageField(page)).toHaveValue('28');
  await expect(page.getByTestId('chapter-label')).toHaveText('5. Two-Column Papers');

  await showTools(page);
  await page.getByTestId('bookmark-toggle').click();
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');

  // Leave and come back: same page, bookmark still there.
  await page.waitForTimeout(600); // position is saved after a short pause
  await page.reload();
  await page.waitForFunction(() => !!window.__reader?.engine.currentPages.current[0]);
  await expect(pageField(page)).toHaveValue('28');
  await showTools(page);
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');
  await showTools(page);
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

test('margins are trimmed so the text is bigger; Full page shows the whole page', async ({ page }) => {
  await importSample(page);
  await openBook(page);
  const width = async () => {
    const at = await page.evaluate(() => window.__reader!.locate('A technical book rewards'));
    return at ? at.x1 - at.x0 : 0;
  };
  const trimmed = await width();
  expect(trimmed).toBeGreaterThan(0);
  await showTools(page);
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByRole('button', { name: 'Full page', exact: true }).click();
  await expect.poll(width).toBeLessThan(trimmed * 0.9);
  // The page itself still carries the text where the reader says it is.
  await page.getByRole('button', { name: 'Trimmed', exact: true }).click();
  await expect.poll(width).toBeGreaterThan(trimmed * 0.99);
});

test('dark theme darkens the page', async ({ page }) => {
  await importSample(page);
  await openBook(page);
  const box = (await page.getByTestId('reader-host').boundingBox())!;
  const probe = { x: box.width / 2, y: box.height * 0.88 }; // page margin, below the text
  const read = () => page.evaluate((p) => window.__reader!.engine.debugReadPixels([p])![0]!, probe);
  expect((await read())[0]).toBeGreaterThan(200);
  await showTools(page);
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
    await showTools(page);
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
  await showTools(page);
  await page.getByTestId('bookmark-toggle').click();
  await expect(page.getByTestId('bookmark-toggle')).toHaveAttribute('aria-pressed', 'true');
  await showTools(page);
  await page.getByRole('link', { name: 'Back to the library' }).click();

  await page.getByRole('button', { name: `More for ${TITLE}` }).click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();

  await page.getByTestId('import-input').setInputFiles(SAMPLE);
  await expect(page.getByTestId('toast').last()).toContainText('Restored');
  await openBook(page);
  await showTools(page);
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

test.describe('swipe up', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('swiping up goes to the next page, down goes back; arrow keys follow', async ({ page }) => {
    await importSample(page);
    await openBook(page);
    await showTools(page);
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('button', { name: 'Swipe up', exact: true }).click();
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await expect.poll(() => page.evaluate(() => window.__reader!.engine.getOptions().axis)).toBe('vertical');

    const box = (await page.getByTestId('reader-host').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (fromY: number, toY: number) => {
      const x = box.x + box.width / 2;
      const pt = (y: number) => [{ x, y: box.y + y }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(fromY) });
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(fromY + ((toY - fromY) * i) / 8) });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction(() => !window.__reader!.engine.busy);
    };

    await swipe(box.height * 0.75, box.height * 0.2);
    await expect(pageField(page)).toHaveValue('2');
    await swipe(box.height * 0.3, box.height * 0.85);
    await expect(pageField(page)).toHaveValue('1');

    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => !window.__reader!.engine.busy);
    await expect(pageField(page)).toHaveValue('2');
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(() => !window.__reader!.engine.busy);
    await expect(pageField(page)).toHaveValue('1');
  });
});
