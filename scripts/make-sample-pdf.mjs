#!/usr/bin/env node
// Generates apps/app/public/samples/field-guide.pdf: an original 40-page
// sample book used by the "Try a sample" button and the end-to-end tests.
// It has an outline (table of contents), document info, chapter headings,
// figures with colour, and two two-column pages (for the parser later).
// Written by hand in PDF syntax so it needs no dependencies.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// `--no-outline <file>` writes a variant without a table of contents (for
// testing contents built from detected headings).
const noOutline = process.argv[2] === '--no-outline';
const out = noOutline ? join(root, process.argv[3]) : join(root, 'apps/app/public/samples/field-guide.pdf');

const W = 432; // 6 x 9 inch page
const H = 648;
const M = 54;
const PAGES = 40;

const chapters = [
  { title: 'Why Technical Books Are Hard', start: 0 },
  { title: 'Reading in Passes', start: 6 },
  { title: 'Figures, Tables and Equations', start: 13 },
  { title: 'Notes That Last', start: 20 },
  { title: 'Two-Column Papers', start: 27 },
  { title: 'Coming Back: Review and Recall', start: 32 },
];

const sentences = [
  'A technical book rewards a reader who arrives with a question rather than a hope.',
  'The first pass should be fast: headings, figures, the first and last paragraph of each section.',
  'Every definition is a promise that the author will use the word in exactly that sense later.',
  'When a proof feels long, look for the one step that carries the idea and mark it.',
  'Figures are often the clearest statement of a result, so read the caption before the text.',
  'A note written in your own words is worth more than a page of copied sentences.',
  'If two chapters disagree, the later one usually reflects what the author learned while writing.',
  'Equations become readable once you can say in plain words what each symbol stands for.',
  'Skipping is allowed; returning is required, ideally a day later and then a week later.',
  'The index is a map of what the author thought mattered; use it to test your own map.',
  'Short sessions with full attention beat long sessions spent rereading the same paragraph.',
  'A highlight should answer one question: why will future you care about this line?',
  'Examples are where abstractions meet the ground, so work at least one by hand.',
  'When a chapter cites another paper, write down why, not just the reference.',
];

function words(seed, count) {
  const outWords = [];
  let i = seed;
  while (outWords.length < count) {
    outWords.push(...sentences[i % sentences.length].split(' '));
    i += 3;
  }
  return outWords.slice(0, count);
}

function wrap(ws, maxChars) {
  const lines = [];
  let line = '';
  for (const w of ws) {
    if ((line + ' ' + w).trim().length > maxChars) {
      lines.push(line.trim());
      line = w;
    } else line += ' ' + w;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function text(font, size, x, y, s) {
  return `BT /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${esc(s)}) Tj ET\n`;
}

function pageContent(i) {
  const chapterIndex = chapters.findLastIndex((c) => c.start <= i);
  const chapter = chapters[chapterIndex];
  let c = '';
  // Running header and folio
  c += '0.45 0.42 0.38 rg\n';
  c += text('F3', 8, M, H - 34, `A Short Field Guide to Reading Technical Books  ·  ${chapter.title}`);
  c += text('F3', 9, W / 2 - 6, 30, String(i + 1));
  c += '0.1 0.09 0.08 rg\n';

  let y = H - 72;
  if (chapter.start === i) {
    c += '0.62 0.18 0.16 rg\n';
    c += text('F2', 11, M, y, `CHAPTER ${chapterIndex + 1}`);
    c += '0.1 0.09 0.08 rg\n';
    y -= 26;
    c += text('F2', 20, M, y, chapter.title);
    y -= 34;
  }

  const twoColumn = chapterIndex === 4 && i > chapter.start && i <= chapter.start + 2;
  if (twoColumn) {
    const colW = (W - 2 * M - 18) / 2;
    for (const [col, x] of [
      [0, M],
      [1, M + colW + 18],
    ]) {
      let cy = y;
      for (const line of wrap(words(i * 7 + col * 13, 150), 29)) {
        c += text('F1', 9.5, x, cy, line);
        cy -= 13;
        if (cy < 60) break;
      }
    }
    return c;
  }

  const hasFigure = i % 5 === 2;
  let para = 0;
  while (y > 70) {
    if (hasFigure && y < H * 0.62 && y > H * 0.3) {
      // A small chart: axes, coloured bars, caption.
      const fx = M;
      const fy = y - 150;
      c += '0.3 0.3 0.3 RG 0.8 w\n';
      c += `${fx} ${fy} m ${fx} ${fy + 130} l S\n${fx} ${fy} m ${W - M} ${fy} l S\n`;
      const colors = ['0.80 0.33 0.27', '0.27 0.52 0.78', '0.36 0.66 0.40', '0.86 0.66 0.22'];
      for (let b = 0; b < 8; b++) {
        const h = 20 + ((b * 37 + i * 11) % 100);
        c += `${colors[b % 4]} rg ${fx + 14 + b * 38} ${fy + 1} 24 ${h} re f\n`;
      }
      c += '0.35 0.32 0.3 rg\n';
      c += text('F4', 9, fx, fy - 16, `Figure ${i + 1}. Minutes spent per pass, for eight readers. Colour marks the session.`);
      c += '0.1 0.09 0.08 rg\n';
      y = fy - 40;
      continue;
    }
    const lines = wrap(words(i * 5 + para * 2, 55 + ((i + para) % 4) * 12), 62);
    for (const line of lines) {
      if (y < 70) break;
      c += text('F1', 11, M, y, line);
      y -= 15.5;
    }
    y -= 9;
    para++;
  }
  return c;
}

// ---- assemble objects
const objects = [];
const add = (body) => {
  objects.push(body);
  return objects.length; // object number
};

const catalogNo = add(null);
const pagesNo = add(null);
const outlinesNo = add(null);
const fonts = {
  F1: add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>'),
  F2: add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>'),
  F3: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  F4: add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>'),
};
const fontDict = Object.entries(fonts)
  .map(([k, v]) => `/${k} ${v} 0 R`)
  .join(' ');

const pageNos = [];
for (let i = 0; i < PAGES; i++) {
  const content = pageContent(i);
  const contentNo = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}endstream`);
  pageNos.push(
    add(
      `<< /Type /Page /Parent ${pagesNo} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << ${fontDict} >> >> /Contents ${contentNo} 0 R >>`,
    ),
  );
}

const itemNos = chapters.map(() => add(null));
chapters.forEach((ch, k) => {
  const parts = [
    `/Title (${esc(`${k + 1}. ${ch.title}`)})`,
    `/Parent ${outlinesNo} 0 R`,
    `/Dest [${pageNos[ch.start]} 0 R /XYZ 0 ${H} null]`,
  ];
  if (k > 0) parts.push(`/Prev ${itemNos[k - 1]} 0 R`);
  if (k < chapters.length - 1) parts.push(`/Next ${itemNos[k + 1]} 0 R`);
  objects[itemNos[k] - 1] = `<< ${parts.join(' ')} >>`;
});
objects[outlinesNo - 1] =
  `<< /Type /Outlines /First ${itemNos[0]} 0 R /Last ${itemNos.at(-1)} 0 R /Count ${chapters.length} >>`;
objects[pagesNo - 1] = `<< /Type /Pages /Kids [${pageNos.map((n) => `${n} 0 R`).join(' ')}] /Count ${PAGES} >>`;
objects[catalogNo - 1] = noOutline
  ? `<< /Type /Catalog /Pages ${pagesNo} 0 R >>`
  : `<< /Type /Catalog /Pages ${pagesNo} 0 R /Outlines ${outlinesNo} 0 R /PageMode /UseOutlines >>`;
const infoNo = add(
  noOutline
    ? '<< /Title (A Short Field Guide, no outline) /Author (Reader Sample Press) /Producer (reading-app sample generator) >>'
    : '<< /Title (A Short Field Guide to Reading Technical Books) /Author (Reader Sample Press) /Producer (reading-app sample generator) >>',
);

let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
const offsets = [];
objects.forEach((body, k) => {
  offsets.push(Buffer.byteLength(pdf, 'latin1'));
  pdf += `${k + 1} 0 obj\n${body}\nendobj\n`;
});
const xref = Buffer.byteLength(pdf, 'latin1');
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogNo} 0 R /Info ${infoNo} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, pdf, 'latin1');
console.log(`wrote ${out} (${PAGES} pages, ${Buffer.byteLength(pdf, 'latin1')} bytes)`);
