/**
 * Drawing highlights, underlines and strike-throughs onto a page image.
 *
 * Annotations are painted into the page bitmap itself, so they curl with
 * the page during a turn and appear in the zoomed view, with no separate
 * overlay to keep in sync.
 */
import type { HighlightColor } from '../core-bridge/generated/HighlightColor';
import type { HighlightStyle } from '../core-bridge/generated/HighlightStyle';
import type { PageRect } from '../core-bridge/generated/PageRect';
import { FULL_PAGE, type Crop } from './crop';

export interface Decoration {
  style: HighlightStyle;
  color: HighlightColor;
  rects: PageRect[];
}

/** Marker colours (multiplied over the page, so ink stays dark). */
export const MARKER: Record<HighlightColor, string> = {
  yellow: '#ffe066',
  green: '#a9e5a0',
  blue: '#a5d8ff',
  pink: '#ffb3d9',
  purple: '#d0bfff',
};

/** Stronger versions for lines (underline, strike-through) and UI chips. */
export const INK: Record<HighlightColor, string> = {
  yellow: '#d9a400',
  green: '#2f9e44',
  blue: '#1c7ed6',
  pink: '#d6336c',
  purple: '#7048e8',
};

/**
 * Paint `decorations` for a page drawn at `pageWidth` × `pageHeight` device
 * pixels, whose top-left corner is at (-offsetX, -offsetY) in the canvas
 * (offsets are used when only a region of the page is drawn, as when zoomed).
 */
export function paintDecorations(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  decorations: readonly Decoration[],
  pageWidth: number,
  pageHeight: number,
  offsetX = 0,
  offsetY = 0,
): void {
  ctx.save();
  for (const d of decorations) {
    for (const r of d.rects) {
      const x = r.x * pageWidth - offsetX;
      const y = r.y * pageHeight - offsetY;
      const w = r.w * pageWidth;
      const h = r.h * pageHeight;
      if (d.style === 'highlight') {
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = MARKER[d.color];
        ctx.fillRect(x - h * 0.08, y + h * 0.02, w + h * 0.16, h * 0.98);
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = INK[d.color];
        const t = Math.max(1.5, h * 0.075);
        const lineY = d.style === 'underline' ? y + h * 0.9 : y + h * 0.5;
        ctx.fillRect(x, lineY - t / 2, w, t);
      }
    }
  }
  ctx.restore();
}

/** A copy of `bitmap` with the decorations painted on it. */
export async function decorateBitmap(
  bitmap: ImageBitmap,
  decorations: readonly Decoration[],
  crop: Crop = FULL_PAGE,
): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  // The bitmap may be a cropped region: paint in full-page coordinates.
  const pageW = bitmap.width / crop.w;
  const pageH = bitmap.height / crop.h;
  paintDecorations(ctx, decorations, pageW, pageH, crop.x * pageW, crop.y * pageH);
  const out = await createImageBitmap(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return out;
}
