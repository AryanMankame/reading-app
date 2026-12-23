/**
 * Pages from EPUB blocks. Pure: text widths come in through `measure`, so
 * this runs (and is tested) without a browser.
 *
 * A chapter's text is its blocks joined with newlines. Pages cut that text
 * into consecutive slices, so a place in the book is (chapter, offset) and
 * survives any change of text size: see `EpubDocument`.
 */
import type { EpubBlock } from '../core-bridge/generated/EpubBlock';
import { breakLines, fontOf, type Frag, type Line, type Measure, type TextStyle } from './lines';

export interface PageStyle {
  family: string;
  mono: string;
  size: number;
  lineHeight: number;
  pageW: number;
  pageH: number;
  /** Space around the text. */
  padX: number;
  padTop: number;
  padBottom: number;
}

export interface PlacedLine extends Line {
  y: number;
}

export interface EpubPage {
  chapter: number;
  /** This page's slice of the chapter's text. */
  start: number;
  end: number;
  lines: PlacedLine[];
  /** Backgrounds of code, and table rules. */
  rects: { x: number; y: number; w: number; h: number; kind: 'code' | 'rule' }[];
}

export interface Chapter {
  text: string;
  blocks: { block: EpubBlock; at: number }[];
}

export function chaptersOf(blocks: readonly EpubBlock[]): Chapter[] {
  const out: Chapter[] = [];
  for (const block of blocks) {
    while (out.length <= block.chapter) out.push({ text: '', blocks: [] });
    const c = out[block.chapter]!;
    if (c.blocks.length) c.text += '\n';
    c.blocks.push({ block, at: c.text.length });
    c.text += block.text;
  }
  return out;
}

/** A laid-out block, before it gets a place on a page. */
interface Box {
  lines: Line[];
  before: number;
  after: number;
  /** Must not be the last thing on a page (headings, pictures with captions). */
  keep: boolean;
  /** Each line stands alone: no widow and orphan rules. */
  loose: boolean;
  /** Space around the lines on every page (code background). */
  pad: number;
  rule: boolean;
}

const HEADING = [1.7, 1.42, 1.22, 1.1, 1, 1];

function layoutBlock(b: EpubBlock, at: number, st: PageStyle, next: EpubBlock | undefined, measure: Measure): Box {
  const W = st.pageW - 2 * st.padX;
  const H = st.pageH - st.padTop - st.padBottom;
  const lh = st.size * st.lineHeight;
  const body: TextStyle = { family: st.family, mono: st.mono, size: st.size, weight: 400, lineHeight: st.lineHeight };
  const indent = Math.min(b.indent * 1.35 * st.size, W * 0.4);
  const inline = { text: b.text, at, marks: b.marks, images: b.images };
  const box: Box = { lines: [], before: lh * 0.55, after: lh * 0.55, keep: false, loose: false, pad: 0, rule: false };
  const set = (style: TextStyle, center = b.centered, maxImageH = H * 0.6) => {
    box.lines = breakLines(inline, style, W - indent, maxImageH, measure);
    for (const l of box.lines) shift(l, indent + (center ? (W - indent - l.w) / 2 : 0));
  };
  switch (b.kind) {
    case 'heading': {
      const size = st.size * HEADING[Math.min(6, Math.max(1, b.level)) - 1]!;
      set({ ...body, size, weight: 650, lineHeight: 1.25 });
      box.before = size * 1.15;
      box.after = size * 0.5;
      box.keep = true;
      break;
    }
    case 'figure': {
      const caption = next?.kind === 'caption';
      set(body, true, H * (caption ? 0.72 : 0.95) - lh);
      box.keep = caption;
      box.loose = true;
      box.before = box.after = lh * 0.6;
      break;
    }
    case 'caption':
    case 'footnote':
      set({ ...body, size: st.size * 0.86, soft: true });
      break;
    case 'equation':
      set({ ...body, math: true }, true);
      break;
    case 'code':
      box.pad = st.size * 0.6;
      box.lines = codeLines(b.text, at, st, W - indent - 2 * box.pad, measure);
      for (const l of box.lines) shift(l, indent + box.pad);
      box.before = box.after = lh * 0.6;
      break;
    case 'table': {
      const rows = tableRows(b, at, st, W, H, measure);
      if (rows) {
        box.lines = rows;
        box.loose = box.rule = true;
      } else set({ ...body, size: st.size * 0.9 });
      break;
    }
    case 'list_item':
      set(body);
      box.before = box.after = lh * 0.25;
      break;
    default:
      set(body);
  }
  if (b.marker && box.lines[0]) {
    const font = fontOf(body, {});
    const w = measure(font, b.marker);
    const first = box.lines[0];
    const model = first.frags.find((f) => !f.image);
    const base = model?.base ?? first.h * 0.7;
    // Hanging to the left of the text; long numbers may reach into it.
    first.frags.unshift({ x: Math.max(0, indent - w - st.size * 0.45), w, text: b.marker, font, base, top: 0, h: 0, start: -1, soft: true });
  }
  return box;
}

function shift(l: Line, x: number): void {
  for (const f of l.frags) f.x += x;
}

/** Code keeps its spaces and line ends; long lines continue below, indented. */
function codeLines(text: string, at: number, st: PageStyle, width: number, measure: Measure): Line[] {
  const size = st.size * 0.8;
  const font = `400 ${Math.round(size * 100) / 100}px ${st.mono}`;
  const h = size * 1.5;
  const base = h / 2 + size * 0.34;
  const box = { font, base, top: base - size * 0.95, h: size * 1.25 };
  const cols = Math.max(8, Math.floor(width / measure(font, 'M')));
  const lines: Line[] = [];
  let s = 0;
  for (const src of text.split('\n')) {
    const lead = Math.min(cols >> 1, src.search(/\S|$/) + 2);
    let i = 0;
    do {
      const pre = i === 0 ? 0 : lead;
      let e = Math.min(src.length, i + cols - pre);
      if (e < src.length) {
        const space = src.lastIndexOf(' ', e);
        if (space > i + cols / 2) e = space + 1;
      }
      const piece = src.slice(i, e);
      const x = pre * measure(font, 'M');
      const w = measure(font, piece);
      lines.push({ h, w: x + w, frags: piece.trim() ? [{ ...box, x, w, text: piece, start: at + s + i }] : [], start: at + s + i, end: at + s + e });
      i = e;
    } while (i < src.length);
    s += src.length + 1;
    lines.at(-1)!.end = Math.min(at + s, at + text.length);
  }
  return lines;
}

/**
 * Rows of a table, each as one "line". Null when it cannot fit (too many
 * columns, or a row taller than the page): it is then set as plain text.
 */
function tableRows(b: EpubBlock, at: number, st: PageStyle, W: number, H: number, measure: Measure): Line[] | null {
  const cols = Math.max(...b.cells.map((c) => c.col + c.colSpan));
  const text: TextStyle = { family: st.family, mono: st.mono, size: st.size * 0.86, weight: 400, lineHeight: Math.min(1.4, st.lineHeight) };
  const gap = st.size * 0.8;
  const room = W - gap * (cols - 1);
  if (cols < 1 || room < cols * st.size) return null;
  const inlineOf = (c: (typeof b.cells)[number]) => ({
    text: b.text.slice(c.start, c.end),
    at: at + c.start,
    marks: b.marks.filter((m) => m.end > c.start && m.start < c.end).map((m) => ({ ...m, start: Math.max(0, m.start - c.start), end: Math.min(c.end, m.end) - c.start })),
    images: b.images.filter((i) => i.at >= c.start && i.at < c.end).map((i) => ({ ...i, at: i.at - c.start })),
  });
  const styleOf = (c: { header: boolean }) => (c.header ? { ...text, weight: 650 } : text);

  // Each column: at least its longest word, at most its longest line.
  const min = new Array<number>(cols).fill(0);
  const max = new Array<number>(cols).fill(0);
  for (const c of b.cells) {
    if (c.colSpan > 1) continue;
    const font = fontOf(styleOf(c), {});
    const s = b.text.slice(c.start, c.end);
    // Measured in the plain style, so allow a little for bold and code.
    for (const w of s.split(/[ \n]/)) min[c.col] = Math.max(min[c.col]!, measure(font, w) * 1.06);
    for (const l of s.split('\n')) max[c.col] = Math.max(max[c.col]!, measure(font, l) * 1.06);
  }
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const lo = sum(min);
  const hi = sum(max);
  if (lo > room) return null;
  const spare = hi > room ? (room - lo) / Math.max(1, hi - lo) : 1;
  const width = min.map((m, i) => m + (max[i]! - m) * spare);
  const x = width.map((_, i) => sum(width.slice(0, i)) + gap * i);

  const rows: Line[] = [];
  const count = Math.max(...b.cells.map((c) => c.row)) + 1;
  for (let r = 0; r < count; r++) {
    const cells = b.cells.filter((c) => c.row === r);
    const frags: Frag[] = [];
    let h = 0;
    for (const c of cells) {
      const w = sum(width.slice(c.col, c.col + c.colSpan)) + gap * (c.colSpan - 1);
      let y = 0;
      for (const l of breakLines(inlineOf(c), styleOf(c), Math.max(w, 1), H * 0.5, measure)) {
        for (const f of l.frags) frags.push({ ...f, x: f.x + x[c.col]!, base: f.base + y, top: f.top + y });
        y += l.h;
      }
      h = Math.max(h, y);
    }
    const start = cells[0]?.start ?? b.text.length;
    rows.push({ h: h + st.size * 0.6, w: x.at(-1)! + width.at(-1)!, frags: frags.map((f) => ({ ...f, base: f.base + st.size * 0.3, top: f.top + st.size * 0.3 })), start: at + start, end: 0 });
  }
  if (rows.some((l) => l.h > H)) return null;
  rows.forEach((l, i) => (l.end = rows[i + 1]?.start ?? at + b.text.length));
  return rows;
}

/** Lay out one chapter. It starts on a new page. */
export function typesetChapter(index: number, c: Chapter, st: PageStyle, measure: Measure): EpubPage[] {
  const H = st.pageH - st.padTop - st.padBottom;
  const pages: EpubPage[] = [];
  let y = 0;
  let after = 0;
  const newPage = (start: number) => {
    const last = pages.at(-1);
    if (last) last.end = start;
    pages.push({ chapter: index, start, end: c.text.length, lines: [], rects: [] });
    y = 0;
    after = 0;
  };
  newPage(0);
  const boxes = c.blocks.map(({ block, at }, i) => layoutBlock(block, at, st, c.blocks[i + 1]?.block, measure));

  /** Height that must still fit below box `i` for it not to be stranded. */
  const needed = (i: number): number => {
    const next = boxes[i + 1];
    if (!next) return 0;
    const gap = Math.max(boxes[i]!.after, next.before) + 2 * next.pad;
    const all = next.lines.reduce((h, l) => h + l.h, 0);
    if (next.keep) return gap + all + needed(i + 1);
    return gap + (next.loose ? (next.lines[0]?.h ?? 0) : next.lines.slice(0, 2).reduce((h, l) => h + l.h, 0));
  };

  for (const [i, box] of boxes.entries()) {
    const { lines } = box;
    const total = lines.reduce((h, l) => h + l.h, 0) + 2 * box.pad;
    let gap = pages.at(-1)!.lines.length ? Math.max(after, box.before) : 0;
    if (box.keep && gap && y + gap + total + needed(i) > H && total + needed(i) <= H) {
      newPage(lines[0]?.start ?? c.blocks[i]!.at);
      gap = 0;
    }
    y += gap;
    let k = 0;
    while (k < lines.length) {
      const page = pages.at(-1)!;
      const fresh = page.lines.length === 0;
      let n = 0;
      let h = 2 * box.pad;
      while (k + n < lines.length && y + h + lines[k + n]!.h <= H + 0.5) h += lines[k + n++]!.h;
      const left = lines.length - k - n;
      if (left > 0 && !box.loose) {
        // No single line alone at the top of the next page, or the foot of this one.
        if (left === 1) n--;
        if (n < 2 && k === 0) n = 0;
      }
      if (n <= 0) {
        if (!fresh) {
          newPage(lines[k]!.start);
          continue;
        }
        n = 1; // taller than a page: it has to go somewhere
      }
      const top = y;
      y += box.pad;
      for (const l of lines.slice(k, k + n)) {
        page.lines.push({ ...l, y: y + st.padTop, frags: l.frags.map((f) => ({ ...f, x: f.x + st.padX })) });
        y += l.h;
        if (box.rule) page.rects.push({ x: st.padX, y: y + st.padTop - 0.5, w: st.pageW - 2 * st.padX, h: 0.75, kind: 'rule' });
      }
      y += box.pad;
      if (box.pad) page.rects.push({ x: st.padX, y: top + st.padTop, w: st.pageW - 2 * st.padX, h: y - top, kind: 'code' });
      k += n;
      if (k < lines.length) newPage(lines[k]!.start);
    }
    after = box.after;
  }
  return pages;
}
