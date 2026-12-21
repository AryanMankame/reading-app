/**
 * Fallback renderer for browsers without WebGL2: a CSS 3D fold.
 *
 * The turning page rotates around the spine like a stiff card. It has no
 * curl, but it keeps the same interaction (drag, release, tap) and layouts,
 * so the app works everywhere.
 */
import type { TurnFrame } from '../controller';
import type { EngineOptions, PageSize } from '../types';
import { rolesFor, type PageViews, type Renderer, type RenderStats, type ViewLayout } from './types';

const CSS_FILTERS = {
  none: 'none',
  sepia: 'sepia(0.45) brightness(0.97)',
  dark: 'invert(0.88) hue-rotate(180deg)',
} as const;

export class CssRenderer implements Renderer {
  readonly kind = 'css' as const;
  private readonly stage: HTMLDivElement;
  private readonly left: HTMLCanvasElement;
  private readonly right: HTMLCanvasElement;
  private readonly sheet: HTMLCanvasElement;
  private readonly shade: HTMLDivElement;
  private drawn = new WeakMap<HTMLCanvasElement, ImageBitmap | null>();
  private pixelRatio = 1;

  constructor(host: HTMLElement) {
    this.stage = document.createElement('div');
    Object.assign(this.stage.style, { position: 'absolute', inset: '0', perspective: '2400px', overflow: 'hidden' });
    this.left = this.makeCanvas();
    this.right = this.makeCanvas();
    this.sheet = this.makeCanvas();
    this.sheet.style.backfaceVisibility = 'hidden';
    this.shade = document.createElement('div');
    Object.assign(this.shade.style, { position: 'absolute', pointerEvents: 'none' });
    this.stage.append(this.left, this.right, this.sheet, this.shade);
    host.append(this.stage);
  }

  private makeCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.style.position = 'absolute';
    return c;
  }

  resize(_size: PageSize, pixelRatio: number): void {
    this.pixelRatio = pixelRatio;
  }

  sync(): void {
    // Nothing to upload: bitmaps are drawn into the canvases on demand.
  }

  private place(c: HTMLCanvasElement | HTMLDivElement, x: number, y: number, w: number, h: number): void {
    Object.assign(c.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    if (c instanceof HTMLCanvasElement) {
      const cw = Math.max(1, Math.round(w * this.pixelRatio));
      const ch = Math.max(1, Math.round(h * this.pixelRatio));
      if (c.width !== cw || c.height !== ch) {
        c.width = cw;
        c.height = ch;
        this.drawn.set(c, null);
      }
    }
  }

  private paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap | null): void {
    canvas.style.visibility = bitmap ? 'visible' : 'hidden';
    if (!bitmap || this.drawn.get(canvas) === bitmap) return;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    this.drawn.set(canvas, bitmap);
  }

  render(views: PageViews, frame: TurnFrame | null, layout: ViewLayout, o: EngineOptions): void {
    const [r, g, b] = o.look.background.map((v) => Math.round(v * 255));
    this.stage.style.background = `rgb(${r} ${g} ${b})`;
    this.stage.style.filter = CSS_FILTERS[o.look.filter];
    const { page, spineX, top } = layout;
    const spread = layout.kind === 'spread';
    this.place(this.right, spineX, top, page.width, page.height);
    this.place(this.left, spineX - page.width, top, page.width, page.height);
    this.left.style.display = spread ? 'block' : 'none';

    if (!frame) {
      this.paint(this.right, (spread ? views.current[1] : views.current[0]) ?? null);
      if (spread) this.paint(this.left, views.current[0] ?? null);
      this.sheet.style.visibility = 'hidden';
      this.shade.style.background = 'none';
      return;
    }

    const roles = rolesFor(views, frame, layout)!;
    const flip = frame.flip;
    // Pages at rest during the turn.
    if (spread) {
      this.paint(flip ? this.left : this.right, roles.under);
      this.paint(flip ? this.right : this.left, roles.opposite);
    } else {
      this.paint(this.right, roles.under);
    }
    this.place(this.sheet, flip ? spineX - page.width : spineX, top, page.width, page.height);
    this.drawn.set(this.sheet, null);
    this.paint(this.sheet, roles.sheet);
    this.sheet.style.transformOrigin = flip ? '100% 50%' : '0 50%';
    if (frame.kind === 'slide') {
      const vertical = o.axis === 'vertical' && !spread;
      this.sheet.style.transform = vertical ? `translateY(${frame.offset}px)` : `translateX(${(flip ? -1 : 1) * frame.offset}px)`;
      this.shade.style.background = 'none';
      return;
    }
    const p = frame.curl.progress;
    this.sheet.style.transform = `rotateY(${(flip ? 180 : -180) * p}deg)`;
    this.place(this.shade, spread ? spineX - page.width : spineX, top, spread ? page.width * 2 : page.width, page.height);
    const a = (0.35 * Math.sin(Math.PI * p)).toFixed(3);
    this.shade.style.background = `linear-gradient(to ${flip ? 'right' : 'left'}, rgba(0,0,0,${a}), rgba(0,0,0,0) 60%)`;
  }

  stats(): RenderStats {
    return { lastUploadMs: 0, textures: 0 };
  }

  destroy(): void {
    this.stage.remove();
  }
}
