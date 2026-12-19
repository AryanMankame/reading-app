import { expect, test, type Page } from '@playwright/test';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

test('reader-core runs as WASM and SQLite persists in OPFS', async ({ page }) => {
  const errors = collectErrors(page);

  await page.goto('/#/system');
  await expect(page.getByTestId('overall')).toHaveText('All checks passed', { timeout: 30_000 });

  // reader-core, called through the worker bridge
  await expect(page.getByTestId('core-backend')).toHaveText('wasm');
  const version = await page.getByTestId('core-version').textContent();
  await expect(page.getByTestId('hello')).toContainText(`reader-core ${version}`);
  await expect(page.getByTestId('sample-id')).toHaveText(UUID_V7);

  // SQLite: persistent storage, migrated schema, FTS5 available
  await expect(page.getByTestId('db-storage')).toHaveText('opfs-sahpool');
  await expect(page.getByTestId('schema-version')).toHaveText('4');
  await expect(page.getByTestId('fts5')).toHaveText('ok');
  await expect(page.getByTestId('visit-count')).toHaveText('1');

  // Data written on the first visit is still there after a reload.
  await page.reload();
  await expect(page.getByTestId('overall')).toHaveText('All checks passed', { timeout: 30_000 });
  await expect(page.getByTestId('visit-count')).toHaveText('2');

  expect(errors).toEqual([]);
});
