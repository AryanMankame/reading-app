import type { PageTextureProvider } from '../pageturn';
import { drawTestPage, type TestPageSpec } from './drawTestPage';

/**
 * PageTextureProvider for the demo. Pages are drawn in a worker with
 * OffscreenCanvas where supported, otherwise on the main thread.
 */
export class TestPageProvider implements PageTextureProvider {
  private cache = new Map<number, Promise<ImageBitmap>>();
  private ready = new Map<number, ImageBitmap>();
  private size = { width: 1, height: 1, pixelRatio: 1 };
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, (b: ImageBitmap) => void>();
  private generation = 0;
  /** Milliseconds spent rendering each of the last pages (for the overlay). */
  readonly renderTimes: number[] = [];
  /** Called when a page bitmap becomes available through `peek`. */
  onReady: ((index: number) => void) | null = null;

  constructor(
    readonly pageCount: number,
    private dark: boolean,
  ) {
    if (typeof OffscreenCanvas !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./testPages.worker.ts', import.meta.url), { type: 'module' });
        this.worker.addEventListener('message', (e: MessageEvent<{ id: number; bitmap: ImageBitmap }>) => {
          this.pending.get(e.data.id)?.(e.data.bitmap);
          this.pending.delete(e.data.id);
        });
      } catch {
        this.worker = null;
      }
    }
  }

  get offThread(): boolean {
    return this.worker !== null;
  }

  setDark(dark: boolean): void {
    if (dark === this.dark) return;
    this.dark = dark;
    this.clear();
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const same =
      width === this.size.width && height === this.size.height && pixelRatio === this.size.pixelRatio;
    if (same) return;
    this.size = { width, height, pixelRatio };
    this.clear();
  }

  peek(index: number): ImageBitmap | undefined {
    return this.ready.get(index);
  }

  getPage(index: number): Promise<ImageBitmap> {
    let p = this.cache.get(index);
    if (!p) {
      const generation = this.generation;
      const t0 = performance.now();
      p = this.render(index).then((bitmap) => {
        this.renderTimes.push(performance.now() - t0);
        if (this.renderTimes.length > 20) this.renderTimes.shift();
        if (generation === this.generation && this.cache.get(index) === p) {
          this.ready.set(index, bitmap);
          this.onReady?.(index);
        } else {
          bitmap.close(); // stale: evicted, or the size or theme changed meanwhile
        }
        return bitmap;
      });
      this.cache.set(index, p);
    }
    return p;
  }

  keepAround(index: number, radius: number): void {
    for (const i of [...this.cache.keys()]) {
      if (Math.abs(i - index) > radius) {
        this.cache.delete(i);
        this.ready.get(i)?.close();
        this.ready.delete(i);
      }
    }
    // Nearest first, so the pages needed soonest are ready soonest.
    for (let d = 0; d <= radius; d++) {
      for (const i of d === 0 ? [index] : [index + d, index - d]) {
        if (i >= 0 && i < this.pageCount) void this.getPage(i);
      }
    }
  }

  dispose(): void {
    this.clear();
    this.worker?.terminate();
  }

  private clear(): void {
    this.generation++;
    for (const b of this.ready.values()) b.close();
    this.ready.clear();
    this.cache.clear();
  }

  private render(index: number): Promise<ImageBitmap> {
    const spec: TestPageSpec = { index, count: this.pageCount, dark: this.dark, ...this.size };
    if (this.worker) {
      const id = this.nextId++;
      const worker = this.worker;
      return new Promise((resolve) => {
        this.pending.set(id, resolve);
        worker.postMessage({ id, spec });
      });
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(spec.width * spec.pixelRatio));
    canvas.height = Math.max(1, Math.round(spec.height * spec.pixelRatio));
    drawTestPage(canvas.getContext('2d')!, spec);
    return createImageBitmap(canvas);
  }
}
