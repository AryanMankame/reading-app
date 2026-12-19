/**
 * Trim margins: show only the part of the page that has content, so the text
 * fills the screen. One crop for the whole book (pages keep one size, so the
 * text size does not jump between pages), found from the parser's blocks.
 *
 * Everything else in the reader keeps working in fractions of the full page;
 * the crop only changes how a page maps onto the screen.
 */
import type { Block } from '../core-bridge/generated/Block';

/** A region of the page as fractions of its width and height. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_PAGE: Crop = { x: 0, y: 0, w: 1, h: 1 };

/** White space kept around the content, as a fraction of the page width. */
const PAD = 0.035;
/** A page whose content covers this much of it in both directions is full-bleed (a cover, a full-page image). */
const FULL_BLEED = 0.9;
/** Not worth trimming if the crop keeps this much of the page area. */
const KEEP_IF_ABOVE = 0.9;

/**
 * The book's crop: the union of every page's content box, ignoring pages
 * that are full-bleed images or empty, plus a little padding. Null when
 * trimming would gain little.
 */
export function contentCrop(blocks: readonly Block[]): Crop | null {
  const boxes = new Map<number, { x0: number; y0: number; x1: number; y1: number }>();
  for (const b of blocks) {
    const r = b.bbox;
    if (!(r.w > 0 && r.h > 0)) continue;
    const box = boxes.get(b.page);
    const x1 = r.x + r.w;
    const y1 = r.y + r.h;
    if (!box) boxes.set(b.page, { x0: r.x, y0: r.y, x1, y1 });
    else {
      box.x0 = Math.min(box.x0, r.x);
      box.y0 = Math.min(box.y0, r.y);
      box.x1 = Math.max(box.x1, x1);
      box.y1 = Math.max(box.y1, y1);
    }
  }
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  for (const b of boxes.values()) {
    if (b.x1 - b.x0 >= FULL_BLEED && b.y1 - b.y0 >= FULL_BLEED) continue;
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x1);
    y1 = Math.max(y1, b.y1);
  }
  if (x1 <= x0 || y1 <= y0) return null;
  const crop = {
    x: Math.max(0, x0 - PAD),
    y: Math.max(0, y0 - PAD),
    w: 0,
    h: 0,
  };
  crop.w = Math.min(1, x1 + PAD) - crop.x;
  crop.h = Math.min(1, y1 + PAD) - crop.y;
  if (crop.w * crop.h > KEEP_IF_ABOVE) return null;
  return crop;
}

/**
 * Where the full page lies on screen when its crop is shown in `visible`
 * (it extends past the visible rectangle by the trimmed margins).
 */
export function fullPageRect(
  visible: { x: number; y: number; w: number; h: number },
  crop: Crop,
): { x: number; y: number; w: number; h: number } {
  const w = visible.w / crop.w;
  const h = visible.h / crop.h;
  return { x: visible.x - crop.x * w, y: visible.y - crop.y * h, w, h };
}
