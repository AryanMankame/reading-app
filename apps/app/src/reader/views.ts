/** Which pages make up a view, in single-page and two-page (spread) layout. */

export type ReaderLayout = 'single' | 'spread';

/** First page of the view containing `page`. Spreads pair pages (1,2), (3,4)... */
export function viewStart(page: number, layout: ReaderLayout): number {
  return layout === 'spread' ? page - (page % 2) : page;
}

/** Page indices shown in the view starting at `start` (null where past the end). */
export function viewPages(start: number, layout: ReaderLayout, pageCount: number): (number | null)[] {
  if (layout === 'single') return [start];
  return [start, start + 1 < pageCount ? start + 1 : null];
}

export function nextViewStart(start: number, layout: ReaderLayout, pageCount: number): number | null {
  const next = start + (layout === 'spread' ? 2 : 1);
  return next < pageCount ? next : null;
}

export function previousViewStart(start: number, layout: ReaderLayout): number | null {
  const prev = start - (layout === 'spread' ? 2 : 1);
  return prev >= 0 ? prev : null;
}

/** "12 / 340" or "12–13 / 340" (1-based, for people). */
export function viewLabel(start: number, layout: ReaderLayout, pageCount: number): string {
  const pages = viewPages(start, layout, pageCount).filter((p): p is number => p !== null);
  const first = pages[0]! + 1;
  const last = pages.at(-1)! + 1;
  return `${first === last ? first : `${first}–${last}`} / ${pageCount}`;
}

/** Spread when the screen is clearly wider than two pages need. */
export function autoLayout(width: number, height: number, pageAspect: number, pageCount: number): ReaderLayout {
  if (pageCount < 2 || width < 700) return 'single';
  return width / height >= pageAspect * 1.6 ? 'spread' : 'single';
}
