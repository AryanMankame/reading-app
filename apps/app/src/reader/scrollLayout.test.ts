import { describe, expect, it } from 'vitest';
import { anchorAt, currentPage, MAX_PAGE_W, scrollLayout, scrollTopFor, visiblePages } from './scrollLayout';

const shapes = {
  phone: scrollLayout(390, 844, 0.64, 40),
  laptop: scrollLayout(1280, 800, 0.64, 40),
  'slides on a phone': scrollLayout(390, 844, 16 / 9, 40),
  'one page': scrollLayout(390, 844, 0.64, 1),
};

describe.each(Object.entries(shapes))('scroll layout: %s', (_name, l) => {
  it('jumping to any page makes it the current page, and it is visible', () => {
    for (let p = 0; p < l.pageCount; p++) {
      const top = scrollTopFor(l, p);
      expect(currentPage(l, top)).toBe(p);
      expect(visiblePages(l, top)).toContain(p);
    }
  });

  it('scrolling down never goes back a page, and shows only a few pages', () => {
    let last = 0;
    for (let y = 0; y <= scrollTopFor(l, l.pageCount - 1); y += 37) {
      const p = currentPage(l, y);
      expect(p).toBeGreaterThanOrEqual(last);
      expect(visiblePages(l, y)).toContain(p);
      expect(visiblePages(l, y).length).toBeLessThanOrEqual(Math.ceil(l.viewH / l.pageH) + 1);
      last = p;
    }
  });
});

it('keeps the place when the page size changes (margins trimmed, screen turned)', () => {
  const before = shapes.phone;
  const after = scrollLayout(844, 390, 0.77, 40);
  const spot = anchorAt(before, scrollTopFor(before, 12, 0.4));
  expect(spot.page).toBe(12);
  expect(spot.frac).toBeCloseTo(0.4);
  const back = anchorAt(after, scrollTopFor(after, spot.page, spot.frac));
  expect(back.page).toBe(12);
  expect(back.frac).toBeCloseTo(0.4);
});

it('pages fill a phone and stop growing on a wide screen', () => {
  expect(shapes.phone.pageW).toBe(390);
  expect(shapes.laptop.pageW).toBe(MAX_PAGE_W);
});
