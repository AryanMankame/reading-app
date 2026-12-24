/** Draw the app icons (apps/app/public/icon-*.png) from favicon.svg. Run after changing it. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../apps/app/package.json', import.meta.url))('@playwright/test');
const dir = new URL('../apps/app/public/', import.meta.url);
const svg = readFileSync(new URL('favicon.svg', dir), 'utf8');
const browser = await chromium.launch();
for (const [name, size, maskable] of [['icon-192', 192], ['icon-512', 512], ['icon-maskable', 512, true]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  // Android cuts a maskable icon to its own shape: full colour to the edges, the page inside the safe zone.
  const art = maskable ? svg.replace('rx="15"', '').replace('viewBox="0 0 64 64"', 'viewBox="-6 -6 76 76"') : svg;
  await page.setContent(`<style>body{margin:0;background:${maskable ? '#0f0f10' : 'transparent'}}svg{display:block;width:100vw;height:100vh}</style>${art}`);
  await page.screenshot({ path: new URL(`${name}.png`, dir).pathname, omitBackground: !maskable });
}
await browser.close();
