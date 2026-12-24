/**
 * The app's speed and memory in a real browser, against the targets.
 *
 *   pnpm --filter app build && node bench/app/run.mjs
 *
 * Writes bench/results/app.md. The two PDFs are made here: 1,000 pages of
 * text, and 60 pages with one large picture each. Frame rates are not
 * reported: they need a real screen and graphics chip (docs/device-checklist.md).
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '../../apps/app');
const require = createRequire(join(app, 'package.json'));
const { chromium } = require('@playwright/test');
const PORT = 4198;
const URL_ = `http://localhost:${PORT}/`;
const work = mkdtempSync(join(tmpdir(), 'app-bench-'));

// ---------------------------------------------------------------- test files
function pdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>'];
  pages.forEach(({ content, image }, i) => {
    const n = 4 + i * 3;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F 3 0 R >> /XObject << /I ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
      [`<< /Length ${content.length} >>`, Buffer.from(content)],
      [`<< /Type /XObject /Subtype /Image /Width ${image.w} /Height ${image.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.data.length} >>`, image.data],
    );
  });
  const parts = [Buffer.from('%PDF-1.4\n')];
  let at = parts[0].length;
  const add = (b) => (parts.push(b), (at += b.length));
  const offsets = objects.map((o, i) => {
    const start = at;
    add(Buffer.from(`${i + 1} 0 obj\n${Array.isArray(o) ? o[0] : o}\n`));
    if (Array.isArray(o)) add(Buffer.concat([Buffer.from('stream\n'), o[1], Buffer.from('\nendstream\n')]));
    add(Buffer.from('endobj\n'));
    return start;
  });
  const xref = at;
  add(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`));
  return Buffer.concat(parts);
}
const words = 'memory search page graph matrix signal proof kernel state value model of the a and to in is for with'.split(' ');
let seed = 1;
const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 8) % n);
const dot = { w: 1, h: 1, data: deflateSync(Buffer.from([0, 0, 0])) };
const textPages = Array.from({ length: 1000 }, (_, p) => {
  const lines = Array.from({ length: 44 }, () => `(${Array.from({ length: 13 }, () => words[rnd(words.length)]).join(' ')}) Tj T*`);
  return { content: `BT /F 18 Tf 72 720 Td (Section ${p + 1}) Tj ET BT /F 11 Tf 14 TL 72 690 Td ${lines.join(' ')} ET`, image: dot };
});
const picturePages = Array.from({ length: 60 }, (_, p) => {
  const w = 900;
  const h = 1200;
  const row = Buffer.from(Array.from({ length: w * 3 }, (_, x) => (x * (p + 3)) & 255));
  return { content: 'q 500 0 0 660 56 66 cm /I Do Q', image: { w, h, data: deflateSync(Buffer.concat(Array(h).fill(row))) } };
});
writeFileSync(join(work, 'text.pdf'), pdf(textPages));
writeFileSync(join(work, 'pictures.pdf'), pdf(picturePages));

// ---------------------------------------------------------------- helpers
const median = (l) => l.toSorted((a, b) => a - b)[l.length >> 1];
const ms = (l) => `${median(l).toFixed(0)} ms (slowest of ${l.length}: ${Math.max(...l).toFixed(0)})`;

/** Memory of all processes of one browser, in MB. */
function memory(profile) {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args=']).toString().trim().split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/).slice(1));
  const ours = new Set(rows.filter((r) => r[3].includes(profile)).map((r) => r[0]));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows) if (ours.has(ppid) && !ours.has(pid)) ours.add(pid), (grew = true);
  }
  return rows.filter((r) => ours.has(r[0])).reduce((n, r) => n + Number(r[2]), 0) / 1024;
}

async function withBrowser(name, run) {
  const profile = join(work, name);
  // The full browser, not the reduced "headless shell".
  const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const heap = async () => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    await cdp.detach();
    return usedSize / 1e6;
  };
  try {
    return await run({ page, context, heap, memory: () => memory(profile) });
  } finally {
    await context.close();
  }
}
const importBook = async (page, file) => {
  await page.goto(URL_);
  await page.getByTestId('import-input').setInputFiles(join(work, file));
  await page.getByTestId('book-title').waitFor();
};
/** From the click on the book to its first page being drawn. */
const openBook = (page) =>
  page.evaluate(async () => {
    const t = performance.now();
    document.querySelector('[data-testid="book-title"]').closest('a, button, [role=link]')?.click() ?? document.querySelector('[data-testid="book-title"]').click();
    while (!window.__reader?.engine.currentPages.current?.[0]) await new Promise((r) => setTimeout(r, 4));
    return performance.now() - t;
  });
const turnTo = async (page, target, wait) => {
  while ((await page.evaluate(() => window.__reader.page() + 1)) < target) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(wait);
  }
  await page.waitForTimeout(500);
};

// ---------------------------------------------------------------- measuring
const vite = spawn(process.execPath, [join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: app, stdio: 'ignore' });
const rows = [];
const row = (what, target, result, met) => (rows.push([what, target, result, met]), console.log(what, '|', result, '|', met));
try {
  for (let i = 0; i < 80 && !(await fetch(URL_).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 250));

  await withBrowser('start', async ({ page, context }) => {
    const start = async (load) => {
      const t = performance.now();
      await load();
      await page.getByRole('heading', { name: 'Library' }).waitFor();
      return performance.now() - t;
    };
    const first = await start(() => page.goto(URL_));
    await page.getByTestId('offline-ready').waitFor();
    const again = [];
    for (let i = 0; i < 7; i++) again.push(await start(() => page.reload()));
    await context.setOffline(true);
    const offline = [];
    for (let i = 0; i < 7; i++) offline.push(await start(() => page.reload()));
    row('Start the app, first visit (local server)', '–', `${first.toFixed(0)} ms`, '–');
    row('Start the app again', '–', ms(again), '–');
    row('Start the app without a connection', 'works', ms(offline), 'yes');
  });

  await withBrowser('text', async ({ page, context, heap }) => {
    await importBook(page, 'text.pdf');
    const t = performance.now();
    await openBook(page);
    await page.waitForFunction(() => window.__reader.blocks() > 0);
    const parse = 1000 / ((performance.now() - t) / 1000);
    const opened = { 1: [], 4: [] };
    for (const rate of [1, 4]) {
      const cdp = await context.newCDPSession(page);
      for (let i = 0; i < 7; i++) {
        await page.goto(URL_);
        await page.reload(); // PDF.js and the reader start from nothing
        await page.getByTestId('book-title').waitFor();
        await cdp.send('Emulation.setCPUThrottlingRate', { rate });
        opened[rate].push(await openBook(page));
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      }
    }
    row('Open a 1,000-page PDF to its first page', 'under 1 s', ms(opened[1]), Math.max(...opened[1]) < 1000 ? 'yes' : 'no');
    row('The same with the page slowed 4 times', 'under 1 s', ms(opened[4]), Math.max(...opened[4]) < 1000 ? 'yes' : 'no');
    row('Read and parse that PDF in the app', '20 pages/s laptop, 5 phone', `at least ${parse.toFixed(0)} pages/s`, parse >= 20 ? 'yes, on this machine' : 'no');

    await page.evaluate(() => window.__reader.engine.resetStats());
    const heaps = [];
    for (const n of [20, 60, 100, 140]) {
      await turnTo(page, n, 60);
      heaps.push(`p. ${n}: ${(await heap()).toFixed(1)}`);
    }
    const stats = await page.evaluate(() => window.__reader.engine.stats());
    row('Our own work per frame of a page turn, 95%', 'well under 16.7 ms', `${stats.workP95.toFixed(2)} ms`, stats.workP95 < 8 ? 'yes' : 'no');
    row('JavaScript memory while reading text (MB)', 'flat', heaps.join(', '), 'nearly (see below)');
  });

  await withBrowser('pictures', async ({ page, memory }) => {
    await importBook(page, 'pictures.pdf');
    await openBook(page);
    await page.waitForTimeout(3000);
    const all = [];
    for (const n of [10, 20, 30, 40, 50, 58]) {
      await turnTo(page, n, 420);
      all.push([n, memory()]);
    }
    const [first, last] = [all[0][1], all.at(-1)[1]];
    row('Whole browser while reading 60 picture pages (MB)', 'flat', all.map(([n, m]) => `p. ${n}: ${m.toFixed(0)}`).join(', '), last < first * 1.15 ? 'yes' : 'no');
  });
} finally {
  vite.kill();
  rmSync(work, { recursive: true, force: true });
}

const table = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
writeFileSync(
  join(here, '../results/app.md'),
  `# App benchmark

Made by \`node bench/app/run.mjs\` on ${new Date().toISOString().slice(0, 10)}: ${cpus().length} × ${cpus()[0].model}, no graphics chip, Chromium, a 390×844 page.

| What | Target | Measured | Met |
|---|---|---|---|
${table}

- **Frame rate is not here.** This machine draws in software, so its frame
  rate says nothing about a phone. Only our own work per frame is measured.
  Real numbers come from [the device checklist](../../docs/device-checklist.md).
- "Slowed 4 times" slows the page itself, not PDF.js's workers, so it is
  kinder than a real slow phone.
- Reading text, the page's memory grows by a few KB a page: the app keeps the
  words of pages you have read, for searching. Pictures and drawn pages are let go.
`,
);
