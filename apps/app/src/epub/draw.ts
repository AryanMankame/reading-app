/** Drawing an EPUB page, and finding where its letters are. */
import type { PageText } from '../reader/pageText';
import type { Measure } from './lines';
import type { EpubPage, PageStyle } from './typeset';

/** Dark ink on white: themes are applied to the bitmap, as for PDFs. */
const INK = '#000';
const SOFT = '#4a4a4d';
const LINK = '#2438d6';
const CODE = '#f3f3f1';
const RULE = '#c9c9c5';

export type Pictures = ReadonlyMap<string, CanvasImageSource | null>;

/** Draw in page units; the caller sets the canvas scale. */
export function drawPage(g: CanvasRenderingContext2D, page: EpubPage, pictures: Pictures): void {
  for (const r of page.rects) {
    g.fillStyle = r.kind === 'code' ? CODE : RULE;
    g.fillRect(r.x, r.y, r.w, r.h);
  }
  g.textBaseline = 'alphabetic';
  let font = '';
  for (const l of page.lines) {
    for (const f of l.frags) {
      if (f.image) {
        const pic = pictures.get(f.image.href);
        if (pic) g.drawImage(pic, f.x, l.y + f.top, f.w, f.h);
        else missing(g, f.image.alt, f.x, l.y + f.top, f.w, f.h, f.font);
        font = '';
        continue;
      }
      if (f.font !== font) g.font = font = f.font;
      g.fillStyle = f.link ? LINK : f.soft ? SOFT : INK;
      g.fillText(f.text, f.x, l.y + f.base);
    }
  }
}

/** A picture we do not have: its description in a frame. */
function missing(g: CanvasRenderingContext2D, alt: string, x: number, y: number, w: number, h: number, font: string): void {
  g.strokeStyle = RULE;
  g.lineWidth = 1;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (!alt) return;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.font = font;
  g.fillStyle = SOFT;
  g.fillText(alt, x + 6, y + Math.min(h * 0.7, 24));
  g.restore();
}

/** The page's text with a box for each UTF-16 unit, as fractions of the page. */
export function pageBoxes(text: string, page: EpubPage, st: PageStyle, measure: Measure): PageText {
  const slice = text.slice(page.start, page.end);
  const boxes = new Float32Array(slice.length * 4);
  const put = (offset: number, x: number, y: number, w: number, h: number) => {
    const i = (offset - page.start) * 4;
    boxes[i] = x / st.pageW;
    boxes[i + 1] = y / st.pageH;
    boxes[i + 2] = w / st.pageW;
    boxes[i + 3] = h / st.pageH;
  };
  for (const l of page.lines) {
    let prev: { end: number; x: number; base: number } | null = null;
    for (const f of l.frags) {
      if (f.start < 0) continue;
      const top = l.y + f.top;
      // Spaces between two pieces of a line (they differ in font).
      if (prev && prev.base === f.base && f.start > prev.end) {
        const w = (f.x - prev.x) / (f.start - prev.end);
        for (let k = prev.end; k < f.start; k++) put(k, prev.x + (k - prev.end) * w, top, w, f.h);
      }
      let x = 0;
      for (let k = 0; k < f.text.length; k++) {
        // Measured from the start each time, so kerning and joined letters count.
        const to = k === f.text.length - 1 ? f.w : Math.min(f.w, measure(f.font, f.text.slice(0, k + 1)));
        put(f.start + k, f.x + x, top, Math.max(0, to - x), f.h);
        x = Math.max(x, to);
      }
      prev = { end: f.start + f.text.length, x: f.x + f.w, base: f.base };
    }
  }
  return { text: slice, boxes };
}
