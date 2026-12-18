import { describe, expect, it } from 'vitest';
import { buildPageText, cleanText, hitTest, isOnText, rangeRects, wordAt, type RawRun } from './pageText';

// A 400 x 600 pt page with two lines; the first line is split into two runs.
const runs: RawRun[] = [
  { str: 'Figures are', x: 50, baseline: 100, width: 110, height: 10, hasEOL: false },
  { str: 'often clear', x: 165, baseline: 100, width: 110, height: 10, hasEOL: true },
  { str: 'statements of', x: 50, baseline: 115, width: 130, height: 10, hasEOL: false },
  { str: 'results.', x: 185, baseline: 115, width: 80, height: 10, hasEOL: true },
];
const pt = buildPageText(runs, 400, 600);

describe('page text', () => {
  it('joins runs with spaces and lines with line breaks', () => {
    expect(pt.text).toBe('Figures are often clear\nstatements of results.\n');
    expect(pt.boxes.length).toBe(pt.text.length * 4);
  });

  it('finds the character under a point, and the nearest one beside a line', () => {
    // "o" of "often" starts at x=165pt.
    const i = hitTest(pt, 166 / 400, 96 / 600)!;
    expect(pt.text.slice(i, i + 5)).toBe('often');
    expect(hitTest(pt, 390 / 400, 96 / 600)).toBeNull();
    const end = hitTest(pt, 390 / 400, 96 / 600, true)!;
    expect(pt.text.slice(0, end)).toBe('Figures are often clear');
    expect(isOnText(pt, 60 / 400, 96 / 600)).toBe(true);
    expect(isOnText(pt, 60 / 400, 300 / 600)).toBe(false);
  });

  it('splits a run by measured glyph widths when given', () => {
    const t = buildPageText([{ str: 'iW', x: 0, baseline: 10, width: 40, height: 10, hasEOL: false, weights: [1, 3] }], 100, 100);
    expect(t.boxes[2]).toBeCloseTo(0.1); // "i" is 10 of 40 pt wide
    expect(t.boxes[4]).toBeCloseTo(0.1); // "W" starts at 10 pt
    expect(t.boxes[6]).toBeCloseTo(0.3);
  });

  it('expands to whole words', () => {
    const i = pt.text.indexOf('ofte') + 2;
    const [s, e] = wordAt(pt.text, i);
    expect(pt.text.slice(s, e)).toBe('often');
  });

  it('makes one rectangle per line', () => {
    const start = pt.text.indexOf('clear');
    const end = pt.text.indexOf('of results') + 2;
    const rects = rangeRects(pt, start, end);
    expect(rects).toHaveLength(2);
    expect(rects[0]!.y).toBeLessThan(rects[1]!.y);
    expect(rects[1]!.x).toBeCloseTo(50 / 400, 5);
  });

  it('cleans text for copying and quoting', () => {
    expect(cleanText('a well-\nknown fact\nabout  things')).toBe('a wellknown fact about things');
  });
});
