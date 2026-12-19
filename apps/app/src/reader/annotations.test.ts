import { describe, expect, it } from 'vitest';
import type { QuoteQuery } from '../core-bridge/CoreApi';
import type { Highlight } from '../library/HighlightStore';
import { exportMarkdown, slug } from './exportMarkdown';
import { buildPageText, type PageText } from './pageText';
import { reanchor } from './reanchor';
import { findInPage, maskRanges, searchBook } from './search';
import { buildSelectors, ordered } from './selection';

function page(lines: string[]): PageText {
  return buildPageText(
    lines.map((str, i) => ({ str, x: 50, baseline: 100 + i * 15, width: str.length * 5, height: 10, hasEOL: true })),
    400,
    600,
  );
}

const p0 = page(['Figures are often the clearest', 'statement of a result.']);
const p1 = page(['A note in your own words', 'beats a copied page.']);
const texts = new Map([
  [0, p0],
  [1, p1],
]);

describe('selection -> selectors', () => {
  it('stores the quote, its context, and per-page pieces with rectangles', () => {
    const a = { page: 0, offset: p0.text.indexOf('clearest') };
    const b = { page: 0, offset: p0.text.indexOf(' of a') };
    const sel = buildSelectors(ordered(b, a), texts)!;
    expect(sel.quote).toBe('clearest\nstatement');
    expect(sel.prefix.endsWith('often the ')).toBe(true);
    expect(sel.suffix.startsWith(' of a result')).toBe(true);
    expect(sel.pieces).toHaveLength(1);
    expect(sel.pieces[0]!.rects).toHaveLength(2); // two lines
  });

  it('spans both pages of a spread', () => {
    const sel = buildSelectors(
      ordered({ page: 0, offset: p0.text.indexOf('result') }, { page: 1, offset: p1.text.indexOf(' in') }),
      texts,
    )!;
    expect(sel.pieces.map((p) => [p.page, p.exact])).toEqual([
      [0, 'result.'],
      [1, 'A note'],
    ]);
  });
});

// A stand-in for reader-core's find_quote (exact only) to test the flow.
const fakeFind = async (qs: QuoteQuery[]) =>
  qs.map((q) => {
    const i = q.text.indexOf(q.quote);
    return i < 0 ? null : { start: i, end: i + q.quote.length, score: 1, exact: true };
  });

function hl(page: number, start: number, exact: string): Highlight {
  return {
    id: `h${page}-${start}`,
    bookId: 'b',
    style: 'highlight',
    color: 'yellow',
    note: null,
    page,
    orphaned: false,
    createdAt: 0,
    updatedAt: 0,
    selectors: { blockId: null, blockStart: null, blockEnd: null, quote: exact, prefix: '', suffix: '', pieces: [{ page, start, end: start + exact.length, exact, rects: [] }] },
  };
}

describe('re-anchoring', () => {
  const get = async (p: number) => texts.get(p)!;

  it('keeps highlights whose offsets still hold', async () => {
    const r = await reanchor([hl(0, p0.text.indexOf('clearest'), 'clearest')], 2, get, fakeFind);
    expect(r.stats).toEqual({ ok: 1, moved: 0, orphaned: 0 });
    expect(r.changed).toEqual([]);
  });

  it('finds moved text again, also on the next page', async () => {
    const moved = hl(0, 3, 'clearest'); // wrong offsets
    const nextPage = hl(0, 0, 'own words'); // actually on page 1
    const r = await reanchor([moved, nextPage], 2, get, fakeFind);
    expect(r.stats).toEqual({ ok: 0, moved: 2, orphaned: 0 });
    expect(r.changed[0]!.selectors.pieces[0]!.start).toBe(p0.text.indexOf('clearest'));
    expect(r.changed[1]!.page).toBe(1);
    expect(r.changed[1]!.selectors.pieces[0]!.rects.length).toBe(1);
  });

  it('marks text that is gone as orphaned', async () => {
    const r = await reanchor([hl(0, 0, 'spaced repetition')], 2, get, fakeFind);
    expect(r.stats.orphaned).toBe(1);
    expect(r.changed[0]!.orphaned).toBe(true);
  });
});

describe('search', () => {
  it('finds matches across line breaks, case-insensitively, with snippets', () => {
    const hits = findInPage(0, p0.text, 'CLEAREST statement');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.snippet[1]).toBe('clearest statement');
    expect(hits[0]!.snippet[0]).toContain('often the');
  });

  it('streams results page by page and can be cancelled', async () => {
    const ctrl = new AbortController();
    const progress: number[] = [];
    // Progress is reported after every page; a 1-letter query finds nothing.
    await searchBook(2, async (p) => texts.get(p)!.text, 'a', (hits, done) => progress.push(hits.length * 100 + done), ctrl.signal);
    expect(progress).toEqual([1, 2]);
    const found: number[] = [];
    await searchBook(2, async (p) => texts.get(p)!.text, 'note', (hits) => found.push(...hits.map((h) => h.page)), ctrl.signal);
    expect(found).toEqual([1]);
    ctrl.abort();
    const after: number[] = [];
    await searchBook(2, async (p) => texts.get(p)!.text, 'note', (_h, done) => after.push(done), ctrl.signal);
    expect(after).toEqual([]);
  });
});

describe('Markdown export', () => {
  it('groups by chapter and includes notes and styles', () => {
    const a = { ...hl(0, 0, 'clearest\nstatement'), note: 'Read captions first.' };
    const b = { ...hl(5, 0, 'beats a copied page'), style: 'strike' as const, color: 'pink' as const };
    const md = exportMarkdown({ title: 'Field Guide', authors: ['A. B.'] }, [a, b], (p) => (p < 3 ? 'One' : 'Two'), new Date('2026-12-18'));
    expect(md).toContain('# Field Guide');
    expect(md).toContain('## One\n\n> clearest statement');
    expect(md).toContain('Read captions first.');
    expect(md).toContain('## Two');
    expect(md).toContain('p. 6 · pink · struck through');
    expect(slug('A Short Field Guide: Reading!')).toBe('a-short-field-guide-reading');
  });
});

describe('search skips running headers and footers', () => {
  const page = 'Field Guide • Chapter 5\nTwo columns of text here.\n29';
  const header: [number, number] = [0, 23];
  const footer: [number, number] = [page.length - 2, page.length];

  it('keeps the length, so offsets still point into the page text', () => {
    const masked = maskRanges(page, [header, footer]);
    expect(masked).toHaveLength(page.length);
    expect(masked.slice(24, 35)).toBe('Two columns');
  });

  it('finds body text but not the header, and snippets leave the header out', () => {
    const masked = maskRanges(page, [header, footer]);
    expect(findInPage(0, masked, 'chapter')).toEqual([]);
    const [hit] = findInPage(0, masked, 'columns');
    expect(hit!.start).toBe(page.indexOf('columns'));
    expect(hit!.snippet[0]).toBe('Two ');
  });
});
