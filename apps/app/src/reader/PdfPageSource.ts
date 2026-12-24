/**
 * Keeps the pages around the reading position rendered, and only those.
 *
 * - Renders one page at a time, nearest to the current view first.
 * - Pages further than `radius` from the view are released (bitmap.close()),
 *   so memory stays flat however long the book is.
 * - A render that is no longer wanted (the reader jumped away) is cancelled.
 * - `paused` holds new renders back while a page is turning.
 * - A decorator paints annotations onto pages that have any; the plain
 *   render is kept, so changing an annotation only repaints, never
 *   re-renders the PDF.
 */
import { decorateBitmap, type Decoration } from './annotationPaint';
import { FULL_PAGE, type Crop } from './crop';
import type { BookDocument } from './BookDocument';

export class PdfPageSource {
  private ready = new Map<number, ImageBitmap>();
  private decorated = new Map<number, ImageBitmap>();
  private decorator: ((index: number) => readonly Decoration[]) | null = null;
  private decorateVersion = new Map<number, number>();
  private wanted: number[] = [];
  private inFlight: { index: number; controller: AbortController } | null = null;
  private target = { cssWidth: 0, pixelRatio: 1 };
  private crop: Crop = FULL_PAGE;
  private generation = 0;
  private paused = false;
  private disposed = false;
  /** Called whenever a page finishes rendering. */
  onReady: ((index: number) => void) | null = null;
  readonly renderTimes: number[] = [];

  constructor(
    private readonly doc: BookDocument,
    private radius = 3,
  ) {}

  /** The size pages are rendered at. Changing it drops the cache. */
  setTarget(cssWidth: number, pixelRatio: number): void {
    const w = Math.round(cssWidth);
    if (w === this.target.cssWidth && pixelRatio === this.target.pixelRatio) return;
    this.target = { cssWidth: w, pixelRatio };
    this.inFlight?.controller.abort();
    for (const b of this.ready.values()) b.close();
    for (const b of this.decorated.values()) b.close();
    this.ready.clear();
    this.decorated.clear();
    this.pump();
  }

  /** Show only this region of every page (trim margins). Changing it drops the cache. */
  setCrop(crop: Crop): void {
    const c = this.crop;
    if (c.x === crop.x && c.y === crop.y && c.w === crop.w && c.h === crop.h) return;
    this.crop = crop;
    this.inFlight?.controller.abort();
    for (const b of this.ready.values()) b.close();
    for (const b of this.decorated.values()) b.close();
    this.ready.clear();
    this.decorated.clear();
    this.pump();
  }

  /** The document has new pages (an EPUB's text size changed): forget the old ones. */
  reset(): void {
    this.inFlight?.controller.abort();
    this.wanted = [];
    this.generation++;
    for (const b of this.ready.values()) b.close();
    for (const b of this.decorated.values()) b.close();
    this.ready.clear();
    this.decorated.clear();
  }

  /** Set the function giving a page's annotations to paint. */
  setDecorator(fn: (index: number) => readonly Decoration[]): void {
    this.decorator = fn;
  }

  /** Annotations on these pages changed: repaint them from the plain render. */
  invalidate(pages: Iterable<number>): void {
    for (const i of pages) {
      const raw = this.ready.get(i);
      if (raw) void this.decorate(i, raw);
    }
  }

  private async decorate(index: number, raw: ImageBitmap): Promise<void> {
    const version = (this.decorateVersion.get(index) ?? 0) + 1;
    this.decorateVersion.set(index, version);
    const decorations = this.decorator?.(index) ?? [];
    let out: ImageBitmap | null = null;
    if (decorations.length) out = await decorateBitmap(raw, decorations, this.crop);
    // A newer repaint (or eviction) may have happened meanwhile.
    if (this.decorateVersion.get(index) !== version || this.ready.get(index) !== raw) {
      out?.close();
      return;
    }
    this.decorated.get(index)?.close();
    if (out) this.decorated.set(index, out);
    else this.decorated.delete(index);
    this.onReady?.(index);
  }

  /** Focus on these pages (the visible view) and their neighbours. */
  setCenter(visible: number[], radius = this.radius): void {
    this.radius = radius;
    const n = this.doc.pageCount;
    const lo = Math.max(0, Math.min(...visible) - radius);
    const hi = Math.min(n - 1, Math.max(...visible) + radius);
    // Release what is now out of range.
    for (const [i, b] of this.ready) {
      if (i < lo || i > hi) {
        b.close();
        this.ready.delete(i);
        this.decorated.get(i)?.close();
        this.decorated.delete(i);
      }
    }
    // Priority: the visible pages, then outwards (forward first: people
    // mostly read forwards).
    const order: number[] = [...visible];
    for (let d = 1; d <= radius + 1; d++) {
      for (const i of [Math.max(...visible) + d, Math.min(...visible) - d]) {
        if (i >= lo && i <= hi && !order.includes(i)) order.push(i);
      }
    }
    this.wanted = order.filter((i) => i >= 0 && i < n);
    if (this.inFlight && !this.wanted.includes(this.inFlight.index)) this.inFlight.controller.abort();
    this.pump();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) this.pump();
  }

  /** The page as it should be shown (with annotations), if rendered. */
  peek(index: number): ImageBitmap | undefined {
    return this.decorated.get(index) ?? this.ready.get(index);
  }

  /** Bitmaps held now, and their size (for the debug overlay). */
  get held(): { count: number; bytes: number } {
    const all = [...this.ready.values(), ...this.decorated.values()];
    return { count: all.length, bytes: all.reduce((n, b) => n + b.width * b.height * 4, 0) };
  }

  get pending(): number {
    return this.wanted.filter((i) => !this.ready.has(i)).length;
  }

  dispose(): void {
    this.disposed = true;
    this.inFlight?.controller.abort();
    for (const b of this.ready.values()) b.close();
    for (const b of this.decorated.values()) b.close();
    this.ready.clear();
    this.decorated.clear();
  }

  private pump(): void {
    if (this.disposed || this.paused || this.inFlight || this.target.cssWidth <= 0) return;
    const index = this.wanted.find((i) => !this.ready.has(i));
    if (index === undefined) return;
    const controller = new AbortController();
    this.inFlight = { index, controller };
    const t0 = performance.now();
    const { cssWidth, pixelRatio } = this.target;
    const crop = this.crop;
    const generation = this.generation;
    this.doc
      .renderPage(index, cssWidth, pixelRatio, controller.signal, this.crop)
      .then((bitmap) => {
        const stillWanted =
          !this.disposed &&
          this.wanted.includes(index) &&
          cssWidth === this.target.cssWidth &&
          pixelRatio === this.target.pixelRatio &&
          crop === this.crop &&
          generation === this.generation;
        if (!stillWanted) {
          bitmap.close();
          return;
        }
        this.renderTimes.push(performance.now() - t0);
        if (this.renderTimes.length > 30) this.renderTimes.shift();
        this.ready.set(index, bitmap);
        if (this.decorator?.(index).length) void this.decorate(index, bitmap);
        else this.onReady?.(index);
      })
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) console.warn('page render failed', err);
      })
      .finally(() => {
        if (this.inFlight?.controller === controller) this.inFlight = null;
        this.pump();
      });
  }
}
