/**
 * An open EPUB as pages for the current screen and type settings.
 *
 * Pages change with the text size; places do not. A place is a chapter and
 * an offset into its text, and everything stored (position, bookmarks,
 * highlights) uses places. `pageOf` and `placeOf` convert.
 */
import type { CoreApi } from '../core-bridge/CoreApi';
import type { EpubBlock } from '../core-bridge/generated/EpubBlock';
import type { EpubBook } from '../core-bridge/generated/EpubBook';
import type { EpubTocItem } from '../core-bridge/generated/EpubTocItem';
import type { HighlightSelectors } from '../core-bridge/generated/HighlightSelectors';
import type { PagePiece } from '../core-bridge/generated/PagePiece';
import type { BookDocument, PageSize, TextSource, TocItem } from '../reader/BookDocument';
import { CONTEXT_CHARS, rangeRects, type PageText } from '../reader/pageText';
import { drawPage, pageBoxes } from './draw';
import type { Measure } from './lines';
import { chaptersOf, typesetChapter, type Chapter, type EpubPage, type PageStyle } from './typeset';

export interface Place {
  chapter: number;
  offset: number;
}

/** All pages of the book, or (while the rest is being made) of one chapter. */
export interface EpubLayout {
  style: PageStyle;
  pages: EpubPage[];
  complete: boolean;
}

/** Work this long at a time, so the page stays responsive. */
const SLICE_MS = 12;
/** Books done within this appear at once, without a first look at one chapter. */
const PATIENCE_MS = 250;
const KEEP_TEXTS = 24;
const KEEP_PICTURES = 12;

const TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', gif: 'image/gif', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/** Share of Hebrew and Arabic among the first letters. */
function rightToLeftShare(chapters: Chapter[]): number {
  let rtl = 0;
  let all = 0;
  for (const c of chapters) {
    for (const ch of c.text.slice(0, 5000)) {
      if (!/\p{L}/u.test(ch)) continue;
      all++;
      if (/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(ch)) rtl++;
    }
    if (all > 20_000) break;
  }
  return all ? rtl / all : 0;
}

export class EpubDocument implements BookDocument, TextSource {
  readonly chapters: Chapter[];
  /** Characters before each chapter, for progress. */
  private readonly before: number[] = [];
  private readonly length: number;
  private readonly blockAt = new Map<string, Place>();
  private current: EpubLayout | null = null;
  private readonly probe = document.createElement('canvas').getContext('2d')!;
  private readonly widths = new Map<string, Map<string, number>>();
  private texts = new Map<number, PageText>();
  private readonly pictures = new Map<string, Promise<HTMLCanvasElement | null>>();
  private readonly loaded = new Set<string>();
  private chars = '';

  private constructor(
    private readonly core: CoreApi,
    private readonly id: number,
    readonly book: EpubBook,
  ) {
    this.chapters = chaptersOf(book.blocks);
    let n = 0;
    this.chapters.forEach((c, chapter) => {
      this.before.push(n);
      n += c.text.length;
      for (const { block, at } of c.blocks) this.blockAt.set(block.id, { chapter, offset: at });
    });
    this.length = n;
  }

  /** The buffer is moved to the core: do not reuse it. */
  static async open(bytes: ArrayBuffer, core: CoreApi): Promise<EpubDocument> {
    const { id, book } = await core.epubOpen(bytes);
    const doc = new EpubDocument(core, id, book);
    if (rightToLeftShare(doc.chapters) > 0.3) {
      doc.destroy();
      throw new Error('Books in Hebrew, Arabic and other right-to-left scripts are not supported yet.');
    }
    return doc;
  }

  destroy(): void {
    void this.core.epubClose(this.id);
    this.texts.clear();
    this.pictures.clear();
  }

  // ------------------------------------------------------------ layout

  private readonly measure: Measure = (font, text) => {
    let of = this.widths.get(font);
    if (!of) this.widths.set(font, (of = new Map()));
    let w = of.get(text);
    if (w === undefined) {
      if (this.probe.font !== font) this.probe.font = font;
      w = this.probe.measureText(text).width;
      of.set(text, w);
    }
    return w;
  };

  /** Fonts load when text needs them, which canvas text does not announce. */
  private async loadFonts(st: PageStyle): Promise<void> {
    if (!this.chars) {
      const set = new Set<string>();
      for (const c of this.chapters) for (const ch of c.text) set.add(ch);
      this.chars = [...set].join('');
    }
    const fonts = [st.family, st.mono].flatMap((f) => [`400 16px ${f}`, `italic 400 16px ${f}`]);
    const missing = fonts.filter((f) => !this.loaded.has(f));
    if (!missing.length) return;
    // A font that fails to load is replaced by the next in the list.
    await Promise.all(missing.map((f) => document.fonts.load(f, this.chars).catch(() => [])));
    for (const f of missing) this.loaded.add(f);
    this.widths.clear();
  }

  /**
   * Make pages for `style`. A long book first yields the chapter at `near`
   * alone, to read while the rest is made. Nothing changes on screen until
   * the result is passed to `use`.
   */
  async *typeset(style: PageStyle, near: Place, signal: AbortSignal, onProgress: (share: number) => void): AsyncGenerator<EpubLayout> {
    await this.loadFonts(style);
    // Sizes come and go; do not keep the widths of all of them.
    if (this.widths.size > 24) this.widths.clear();
    const make = (i: number) => typesetChapter(i, this.chapters[i]!, style, this.measure);
    const pages: EpubPage[] = [];
    const t0 = performance.now();
    let slice = t0;
    let early = false;
    for (let i = 0; i < this.chapters.length; i++) {
      if (signal.aborted) return;
      if (this.chapters[i]!.blocks.length) for (const p of make(i)) pages.push(p);
      const now = performance.now();
      if (!early && now - t0 > PATIENCE_MS && i < this.chapters.length - 1) {
        early = true;
        yield { style, pages: make(this.near(near).chapter), complete: false };
      }
      if (now - slice > SLICE_MS) {
        onProgress((this.before[i]! + this.chapters[i]!.text.length) / this.length);
        await new Promise((r) => setTimeout(r, 0));
        slice = performance.now();
      }
    }
    if (!signal.aborted) yield { style, pages, complete: true };
  }

  use(layout: EpubLayout): void {
    this.current = layout;
    this.texts.clear();
  }

  get complete(): boolean {
    return this.current?.complete ?? false;
  }

  private get pages(): EpubPage[] {
    return this.current?.pages ?? [];
  }

  // ------------------------------------------------------------ places

  /** The place itself, or the nearest one that exists. */
  private near(p: Place): Place {
    let chapter = Math.min(this.chapters.length - 1, Math.max(0, p.chapter));
    while (chapter < this.chapters.length - 1 && !this.chapters[chapter]!.blocks.length) chapter++;
    while (chapter > 0 && !this.chapters[chapter]!.blocks.length) chapter--;
    return { chapter, offset: chapter === p.chapter ? p.offset : 0 };
  }

  pageOf(place: Place): number {
    const p = this.near(place);
    // The last page that starts at or before the place.
    let lo = 0;
    let hi = this.pages.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const m = this.pages[mid]!;
      if (m.chapter < p.chapter || (m.chapter === p.chapter && m.start <= p.offset)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** A range of a chapter's text on the page where it starts. */
  onPage(chapter: number, start: number, end: number): { page: number; start: number; end: number } {
    const page = this.pageOf({ chapter, offset: start });
    const p = this.pages[page];
    if (!p) return { page, start: 0, end: 0 };
    return { page, start: Math.max(0, start - p.start), end: Math.max(0, Math.min(end, p.end) - p.start) };
  }

  /** The blocks on a page, cut where the page begins and ends. */
  blocksOn(page: number): { kind: EpubBlock['kind']; level: number; text: string }[] {
    const p = this.pages[page];
    if (!p) return [];
    return this.chapters[p.chapter]!.blocks.flatMap(({ block, at }) => {
      const end = at + block.text.length;
      if (at >= p.end || (end <= p.start && at < p.start)) return [];
      const alt = block.images.map((i) => i.alt).filter(Boolean);
      const text = block.text.slice(Math.max(0, p.start - at), p.end - at);
      const words = text.replace(/\ufffc/g, () => ` ${alt.shift() ?? 'Picture'} `);
      return words.trim() ? [{ kind: block.kind, level: block.level, text: words }] : [];
    });
  }

  placeOf(page: number): Place {
    const p = this.pages[page];
    return p ? { chapter: p.chapter, offset: p.start } : { chapter: 0, offset: 0 };
  }

  placeOfBlock(id: string | null | undefined): Place | null {
    return (id && this.blockAt.get(id)) || null;
  }

  /** The block at a place (to find the place again after a parser change). */
  blockIdAt(place: Place): string | null {
    const blocks = this.chapters[place.chapter]?.blocks ?? [];
    return blocks.findLast((b) => b.at <= place.offset)?.block.id ?? null;
  }

  /** How far into the book a place is (0..1). */
  progressAt(place: Place): number {
    return this.length ? ((this.before[place.chapter] ?? 0) + place.offset) / this.length : 0;
  }

  // ------------------------------------------------------------ highlights

  /** Page pieces (current pages) -> the form that is stored: chapters. */
  toStored(sel: HighlightSelectors): HighlightSelectors {
    const pieces: PagePiece[] = [];
    for (const p of sel.pieces) {
      const page = this.pages[p.page]!;
      const last = pieces.at(-1);
      if (last?.page === page.chapter) last.end = page.start + p.end;
      else pieces.push({ page: page.chapter, start: page.start + p.start, end: page.start + p.end, exact: '', rects: [] });
    }
    for (const p of pieces) p.exact = this.chapters[p.page]!.text.slice(p.start, p.end);
    const first = pieces[0]!;
    const last = pieces.at(-1)!;
    const block = this.chapters[first.page]!.blocks.findLast((b) => b.at <= first.start);
    return {
      blockId: block?.block.id ?? null,
      blockStart: block ? first.start - block.at : null,
      blockEnd: block ? Math.min(last.page === first.page ? last.end : Infinity, block.at + block.block.text.length) - block.at : null,
      quote: pieces.map((p) => p.exact).join('\n'),
      prefix: this.chapters[first.page]!.text.slice(Math.max(0, first.start - CONTEXT_CHARS), first.start),
      suffix: this.chapters[last.page]!.text.slice(last.end, last.end + CONTEXT_CHARS),
      pieces,
    };
  }

  /** Stored selectors -> pieces on the current pages. */
  toShown(sel: HighlightSelectors): HighlightSelectors {
    const pieces: PagePiece[] = [];
    for (const s of sel.pieces) {
      for (let i = this.pageOf({ chapter: s.page, offset: s.start }); i < this.pages.length; i++) {
        const p = this.pages[i]!;
        if (p.chapter !== s.page || p.start >= s.end) break;
        const start = Math.max(0, s.start - p.start);
        const end = Math.min(p.end, s.end) - p.start;
        if (end <= start) continue;
        // Rectangles only when the page is drawn: a book can have hundreds of highlights.
        const doc = this;
        let rects: PagePiece['rects'] | undefined;
        const layout = this.current;
        pieces.push({
          page: i,
          start,
          end,
          exact: this.chapters[s.page]!.text.slice(p.start + start, p.start + end),
          get rects() {
            if (doc.current !== layout) return rects ?? [];
            return (rects ??= rangeRects(doc.textNow(i), start, end));
          },
        });
      }
    }
    return { ...sel, pieces };
  }

  /** Whole chapters as pages, for finding quotes again after a parser change. */
  chapterText(chapter: number): PageText {
    const text = this.chapters[chapter]?.text ?? '';
    return { text, boxes: new Float32Array(text.length * 4) };
  }

  /** The link at a character of a page: a place in the book, or a web address. */
  linkAt(page: number, offset: number): Place | string | null {
    const p = this.pages[page];
    if (!p) return null;
    const at = p.start + offset;
    const b = this.chapters[p.chapter]!.blocks.findLast((x) => x.at <= at);
    const link = b?.block.marks.find((m) => m.link && b.at + m.start <= at && at < b.at + m.end)?.link;
    if (!link) return null;
    if (/^(https?:|mailto:)/.test(link)) return link;
    const { anchors } = this.book;
    return this.placeOfBlock(anchors[link] ?? anchors[link.split('#')[0]!]);
  }

  // ------------------------------------------------------------ BookDocument

  get pageCount(): number {
    return this.pages.length;
  }

  get firstPageSize(): PageSize {
    const st = this.current?.style;
    return { width: st?.pageW ?? 1, height: st?.pageH ?? 1 };
  }

  pageSize(): Promise<PageSize> {
    return Promise.resolve(this.firstPageSize);
  }

  outline(): Promise<TocItem[]> {
    return Promise.resolve(this.toc());
  }

  /** The contents with current page numbers; headings if the book has none. */
  toc(): TocItem[] {
    const shown = new Set(this.complete ? [] : this.pages.map((p) => p.chapter));
    const pageOf = (id: string | null) => {
      const place = this.placeOfBlock(id);
      return place && (this.complete || shown.has(place.chapter)) ? this.pageOf(place) : null;
    };
    const map = (items: EpubTocItem[]): TocItem[] => items.map((i) => ({ title: i.title, page: pageOf(i.blockId), children: map(i.children) }));
    if (this.book.toc.length) return map(this.book.toc);
    return this.book.blocks.filter((b) => b.kind === 'heading' && b.level <= 2).map((b) => ({ title: b.text.replace(/\s+/g, ' '), page: pageOf(b.id), children: [] }));
  }

  private textNow(index: number): PageText {
    let t = this.texts.get(index);
    if (!t) {
      const p = this.pages[index];
      if (!p) return { text: '', boxes: new Float32Array() };
      // Straight from the canvas: caching every beginning of every line would fill the memory.
      const measure: Measure = (font, s) => {
        if (this.probe.font !== font) this.probe.font = font;
        return this.probe.measureText(s).width;
      };
      t = pageBoxes(this.chapters[p.chapter]!.text, p, this.current!.style, measure);
      this.texts.set(index, t);
      while (this.texts.size > KEEP_TEXTS) this.texts.delete(this.texts.keys().next().value!);
    }
    return t;
  }

  pageText(index: number): Promise<PageText> {
    return Promise.resolve(this.textNow(index));
  }

  pageString(index: number): Promise<string> {
    const p = this.pages[index];
    // Pictures stand as U+FFFC in the text; keep the length.
    return Promise.resolve(p ? this.chapters[p.chapter]!.text.slice(p.start, p.end).replaceAll('\ufffc', ' ') : '');
  }

  private picture(href: string): Promise<HTMLCanvasElement | null> {
    let p = this.pictures.get(href);
    if (p) {
      this.pictures.delete(href); // most recently used goes last
    } else {
      p = this.decode(href).catch(() => null);
    }
    this.pictures.set(href, p);
    while (this.pictures.size > KEEP_PICTURES) this.pictures.delete(this.pictures.keys().next().value!);
    return p;
  }

  private async decode(href: string): Promise<HTMLCanvasElement | null> {
    const data = href ? await this.core.epubResource(this.id, href) : null;
    if (!data) return null;
    const type = TYPES[href.split('.').at(-1)!.toLowerCase()] ?? '';
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // No larger than any screen shows, to save memory.
      const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || 300) * k));
      c.height = Math.max(1, Math.round((img.naturalHeight || 150) * k));
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; // transparent drawings are made for white paper
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      // Throws for the rare SVG that would make our page unusable as a texture.
      g.getImageData(0, 0, 1, 1);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** The cover as a small JPEG, or null if the book has none. */
  async cover(width: number): Promise<Uint8Array | null> {
    const pic = this.book.cover ? await this.picture(this.book.cover) : null;
    if (!pic) return null;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = Math.round((pic.height / pic.width) * width);
    c.getContext('2d')!.drawImage(pic, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.82));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  }

  renderPage(index: number, cssWidth: number, pixelRatio: number, signal?: AbortSignal): Promise<ImageBitmap> {
    const { width, height } = this.firstPageSize;
    const scale = (cssWidth * pixelRatio) / width;
    return this.renderRegion(index, scale, 0, 0, width * scale, height * scale, signal);
  }

  async renderRegion(index: number, scale: number, offsetX: number, offsetY: number, width: number, height: number, signal?: AbortSignal): Promise<ImageBitmap> {
    const page = this.pages[index];
    const hrefs = new Set(page?.lines.flatMap((l) => l.frags.flatMap((f) => f.image?.href ?? [])));
    const pictures = new Map<string, HTMLCanvasElement | null>();
    for (const h of hrefs) pictures.set(h, await this.picture(h));
    if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(scale, 0, 0, scale, -offsetX, -offsetY);
    if (page) drawPage(g, page, pictures);
    const bitmap = await createImageBitmap(canvas);
    canvas.width = 0;
    return bitmap;
  }
}
