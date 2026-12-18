/**
 * Benchmark step 1 (Node): for every PDF in manifest.json, extract each
 * page with the app's own extractor (apps/app/src/reader/extract.ts) and
 * cache the result in .cache/<id>.json. Also time the parser compiled to
 * WebAssembly (the build the browser runs) on those pages.
 *
 *   node bench/fetch.ts        # download the PDFs (checks SHA-256)
 *   node bench/extract.ts      # this file
 *   cargo run -p reader-bench --release   # accuracy, speed, re-anchoring
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractPage } from '../apps/app/src/reader/extract.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pdfjs = await import(join(here, '../apps/app/node_modules/pdfjs-dist/legacy/build/pdf.mjs'));
const require = createRequire(import.meta.url);
const wasmPath = join(here, '.wasm/reader_wasm.cjs');
const wasm = existsSync(wasmPath) ? require(wasmPath) : null;

interface Doc {
  id: string;
  local?: string;
}
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8')) as { documents: Doc[] };
const only = process.argv[2];
mkdirSync(join(here, '.cache'), { recursive: true });

const summary: Record<string, unknown>[] = [];
for (const doc of manifest.documents) {
  if (only && doc.id !== only) continue;
  const file = doc.local ? join(here, doc.local) : join(here, 'pdfs', `${doc.id}.pdf`);
  if (!existsSync(file)) {
    console.warn(`missing ${doc.id}: run node bench/fetch.ts`);
    continue;
  }
  const data = new Uint8Array(readFileSync(file));
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data, useSystemFonts: false, disableFontFace: true, fontExtraProperties: true, verbosity: 0 }).promise;
  } catch (err) {
    console.warn(`${doc.id}: cannot open (${(err as Error).message})`);
    summary.push({ id: doc.id, error: (err as Error).message });
    continue;
  }
  const pages = [];
  const t0 = performance.now();
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    pages.push(await extractPage(page, i, pdfjs));
    page.cleanup();
  }
  const extractMs = performance.now() - t0;

  // The WebAssembly parser, as the browser runs it.
  let wasmMs: number | null = null;
  if (wasm) {
    const json = pages.map((p) => JSON.stringify(p));
    const t1 = performance.now();
    const a = new wasm.Analyzer();
    for (const j of json) a.addPage(j);
    a.finish();
    a.free();
    wasmMs = performance.now() - t1;
  }
  writeFileSync(join(here, '.cache', `${doc.id}.json`), JSON.stringify({ id: doc.id, pages }));
  const row = { id: doc.id, pages: pages.length, runs: pages.reduce((n, p) => n + p.runs.length, 0), extractMs: Math.round(extractMs), wasmMs: wasmMs === null ? null : Math.round(wasmMs * 10) / 10 };
  summary.push(row);
  console.log(JSON.stringify(row));
  await pdf.loadingTask.destroy();
}
writeFileSync(join(here, '.cache', 'extract-summary.json'), JSON.stringify(summary, null, 2));
