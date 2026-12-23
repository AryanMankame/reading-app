#!/usr/bin/env node
// Generates apps/app/public/samples/field-notes.epub: an original sample book
// for the "sample EPUB" link and the end-to-end tests. It uses every feature
// the EPUB reader has: contents, styles, lists, quotes, code, tables,
// pictures, notes with links, formulas. No dependencies.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';

/** A zip with fixed dates, so the file is the same every time. */
function zip(files) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content);
    const stored = name === 'mimetype' || name.endsWith('.png');
    const body = stored ? data : deflateRawSync(data, { level: 9 });
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(stored ? 0 : 8, 4);
    head.writeUInt16LE(0x5a21, 8); // 1 January 2025
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(body.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(name.length, 22);
    const entry = [Buffer.from('PK\x03\x04'), head, Buffer.from(name), body];
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    dir.push(Buffer.from('PK\x01\x02\x14\x00'), head, place, Buffer.from(name));
    parts.push(...entry);
    at += entry.reduce((n, b) => n + b.length, 0);
  }
  const d = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(d.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, end]);
}

/** The cover: a stack of pages in three colours. */
function coverPng(w = 600, h = 900) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const sheets = [[90, 210, 360, 480, [51, 70, 255]], [130, 170, 360, 480, [255, 214, 90]], [170, 130, 360, 480, [250, 250, 247]]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = [15, 15, 16];
      for (const [sx, sy, sw, sh, col] of sheets) if (x >= sx && x < sx + sw && y >= sy && y < sy + sh) c = col;
      if (x > 215 && x < 215 + (y > 480 ? 160 : 270) && y > 210 && y < 540 && (y - 210) % 34 < 8) c = [205, 205, 200];
      if (x > 215 && x < 375 && y > 560 && y < 572) c = [51, 70, 255];
      raw.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type, data) => {
    const b = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(b));
    return Buffer.concat([len, b, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const CURVE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 260" width="480" height="260">
<rect width="480" height="260" fill="#fff"/><path d="M40 20v200h420" fill="none" stroke="#333" stroke-width="2"/>
<path d="M40 40C90 150 150 190 460 205" fill="none" stroke="#d12f2f" stroke-width="4"/>
<path d="M40 40L100 120V50L190 110V52L320 95V54L460 80" fill="none" stroke="#3346ff" stroke-width="4"/>
<g font-family="sans-serif" font-size="15" fill="#333"><text x="330" y="190">read once</text><text x="330" y="60">reviewed</text><text x="200" y="245">days</text></g></svg>`;

const more = [
  'Most readers meet a hard page the way they meet a hill: they lower their head and push. It works for hills.',
  'A page is different. It can be walked around, looked at from the far side, and climbed on another day by a better path.',
  'Write the question before the answer. A margin that says “why is this bounded?” will still speak to you in a year; one that says “important” will not.',
  'The author knew the ending when the first line was written. You are allowed to know it too, so read the last section second.',
  'When two symbols look alike, give them names you can say aloud. A sentence you can say is a sentence you can remember.',
  'Nothing in a proof is there by accident. If a condition seems idle, remove it and watch what breaks.',
  'An example is a small machine. Turn the handle once with the numbers on the page, and once with numbers of your own.',
  'Tiredness feels like confusion from the inside. Before you decide that a chapter is badly written, sleep.',
  'Tables reward a slow eye: read the units, then the extremes, then the row that does not fit the story.',
  'The second reading is where a book is actually read. The first only finds out where the doors are.',
];
let turn = 0;
const paras = (n) => Array.from({ length: n }, () => `<p>${[0, 1, 2, 3].map(() => more[turn++ * 3 % more.length]).join(' ')}</p>`).join('\n');

const chapters = [
  ['The Shape of a Hard Page', `<p>This is a <b>sample book</b> about reading <i>slowly</i>, made to show what the reader can do. It is <span class="it">original text</span>, free to use.</p>
${paras(4)}<h2 id="passes">Three passes</h2><p>Give each pass one job:</p>
<ol><li>Look at the headings, pictures and tables. Ten minutes, no pencil.</li><li>Read for the argument. Mark what you do not follow, and keep going.<ul><li>A question mark for “I am lost”.</li><li>A star for “this is the point”.</li></ul></li><li>Return only to the marks.</li></ol>${paras(4)}
<blockquote><p>The book is patient. It will say the same thing tomorrow, and you will hear something else.</p></blockquote>${paras(3)}`],
  ['Forgetting, Measured', `<p>Memory fades quickly at first and then slowly.<sup><a href="notes.xhtml#n1" id="r1">1</a></sup> A short review resets the slope, as the picture shows.</p>
<figure><img src="curve.svg" alt="Two curves: memory after one reading, and with reviews"/><figcaption>Figure 1. What remains after one reading, and with four short reviews.</figcaption></figure>${paras(3)}
<h2>A plan in numbers</h2><table><tr><th>Review</th><th>After</th><th>What to do</th></tr><tr><td>1</td><td>1 day</td><td>Say the main idea aloud without looking.</td></tr><tr><td>2</td><td>1 week</td><td>Redo one example from memory.</td></tr><tr><td>3</td><td>1 month</td><td>Explain it to someone who did not ask.</td></tr></table>${paras(4)}
<p>If the strength of a memory is <i>s</i>, then after a time <i>t</i> about</p><p><math xmlns="http://www.w3.org/1998/Math/MathML" display="block" alttext="R = exp(−t / s)"><mi>R</mi></math></p><p>of it is left. H<sub>2</sub>O has nothing to do with it, but shows a lowered letter.</p>${paras(3)}`],
  ['Code on the Page', `<p>Programs are read far more often than they are written. Read them as you would a recipe: what goes in, what comes out, and only then the steps. The function <code>next_review</code> below answers one question.</p>
<pre><code>def next_review(days, remembered):
    """How many days to wait before the next review."""
    if not remembered:
        return 1
    return min(days * 2 + 1, 180)  # never longer than half a year, however well it went

for d in [1, 3, 7]:
    print(d, "->", next_review(d, True))</code></pre>${paras(6)}<h2>Names</h2>${paras(5)}`],
  ['Notes That Last', `${paras(5)}<h2>What to write</h2><ul><li>The idea, in your own words.</li><li>Where it came from.</li><li>What it reminds you of.</li></ul>${paras(6)}<p class="c">* * *</p>${paras(3)}<p>More on this can be found at <a href="https://example.org/notes">example.org</a>.</p>`],
];

/** The book's bytes. `repeat` makes a longer one, for testing. */
export function buildEpub(repeat = 1) {
  const all = Array.from({ length: repeat }, (_, r) => chapters.map(([t, b]) => [repeat > 1 ? `${t} (${r + 1})` : t, r ? b.replace(/ id="[^"]*"/g, '') : b])).flat();
  const page = (title, body) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en"><head><title>${title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${body}</body></html>`;
  const name = (i) => `chapter${i + 1}.xhtml`;
  const ids = all.map((_, i) => i);
  return zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['EPUB/package.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">field-notes-${repeat}</dc:identifier><dc:title>Field Notes on Slow Reading</dc:title><dc:creator>Reader Sample Press</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2025-01-01T00:00:00Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/><item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/><item id="curve" href="curve.svg" media-type="image/svg+xml"/>${ids.map((i) => `<item id="c${i}" href="${name(i)}" media-type="application/xhtml+xml"/>`).join('')}<item id="notes" href="notes.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine>${ids.map((i) => `<itemref idref="c${i}"/>`).join('')}<itemref idref="notes"/></spine></package>`],
    ['EPUB/nav.xhtml', page('Contents', `<nav epub:type="toc"><ol>${all.map(([t], i) => `<li><a href="${name(i)}">${t}</a>${i === 0 ? `<ol><li><a href="${name(0)}#passes">Three passes</a></li></ol>` : ''}</li>`).join('')}<li><a href="notes.xhtml">Notes</a></li></ol></nav>`)],
    ['EPUB/style.css', '.it { font-style: italic } .c { text-align: center }'],
    ['EPUB/cover.png', coverPng()],
    ['EPUB/curve.svg', CURVE],
    ...all.map(([t, b], i) => [`EPUB/${name(i)}`, page(t, `<h1>${t}</h1>${b}`)]),
    ['EPUB/notes.xhtml', page('Notes', `<h1>Notes</h1><aside epub:type="footnote" id="n1"><p>1. The curve is usually credited to Hermann Ebbinghaus, who tested himself in the 1880s. <a href="chapter2.xhtml#r1">Return to the text</a>.</p></aside>`)],
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '../apps/app/public/samples/field-notes.epub');
  const bytes = buildEpub();
  writeFileSync(out, bytes);
  console.log(out, bytes.length);
}
