import { describe, expect, it } from 'vitest';
import type { EpubBlock } from '../core-bridge/generated/EpubBlock';
import { breakLines, type Measure } from './lines';
import { chaptersOf, typesetChapter, type EpubPage, type PageStyle } from './typeset';

/** Every letter is half its font size wide. */
const measure: Measure = (font, s) => s.length * parseFloat(font.match(/([\d.]+)px/)![1]!) * 0.5;
const style: PageStyle = { family: 'F', mono: 'M', size: 20, lineHeight: 1.5, pageW: 340, pageH: 500, padX: 20, padTop: 25, padBottom: 25 };

let n = 0;
const block = (text: string, more: Partial<EpubBlock> = {}): EpubBlock => ({
  id: `b${n++}`, chapter: 0, order: n, kind: 'paragraph', level: 0, text, marks: [], images: [], cells: [],
  indent: 0, quote: false, centered: false, marker: null, parentId: null, ...more,
});
const mark = (start: number, end: number, m = {}) => ({ start, end, bold: false, italic: false, code: false, sup: false, sub: false, link: null, ...m });
const words = (k: number, seed = 1) => Array.from({ length: k }, (_, i) => 'abcdefghijk'.slice(0, 1 + ((i * 7 + seed * 3) % 11))).join(' ');
const typeset = (blocks: EpubBlock[], st = style) => {
  const [c] = chaptersOf(blocks);
  return { text: c!.text, pages: typesetChapter(0, c!, st, measure) };
};
const drawn = (p: EpubPage) => p.lines.map((l) => l.frags.filter((f) => f.start >= 0).map((f) => f.text).join('|'));

/** What must hold for any book at any size. */
function check(text: string, pages: EpubPage[], st = style) {
  expect(pages[0]!.start).toBe(0);
  expect(pages.at(-1)!.end).toBe(text.length);
  const seen = new Uint8Array(text.length);
  pages.forEach((p, i) => {
    if (i) expect(p.start).toBe(pages[i - 1]!.end);
    for (const l of p.lines) {
      expect(l.y + l.h).toBeLessThanOrEqual(st.pageH - st.padBottom + 1);
      for (const f of l.frags) {
        if (f.start < 0) continue;
        expect(text.slice(f.start, f.start + f.text.length)).toBe(f.text);
        expect(f.x + f.w).toBeLessThanOrEqual(st.pageW - st.padX + 0.1);
        expect(f.start).toBeGreaterThanOrEqual(p.start);
        expect(f.start + f.text.length).toBeLessThanOrEqual(p.end);
        for (let k = 0; k < f.text.length; k++) seen[f.start + k]!++;
      }
    }
  });
  // Every visible letter is drawn exactly once.
  for (let i = 0; i < text.length; i++) if (/\S/.test(text[i]!)) expect(seen[i], `"${text[i]}" at ${i}`).toBe(1);
}

describe('line breaking', () => {
  const st = { family: 'F', mono: 'M', size: 20, weight: 400, lineHeight: 1.5 };
  const lines = (text: string, width: number, marks = [] as ReturnType<typeof mark>[]) =>
    breakLines({ text, at: 0, marks, images: [] }, st, width, 100, measure).map((l) => l.frags.map((f) => f.text).join('|'));

  it('evens out the right edge without using more lines', () => {
    // Greedy would give "aaa bb" / "cc" / "ddddd".
    expect(lines('aaa bb cc ddddd', 60)).toEqual(['aaa', 'bb cc', 'ddddd']);
  });

  it('breaks after hyphens and dashes, not inside numbers or before punctuation', () => {
    expect(lines('well-known', 60)).toEqual(['well-', 'known']);
    expect(lines('sea—would', 60)).toEqual(['sea—', 'would']);
    expect(lines('in 1914-18', 80)).toEqual(['in', '1914-18']);
    expect(lines('日本語。文', 30)).toEqual(['日本', '語。文']);
  });

  it('cuts words that are too long, and never inside a character', () => {
    expect(lines('abcdefgh', 30)).toEqual(['abc', 'def', 'gh']);
    expect(lines('😀😀😀', 30).every((l) => !/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(l))).toBe(true);
  });

  it('keeps a word together when its style changes inside it', () => {
    expect(lines('one bold', 60, [mark(4, 6, { bold: true })])).toEqual(['one', 'bo|ld']);
  });

  it('breaks formulas after operators, not inside numbers', () => {
    const text = '(4f−3300)(4.99−3.70)+(−5f+4800)=0.21f+2463';
    const out = breakLines({ text, at: 0, marks: [], images: [] }, { ...st, math: true }, 150, 100, measure).map((l) => l.frags[0]!.text);
    expect(out.join('')).toBe(text);
    for (const l of out.slice(0, -1)) expect(l).toMatch(/[+−=)]$/);
  });

  it('honours forced breaks and empty lines', () => {
    expect(lines('a\n\nb', 100)).toEqual(['a', '', 'b']);
  });
});

describe('pages', () => {
  const long = () => [block('Title', { kind: 'heading', level: 1 }), ...[60, 9, 90, 3, 41, 77].map((k, i) => block(words(k, i)))];

  it('cut the text into consecutive slices and draw every letter once, at any size', () => {
    for (const size of [12, 16, 20, 27, 34]) {
      for (const pageW of [240, 340, 700]) {
        const st = { ...style, size, pageW };
        const { text, pages } = typeset(long(), st);
        check(text, pages, st);
      }
    }
  });

  it('leave no line alone at the top or bottom, and no heading at the foot', () => {
    for (let lead = 1; lead < 60; lead++) {
      const { pages } = typeset([block(words(lead)), block('Heading', { kind: 'heading', level: 2 }), block(words(50, 2))]);
      const head = pages.findIndex((p) => drawn(p).includes('Heading'));
      expect(drawn(pages[head]!).at(-1), `lead ${lead}`).not.toBe('Heading');
      // The last paragraph has many lines: at least two on each side of a page end.
      const from = typeset([block(words(lead)), block('Heading')]).text.length + 1;
      const counts = pages.map((p) => p.lines.filter((l) => l.start >= from).length).filter((k) => k > 0);
      for (const k of counts) expect(k, `lead ${lead}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('keep a picture with its caption', () => {
    const image = [{ at: 0, href: 'a.png', alt: '', width: 200, height: 160 }];
    for (let lead = 1; lead < 50; lead += 3) {
      const { text, pages } = typeset([block(words(lead)), block('\ufffc', { kind: 'figure', images: image }), block('Figure 1', { kind: 'caption' })]);
      check(text, pages);
      expect(pages.find((p) => drawn(p).includes('\ufffc'))).toBe(pages.find((p) => drawn(p).includes('Figure 1')));
    }
  });

  it('keep spaces in code, wrap long lines, and shade every part', () => {
    const code = `if x:\n    ${'call(argument) '.repeat(6)}\n\n${'y\n'.repeat(30)}z`;
    const { text, pages } = typeset([block(code, { kind: 'code' })]);
    check(text, pages);
    expect(drawn(pages[0]!)[1]).toMatch(/^ {4}call/);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((p) => p.rects.some((r) => r.kind === 'code'))).toBe(true);
  });

  it('set tables in columns, or as text when they cannot fit', () => {
    const table = (cells: string[][]) => {
      let text = '';
      const out = cells.flatMap((row, r) =>
        row.map((s, c) => {
          text += c ? '\t' : r ? '\n' : '';
          const start = text.length;
          text += s;
          return { row: r, col: c, rowSpan: 1, colSpan: 1, header: r === 0, start, end: text.length };
        }),
      );
      return block(text, { kind: 'table', cells: out });
    };
    const small = typeset([table([['Name', 'Note'], ['a', words(14)], ['b', 'short']])]);
    check(small.text, small.pages);
    expect(small.pages[0]!.rects.filter((r) => r.kind === 'rule')).toHaveLength(3);
    const xs = small.pages[0]!.lines.map((l) => l.frags.at(-1)!.x);
    expect(new Set(xs).size).toBe(1); // the second column lines up
    const wide = typeset([table([Array.from({ length: 12 }, () => 'columnname')])]);
    check(wide.text, wide.pages);
  });

  it('hang list markers beside the text', () => {
    const { pages } = typeset([block('item', { kind: 'list_item', indent: 1, marker: '•' })]);
    const [m, t] = pages[0]!.lines[0]!.frags;
    expect(m!.text).toBe('•');
    expect(m!.x + m!.w).toBeLessThan(t!.x);
  });
});
