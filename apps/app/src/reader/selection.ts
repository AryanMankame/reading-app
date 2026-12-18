/**
 * A text selection inside the visible view (one page, or both pages of a
 * spread), and turning it into the selectors a highlight is stored with.
 */
import type { HighlightSelectors } from '../core-bridge/generated/HighlightSelectors';
import type { PagePiece } from '../core-bridge/generated/PagePiece';
import { CONTEXT_CHARS, rangeRects, type PageText } from './pageText';

/** A caret position: between characters `offset - 1` and `offset` of `page`. */
export interface TextPos {
  page: number;
  offset: number;
}

export interface TextRange {
  start: TextPos;
  end: TextPos;
}

export function comparePos(a: TextPos, b: TextPos): number {
  return a.page !== b.page ? a.page - b.page : a.offset - b.offset;
}

/** The range between two carets, in reading order. */
export function ordered(a: TextPos, b: TextPos): TextRange {
  return comparePos(a, b) <= 0 ? { start: a, end: b } : { start: b, end: a };
}

export function isEmpty(r: TextRange): boolean {
  return comparePos(r.start, r.end) === 0;
}

/** The per-page parts of a range: [page, start, end) offsets. */
export function rangePieces(r: TextRange, texts: ReadonlyMap<number, PageText>): { page: number; start: number; end: number }[] {
  const out: { page: number; start: number; end: number }[] = [];
  for (let p = r.start.page; p <= r.end.page; p++) {
    const t = texts.get(p);
    if (!t) continue;
    const start = p === r.start.page ? r.start.offset : 0;
    const end = p === r.end.page ? r.end.offset : t.text.length;
    // Trim surrounding whitespace so a highlight hugs its words.
    let s = start;
    let e = end;
    while (s < e && /\s/.test(t.text[s]!)) s++;
    while (e > s && /\s/.test(t.text[e - 1]!)) e--;
    if (e > s) out.push({ page: p, start: s, end: e });
  }
  return out;
}

/** Everything a highlight needs to be found and drawn again. */
export function buildSelectors(r: TextRange, texts: ReadonlyMap<number, PageText>): HighlightSelectors | null {
  const parts = rangePieces(r, texts);
  if (!parts.length) return null;
  const pieces: PagePiece[] = parts.map(({ page, start, end }) => {
    const t = texts.get(page)!;
    return { page, start, end, exact: t.text.slice(start, end), rects: rangeRects(t, start, end) };
  });
  const first = parts[0]!;
  const last = parts.at(-1)!;
  const firstText = texts.get(first.page)!.text;
  const lastText = texts.get(last.page)!.text;
  return {
    blockId: null,
    blockStart: null,
    blockEnd: null,
    quote: pieces.map((p) => p.exact).join('\n'),
    prefix: firstText.slice(Math.max(0, first.start - CONTEXT_CHARS), first.start),
    suffix: lastText.slice(last.end, last.end + CONTEXT_CHARS),
    pieces,
  };
}
