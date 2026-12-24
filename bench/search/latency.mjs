/**
 * How long search takes with a library of 200 books, in a real browser with
 * the app's own workers and its OPFS database.
 *
 *   node bench/search/latency.mjs [books] [folder]
 *
 * With a folder, the library is kept there and used again next time (building
 * 200 books takes a minute and a half).
 *
 * Needs `pnpm bench` first (for the parsed PDFs). The books are made of the
 * blocks of the benchmark PDFs, cut at random places, so word frequencies are
 * real but the vocabulary is smaller than that of 200 different books.
 * Time is measured in the page: from the call to the finished, ranked result.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '../../apps/app');
const require = createRequire(join(app, 'package.json'));
const { chromium } = require('@playwright/test');
const { Analyzer } = createRequire(import.meta.url)('../.wasm/reader_wasm.cjs');
const BOOKS = Number(process.argv[2] ?? 200);
const KEEP = process.argv[3];
const PER_BOOK = 1500; // a 300-page book has about five blocks a page

const cache = join(here, '../.cache');
const source = [];
for (const f of readdirSync(cache).filter((f) => f.endsWith('.json'))) {
  const { pages } = JSON.parse(readFileSync(join(cache, f), 'utf8'));
  if (!pages) continue;
  const a = new Analyzer();
  for (const p of pages) a.addPage(JSON.stringify(p));
  for (const b of JSON.parse(a.finish()).blocks) source.push([b.kind, b.text]);
}
console.log(`${source.length} different blocks`);

const port = 4199;
const vite = spawn(process.execPath, [join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: app, stdio: 'ignore' });
const profile = KEEP ?? mkdtempSync(join(tmpdir(), 'search-bench-'));
const browser = await chromium.launchPersistentContext(profile, {});
try {
  const page = await browser.newPage();
  for (let i = 0; ; i++) {
    try {
      await page.goto(`http://localhost:${port}/`);
      break;
    } catch (err) {
      if (i > 40) throw err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  await page.getByRole('heading', { name: 'Library', exact: true }).waitFor();
  const built = await page.evaluate(
    async ({ source, BOOKS, PER_BOOK }) => {
      const { getServices } = await import('/src/app/services.ts');
      const s = await getServices();
      const have = (await s.store.list()).length;
      let seed = 7;
      const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
      let indexing = 0;
      for (let b = have; b < BOOKS; b++) {
        const { book } = await s.store.add({ contentHash: `h${b}`, format: 'pdf', title: `Book ${b}`, authors: [], pageCount: 300, fileName: 'f', fileSize: 1, cover: null }, new ArrayBuffer(1));
        const from = rnd(source.length);
        const blocks = Array.from({ length: PER_BOOK }, (_, i) => {
          const [kind, text] = source[(from + i) % source.length];
          return { id: `b${i}`, page: Math.floor(i / 5), order: i, kind, level: 0, text, bbox: { x: 0, y: 0, w: 1, h: 1 }, parentId: null, start: 0, end: text.length };
        });
        await s.blocks.replace(book.id, { blocks, parserVersion: 2 });
        const t = performance.now();
        await s.search.index(book.id);
        indexing += performance.now() - t;
      }
      const [size] = await s.db.select('SELECT page_count * page_size / 1e6 AS mb FROM pragma_page_count, pragma_page_size');
      return { storage: (await s.db.info()).storage, indexing: indexing / Math.max(1, BOOKS - have), mb: size.mb };
    },
    { source, BOOKS, PER_BOOK },
  );
  console.log(`${BOOKS * PER_BOOK} blocks in ${BOOKS} books, ${built.storage}, ${built.mb.toFixed(0)} MB; indexing ${built.indexing.toFixed(0)} ms a book`);

  const queries = ['neural network', 'compiler optimization', 'the type of a function', 'information', 'dynamic programming algorithm', '"machine learning"', 'theorem', 'memory allocation error'];
  // Several rounds, as machines have slow moments; the first starts cold.
  for (let round = 1; round <= 4; round++) {
    const times = await page.evaluate(async (queries) => {
      const { getServices } = await import('/src/app/services.ts');
      const { search } = await getServices();
      search['counts'].clear(); // nothing remembered from the last round
      const out = [];
      for (const q of queries) {
        for (let n = 2; n <= q.length; n++) {
          const t = performance.now();
          await search.search(q.slice(0, n));
          out.push({ q: q.slice(0, n), ms: performance.now() - t });
        }
      }
      return out;
    }, queries);
    const sorted = times.map((t) => t.ms).sort((a, b) => a - b);
    const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(1);
    const slow = times.toSorted((a, b) => b.ms - a.ms).slice(0, 3);
    console.log(
      `round ${round}: ${times.length} keystrokes, median ${at(0.5)} ms, 95% under ${at(0.95)} ms, over 50 ms: ${times.filter((t) => t.ms > 50).length}; slowest`,
      slow.map((t) => `"${t.q}" ${t.ms.toFixed(0)}`).join(', '),
    );
  }
} finally {
  await browser.close();
  vite.kill();
  if (!KEEP) rmSync(profile, { recursive: true, force: true });
}
