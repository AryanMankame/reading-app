/**
 * Keeps the pages around the reading position rendered, and only those.
 *
 * - Renders one page at a time, nearest to the current view first.
 * - Pages further than `radius` from the view are released (bitmap.close()),
 *   so memory stays flat however long the book is.
 * - A render that is no longer wanted (the reader jumped away) is cancelled.
 * - `paused` holds new renders back while a page is turning.
 */
import type { PdfDocument } from './PdfDocument';

export class PdfPageSource {
  private ready = new Map<number, ImageBitmap>();
  private wanted: number[] = [];
  private inFlight: { index: number; controller: AbortController } | null = null;
  private target = { cssWidth: 0, pixelRatio: 1 };
  private paused = false;
  private disposed = false;
  /** Called whenever a page finishes rendering. */
  onReady: ((index: number) => void) | null = null;
  readonly renderTimes: number[] = [];

  constructor(
    private readonly doc: PdfDocument,
    private radius = 3,
  ) {}

  /** The size pages are rendered at. Changing it drops the cache. */
  setTarget(cssWidth: number, pixelRatio: number): void {
    const w = Math.round(cssWidth);
    if (w === this.target.cssWidth && pixelRatio === this.target.pixelRatio) return;
    this.target = { cssWidth: w, pixelRatio };
    this.inFlight?.controller.abort();
    for (const b of this.ready.values()) b.close();
    this.ready.clear();
    this.pump();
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

  peek(index: number): ImageBitmap | undefined {
    return this.ready.get(index);
  }

  get pending(): number {
    return this.wanted.filter((i) => !this.ready.has(i)).length;
  }

  dispose(): void {
    this.disposed = true;
    this.inFlight?.controller.abort();
    for (const b of this.ready.values()) b.close();
    this.ready.clear();
  }

  private pump(): void {
    if (this.disposed || this.paused || this.inFlight || this.target.cssWidth <= 0) return;
    const index = this.wanted.find((i) => !this.ready.has(i));
    if (index === undefined) return;
    const controller = new AbortController();
    this.inFlight = { index, controller };
    const t0 = performance.now();
    const { cssWidth, pixelRatio } = this.target;
    this.doc
      .renderPage(index, cssWidth, pixelRatio, controller.signal)
      .then((bitmap) => {
        const stillWanted =
          !this.disposed &&
          this.wanted.includes(index) &&
          cssWidth === this.target.cssWidth &&
          pixelRatio === this.target.pixelRatio;
        if (!stillWanted) {
          bitmap.close();
          return;
        }
        this.renderTimes.push(performance.now() - t0);
        if (this.renderTimes.length > 30) this.renderTimes.shift();
        this.ready.set(index, bitmap);
        this.onReady?.(index);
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
