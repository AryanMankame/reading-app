/**
 * Where the engine's page bitmaps come from. The engine never asks for pages
 * itself: the app (or the demo) uses a provider to have the current page and
 * its neighbours ready, then hands them to `PageTurnEngine.setPages`.
 *
 * Implementations: TestPageProvider (demo), PDF.js and EPUB providers (M2, M4).
 */
export interface PageTextureProvider {
  readonly pageCount: number;
  /** Render (or return the cached) bitmap for a page, sized for the current view. */
  getPage(index: number): Promise<ImageBitmap>;
  /** The bitmap if it is already rendered, without waiting. */
  peek(index: number): ImageBitmap | undefined;
  /**
   * Keep pages within `radius` of `index` rendered (pre-rendering the
   * neighbours in the background) and release all others, so memory stays
   * flat while reading.
   */
  keepAround(index: number, radius: number): void;
  /** The view size changed: drop the cache and render at the new size. */
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}
