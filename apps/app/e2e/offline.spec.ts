import { readFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

const DIST = join(import.meta.dirname, '../dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};

/** Serves the build from a sub-folder, like GitHub Pages, and can release a changed version. */
async function serveBuild(): Promise<{ url: string; server: Server; release: (mark: string) => void }> {
  let mark = 'one';
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname.replace(/^\/reading-app\//, '') || 'index.html';
    const file = join(DIST, path);
    if (!req.url!.startsWith('/reading-app/') || !existsSync(file)) return void res.writeHead(404).end();
    let body: Buffer | string = readFileSync(file);
    if (path === 'index.html') body = body.toString().replace('<html', `<html data-version="${mark}"`);
    if (path === 'sw.js') body = body.toString().replace(/const CACHE = `reader-/, `const CACHE = \`reader-${mark}-`);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  });
  await new Promise<void>((ok) => server.listen(0, ok));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}/reading-app/`, server, release: (m) => (mark = m) };
}

test('without a connection the app starts and its books open', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('offline-ready')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('import-input').setInputFiles([
    join(import.meta.dirname, '../public/samples/field-guide.pdf'),
    join(import.meta.dirname, '../public/samples/field-notes.epub'),
  ]);
  await expect(page.getByTestId('book-title')).toHaveCount(2);

  await context.setOffline(true);
  // Neither the reader, PDF.js nor its workers were used before this point.
  for (const n of [0, 1]) {
    await page.goto('/');
    await page.reload();
    await page.getByTestId('book-title').nth(n).click();
    await expect.poll(() => page.evaluate(() => !!window.__reader?.engine.currentPages.current[0]), { timeout: 30_000 }).toBe(true);
  }
});

test('a new version waits for "Update", then takes over with the books still there', async ({ page }) => {
  const { url, server, release } = await serveBuild();
  try {
    const version = () => page.evaluate(() => document.documentElement.dataset.version);
    await page.goto(url);
    await expect(page.getByTestId('offline-ready')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('import-input').setInputFiles(join(import.meta.dirname, '../public/samples/field-notes.epub'));
    await expect(page.getByTestId('book-title')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Update' })).toHaveCount(0);

    release('two');
    await page.reload(); // finds the new version, but still runs the old one
    expect(await version()).toBe('one');
    const update = page.getByRole('button', { name: 'Update' });
    await expect(update).toBeVisible({ timeout: 30_000 });
    expect(await version()).toBe('one');

    await update.click();
    await expect.poll(() => version().catch(() => null), { timeout: 30_000 }).toBe('two');
    await expect(page.getByTestId('book-title')).toHaveCount(1);
    await expect(update).toHaveCount(0);
    // The old version's files are gone.
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('reader-')).length)).toBe(1);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
