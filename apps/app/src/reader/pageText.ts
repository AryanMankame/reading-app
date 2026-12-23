/**
 * The text of a page with a box for every character, built from PDF.js
 * text runs. This is what selection, highlights and search work on until
 * the parser (M4) provides blocks in true reading order.
 *
 * Offsets are JavaScript string indices (UTF-16 units), the same as the
 * anchoring code in reader-core uses. Boxes are fractions of the page
 * (0..1), so they do not depend on zoom or screen size.
 */
import type { PageRect } from '../core-bridge/generated/PageRect';

export interface PageText {
  text: string;
  /** x, y, w, h per UTF-16 unit, as fractions of the page. */
  boxes: Float32Array;
}

/** A text run in page points, y pointing down, baseline position. */
export interface RawRun {
  str: string;
  x: number;
  baseline: number;
  width: number;
  /** Font size. */
  height: number;
  hasEOL: boolean;
  /**
   * Relative widths of the run's characters (e.g. measured with a similar
   * font). The run's true total width is split in these proportions; without
   * them every character gets the same width, which drifts on long lines
   * set in a proportional font.
   */
  weights?: number[] | undefined;
}

const ASCENT = 0.82;
const DESCENT = 0.24;

export function buildPageText(runs: RawRun[], pageWidth: number, pageHeight: number): PageText {
  let text = '';
  const boxes: number[] = [];
  let last: { right: number; baseline: number; height: number; top: number } | null = null;

  const push = (s: string, x: number, top: number, w: number, h: number) => {
    text += s;
    for (let i = 0; i < s.length; i++) boxes.push(x / pageWidth, top / pageHeight, w / pageWidth, h / pageHeight);
  };
  const newline = () => {
    if (!text.endsWith('\n') && last) push('\n', last.right, last.top, 0, 0);
  };

  for (const run of runs) {
    if (!run.str) {
      if (run.hasEOL) newline();
      continue;
    }
    const h = run.height || 10;
    const top = run.baseline - h * ASCENT;
    const width = run.width > 0 ? run.width : run.str.length * h * 0.5;
    if (last) {
      const sameLine = Math.abs(run.baseline - last.baseline) < Math.min(h, last.height) * 0.5;
      if (!sameLine) {
        newline();
      } else if (run.x - last.right > h * 0.15 && !/\s$/.test(text) && !/^\s/.test(run.str)) {
        // A visible gap between runs on a line is a word space.
        push(' ', last.right, top, run.x - last.right, h * (ASCENT + DESCENT));
      }
    }
    const weights = run.weights?.length === run.str.length ? run.weights : null;
    const total = weights ? weights.reduce((a, b) => a + b, 0) : run.str.length;
    let x = run.x;
    for (let i = 0; i < run.str.length; i++) {
      const cw = (width * (weights ? weights[i]! : 1)) / (total || 1);
      push(run.str[i]!, x, top, cw, h * (ASCENT + DESCENT));
      x += cw;
    }
    last = { right: run.x + width, baseline: run.baseline, height: h, top };
    if (run.hasEOL) newline();
  }
  return { text, boxes: new Float32Array(boxes) };
}

const boxOf = (pt: PageText, i: number) => ({
  x: pt.boxes[i * 4]!,
  y: pt.boxes[i * 4 + 1]!,
  w: pt.boxes[i * 4 + 2]!,
  h: pt.boxes[i * 4 + 3]!,
});

/**
 * The character at (x, y) (page fractions), or with `nearest` the closest
 * one (for extending a selection past the end of a line). Returns the
 * caret offset: the character's index, or index + 1 when the point is past
 * its middle (so dragging over a character includes it).
 */
export function hitTest(pt: PageText, x: number, y: number, nearest = false): number | null {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pt.text.length; i++) {
    const b = boxOf(pt, i);
    if (b.w === 0 && b.h === 0) continue;
    const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - (b.x + b.w) : 0;
    const dy = y < b.y ? b.y - y : y > b.y + b.h ? y - (b.y + b.h) : 0;
    if (dx === 0 && dy === 0) {
      return x > b.x + b.w / 2 ? i + 1 : i;
    }
    // Lines matter more than columns: a point beside a line belongs to it.
    const d = dy * 4 + dx;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (!nearest || best < 0) return null;
  const b = boxOf(pt, best);
  return x > b.x + b.w / 2 ? best + 1 : best;
}

/** True if (x, y) is on or very near text (to decide between selecting and turning). */
export function isOnText(pt: PageText, x: number, y: number, tolerance = 0.006): boolean {
  for (let i = 0; i < pt.text.length; i++) {
    const b = boxOf(pt, i);
    if (b.w === 0) continue;
    if (x >= b.x - tolerance && x <= b.x + b.w + tolerance && y >= b.y - tolerance && y <= b.y + b.h + tolerance) return true;
  }
  return false;
}

const WORD_CHAR = /[\p{L}\p{N}'’_-]/u;

/** The word around offset `i`, as [start, end). */
export function wordAt(text: string, i: number): [number, number] {
  let s = Math.min(i, text.length - 1);
  if (s < 0) return [0, 0];
  if (!WORD_CHAR.test(text[s]!) && s > 0 && WORD_CHAR.test(text[s - 1]!)) s--;
  if (!WORD_CHAR.test(text[s]!)) return [s, s + 1];
  let e = s;
  while (s > 0 && WORD_CHAR.test(text[s - 1]!)) s--;
  while (e < text.length && WORD_CHAR.test(text[e]!)) e++;
  return [s, e];
}

/** One rectangle per line for the characters [start, end). */
export function rangeRects(pt: PageText, start: number, end: number): PageRect[] {
  const rects: PageRect[] = [];
  let cur: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let i = Math.max(0, start); i < Math.min(end, pt.text.length); i++) {
    const b = boxOf(pt, i);
    if (b.w === 0 && b.h === 0) continue; // line break
    const sameLine = cur && Math.abs(b.y - cur.y0) < b.h * 0.5 && b.x >= cur.x1 - b.h * 0.5;
    if (cur && sameLine) {
      cur.x1 = Math.max(cur.x1, b.x + b.w);
      cur.y0 = Math.min(cur.y0, b.y);
      cur.y1 = Math.max(cur.y1, b.y + b.h);
    } else {
      if (cur) rects.push({ x: cur.x0, y: cur.y0, w: cur.x1 - cur.x0, h: cur.y1 - cur.y0 });
      cur = { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h };
    }
  }
  if (cur) rects.push({ x: cur.x0, y: cur.y0, w: cur.x1 - cur.x0, h: cur.y1 - cur.y0 });
  // Trim trailing/leading spaces' boxes so highlights hug the words.
  return rects.filter((r) => r.w > 0);
}

/** Text as a reader would copy it: line breaks become spaces, hyphenated breaks are joined. */
export function cleanText(s: string): string {
  return s
    .replace(/\ufffc/g, ' ') // pictures
    .replace(/(\p{L})-\n(\p{L})/gu, '$1$2')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const CONTEXT_CHARS = 32;
