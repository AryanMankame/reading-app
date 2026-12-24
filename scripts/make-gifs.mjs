/**
 * Make the README's pictures (docs/media/*.gif) from the built app.
 *
 *   pnpm --filter app build && node scripts/make-gifs.mjs
 *
 * Needs ffmpeg. The page turn is moved and photographed step by step, so it
 * shows how a turn looks, not how fast this machine draws it.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'apps/app');
const require = createRequire(join(app, 'package.json'));
const { chromium } = require('@playwright/test');
const PORT = 4197;
const url = `http://localhost:${PORT}/`;
const vite = spawn(process.execPath, [join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: app, stdio: 'ignore' });
const work = mkdtempSync(join(tmpdir(), 'gifs-'));
mkdirSync(join(root, 'docs/media'), { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });

async function record(name, fps, run) {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  let n = 0;
  /** Photograph the page; `hold` repeats the picture so that it stays longer. */
  const shot = async (hold = 1) => {
    const picture = await page.screenshot({ path: join(work, `${name}-${String(n++).padStart(3, '0')}.png`) });
    for (; hold > 1; hold--) (await import('node:fs')).writeFileSync(join(work, `${name}-${String(n++).padStart(3, '0')}.png`), picture);
  };
  await page.goto(url);
  await page.getByTestId('import-input').setInputFiles([join(app, 'public/samples/field-guide.pdf'), join(app, 'public/samples/field-notes.epub')]);
  await page.getByTestId('book-title').nth(1).waitFor();
  await run(page, shot);
  await page.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(work, `${name}-%03d.png`), '-vf', 'split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', join(root, `docs/media/${name}.gif`)]);
}

try {
  for (let i = 0; i < 80 && !(await fetch(url).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 250));

  await record('page-turn', 20, async (page, shot) => {
    await page.getByTestId('book-title').filter({ hasText: 'Guide' }).click();
    await page.waitForFunction(() => window.__reader?.blocks() > 0 && window.__reader.engine.currentPages.next?.[0]);
    await page.waitForSelector('.reader:not(.show-chrome)', { timeout: 15_000 });
    await page.waitForTimeout(600);
    await shot(10);
    const steps = 30;
    await page.mouse.move(350, 600);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const eased = t * t * (3 - 2 * t);
      await page.mouse.move(350 - 345 * eased, 600 - 90 * Math.sin(Math.PI * eased));
      await page.waitForTimeout(120); // the page has settled under the finger
      await shot();
    }
    await page.mouse.up();
    await page.waitForFunction(() => !window.__reader.engine.busy);
    await page.waitForTimeout(400);
    await shot(16);
  });

  await record('search', 8, async (page, shot) => {
    // Both books must be in the index first.
    const field = page.getByRole('searchbox');
    await field.fill('index');
    await page.locator('mark').nth(2).waitFor({ timeout: 40_000 });
    await field.fill('');
    await page.locator('.toast').first().waitFor({ state: 'detached' });
    await page.waitForFunction(() => !document.querySelector('.toast'));
    await page.waitForTimeout(400);
    await shot(6);
    await field.focus();
    for (const letter of 'two-column') {
      await page.keyboard.type(letter);
      await page.waitForTimeout(350);
      await shot();
    }
    await shot(8);
    await page.locator('button, a').filter({ has: page.locator('mark') }).first().click();
    await page.waitForFunction(() => window.__reader?.engine.currentPages.current?.[0]);
    await page.locator('.flash-rect').first().waitFor();
    await page.waitForTimeout(300);
    await shot(16);
  });
} finally {
  await browser.close();
  vite.kill();
  rmSync(work, { recursive: true, force: true });
}
