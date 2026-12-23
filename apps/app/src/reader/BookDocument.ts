/** What the reader needs from a book, whatever its format. */
import type { Crop } from './crop';
import type { PageText } from './pageText';

export interface TocItem {
  title: string;
  /** Zero-based page index, or null if the target could not be resolved. */
  page: number | null;
  children: TocItem[];
}

export interface PageSize {
  width: number;
  height: number;
}

/** A book as numbered pages that can be drawn. */
export interface BookDocument {
  readonly pageCount: number;
  readonly firstPageSize: PageSize;
  pageSize(index: number): Promise<PageSize>;
  outline(): Promise<TocItem[]>;
  /** A page `cssWidth` CSS pixels wide (with a crop, the region that gets that width). */
  renderPage(index: number, cssWidth: number, pixelRatio: number, signal?: AbortSignal, crop?: Crop): Promise<ImageBitmap>;
  /** Part of a page, `scale` device pixels per page unit, shifted by the offsets. */
  renderRegion(
    index: number,
    scale: number,
    offsetX: number,
    offsetY: number,
    width: number,
    height: number,
    signal?: AbortSignal,
  ): Promise<ImageBitmap>;
  destroy(): void;
}

/** The text of its pages, with a box per character. */
export interface TextSource {
  pageText(index: number): Promise<PageText>;
  /** The same text without boxes, for search. */
  pageString(index: number): Promise<string>;
}
