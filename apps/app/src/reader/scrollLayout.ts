/**
 * Where pages lie in Scroll mode: one column, every page the same size.
 * Pure arithmetic (no DOM), so a book of any length costs nothing to lay out.
 */
export interface ScrollLayout {
  pageCount: number;
  /** Size of one page as shown, and the size of the scrolling window. */
  pageW: number;
  pageH: number;
  viewW: number;
  viewH: number;
}

/** Space between pages. */
export const GAP = 16;
/** A page jumped to stops this far down, clear of the top bar. */
export const TOP = 60;
/** Lines longer than this are tiring to read, so pages stop growing. */
export const MAX_PAGE_W = 820;

export function scrollLayout(viewW: number, viewH: number, aspect: number, pageCount: number): ScrollLayout {
  const pageW = Math.max(1, Math.min(MAX_PAGE_W, viewW));
  return { pageCount, pageW, pageH: Math.max(1, pageW / aspect), viewW, viewH };
}

export const pageLeft = (l: ScrollLayout) => (l.viewW - l.pageW) / 2;
export const pageTop = (l: ScrollLayout, page: number) => TOP + page * (l.pageH + GAP);

/** Total height, with room after the last page so it can also reach the top. */
export const contentHeight = (l: ScrollLayout) =>
  pageTop(l, l.pageCount) - GAP + Math.max(96, l.viewH - TOP - l.pageH);

const clampPage = (l: ScrollLayout, p: number) => Math.min(l.pageCount - 1, Math.max(0, p));

/** The scroll position that puts `frac` (0..1 down the page) at `at` px from the top of the window. */
export const scrollTopFor = (l: ScrollLayout, page: number, frac = 0, at = TOP) =>
  Math.min(Math.max(0, contentHeight(l) - l.viewH), Math.max(0, pageTop(l, clampPage(l, page)) + frac * l.pageH - at));

/** Pages at least partly inside the window. */
export function visiblePages(l: ScrollLayout, scrollTop: number): number[] {
  const step = l.pageH + GAP;
  const first = clampPage(l, Math.floor((scrollTop - TOP + GAP) / step));
  const last = clampPage(l, Math.floor((scrollTop + l.viewH - TOP - 0.5) / step));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/**
 * The page being read: the one crossing the middle of the window, or, for
 * pages shorter than that, the middle of a page that was just jumped to.
 */
export function currentPage(l: ScrollLayout, scrollTop: number): number {
  const probe = TOP + Math.min((l.viewH - TOP) / 2, l.pageH / 2);
  return clampPage(l, Math.floor((scrollTop + probe - TOP + GAP / 2) / (l.pageH + GAP)));
}

/** The spot at the top of the window, to come back to after the layout changes. */
export function anchorAt(l: ScrollLayout, scrollTop: number): { page: number; frac: number } {
  const page = clampPage(l, Math.floor((scrollTop + GAP) / (l.pageH + GAP)));
  return { page, frac: (scrollTop + TOP - pageTop(l, page)) / l.pageH };
}
