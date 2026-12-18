/**
 * Fallback renderer for browsers without WebGL2: a CSS 3D fold.
 *
 * The turning page rotates around the spine like a stiff card. It has no
 * curl, but it keeps the same interaction (drag, release, tap) so the app
 * works everywhere.
 */
import type { TurnFrame } from '../controller';
import type { EngineOptions, PageSize } from '../types';
import type { PageBitmaps, Renderer, RenderStats } from './types';

export class CssRenderer implements Renderer {
  readonly kind = 'css' as const;
  private readonly stage: HTMLDivElement;
  private readonly under: HTMLCanvasElement;
  private readonly sheet: HTMLCanvasElement;
  private readonly shade: HTMLDivElement;
  private drawn = new WeakMap<HTMLCanvasElement, ImageBitmap | null>();
  private size: PageSize = { width: 1, height: 1 };
  private pixelRatio = 1;

  constructor(host: HTMLElement) {
    this.stage = document.createElement('div');
    Object.assign(this.stage.style, {
      position: 'absolute',
      inset: '0',
      perspective: '2000px',
      overflow: 'hidden',
    });
    this.under = this.makeCanvas();
    this.sheet = this.makeCanvas();
    Object.assign(this.sheet.style, { transformOrigin: '0 50%', backfaceVisibility: 'hidden' });
    this.shade = document.createElement('div');
    Object.assign(this.shade.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    this.stage.append(this.under, this.sheet, this.shade);
    host.append(this.stage);
  }

  private makeCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    Object.assign(c.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
    return c;
  }

  resize(size: PageSize, pixelRatio: number): void {
    this.size = size;
    this.pixelRatio = pixelRatio;
    for (const c of [this.under, this.sheet]) {
      c.width = Math.max(1, Math.round(size.width * pixelRatio));
      c.height = Math.max(1, Math.round(size.height * pixelRatio));
      this.drawn.set(c, null);
    }
  }

  sync(): void {
    // Nothing to upload: bitmaps are drawn into the canvases on demand.
  }

  private paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap | null): void {
    if (this.drawn.get(canvas) === bitmap) return;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#f6f0e4';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (bitmap) ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    this.drawn.set(canvas, bitmap);
  }

  render(pages: PageBitmaps, frame: TurnFrame | null, _o: EngineOptions): void {
    if (!frame) {
      this.paint(this.under, pages.current);
      this.sheet.style.visibility = 'hidden';
      this.shade.style.background = 'none';
      return;
    }
    const forward = frame.dir === 'forward';
    this.paint(this.under, forward ? pages.next : pages.current);
    this.paint(this.sheet, forward ? pages.current : pages.previous);
    this.sheet.style.visibility = 'visible';
    if (frame.kind === 'slide') {
      this.sheet.style.transform = `translateX(${frame.offset}px)`;
      this.shade.style.background = 'none';
      return;
    }
    const progress = frame.curl.progress;
    this.sheet.style.transform = `rotateY(${-180 * progress}deg)`;
    const a = (0.35 * Math.sin(Math.PI * progress)).toFixed(3);
    this.shade.style.background = `linear-gradient(to left, rgba(0,0,0,${a}), rgba(0,0,0,0) 60%)`;
  }

  stats(): RenderStats {
    return { lastUploadMs: 0, textures: 0 };
  }

  destroy(): void {
    this.stage.remove();
    void this.size;
    void this.pixelRatio;
  }
}
