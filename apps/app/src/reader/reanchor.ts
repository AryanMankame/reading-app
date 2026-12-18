/**
 * Re-anchoring: making sure every highlight still points at its text.
 *
 * For each page piece of a highlight, in this order (docs/adr/0013):
 *   1. offsets: the stored offsets still hold exactly the stored text;
 *   2. quote: find the exact text again, using the context around it and the
 *      old position to choose between repeats (reader-core find_quote);
 *   3. fuzzy: an approximate match on the same page or a neighbouring one;
 *   4. otherwise the highlight is marked orphaned: kept, listed, not drawn.
 * (Block id + offsets becomes step 0 once the parser exists, M4.)
 */
import type { QuoteMatch, QuoteQuery } from '../core-bridge/CoreApi';
import type { Highlight } from '../library/HighlightStore';
import { rangeRects, type PageText } from './pageText';

export interface ReanchorResult {
  /** Highlights whose selectors changed (moved) or whose orphaned flag changed. */
  changed: Highlight[];
  stats: { ok: number; moved: number; orphaned: number };
}

export async function reanchor(
  highlights: readonly Highlight[],
  pageCount: number,
  getText: (page: number) => Promise<PageText>,
  findQuotes: (q: QuoteQuery[]) => Promise<(QuoteMatch | null)[]>,
): Promise<ReanchorResult> {
  const changed: Highlight[] = [];
  const stats = { ok: 0, moved: 0, orphaned: 0 };

  for (const h of highlights) {
    const sel = h.selectors;
    let moved = false;
    let lost = false;
    const pieces = [];
    for (const [k, piece] of sel.pieces.entries()) {
      const text = await getText(piece.page);
      if (text.text.slice(piece.start, piece.end) === piece.exact) {
        pieces.push(piece);
        continue;
      }
      // Search the page itself first, then its neighbours.
      const candidates = [piece.page, piece.page + 1, piece.page - 1].filter((p) => p >= 0 && p < pageCount);
      let found: { page: number; m: QuoteMatch; text: PageText } | null = null;
      for (const page of candidates) {
        const t = page === piece.page ? text : await getText(page);
        const [m] = await findQuotes([
          {
            text: t.text,
            quote: piece.exact,
            prefix: k === 0 ? sel.prefix : '',
            suffix: k === sel.pieces.length - 1 ? sel.suffix : '',
            hint: page === piece.page ? piece.start : undefined,
          },
        ]);
        if (m) {
          found = { page, m, text: t };
          break;
        }
      }
      if (!found) {
        lost = true;
        pieces.push(piece);
        continue;
      }
      moved = true;
      pieces.push({
        page: found.page,
        start: found.m.start,
        end: found.m.end,
        exact: found.text.text.slice(found.m.start, found.m.end),
        rects: rangeRects(found.text, found.m.start, found.m.end),
      });
    }
    if (lost) stats.orphaned++;
    else if (moved) stats.moved++;
    else stats.ok++;
    if (moved || lost !== h.orphaned) {
      changed.push({ ...h, page: pieces[0]?.page ?? h.page, orphaned: lost, selectors: { ...sel, pieces } });
    }
  }
  return { changed, stats };
}
