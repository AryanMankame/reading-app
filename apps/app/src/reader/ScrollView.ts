/**
 * Scroll mode: the book as one column, moved by the browser's own scrolling
 * (so momentum and overscroll feel native). Only pages near the window have
 * a canvas; everything else is empty height.
 */
import type { Theme } from '../app/settings';
import {
  anchorAt,
  contentHeight,
  currentPage,
  pageLeft,
  pageTop,
  scrollLayout,
  scrollTopFor,
  visiblePages,
  type ScrollLayout,
} from './scrollLayout';

/** Canvases kept above and below the visible pages. */
const AHEAD = 1;
const GLIDE_MS = 260;

interface Slot {
  canvas: HTMLCanvasElement;
  bitmap: ImageBitmap | null;
  theme: Theme;
}

export class ScrollView {
  active = false;
  /** Called at most once per frame while scrolling. `byUser` is false for jumps. */
  onScroll: ((byUser: boolean) => void) | null = null;
  /** When the content last moved (to tell a tap from a touch that stops a fling). */
  movedAt = 0;
  private layout: ScrollLayout = scrollLayout(1, 1, 1, 1);
  private readonly content = document.createElement('div');
  private readonly slots = new Map<number, Slot>();
  private frame = 0;
  private jumpedTo: number | null = null;
  private glide: { to: number; frame: number } | null = null;

  constructor(private readonly el: HTMLElement) {
    this.content.className = 'scroll-content';
    el.append(this.content);
    el.addEventListener('scroll', this.handleScroll, { passive: true });
    // A hand on the page takes over from the keyboard's glide.
    el.addEventListener('wheel', this.stopGlide, { passive: true });
    el.addEventListener('pointerdown', this.stopGlide, { passive: true });
  }

  /**
   * Lay the book out for the current window, keeping the reading place.
   * `restart`: the pages themselves are new, so go to `startPage`.
   */
  show(aspect: number, pageCount: number, startPage: number, restart = false): void {
    const spot = this.active && !restart ? anchorAt(this.layout, this.el.scrollTop) : null;
    this.active = true;
    this.el.hidden = false;
    this.layout = scrollLayout(this.el.clientWidth || 1, this.el.clientHeight || 1, aspect, pageCount);
    this.content.style.height = `${contentHeight(this.layout)}px`;
    for (const [page, s] of this.slots) this.place(page, s.canvas);
    if (spot) this.jump(spot.page, spot.frac);
    else this.jump(startPage);
  }

  hide(): void {
    this.active = false;
    this.el.hidden = true;
    this.clear();
  }

  get pageWidth(): number {
    return this.layout.pageW;
  }
  get page(): number {
    return currentPage(this.layout, this.el.scrollTop);
  }
  get visible(): number[] {
    return visiblePages(this.layout, this.el.scrollTop);
  }

  /** Visible pages with their rectangles in the window. */
  rects(): { page: number; x: number; y: number; w: number; h: number }[] {
    const l = this.layout;
    const top = this.el.scrollTop;
    return this.visible.map((page) => ({ page, x: pageLeft(l), y: pageTop(l, page) - top, w: l.pageW, h: l.pageH }));
  }

  /** Bring a page (or the spot `frac` of the way down it) into view. */
  jump(page: number, frac = 0, centred = false): void {
    const top = scrollTopFor(this.layout, page, frac, centred ? this.layout.viewH * 0.35 : undefined);
    // Stop a glide or a fling first, or it carries on from the new place.
    this.stopGlide();
    this.el.style.overflowY = 'hidden';
    void this.el.scrollTop;
    this.el.style.overflowY = '';
    this.el.scrollTop = top;
    this.jumpedTo = this.el.scrollTop;
  }

  /** Keyboard: move by a number of pixels, or glide by most of a screen. */
  scrollBy(amount: number | 'screen' | '-screen'): void {
    // From where the last glide was heading, so quick presses add up.
    const from = this.el.scrollTop;
    const base = this.glide?.to ?? from;
    this.stopGlide();
    if (typeof amount === 'number' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const by = typeof amount === 'number' ? amount : this.screenStep(amount);
      this.el.scrollTop = base + by;
      return;
    }
    // Our own animation: the browser's smooth scrolling cannot be stopped
    // reliably, and a jump during it would land a few pixels off.
    const max = this.el.scrollHeight - this.el.clientHeight;
    const to = Math.min(max, Math.max(0, base + this.screenStep(amount)));
    const glide = { to, frame: 0 };
    let t0 = 0;
    const step = (now: number) => {
      t0 ||= now;
      const u = Math.min(1, (now - t0) / GLIDE_MS);
      this.el.scrollTop = from + (to - from) * (1 - (1 - u) ** 3);
      if (u < 1) glide.frame = requestAnimationFrame(step);
      else this.glide = null;
    };
    glide.frame = requestAnimationFrame(step);
    this.glide = glide;
  }

  private screenStep(dir: 'screen' | '-screen'): number {
    return (dir === 'screen' ? 0.85 : -0.85) * this.layout.viewH;
  }

  private stopGlide = () => {
    if (this.glide) cancelAnimationFrame(this.glide.frame);
    this.glide = null;
  };

  /** Put the rendered pages on screen; drop canvases that are far away. */
  draw(peek: (page: number) => ImageBitmap | undefined, theme: Theme): void {
    const vis = this.visible;
    const lo = Math.max(0, vis[0]! - AHEAD);
    const hi = Math.min(this.layout.pageCount - 1, vis.at(-1)! + AHEAD);
    for (const [page, s] of this.slots) {
      if (page < lo || page > hi) this.remove(page, s);
    }
    for (let page = lo; page <= hi; page++) {
      const bitmap = peek(page) ?? null;
      let s = this.slots.get(page);
      if (!s) {
        const canvas = document.createElement('canvas');
        canvas.className = 'scroll-page';
        canvas.dataset.page = String(page + 1);
        this.place(page, canvas);
        this.content.append(canvas);
        s = { canvas, bitmap: null, theme };
        this.slots.set(page, s);
      }
      // Keep the old picture until the new one is there: no white flash.
      if (!bitmap || (s.bitmap === bitmap && s.theme === theme)) continue;
      paintPage(s.canvas, bitmap, theme);
      s.bitmap = bitmap;
      s.theme = theme;
    }
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.stopGlide();
    this.el.removeEventListener('scroll', this.handleScroll);
    this.el.removeEventListener('wheel', this.stopGlide);
    this.el.removeEventListener('pointerdown', this.stopGlide);
    this.clear();
    this.content.remove();
  }

  private handleScroll = () => {
    if (!this.active) return;
    this.movedAt = performance.now();
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.active) return;
      const byUser = this.jumpedTo === null || Math.abs(this.el.scrollTop - this.jumpedTo) > 1;
      this.jumpedTo = null;
      this.onScroll?.(byUser);
    });
  };

  private place(page: number, canvas: HTMLCanvasElement): void {
    const l = this.layout;
    Object.assign(canvas.style, {
      left: `${pageLeft(l)}px`,
      top: `${pageTop(l, page)}px`,
      width: `${l.pageW}px`,
      height: `${l.pageH}px`,
    });
  }

  private remove(page: number, s: Slot): void {
    s.canvas.width = 0; // frees the memory now, not at the next collection
    s.canvas.remove();
    this.slots.delete(page);
  }

  private clear(): void {
    for (const [page, s] of this.slots) this.remove(page, s);
  }
}

/**
 * Draw a page in the theme's colours, as the page-turn shader does
 * (common.glsl), with canvas blending: done once per page, so scrolling
 * itself costs nothing.
 */
function paintPage(canvas: HTMLCanvasElement, bitmap: ImageBitmap, theme: Theme): void {
  const w = (canvas.width = bitmap.width);
  const h = (canvas.height = bitmap.height);
  const ctx = canvas.getContext('2d')!;
  const fill = (op: GlobalCompositeOperation, r: number, g: number, b: number) => {
    ctx.globalCompositeOperation = op;
    ctx.fillStyle = `rgb(${r * 255} ${g * 255} ${b * 255})`;
    ctx.fillRect(0, 0, w, h);
  };
  ctx.drawImage(bitmap, 0, 0);
  if (theme === 'sepia') {
    // black..white -> brown ink..cream paper: scale, then lift.
    fill('multiply', 0.717, 0.755, 0.747);
    fill('lighter', 0.24, 0.17, 0.1);
  } else if (theme === 'dark') {
    // Invert, then take hue and saturation back from the original, so a
    // red figure stays red; then paper -> 0.13, ink -> 0.86, slightly warm.
    fill('difference', 1, 1, 1);
    ctx.globalCompositeOperation = 'color';
    ctx.drawImage(bitmap, 0, 0);
    fill('multiply', 0.73, 0.708, 0.672);
    fill('lighter', 0.13, 0.126, 0.12);
  }
  ctx.globalCompositeOperation = 'source-over';
}
