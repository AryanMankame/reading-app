/**
 * Two ways to turn EPUB text into page bitmaps, on the same blocks with the
 * same font, size and page (docs/adr/0018).
 *   A: the browser lays out HTML; a page is an SVG <foreignObject> image.
 *   B: our own line breaking; a page is drawn with canvas fillText.
 */
const W = 342, H = 760, PAD = 24, SIZE = 18, LINE = 27, GAP = 12, DPR = 2;
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/** Can the page-curl engine use this bitmap? It uploads pages to WebGL. */
const gl = document.createElement('canvas').getContext('webgl2');
const uploads = (bitmap) => {
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    return 'yes';
  } catch (e) {
    return e.name;
  }
};
/** Leaves the picture on the page; the runner takes a screenshot of it. */
const show = (bitmap) => {
  const c = document.createElement('canvas');
  c.width = bitmap.width; c.height = bitmap.height;
  c.getContext('2d').drawImage(bitmap, 0, 0);
  c.className = 'sample';
  c.style.width = `${bitmap.width / DPR}px`;
  document.body.append(c);
  return uploads(bitmap);
};
/** Marks as non-overlapping pieces of the text. */
function pieces(b) {
  const out = []; let at = 0;
  for (const m of b.marks) {
    if (m.start < at) continue;
    if (m.start > at) out.push([b.text.slice(at, m.start), false, false]);
    out.push([b.text.slice(m.start, m.end), m.bold, m.italic]); at = m.end;
  }
  if (at < b.text.length) out.push([b.text.slice(at), false, false]);
  return out;
}

// --------------------------------------------------------------- A
const html = (b) => {
  const t = b.kind === 'heading' ? 'h1' : 'p';
  return `<${t}>${pieces(b).map(([s, bold, it]) => `<span style="${bold ? 'font-weight:600;' : ''}${it ? 'font-style:italic' : ''}">${esc(s)}</span>`).join('')}</${t}>`;
};
async function wayA(blocks, css) {
  const host = document.createElement('div');
  host.className = 'book';
  host.style.cssText = `position:absolute;left:0;top:0;width:${W}px;visibility:hidden`;
  let t = performance.now();
  host.innerHTML = blocks.map(html).join('');
  document.body.append(host);
  // Page breaks between lines: read every line's position back from the page.
  const breaks = [0];
  const top = host.getBoundingClientRect().top;
  const els = [...host.children].map((el) => { const r = el.getBoundingClientRect(); return [r.top - top, r.bottom - top]; });
  for (const el of host.children) {
    const r = document.createRange(); r.selectNodeContents(el);
    for (const l of r.getClientRects()) if (l.bottom - top > breaks.at(-1) + H) breaks.push(l.top - top - 3);
  }
  const paginate = performance.now() - t;

  const draw = async (i) => {
    const y0 = breaks[i], y1 = breaks[i + 1] ?? y0 + H;
    const mine = els.map((r, k) => k).filter((k) => els[k][1] > y0 && els[k][0] < y1);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${(W + 2 * PAD) * DPR}" height="${(H + 2 * PAD) * DPR}" viewBox="0 0 ${W + 2 * PAD} ${H + 2 * PAD}"><foreignObject x="${PAD}" y="${PAD}" width="${W}" height="${y1 - y0}"><div xmlns="http://www.w3.org/1999/xhtml" class="book" style="height:100%;overflow:hidden"><style>${css}</style><div style="margin-top:${els[mine[0]][0] - y0}px">${mine.map((k) => html(blocks[k])).join('')}</div></div></foreignObject></svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    return createImageBitmap(img);
  };
  /** Where every letter of the page is, for selection. */
  const boxes = (i) => {
    const y0 = breaks[i], y1 = breaks[i + 1] ?? y0 + H; let n = 0;
    const r = document.createRange();
    els.forEach(([a, b], k) => {
      if (b <= y0 || a >= y1) return;
      const w = document.createTreeWalker(host.children[k], NodeFilter.SHOW_TEXT);
      while (w.nextNode()) for (let c = 0; c < w.currentNode.length; c++) { r.setStart(w.currentNode, c); r.setEnd(w.currentNode, c + 1); n += r.getBoundingClientRect().width > 0; }
    });
    return n;
  };
  return { paginate, pages: breaks.length, draw, boxes, close: () => host.remove() };
}

// --------------------------------------------------------------- B
const probe = new OffscreenCanvas(1, 1).getContext('2d');
const cache = new Map();
/** x of every letter in a word (ligatures and kerning included). */
function word(font, w) {
  const key = font + w; let v = cache.get(key);
  if (!v) { probe.font = font; v = { w: probe.measureText(w).width }; cache.set(key, v); }
  return v;
}
function wayB(blocks) {
  const t = performance.now();
  const pages = [[]]; let y = 0;
  for (const b of blocks) {
    const head = b.kind === 'heading', size = head ? 26 : SIZE, lh = head ? 34 : LINE;
    let x = 0, line = [];
    const push = () => { if (y + lh > H) { pages.push([]); y = 0; } if (line.length) pages.at(-1).push({ y, lh, size, line }); y += lh; line = []; x = 0; };
    for (const [s, bold, it] of pieces(b)) {
      const font = `${it ? 'italic ' : ''}${head || bold ? 600 : 400} ${size}px Body`;
      const space = word(font, ' ').w;
      for (const m of s.matchAll(/\n| +|[^ \n]+/g)) {
        if (m[0] === '\n') { push(); continue; }
        if (m[0][0] === ' ') { x += space; continue; }
        const { w } = word(font, m[0]);
        if (x + w > W && line.length) push();
        line.push([x, m[0], font]); x += w;
      }
    }
    push(); y += GAP;
  }
  const paginate = performance.now() - t;
  const draw = async (i) => {
    const c = new OffscreenCanvas((W + 2 * PAD) * DPR, (H + 2 * PAD) * DPR), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(DPR, DPR); g.translate(PAD, PAD);
    g.fillStyle = '#111'; let font = '';
    for (const l of pages[i]) for (const [x, s, f] of l.line) { if (f !== font) g.font = font = f; g.fillText(s, x, l.y + l.lh * 0.5 + l.size * 0.34); }
    g.getImageData(0, 0, 1, 1); // wait for the drawing itself, not just the queueing
    return c.transferToImageBitmap();
  };
  const boxes = (i) => {
    let n = 0;
    for (const l of pages[i]) for (const [, s, f] of l.line) {
      const v = word(f, s);
      if (!v.xs) { probe.font = f; v.xs = Array.from(s, (_, k) => probe.measureText(s.slice(0, k + 1)).width); }
      n += v.xs.length;
    }
    return n;
  };
  return { paginate, pages: pages.length, draw, boxes, close: () => {} };
}

// ---------------------------------------------------------------
async function measure(make, chars) {
  const way = await make();
  const draws = [], boxes = []; let sample = null;
  const step = Math.max(1, Math.floor(way.pages / 60));
  for (let i = 0; i < way.pages; i += step) {
    let t = performance.now();
    const bmp = await way.draw(i);
    draws.push(performance.now() - t);
    if (draws.length === 3) sample = show(bmp);
    bmp.close();
    t = performance.now(); way.boxes(i); boxes.push(performance.now() - t);
  }
  way.close();
  return { chars, paginate: way.paginate, pages: way.pages, draw: median(draws), draw95: p95(draws), boxes: median(boxes), webgl: sample };
}

window.run = async (name) => {
  await document.fonts.load('18px Body');
  const buf = new Uint8Array(await (await fetch('/font.woff2')).arrayBuffer());
  let bin = ''; for (const x of buf) bin += String.fromCharCode(x);
  const rules = [...document.styleSheets[0].cssRules].slice(1).map((r) => r.cssText).join('');
  // An SVG image cannot see the page's fonts: they must travel inside it.
  const css = `@font-face{font-family:Body;src:url(data:font/woff2;base64,${btoa(bin)})}${rules}`;
  const book = await (await fetch(`/${name}.json`)).json();
  const blocks = book.blocks.filter((b) => b.text.trim() && b.images.length === 0);
  const chars = blocks.reduce((n, b) => n + b.text.length, 0);
  const b = await measure(() => wayB(blocks), chars);
  // A keeps the text in the live page, so give it one part at a time (as a real build would).
  const part = []; let n = 0;
  for (const x of blocks) { if (n > 60000) break; part.push(x); n += x.text.length; }
  const a = await measure(() => wayA(part, css), n);
  return { a, b };
};

/** Which kinds of <foreignObject> picture may be uploaded at all? */
window.taint = async () => {
  const out = {};
  const inner = {
    'plain svg': '<rect width="9" height="9"/>',
    'foreignObject, text only': '<foreignObject width="90" height="90"><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>',
  };
  for (const [name, x] of Object.entries(inner)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90">${x}</svg>`;
    for (const [how, src] of [['data', 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)], ['blob', URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))]]) {
      const img = new Image(); img.src = src; await img.decode();
      out[`${name}, ${how} URL`] = `image ${uploads(img)}, ImageBitmap ${uploads(await createImageBitmap(img))}`;
    }
  }
  return out;
};
