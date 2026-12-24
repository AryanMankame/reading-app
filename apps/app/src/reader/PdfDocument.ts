/**
 * A thin wrapper around PDF.js: open a file, read its metadata and outline,
 * and render pages to ImageBitmaps for the page-turn engine.
 *
 * PDF.js parses the file in its own worker. Pages are rasterised into a
 * canvas and turned into an ImageBitmap (a GPU-friendly, transferable image).
 * The reader schedules renders so they never run during a page turn
 * (see PdfPageSource).
 */
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import rendererUrl from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';

// Parsing runs in the PDF.js worker. Rasterising runs in a second "renderer"
// worker where the browser supports OffscreenCanvas (PDF.js checks and falls
// back to the main thread otherwise), so drawing a page never blocks a turn.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
pdfjs.GlobalWorkerOptions.rendererSrc = rendererUrl;

export interface PdfInfo {
  title: string | null;
  authors: string[];
}

import type { PageInput } from '../core-bridge/generated/PageInput';
import { extractPage } from './extract';
import type { BookDocument, TocItem } from './BookDocument';
import { FULL_PAGE, type Crop } from './crop';

/**
 * Relative glyph widths of `str` in a font like the PDF's (PDF.js reports
 * its generic family). Used to place each character within a text run.
 */
const widthCache = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
function glyphWeights(str: string, family: string): number[] | undefined {
  if (!measureCtx) {
    measureCtx =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(1, 1).getContext('2d')
        : document.createElement('canvas').getContext('2d');
    if (!measureCtx) return undefined;
  }
  const ctx = measureCtx;
  const font = `100px ${family}`;
  if (ctx.font !== font) ctx.font = font;
  const out = new Array<number>(str.length);
  for (let i = 0; i < str.length; i++) {
    const key = family + str[i];
    let w = widthCache.get(key);
    if (w === undefined) {
      w = ctx.measureText(str[i]!).width || 50;
      widthCache.set(key, w);
    }
    out[i] = w;
  }
  return out;
}

export class PdfPasswordError extends Error {
  constructor() {
    super('This PDF is password-protected. Protected PDFs are not supported yet.');
  }
}

export class PdfDocument implements BookDocument {
  private sizes = new Map<number, { width: number; height: number }>();
  /** How many calls are using each page. */
  private users = new Map<number, number>();
  /** Whether the last render ran in the renderer worker (shown in the debug overlay). */
  lastRenderInWorker = false;

  private constructor(
    private readonly doc: PDFDocumentProxy,
    firstPageSize: { width: number; height: number },
  ) {
    this.sizes.set(0, firstPageSize);
  }

  /** Open a PDF from its bytes. The buffer is handed to PDF.js (do not reuse it). */
  static async open(data: ArrayBuffer): Promise<PdfDocument> {
    const task = pdfjs.getDocument({
      data: new Uint8Array(data),
      // Fonts the PDF does not embed are drawn with the system's fonts.
      useSystemFonts: true,
      // Keep font names (bold, italic, math fonts matter to the parser).
      fontExtraProperties: true,
    });
    task.onPassword = () => {
      void task.destroy();
    };
    let doc: PDFDocumentProxy;
    try {
      doc = await task.promise;
    } catch (err) {
      if (err instanceof Error && err.name === 'PasswordException') throw new PdfPasswordError();
      throw err;
    }
    const first = await doc.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    return new PdfDocument(doc, { width: vp.width, height: vp.height });
  }

  get pageCount(): number {
    return this.doc.numPages;
  }

  /** Size of the first page in PDF points (1/72 inch); used for the layout. */
  get firstPageSize(): { width: number; height: number } {
    return this.sizes.get(0)!;
  }

  async pageSize(index: number): Promise<{ width: number; height: number }> {
    const known = this.sizes.get(index);
    if (known) return known;
    const vp = (await this.doc.getPage(index + 1)).getViewport({ scale: 1 });
    const size = { width: vp.width, height: vp.height };
    this.sizes.set(index, size);
    return size;
  }

  async info(): Promise<PdfInfo> {
    try {
      const { info } = (await this.doc.getMetadata()) as { info: Record<string, unknown> };
      const title = typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : null;
      const author = typeof info.Author === 'string' ? info.Author : '';
      const authors = author
        .split(/\s*(?:;|,|\band\b|&)\s*/)
        .map((a) => a.trim())
        .filter(Boolean);
      return { title, authors };
    } catch {
      return { title: null, authors: [] };
    }
  }

  /**
   * Everything the parser (reader-core) needs about a page: text runs with
   * fonts and glyph widths, and the boxes of images and drawings.
   */
  async pageInput(index: number): Promise<PageInput> {
    return this.withPage(index, (page) => extractPage(page, index, pdfjs, glyphWeights));
  }

  /** The PDF's own table of contents (its "outline"), with targets resolved to pages. */
  async outline(): Promise<TocItem[]> {
    const raw = await this.doc.getOutline().catch(() => null);
    if (!raw) return [];
    const resolve = async (dest: unknown): Promise<number | null> => {
      try {
        const explicit = typeof dest === 'string' ? await this.doc.getDestination(dest) : dest;
        if (!Array.isArray(explicit) || explicit.length === 0) return null;
        const ref = explicit[0];
        if (typeof ref === 'number') return ref; // already a page index
        return await this.doc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
      } catch {
        return null;
      }
    };
    const walk = async (items: typeof raw): Promise<TocItem[]> =>
      Promise.all(
        items.map(async (item) => ({
          title: item.title,
          page: await resolve(item.dest),
          children: item.items?.length ? await walk(item.items) : [],
        })),
      );
    return walk(raw);
  }

  /**
   * Use a page, and let PDF.js drop its decoded pictures and drawing lists
   * when nobody uses it any more. Without that it keeps those of every page
   * ever drawn: about 8 MB for a page with one large picture.
   */
  private async withPage<T>(index: number, use: (page: PDFPageProxy) => Promise<T>): Promise<T> {
    this.users.set(index, (this.users.get(index) ?? 0) + 1);
    let page: PDFPageProxy | null = null;
    try {
      page = await this.doc.getPage(index + 1);
      return await use(page);
    } finally {
      const left = this.users.get(index)! - 1;
      if (left) this.users.set(index, left);
      else {
        this.users.delete(index);
        page?.cleanup();
      }
    }
  }

  /**
   * Render a page `cssWidth` CSS pixels wide (times the pixel ratio).
   * `signal` cancels a render that is no longer needed. With a crop, only that region
   * of the page is rendered, and it is the region that gets that width.
   */
  async renderPage(
    index: number,
    cssWidth: number,
    pixelRatio: number,
    signal?: AbortSignal,
    crop: Crop = FULL_PAGE,
  ): Promise<ImageBitmap> {
    return this.withPage(index, (page) => {
      const base = page.getViewport({ scale: 1 });
      const scale = (cssWidth * pixelRatio) / (base.width * crop.w);
      if (crop === FULL_PAGE) return this.rasterise(page, page.getViewport({ scale }), signal);
      const offsetX = crop.x * base.width * scale;
      const offsetY = crop.y * base.height * scale;
      const viewport = page.getViewport({ scale, offsetX: -offsetX, offsetY: -offsetY });
      return this.rasterise(page, viewport, signal, Math.round(base.width * crop.w * scale), Math.round(base.height * crop.h * scale));
    });
  }

  /**
   * Render part of a page at a high zoom: the region of the page that is
   * visible on screen, `width` × `height` device pixels, with the page scaled
   * by `scale` (device pixels per PDF point) and shifted by (offsetX, offsetY)
   * device pixels.
   */
  async renderRegion(
    index: number,
    scale: number,
    offsetX: number,
    offsetY: number,
    width: number,
    height: number,
    signal?: AbortSignal,
  ): Promise<ImageBitmap> {
    return this.withPage(index, (page) => {
      const viewport = page.getViewport({ scale, offsetX: -offsetX, offsetY: -offsetY });
      return this.rasterise(page, viewport, signal, Math.round(width), Math.round(height));
    });
  }

  private async rasterise(
    page: PDFPageProxy,
    viewport: ReturnType<PDFPageProxy['getViewport']>,
    signal?: AbortSignal,
    width = Math.round(viewport.width),
    height = Math.round(viewport.height),
  ): Promise<ImageBitmap> {
    if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const task: RenderTask = page.render({ canvas, viewport, background: '#ffffff' });
    const onAbort = () => task.cancel();
    signal?.addEventListener('abort', onAbort);
    try {
      await task.promise;
      this.lastRenderInWorker = task.isWorkerRendering;
    } catch (err) {
      if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
      throw err;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
    const bitmap = await createImageBitmap(canvas);
    canvas.width = 0; // release the canvas memory right away
    canvas.height = 0;
    return bitmap;
  }

  destroy(): void {
    void this.doc.loadingTask.destroy();
  }
}
