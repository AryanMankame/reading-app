/**
 * Zoomed view of one page, shown over the page-turn canvas.
 *
 * While the fingers move, the already-rendered page bitmap is scaled with a
 * CSS transform (cheap, follows the fingers immediately). When they stop,
 * just the visible part of the page is rendered again by PDF.js at full
 * resolution and laid on top, so text is sharp at any zoom without ever
 * rendering a huge page.
 */
import { clampZoom, type Box, type ZoomState } from './zoom';

export type RegionRenderer = (
  page: number,
  devicePxPerCssPx: number,
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
  signal: AbortSignal,
) => Promise<ImageBitmap>;

const MAX_SHARP_PIXELS = 4096 * 4096;

export class ZoomLayer {
  readonly el: HTMLDivElement;
  private readonly base: HTMLCanvasElement;
  private readonly sharp: HTMLCanvasElement;
  private z: ZoomState = { scale: 1, origin: { x: 0, y: 0 } };
  private page = 0;
  private pageBox: Box = { width: 1, height: 1 };
  private settleTimer = 0;
  private abort: AbortController | null = null;
  active = false;

  constructor(
    container: HTMLElement,
    private readonly renderRegion: RegionRenderer,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'zoom-layer';
    this.el.setAttribute('data-testid', 'zoom-layer');
    this.base = document.createElement('canvas');
    this.base.className = 'zoom-base';
    this.sharp = document.createElement('canvas');
    this.sharp.className = 'zoom-sharp';
    this.el.append(this.base, this.sharp);
    this.el.hidden = true;
    container.append(this.el);
  }

  get state(): ZoomState {
    return this.z;
  }

  get pageIndex(): number {
    return this.page;
  }

  get box(): Box {
    return this.pageBox;
  }

  get viewport(): Box {
    return { width: this.el.clientWidth || 1, height: this.el.clientHeight || 1 };
  }

  /** Show `page` (its current bitmap) at `rect` in the container, unzoomed. */
  enter(page: number, bitmap: ImageBitmap | null, rect: { x: number; y: number; width: number; height: number }, cssFilter: string): void {
    this.page = page;
    this.pageBox = { width: rect.width, height: rect.height };
    this.el.hidden = false;
    this.el.style.filter = cssFilter;
    this.active = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.base.width = Math.max(1, Math.round(rect.width * dpr));
    this.base.height = Math.max(1, Math.round(rect.height * dpr));
    this.base.style.width = `${rect.width}px`;
    this.base.style.height = `${rect.height}px`;
    const ctx = this.base.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    if (bitmap) ctx.drawImage(bitmap, 0, 0, this.base.width, this.base.height);
    this.set({ scale: 1, origin: { x: rect.x, y: rect.y } }, false);
  }

  /** Move/scale immediately (during a gesture). The sharp layer is hidden until it settles. */
  set(z: ZoomState, settleLater = true): void {
    this.z = z;
    this.base.style.transform = `translate(${z.origin.x}px, ${z.origin.y}px) scale(${z.scale})`;
    this.sharp.style.visibility = 'hidden';
    this.abort?.abort();
    window.clearTimeout(this.settleTimer);
    if (settleLater) this.settleTimer = window.setTimeout(() => this.settle(), 160);
  }

  /** Snap into bounds and render the visible part sharply. */
  settle(): void {
    const z = clampZoom(this.z, this.pageBox, this.viewport);
    this.z = z;
    this.base.style.transform = `translate(${z.origin.x}px, ${z.origin.y}px) scale(${z.scale})`;
    if (z.scale <= 1.01) return;
    const vp = this.viewport;
    const x0 = Math.max(0, z.origin.x);
    const y0 = Math.max(0, z.origin.y);
    const x1 = Math.min(vp.width, z.origin.x + this.pageBox.width * z.scale);
    const y1 = Math.min(vp.height, z.origin.y + this.pageBox.height * z.scale);
    if (x1 <= x0 || y1 <= y0) return;
    let dpr = Math.min(window.devicePixelRatio || 1, 3);
    const area = (x1 - x0) * (y1 - y0) * dpr * dpr;
    if (area > MAX_SHARP_PIXELS) dpr *= Math.sqrt(MAX_SHARP_PIXELS / area);
    const abort = new AbortController();
    this.abort = abort;
    const snapshot = this.z;
    this.renderRegion(
      this.page,
      z.scale * dpr,
      (x0 - z.origin.x) * dpr,
      (y0 - z.origin.y) * dpr,
      (x1 - x0) * dpr,
      (y1 - y0) * dpr,
      abort.signal,
    )
      .then((bitmap) => {
        if (abort.signal.aborted || this.z !== snapshot || !this.active) {
          bitmap.close();
          return;
        }
        this.sharp.width = bitmap.width;
        this.sharp.height = bitmap.height;
        this.sharp.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        Object.assign(this.sharp.style, {
          left: `${x0}px`,
          top: `${y0}px`,
          width: `${x1 - x0}px`,
          height: `${y1 - y0}px`,
          visibility: 'visible',
        });
      })
      .catch(() => undefined);
  }

  exit(): void {
    this.active = false;
    this.abort?.abort();
    window.clearTimeout(this.settleTimer);
    this.el.hidden = true;
    this.sharp.width = 0;
    this.sharp.height = 0;
    this.base.width = 0;
    this.base.height = 0;
  }

  destroy(): void {
    this.exit();
    this.el.remove();
  }
}
