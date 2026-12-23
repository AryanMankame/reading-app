// node bench/epub-texture/run.mjs <outdir> <book.json>...
// Book JSON: cargo run --release -p reader-core --example epub -- x.epub --json > x.json
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '../../apps/app');
const { chromium } = createRequire(join(app, 'package.json'))('@playwright/test');
const [out, ...books] = process.argv.slice(2);
const files = {
  '/': [join(here, 'index.html'), 'text/html'],
  '/spike.js': [join(here, 'spike.js'), 'text/javascript'],
  '/font.woff2': [join(app, 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'), 'font/woff2'],
};
for (const b of books) files['/' + basename(b)] = [b, 'application/json'];
const server = createServer((q, s) => {
  const f = files[q.url];
  if (!f) return s.writeHead(404).end();
  s.writeHead(200, { 'content-type': f[1] }).end(readFileSync(f[0]));
}).listen(0);
const browser = await chromium.launch();
// 4x slower: roughly a mid-range phone.
for (const slow of [1, 4]) {
  for (const b of books) {
    const name = basename(b, '.json');
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.goto(`http://localhost:${server.address().port}/`);
    if (slow === 1 && b === books[0]) console.log(await page.evaluate(() => window.taint()));
    await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
    const r = await page.evaluate((n) => window.run(n), name);
    for (const w of ['a', 'b']) {
      const m = r[w];
      console.log(`x${slow} ${name} ${w.toUpperCase()}`, Object.entries(m).map(([k, v]) => `${k}=${typeof v === 'number' ? Math.round(v * 100) / 100 : v}`).join(' '), `paginate/100k=${Math.round((m.paginate / m.chars) * 1e5)}ms`);
    }
    if (slow === 1) {
      const shots = page.locator('.sample'); // way B is measured first
      await shots.nth(0).screenshot({ path: join(out, `${name}-b.png`) });
      await shots.nth(1).screenshot({ path: join(out, `${name}-a.png`) });
    }
    await page.close();
  }
}
await browser.close();
server.close();
