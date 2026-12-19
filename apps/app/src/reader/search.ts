/** Search inside one book (page by page, streaming results). */

export interface SearchHit {
  page: number;
  start: number;
  end: number;
  /** Text around the match: [before, match, after]. */
  snippet: [string, string, string];
}

const SNIPPET = 48;

/**
 * Blank out ranges of a page's text (running headers, footers, page numbers)
 * so search skips them and snippets don't show them. The length stays the
 * same, so offsets still point into the real page text.
 */
export function maskRanges(text: string, ranges: ReadonlyArray<readonly [number, number]>): string {
  if (!ranges.length) return text;
  const chars = text.split('');
  for (const [s, e] of ranges) for (let i = Math.max(0, s); i < Math.min(e, chars.length); i++) chars[i] = ' ';
  return chars.join('');
}
export const MAX_HITS = 300;

/** Case-insensitive; line breaks count as spaces. Offsets are into the page text. */
export function findInPage(page: number, text: string, query: string): SearchHit[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (q.length < 2) return [];
  const hay = text.toLowerCase().replace(/\s/g, ' ');
  const hits: SearchHit[] = [];
  let i = hay.indexOf(q);
  while (i !== -1) {
    const end = i + q.length;
    const clean = (s: string) => s.replace(/\s+/g, ' ');
    hits.push({
      page,
      start: i,
      end,
      snippet: [
        (i > SNIPPET ? '…' : '') + clean(text.slice(Math.max(0, i - SNIPPET), i)).trimStart(),
        clean(text.slice(i, end)),
        clean(text.slice(end, end + SNIPPET)).trimEnd() + (end + SNIPPET < text.length ? '…' : ''),
      ],
    });
    i = hay.indexOf(q, end);
  }
  return hits;
}

/**
 * Search all pages, starting at `from` and wrapping around, reporting hits
 * as they are found. Yields to the browser between pages so typing stays smooth.
 */
export async function searchBook(
  pageCount: number,
  getText: (page: number) => Promise<string>,
  query: string,
  onHits: (hits: SearchHit[], pagesDone: number) => void,
  signal: AbortSignal,
): Promise<void> {
  let total = 0;
  for (let p = 0; p < pageCount; p++) {
    if (signal.aborted) return;
    const hits = findInPage(p, await getText(p), query);
    total += hits.length;
    onHits(hits, p + 1);
    if (total >= MAX_HITS) return;
    if (p % 8 === 7) await new Promise((r) => setTimeout(r, 0));
  }
}
