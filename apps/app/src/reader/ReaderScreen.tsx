import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getServices } from '../app/services';
import {
  getSettings,
  resolvedTheme,
  updateSettings,
  useResolvedTheme,
  useSettings,
  type Settings,
  type Theme,
} from '../app/settings';
import type { Book, Bookmark } from '../library/BookStore';
import type { Highlight, HighlightColor, HighlightSelectors, HighlightStyle } from '../library/HighlightStore';
import { DARK_LOOK, LIGHT_LOOK, PageTurnEngine, SEPIA_LOOK, type LookOptions } from '../pageturn';
import { Icon } from '../app/icons';
import { AnnotationMenu } from './AnnotationMenu';
import { paintDecorations, type Decoration } from './annotationPaint';
import { downloadText, exportMarkdown, slug } from './exportMarkdown';
import { NotesPanel } from './NotesPanel';
import { EpubDocument, type Place } from '../epub/EpubDocument';
import { pageStyle } from '../epub/pageStyle';
import { GAP, MAX_PAGE_W, TOP } from './scrollLayout';
import { contentCrop, FULL_PAGE, fullPageRect, type Crop } from './crop';
import { cleanText, hitTest, isOnText, rangeRects, wordAt, type PageText } from './pageText';
import { analyzeBook, tocFromHeadings } from './analyzeBook';
import type { Block } from '../core-bridge/generated/Block';
import { PageField } from './PageField';
import { PageTextSource } from './PageTextSource';
import type { BookDocument, TextSource, TocItem } from './BookDocument';
import { PdfDocument } from './PdfDocument';
import { PdfPageSource } from './PdfPageSource';
import { SettingsPanel, TocPanel } from './ReaderPanels';
import { reanchor, type BlockIndex } from './reanchor';
import { maskRanges } from './search';
import { bookHref, type ReaderTarget } from '../app/router';
import type { TextHit } from '../library/SearchIndex';
import { epubBlocks } from '../library/prepareBook';
import { ScrollView } from './ScrollView';
import { DebugOverlay, type DebugSource } from './DebugOverlay';
import { PageForScreenReaders, type SpokenBlock } from './PageForScreenReaders';
import { SearchPanel, type SearchTarget } from './SearchPanel';
import { buildSelectors, isEmpty, ordered, type TextPos, type TextRange } from './selection';
import { autoLayout, nextViewStart, previousViewStart, viewLabel, viewPages, viewStart, type ReaderLayout } from './views';
import { clampZoom, panBy, zoomAbout, type ZoomState } from './zoom';
import { ZoomLayer } from './ZoomLayer';
import './reader.css';

declare global {
  interface Window {
    __reader?: {
      engine: PageTurnEngine;
      page: () => number;
      layout: () => ReaderLayout;
      zoomed: () => boolean;
      /** Host coordinates of a text in the current view (test hook). */
      locate: (text: string) => Promise<{ x0: number; y0: number; x1: number; y1: number } | null>;
      /** Number of parsed blocks (0 until the background analysis is done). */
      blocks: () => number;
      /** The current page's text, with single spaces. */
      pageWords: () => Promise<string>;
    };
  }
}

type Panel = null | 'toc' | 'settings' | 'notes' | 'search';
type Menu = null | { kind: 'selection' } | { kind: 'highlight'; id: string };
type Box = { x: number; y: number; w: number; h: number };
type ViewRect = Box & { page: number; full: Box };

// Page looks for documents. The paper fills the screen: the background
// behind the pages is the colour a white page has in each theme (white; the
// sepia filter's cream; the dark filter's paper, see common.glsl), with no
// grain, so the page has no visible frame (--paper in app.css matches).
const LOOKS: Record<Theme, LookOptions> = {
  light: { ...LIGHT_LOOK, grain: 0, background: [1, 1, 1] },
  sepia: { ...SEPIA_LOOK, grain: 0, background: [0.957, 0.925, 0.847] },
  dark: { ...DARK_LOOK, filter: 'dark', grain: 0, background: [0.13, 0.126, 0.12] },
};
const ZOOM_CSS_FILTER: Record<Theme, string> = {
  light: 'none',
  sepia: 'sepia(0.45) brightness(0.97)',
  dark: 'invert(0.88) hue-rotate(180deg)',
};
const DOUBLE_TAP_MS = 280;
const AUTO_HIDE_MS = 4000;
const LONG_PRESS_MS = 450;

/** Flatten the outline to find the chapter a page belongs to. */
function chapterFor(toc: TocItem[], page: number): string | null {
  let best: { title: string; page: number } | null = null;
  const walk = (items: TocItem[]) => {
    for (const it of items) {
      if (it.page !== null && it.page <= page && (!best || it.page >= best.page)) best = { title: it.title, page: it.page };
      walk(it.children);
    }
  };
  walk(toc);
  return (best as { title: string } | null)?.title ?? null;
}

/** The annotations to paint on one page. */
function decorationsFor(highlights: readonly Highlight[], page: number): Decoration[] {
  const out: Decoration[] = [];
  for (const h of highlights) {
    if (h.orphaned) continue;
    for (const p of h.selectors.pieces) {
      if (p.page === page) out.push({ style: h.style, color: h.color, rects: p.rects });
    }
  }
  return out;
}

/** An EPUB highlight on the pages as they are now. */
function onCurrentPages(epub: EpubDocument, h: Highlight, stored: HighlightSelectors): Highlight {
  const selectors = epub.toShown(stored);
  return { ...h, selectors, page: selectors.pieces[0]?.page ?? 0 };
}

const pagesOf = (h: Highlight) => h.selectors.pieces.map((p) => p.page);

/**
 * Per page, the text ranges not covered by any parsed block (the model
 * leaves out running headers, footers and page numbers). A page with no
 * blocks is wholly outside. The last range runs to the end of the page.
 */
function outsideBlocks(blocks: readonly Block[], pageCount: number): Map<number, Array<[number, number]>> {
  const byPage = new Map<number, Array<[number, number]>>();
  for (const b of blocks) {
    const list = byPage.get(b.page) ?? [];
    list.push([b.start, b.end]);
    byPage.set(b.page, list);
  }
  const out = new Map<number, Array<[number, number]>>();
  for (let p = 0; p < pageCount; p++) {
    const keep = (byPage.get(p) ?? []).sort((a, b) => a[0] - b[0]);
    const gaps: Array<[number, number]> = [];
    let at = 0;
    for (const [s, e] of keep) {
      if (s > at) gaps.push([at, s]);
      at = Math.max(at, e);
    }
    gaps.push([at, Number.MAX_SAFE_INTEGER]);
    out.set(p, gaps);
  }
  return out;
}

export function ReaderScreen({ bookId, target }: { bookId: string; target?: ReaderTarget }) {
  const settings = useSettings();
  const theme = useResolvedTheme();
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gotoRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLDialogElement>(null);

  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const [layout, setLayout] = useState<ReaderLayout>('single');
  const [chrome, setChrome] = useState(true);
  // The controls show when a book opens, then get out of the way unless used.
  const [autoHide, setAutoHide] = useState(true);
  const [panel, setPanelState] = useState<Panel>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [storedBookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [scrub, setScrub] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [selection, setSelection] = useState<TextRange | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const [flash, setFlash] = useState<{ page: number; start: number; end: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(target?.query ?? '');
  const [indexed, setIndexed] = useState(false);
  const [textsVersion, setTextsVersion] = useState(0);
  /** Scroll mode: the pages on screen ("3,4"), and a tick that moves the overlays along. */
  const [visible, setVisible] = useState('');
  const [pageCount, setPageCount] = useState(0);
  /** EPUB: counts re-pagings; whether page numbers are final; share of pages made. */
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [settled, setSettled] = useState(false);
  const [making, setMaking] = useState<number | null>(null);
  /** EPUB: where a followed link was tapped, to go back to. */
  const [back, setBack] = useState<Place | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
  const [tocDetected, setTocDetected] = useState(false);
  const [analysis, setAnalysis] = useState<{ done: number; total: number } | null>(null);

  // Mutable state shared with event handlers.
  const r = useRef({
    engine: null as PageTurnEngine | null,
    doc: null as BookDocument | null,
    epub: null as EpubDocument | null,
    /** EPUB: the reading place in the text. Only the reader moves it, never a re-paging. */
    place: { chapter: 0, offset: 0 } as Place,
    /** EPUB: highlights as stored (by chapter), by id. */
    stored: new Map() as Map<string, HighlightSelectors>,
    savedPages: 1,
    source: null as PdfPageSource | null,
    zoom: null as ZoomLayer | null,
    scroll: null as ScrollView | null,
    start: 0,
    layout: 'single' as ReaderLayout,
    pageCount: 0,
    saveTimer: 0,
    pendingRefresh: false,
    tapTimer: 0,
    highlights: [] as Highlight[],
    texts: new Map<number, PageText>(),
    textSource: null as TextSource | null,
    blocks: [] as Block[],
    blockIndex: new Map() as Map<string, { page: number; start: number; end: number }>,
    /** Text ranges outside the parsed body blocks, per page: running headers,
     *  footers and page numbers, which search leaves out. */
    furniture: new Map() as Map<number, Array<[number, number]>>,
    /** The region of each page on screen (trim margins), and the one the parsed content suggests. */
    crop: FULL_PAGE as Crop,
    contentCrop: null as Crop | null,
    selection: null as TextRange | null,
  });

  const keyboardFocus = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const revealRef = useRef<(hit: SearchTarget) => void>(() => undefined);

  /** Opening a panel closes any selection or annotation menu. */
  const setPanel = useCallback((p: Panel) => {
    if (p) {
      // Opened from the keyboard: the focus goes back there when it closes.
      const from = document.activeElement;
      if (from instanceof HTMLElement && !from.closest('.panel')) openerRef.current = keyboardFocus.current ? from : null;
      // A tap on the page just before must not close it again.
      window.clearTimeout(r.current.tapTimer);
      r.current.tapTimer = 0;
      r.current.selection = null;
      setSelection(null);
      setMenu(null);
      r.current.engine?.setInteractive(!r.current.zoom?.active);
    }
    setPanelState(p);
  }, []);
  const chapterOf = useCallback((page: number) => chapterFor(toc, page), [toc]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 2500);
  }, []);

  // ------------------------------------------------------------ geometry
  /**
   * Pages of the current view with their visible rectangles in host
   * coordinates, and where each whole page lies (`full`: past the visible
   * rectangle when margins are trimmed). Page fractions map onto `full`.
   */
  const viewRects = useCallback((): ViewRect[] => {
    const { engine, start: s, layout: lay, pageCount: n, crop } = r.current;
    if (!engine || !n) return [];
    const { scroll } = r.current;
    if (scroll?.active) return scroll.rects().map((v) => ({ ...v, full: fullPageRect(v, crop) }));
    const L = engine.getLayout();
    const pages = viewPages(s, lay, n);
    const make = (page: number, x: number): ViewRect => {
      const v = { x, y: L.top, w: L.page.width, h: L.page.height };
      return { page, ...v, full: fullPageRect(v, crop) };
    };
    if (lay === 'single') return [make(pages[0]!, L.spineX)];
    const out = [make(pages[0]!, L.spineX - L.page.width)];
    if (pages[1] !== null && pages[1] !== undefined) out.push(make(pages[1], L.spineX));
    return out;
  }, []);

  /** Host point -> page and page fractions. `nearest` picks the closest page when between pages. */
  const toPage = useCallback(
    (p: { x: number; y: number }, nearest = false) => {
      const rects = viewRects();
      let hit = rects.find((v) => p.x >= v.x && p.x <= v.x + v.w && p.y >= v.y && p.y <= v.y + v.h);
      if (!hit && nearest && rects.length) {
        const away = (v: ViewRect) => Math.hypot(p.x - (v.x + v.w / 2), Math.max(v.y - p.y, 0, p.y - v.y - v.h));
        hit = rects.reduce((a, b) => (away(a) <= away(b) ? a : b));
      }
      return hit ? { page: hit.page, fx: (p.x - hit.full.x) / hit.full.w, fy: (p.y - hit.full.y) / hit.full.h } : null;
    },
    [viewRects],
  );

  /** Page-fraction rectangles on a page -> host rectangles (for overlays and hit tests). */
  const toHost = useCallback(
    (page: number, rects: readonly Box[]): Box[] => {
      const v = viewRects().find((x) => x.page === page)?.full;
      if (!v) return [];
      return rects.map((rc) => ({ x: v.x + rc.x * v.w, y: v.y + rc.y * v.h, w: rc.w * v.w, h: rc.h * v.h }));
    },
    [viewRects],
  );

  /** Caret under a host point (nearest on the nearest page when `nearest`). */
  const caretAt = useCallback(
    (p: { x: number; y: number }, nearest: boolean): TextPos | null => {
      const at = toPage(p, nearest);
      if (!at) return null;
      const t = r.current.texts.get(at.page);
      if (!t) return null;
      const offset = hitTest(t, at.fx, at.fy, nearest);
      return offset === null ? null : { page: at.page, offset };
    },
    [toPage],
  );

  // ------------------------------------------------------------ view
  /** Hand the engine the current view and its neighbours, rendered or not (yet). */
  const refresh = useCallback(() => {
    const { engine, source, start: s, layout: lay, pageCount: n } = r.current;
    if (!engine || !source || n === 0) return;
    const { scroll } = r.current;
    if (scroll?.active) {
      const pages = scroll.visible;
      source.setCenter(pages, 2);
      scroll.draw((p) => source.peek(p), resolvedTheme());
      setVisible(pages.join());
      setStart(s);
      return;
    }
    const toView = (st: number) => viewPages(st, lay, n).map((p) => (p === null ? null : (source.peek(p) ?? null)));
    const next = nextViewStart(s, lay, n);
    const prev = previousViewStart(s, lay);
    engine.setPages({
      current: toView(s),
      next: next === null ? null : toView(next),
      previous: prev === null ? null : toView(prev),
    });
    source.setCenter(
      viewPages(s, lay, n).filter((p): p is number => p !== null),
      lay === 'spread' ? 4 : 3,
    );
    r.current.pendingRefresh = false;
    setStart(s);
  }, []);

  /** Write the current position now. */
  const persist = useCallback(async () => {
    const { epub, place, start: page, pageCount: n, blocks, savedPages } = r.current;
    if (!n) return;
    const { store } = await getServices();
    if (epub) {
      // Until every page is made, go by the share of the text.
      const [at, of] = epub.complete ? [page, n] : [epub.progressAt(place) * (savedPages - 1), savedPages];
      await store.setPosition(bookId, at, of, epub.blockIdAt(place), place);
    } else {
      const first = blocks.find((b) => b.page === page && b.kind !== 'figure');
      await store.setPosition(bookId, page, n, first?.id ?? null);
    }
  }, [bookId]);

  /** The reader moved: remember where, and save it shortly. */
  const savePosition = useCallback(() => {
    const { epub } = r.current;
    if (epub) r.current.place = epub.placeOf(r.current.start);
    window.clearTimeout(r.current.saveTimer);
    r.current.saveTimer = window.setTimeout(() => {
      r.current.saveTimer = 0;
      void persist();
    }, 400);
  }, [persist]);

  const clearSelection = useCallback(() => {
    r.current.selection = null;
    setSelection(null);
    setMenu(null);
    r.current.engine?.setInteractive(!r.current.zoom?.active);
  }, []);

  const exitZoom = useCallback(() => {
    r.current.zoom?.exit();
    r.current.engine?.setInteractive(true);
    setZoomed(false);
  }, []);

  const goTo = useCallback(
    (page: number, spot?: { y: number }) => {
      const n = r.current.pageCount;
      if (!n) return;
      if (r.current.zoom?.active) exitZoom();
      clearSelection();
      r.current.start = viewStart(Math.min(n - 1, Math.max(0, page)), r.current.layout);
      const { scroll, crop } = r.current;
      // `spot` is a height on the whole page (0..1): a page can be taller than the screen.
      if (scroll?.active) scroll.jump(r.current.start, spot ? (spot.y - crop.y) / crop.h : 0, !!spot);
      refresh();
      savePosition();
    },
    [refresh, savePosition, exitZoom, clearSelection],
  );

  /** Start zooming the page under `point` (host coordinates). */
  const enterZoom = useCallback(
    (point: { x: number; y: number }) => {
      const { engine, source, zoom } = r.current;
      if (!engine || !source || !zoom || zoom.active) return null;
      const rects = viewRects();
      const v = rects.find((x) => point.x >= x.x && point.x <= x.x + x.w && point.y >= x.y && point.y <= x.y + x.h) ?? rects.at(-1);
      if (!v) return null;
      clearSelection();
      engine.setInteractive(false);
      zoom.enter(v.page, source.peek(v.page) ?? null, { x: v.x, y: v.y, width: v.w, height: v.h }, ZOOM_CSS_FILTER[resolvedTheme()]);
      setZoomed(true);
      // The zoomed page gets the whole screen; "Done" stays on top.
      setChrome(false);
      setPanel(null);
      return zoom;
    },
    [viewRects, clearSelection],
  );

  // ------------------------------------------------------------ highlights
  /** Replace the highlight list and repaint the pages that changed. */
  const applyHighlights = useCallback((next: Highlight[], pages: Iterable<number>) => {
    r.current.highlights = next;
    setHighlights(next);
    r.current.source?.invalidate(new Set(pages));
  }, []);

  const highlightAt = useCallback(
    (p: { x: number; y: number }): Highlight | null => {
      for (const h of r.current.highlights) {
        if (h.orphaned) continue;
        for (const piece of h.selectors.pieces) {
          for (const b of toHost(piece.page, piece.rects)) {
            if (p.x >= b.x - 2 && p.x <= b.x + b.w + 2 && p.y >= b.y - 2 && p.y <= b.y + b.h + 2) return h;
          }
        }
      }
      return null;
    },
    [toHost],
  );

  /** Follow a link under (or within a fingertip of) a point. EPUB only. */
  const followLink = useCallback(
    (point: { x: number; y: number }): boolean => {
      const { epub, texts } = r.current;
      if (!epub || r.current.zoom?.active) return false;
      for (const [dx, dy] of [[0, 0], [-9, 0], [9, 0], [0, -9], [0, 9]] as const) {
        const at = toPage({ x: point.x + dx, y: point.y + dy });
        const t = at && texts.get(at.page);
        const caret = t ? hitTest(t, at!.fx, at!.fy) : null;
        if (caret === null) continue;
        const link = epub.linkAt(at!.page, caret) ?? epub.linkAt(at!.page, caret - 1);
        if (!link) continue;
        if (typeof link === 'string') window.open(link, '_blank', 'noopener,noreferrer');
        else if (!epub.complete) showToast('Still making pages. Try again in a moment.');
        else {
          setBack(epub.placeOf(r.current.start));
          goTo(epub.pageOf(link));
        }
        return true;
      }
      return false;
    },
    [toPage, goTo, showToast],
  );
  const followLinkRef = useRef(followLink);
  followLinkRef.current = followLink;

  /** A tap in the middle of the page: open a highlight, follow a link, zoom (double-tap), or show/hide the controls. */
  const centerTap = useCallback(
    (point: { x: number; y: number }) => {
      setFlash(null);
      const h = highlightAt(point);
      if (h) {
        window.clearTimeout(r.current.tapTimer);
        r.current.tapTimer = 0;
        r.current.engine?.setInteractive(false);
        setMenu({ kind: 'highlight', id: h.id });
        return;
      }
      if (followLink(point)) return;
      if (r.current.tapTimer) {
        window.clearTimeout(r.current.tapTimer);
        r.current.tapTimer = 0;
        const z = enterZoom(point);
        if (z) {
          z.set(zoomAbout(z.state, 2.5, point), false);
          z.settle();
        }
        return;
      }
      r.current.tapTimer = window.setTimeout(() => {
        r.current.tapTimer = 0;
        setChrome((c) => !c);
        setPanel(null);
      }, DOUBLE_TAP_MS);
    },
    [highlightAt, enterZoom, followLink],
  );
  const centerTapRef = useRef(centerTap);
  centerTapRef.current = centerTap;

  const createHighlight = async (style: HighlightStyle, color: HighlightColor): Promise<Highlight | null> => {
    const range = r.current.selection;
    if (!range) return null;
    const { epub } = r.current;
    const onPages = buildSelectors(range, r.current.texts);
    const selectors = onPages && epub ? epub.toStored(onPages) : onPages;
    // Close the selection right away; saving happens in the background.
    clearSelection();
    if (!selectors) return null;
    // Block selector: the block (stable id) the highlight starts in.
    const piece = selectors.pieces[0];
    const blk = piece && r.current.blocks.find((b) => b.page === piece.page && b.start <= piece.start && piece.start < b.end);
    if (!epub && piece && blk) {
      selectors.blockId = blk.id;
      selectors.blockStart = piece.start - blk.start;
      selectors.blockEnd = Math.min(piece.end, blk.end) - blk.start;
    }
    const { highlights: store } = await getServices();
    let h = await store.add(bookId, { style, color, selectors });
    if (epub) {
      r.current.stored.set(h.id, selectors);
      h = onCurrentPages(epub, h, selectors);
    }
    const next = [...r.current.highlights, h].sort((a, b) => a.page - b.page || (a.selectors.pieces[0]?.start ?? 0) - (b.selectors.pieces[0]?.start ?? 0));
    applyHighlights(next, pagesOf(h));
    return h;
  };

  const updateHighlight = async (id: string, patch: Partial<Pick<Highlight, 'style' | 'color' | 'note'>>) => {
    const { highlights: store } = await getServices();
    await store.update(id, patch);
    const old = r.current.highlights.find((h) => h.id === id);
    if (!old) return;
    const note = patch.note === undefined ? old.note : patch.note?.trim() ? patch.note : null;
    const updated = { ...old, ...patch, note, updatedAt: Date.now() };
    applyHighlights(
      r.current.highlights.map((h) => (h.id === id ? updated : h)),
      patch.style || patch.color ? pagesOf(old) : [],
    );
  };

  const deleteHighlight = async (id: string) => {
    const old = r.current.highlights.find((h) => h.id === id);
    if (!old) return;
    const { highlights: store } = await getServices();
    await store.remove(id);
    applyHighlights(
      r.current.highlights.filter((h) => h.id !== id),
      pagesOf(old),
    );
    setMenu(null);
    r.current.engine?.setInteractive(true);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(cleanText(text));
      showToast('Copied');
    } catch {
      showToast('Copying is not allowed here');
    }
  };

  const openNote = (h: Highlight) => {
    setNote({ id: h.id, text: h.note ?? '' });
    setMenu(null);
    noteRef.current?.showModal();
  };

  // ------------------------------------------------------------ open the book
  useEffect(() => {
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    const closing = new AbortController();
    cleanups.push(() => closing.abort());
    // A search result to open at, used once: a reload returns to the reading place.
    let openAt = target?.at ?? null;
    if (target?.query) history.replaceState(history.state, '', bookHref(bookId));
    (async () => {
      try {
        const { store, highlights: hlStore, core, blocks: blockStore, search } = await getServices();
        const b = await store.get(bookId);
        if (!b) throw new Error('This book is not in your library.');
        const bytes = await store.readFile(b);
        const doc: BookDocument = b.format === 'epub' ? await EpubDocument.open(bytes, core) : await PdfDocument.open(bytes);
        const epub = doc instanceof EpubDocument ? doc : null;
        if (cancelled) {
          doc.destroy();
          return;
        }
        const pos = await store.getPosition(bookId);
        const host = hostRef.current!;
        const wrap = wrapRef.current!;
        const first = doc.firstPageSize;
        const engine = new PageTurnEngine(host, {
          mode: getSettings().turnMode,
          axis: getSettings().flow === 'swipe' ? 'vertical' : 'horizontal',
          look: LOOKS[resolvedTheme()],
          pageAspect: first.width / first.height,
          layout: 'single',
        });
        const source = new PdfPageSource(doc);
        const textSource: TextSource = epub ?? new PageTextSource(doc as PdfDocument, core);
        engine.tapFilter = (at) => followLinkRef.current(at);
        source.setDecorator((i) => decorationsFor(r.current.highlights, i));
        const zoom = new ZoomLayer(wrap, async (page, devicePerCss, ox, oy, w, h, signal) => {
          // The zoom box is the page's visible (maybe trimmed) region; the PDF
          // is rendered in whole-page coordinates.
          const pt = await doc.pageSize(page);
          const crop = r.current.crop;
          const scale = devicePerCss * (zoom.box.width / (pt.width * crop.w));
          ox += crop.x * pt.width * scale;
          oy += crop.y * pt.height * scale;
          const bitmap = await doc.renderRegion(page, scale, ox, oy, w, h, signal);
          const decorations = decorationsFor(r.current.highlights, page);
          if (!decorations.length) return bitmap;
          // Paint the annotations onto the sharp region too.
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          paintDecorations(ctx, decorations, pt.width * scale, pt.height * scale, ox, oy);
          return createImageBitmap(canvas);
        });
        const scroll = new ScrollView(scrollRef.current!);
        Object.assign(r.current, { scroll, engine, doc, source, zoom, textSource, epub, pageCount: doc.pageCount, start: epub ? 0 : (pos?.page ?? 0), savedPages: b.pageCount });
        if (epub && pos) {
          // Chapters and offsets hold for one parser version; block ids for all.
          const same = b.parserVersion === epub.book.parserVersion;
          r.current.place = (!same && epub.placeOfBlock(pos.blockId)) || { chapter: pos.page, offset: pos.offset };
        }
        if (epub && openAt) r.current.place = { chapter: openAt.page, offset: openAt.start };
        window.__reader = {
          engine,
          page: () => r.current.start,
          layout: () => r.current.layout,
          zoomed: () => !!r.current.zoom?.active,
          locate: async (text) => {
            for (const v of viewRects()) {
              const t = await textSource.pageText(v.page);
              const i = t.text.indexOf(text);
              if (i < 0) continue;
              const rects = rangeRects(t, i, i + text.length);
              const hostRects = toHost(v.page, rects);
              const a = hostRects[0]!;
              const z = hostRects.at(-1)!;
              return { x0: a.x + 1, y0: a.y + a.h / 2, x1: z.x + z.w - 1, y1: z.y + z.h / 2 };
            }
            return null;
          },
          pageWords: async () => cleanText(await textSource.pageString(r.current.start)),
          blocks: () => (epub ? (epub.complete ? epub.book.blocks.length : 0) : r.current.blocks.length),
        };

        source.onReady = () => {
          // Never swap textures in the middle of a turn.
          if (engine.busy) r.current.pendingRefresh = true;
          else refresh();
        };
        const onSettled = () => {
          if (r.current.pendingRefresh) refresh();
        };
        cleanups.push(
          engine.on('turned', (dir) => {
            const { start: st, layout: lay, pageCount: n } = r.current;
            const next = dir === 'forward' ? nextViewStart(st, lay, n) : previousViewStart(st, lay);
            if (next !== null) r.current.start = next;
            refresh();
            savePosition();
            setChrome(false);
            setFlash(null);
          }),
          engine.on('cancelled', onSettled),
          engine.on('tap', (zone, point) => {
            if (zone === 'center') centerTapRef.current(point);
          }),
        );

        let shownPages = '';
        scroll.onScroll = (byUser) => {
          const page = scroll.page;
          const pages = scroll.visible.join();
          if (page !== r.current.start || pages !== shownPages) {
            shownPages = pages;
            r.current.start = page;
            refresh();
            if (byUser) savePosition();
          }
          if (byUser) setChrome(false);
          if (r.current.selection || menuRef.current || flashRef.current) setScrollTick((t) => t + 1);
        };

        // ---- EPUB: make pages for this screen and these type settings.
        let typing: AbortController | null = null;
        let typeKey = '';
        cleanups.push(() => typing?.abort());
        const typesetBook = async (epub: EpubDocument) => {
          const { width: W, height: H } = host.getBoundingClientRect();
          if (!W || !H) return;
          const s = getSettings();
          const scrolling = s.flow === 'scroll';
          const two = s.layout === 'spread' || (s.layout === 'auto' && W >= 900 && W > H * 1.15);
          const lay: ReaderLayout = s.flow === 'turn' && two ? 'spread' : 'single';
          // The page is exactly the room the engine gives it, so text is drawn at its true size.
          const margin = Math.min(16, W * 0.02, H * 0.02);
          const size = scrolling
            ? { width: Math.min(MAX_PAGE_W, W), height: Math.max(300, H - TOP - GAP) }
            : { width: (W - 2 * margin) / (lay === 'spread' ? 2 : 1), height: H - 2 * margin };
          const style = pageStyle(s, size, scrolling);
          const key = JSON.stringify([style, lay, s.flow]);
          if (key === typeKey) return;
          typeKey = key;
          typing?.abort();
          const { signal } = (typing = new AbortController());
          if (r.current.zoom?.active) exitZoomRef.current();
          clearSelectionRef.current();
          const pauseForReader = async () => {
            while (!signal.aborted && (engine.busy || r.current.selection || menuRef.current || r.current.zoom?.active)) {
              await new Promise((done) => setTimeout(done, 100));
            }
          };
          for await (const made of epub.typeset(style, r.current.place, signal, setMaking)) {
            // The rest of the pages must not arrive in the middle of a turn or a selection.
            await pauseForReader();
            if (signal.aborted) return;
            epub.use(made);
            const n = epub.pageCount;
            Object.assign(r.current, { layout: lay, pageCount: n, start: viewStart(epub.pageOf(r.current.place), lay) });
            r.current.texts.clear();
            r.current.highlights = r.current.highlights.map((h) => onCurrentPages(epub, h, r.current.stored.get(h.id) ?? h.selectors));
            source.reset();
            const pageAspect = style.pageW / style.pageH;
            engine.setOptions({ layout: lay, pageAspect, axis: s.flow === 'swipe' ? 'vertical' : 'horizontal' });
            if (scrolling) scroll.show(pageAspect, n, r.current.start, true);
            else if (scroll.active) scroll.hide();
            host.style.visibility = scrolling ? 'hidden' : '';
            source.setTarget(scrolling ? scroll.pageWidth : engine.getLayout().page.width, Math.min(window.devicePixelRatio || 1, 2));
            setLayout(lay);
            setPageCount(n);
            setHighlights(r.current.highlights);
            setToc(epub.toc());
            setFlash(null);
            setSettled(made.complete);
            setLayoutVersion((v) => v + 1);
            refresh();
            // Again when all pages are made: their numbers have changed.
            if (openAt) revealRef.current(epub.onPage(openAt.page, openAt.start, openAt.end));
            if (made.complete) openAt = null;
            if (made.complete) void persist(); // the library shows the new page count
          }
          if (!signal.aborted) setMaking(null);
        };

        const relayout = () => {
          if (epub) {
            void typesetBook(epub).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
            return;
          }
          const rect = host.getBoundingClientRect();
          const pref = getSettings().layout;
          const crop = r.current.crop;
          const shown = (first.width * crop.w) / (first.height * crop.h);
          const lay: ReaderLayout =
            getSettings().flow !== 'turn' ? 'single' : pref === 'auto' ? autoLayout(rect.width, rect.height, shown, doc.pageCount) : pref === 'spread' && doc.pageCount > 1 ? 'spread' : 'single';
          r.current.layout = lay;
          setLayout(lay);
          engine.setOptions({ layout: lay, pageAspect: shown, axis: getSettings().flow === 'swipe' ? 'vertical' : 'horizontal' });
          const scrolling = getSettings().flow === 'scroll';
          if (scrolling) scroll.show(shown, doc.pageCount, r.current.start);
          else if (scroll.active) scroll.hide();
          host.style.visibility = scrolling ? 'hidden' : '';
          source.setTarget(scrolling ? scroll.pageWidth : engine.getLayout().page.width, Math.min(window.devicePixelRatio || 1, 2));
          r.current.start = viewStart(r.current.start, lay);
          if (r.current.zoom?.active) exitZoomRef.current();
          clearSelectionRef.current();
          refresh();
          setLayoutVersion((v) => v + 1); // marks move with the page
        };
        relayoutRef.current = relayout;
        let resizeTimer = 0;
        const ro = new ResizeObserver(() => {
          window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(relayout, 80);
        });
        ro.observe(host);
        cleanups.push(() => ro.disconnect());

        // Highlights first, so the first pages are painted with them.
        let list = await hlStore.list(bookId);
        if (epub && b.parserVersion !== epub.book.parserVersion) {
          if (list.length) {
            // Made with another parser version: find the text again, chapter by chapter.
            const found = await reanchor(list, epub.chapters.length, (c) => Promise.resolve(epub.chapterText(c)), (q) => core.findQuotes(q));
            for (const h of found.changed) await hlStore.update(h.id, { selectors: h.selectors, orphaned: h.orphaned });
            list = list.map((h) => found.changed.find((x) => x.id === h.id) ?? h);
          }
          await store.setParserVersion(bookId, epub.book.parserVersion);
        }
        if (epub) r.current.stored = new Map(list.map((h) => [h.id, h.selectors]));
        r.current.highlights = list;
        setHighlights(list);
        if (cancelled) return;
        relayout();

        setBook(b);
        if (!epub) {
          setPageCount(doc.pageCount);
          setSettled(true);
          if (openAt) revealRef.current(openAt);
        }
        if (target?.query && !target.at) setPanel('search');
        await store.markOpened(bookId);
        void store.bookmarks(bookId).then((bm) => !cancelled && setBookmarks(bm));

        const makeSearchable = async (ready: () => Promise<unknown>) => {
          if (!(await search.isReady(bookId))) {
            await ready();
            if (closing.signal.aborted || !(await search.index(bookId, closing.signal))) return;
          }
          if (!cancelled) setIndexed(true);
        };
        if (epub) {
          // Parsed when opened; index it when its pages are done.
          while (!epub.complete && !cancelled) await new Promise((done) => setTimeout(done, 200));
          if (cancelled) return;
          await makeSearchable(async () => {
            await blockStore.replace(bookId, { blocks: await epubBlocks(epub.book), parserVersion: epub.book.parserVersion }, { recordVersion: false, signal: closing.signal });
          }).catch((err: unknown) => console.warn('indexing failed', err));
          return;
        }

        // The parsed document model: load it, or build it in the background.
        const info = await core.coreInfo();
        const outline = await doc.outline();
        const useModel = (blocks: Block[]) => {
          r.current.blocks = blocks;
          r.current.blockIndex = new Map(blocks.map((x) => [x.id, { page: x.page, start: x.start, end: x.end }]));
          r.current.furniture = outsideBlocks(blocks, doc.pageCount);
          setLayoutVersion((v) => v + 1);
          r.current.contentCrop = contentCrop(blocks);
          applyCropRef.current();
          if (!outline.length) {
            setToc(tocFromHeadings(blocks.filter((x) => x.kind === 'heading')));
            setTocDetected(true);
          }
        };
        if (!cancelled) setToc(outline);
        const current = b.parserVersion === info.parserVersion && (await blockStore.count(bookId)) > 0;
        if (current) useModel(await blockStore.all(bookId));

        // Check every highlight still points at its text (docs/adr/0013).
        const checkHighlights = async (index: BlockIndex | undefined) => {
          const list = r.current.highlights;
          if (!list.length || cancelled) return;
          const result = await reanchor(list, doc.pageCount, (p) => textSource.pageText(p), (q) => core.findQuotes(q), index);
          if (cancelled || !result.changed.length) return;
          for (const h of result.changed) await hlStore.update(h.id, { selectors: h.selectors, orphaned: h.orphaned });
          const byId = new Map(result.changed.map((h) => [h.id, h]));
          applyHighlights(
            r.current.highlights.map((h) => byId.get(h.id) ?? h),
            result.changed.flatMap((h) => [...pagesOf(h), ...pagesOf(list.find((x) => x.id === h.id)!)]),
          );
        };
        await checkHighlights(current ? r.current.blockIndex : undefined);

        if (!current && !cancelled) {
          const abort = new AbortController();
          cleanups.push(() => abort.abort());
          setAnalysis({ done: 0, total: doc.pageCount });
          try {
            const model = await analyzeBook(
              doc as PdfDocument,
              core,
              (done, total) => !cancelled && setAnalysis({ done, total }),
              abort.signal,
              () => engine.busy,
            );
            if (model && !cancelled) {
              await blockStore.replace(bookId, model);
              useModel(model.blocks);
            }
          } catch (err) {
            console.warn('layout analysis failed', err);
          } finally {
            if (!cancelled) setAnalysis(null);
          }
        }
        if (!cancelled && r.current.blocks.length) {
          await makeSearchable(() => Promise.resolve()).catch((err: unknown) => console.warn('indexing failed', err));
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
      for (const c of cleanups) c();
      const { engine, source, doc, zoom, saveTimer } = r.current;
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        r.current.saveTimer = 0;
        void persist();
      }
      engine?.destroy();
      source?.dispose();
      zoom?.destroy();
      r.current.scroll?.destroy();
      r.current.scroll = null;
      doc?.destroy();
      r.current.engine = null;
      r.current.source = null;
      r.current.doc = null;
      r.current.epub = null;
      r.current.stored = new Map();
      r.current.zoom = null;
      r.current.texts.clear();
      r.current.textSource = null;
      r.current.blocks = [];
      r.current.furniture = new Map();
      delete window.__reader;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // Stable references to the latest callbacks for the long-lived handlers above.
  const exitZoomRef = useRef(exitZoom);
  exitZoomRef.current = exitZoom;
  const clearSelectionRef = useRef(clearSelection);
  clearSelectionRef.current = clearSelection;
  const relayoutRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!chrome) {
      setAutoHide(false);
      return;
    }
    if (!autoHide || panel || !book) return;
    const t = window.setTimeout(() => {
      const top = wrapRef.current?.querySelector('.chrome.top');
      const bottom = wrapRef.current?.querySelector('.chrome.bottom');
      const active = document.activeElement;
      if (active && (top?.contains(active) || bottom?.contains(active))) return;
      setChrome(false);
    }, AUTO_HIDE_MS);
    return () => window.clearTimeout(t);
  }, [chrome, autoHide, panel, book]);

  /** Trim margins (when on and the book's content is known), or show whole pages. */
  const applyCrop = useCallback(() => {
    const want = getSettings().trimMargins && r.current.contentCrop ? r.current.contentCrop : FULL_PAGE;
    const c = r.current.crop;
    if (c.x === want.x && c.y === want.y && c.w === want.w && c.h === want.h) return;
    r.current.crop = want;
    r.current.source?.setCrop(want);
    relayoutRef.current();
  }, []);
  const applyCropRef = useRef(applyCrop);
  applyCropRef.current = applyCrop;
  useEffect(() => applyCrop(), [settings.trimMargins, applyCrop]);

  // Load the text of the visible pages (for selection and highlights).
  useEffect(() => {
    const textSource = r.current.textSource;
    if (!textSource || !pageCount) return;
    let alive = true;
    const pages = visible && r.current.scroll?.active ? visible.split(',').map(Number) : viewPages(start, layout, pageCount).filter((p): p is number => p !== null);
    for (const p of pages) {
      if (r.current.texts.has(p)) continue;
      void textSource.pageText(p).then((t) => {
        if (!alive) return;
        r.current.texts.set(p, t);
        // Keep only the texts of nearby pages.
        for (const k of r.current.texts.keys()) if (Math.abs(k - p) > 6) r.current.texts.delete(k);
        setTextsVersion((v) => v + 1);
      });
    }
    return () => {
      alive = false;
    };
  }, [start, layout, pageCount, visible, layoutVersion]);

  // Theme and turn style follow the settings live.
  useEffect(() => {
    r.current.engine?.setOptions({ look: LOOKS[theme], mode: settings.turnMode });
    if (r.current.zoom?.active) r.current.zoom.el.style.filter = ZOOM_CSS_FILTER[theme];
    if (r.current.scroll?.active) refresh(); // its pages are painted in the theme's colours
  }, [theme, settings.turnMode, refresh]);
  useEffect(() => {
    relayoutRef.current();
  }, [settings.layout, settings.flow, settings.fontFamily, settings.fontSize, settings.lineSpacing, settings.textMargins]);

  // ------------------------------------------------------------ gestures: selection and zoom
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { dist: number; mid: { x: number; y: number }; z: ZoomState } | null = null;
    let last: { x: number; y: number } | null = null;
    let lastTap = 0;
    let moved = 0;
    // Text selection in progress (mouse drag, or touch after a long press).
    let sel: { pointerId: number; anchor: TextPos; word: TextRange | null; down: { x: number; y: number }; moved: boolean } | null = null;
    let press: { pointerId: number; at: { x: number; y: number }; timer: number } | null = null;
    // Scroll mode has no page-turn engine to report taps.
    let tap: { pointerId: number; at: { x: number; y: number }; t: number } | null = null;

    const local = (e: PointerEvent) => {
      const b = wrap.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const geometry = () => {
      const [a, b] = [...pointers.values()];
      return { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
    };
    const setRange = (range: TextRange) => {
      r.current.selection = range;
      setSelection(range);
    };
    const cancelPress = () => {
      if (press) window.clearTimeout(press.timer);
      press = null;
    };
    /** Long press on touch: select the word under the finger. */
    const startLongPress = (e: PointerEvent, at: { x: number; y: number }) => {
      cancelPress();
      const pointerId = e.pointerId;
      press = {
        pointerId,
        at,
        timer: window.setTimeout(() => {
          press = null;
          const caret = caretAt(at, false);
          if (!caret) return;
          const t = r.current.texts.get(caret.page)!;
          const [s, e2] = wordAt(t.text, caret.offset);
          r.current.engine?.setInteractive(false); // the finger now selects instead of turning
          const word = { start: { page: caret.page, offset: s }, end: { page: caret.page, offset: e2 } };
          sel = { pointerId, anchor: word.start, word, down: at, moved: true };
          setRange(word);
          setMenu(null);
          navigator.vibrate?.(8);
        }, LONG_PRESS_MS),
      };
    };

    const onDown = (e: PointerEvent) => {
      // Controls keep their own clicks; only the page area takes gestures.
      if ((e.target as HTMLElement).closest('.chrome, .panel, .panel-scrim, dialog, button, a, input, textarea, .ann-menu, .sel-handle')) return;
      const p = local(e);
      const zoom = r.current.zoom;

      // A selection or highlight menu is open: a tap elsewhere closes it.
      if (r.current.selection || menuRef.current) {
        e.stopPropagation();
        clearSelectionRef.current();
        return;
      }

      pointers.set(e.pointerId, p);
      const scroll = r.current.scroll;
      // A touch that stops a fling is not a tap.
      const still = performance.now() - (scroll?.movedAt ?? 0) > 120;
      tap = scroll?.active && !zoom?.active && pointers.size === 1 && e.button === 0 && still ? { pointerId: e.pointerId, at: p, t: e.timeStamp } : null;
      if (zoom && !zoom.active && pointers.size === 2) {
        // Second finger down: this is a pinch, not a page turn or a selection.
        cancelPress();
        if (!enterZoomRef.current(geometry().mid)) return;
      }
      if (zoom?.active) {
        wrap.setPointerCapture(e.pointerId);
        moved = 0;
        if (pointers.size >= 2) pinch = { ...geometry(), z: zoom.state };
        else last = p;
        return;
      }

      if (pointers.size !== 1) return;
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        if (e.button !== 0) return;
        // Dragging on text selects it; dragging from the margins turns the page.
        const at = toPageRef.current(p);
        const t = at && r.current.texts.get(at.page);
        if (!at || !t || !isOnText(t, at.fx, at.fy)) return;
        const caret = caretAt(p, true);
        if (!caret) return;
        e.stopPropagation(); // the page-turn engine never sees this press
        e.preventDefault();
        wrap.setPointerCapture(e.pointerId);
        sel = { pointerId: e.pointerId, anchor: caret, word: null, down: p, moved: false };
      } else {
        startLongPress(e, p);
      }
    };

    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (press && press.pointerId === e.pointerId && Math.hypot(p.x - press.at.x, p.y - press.at.y) > 5) cancelPress();
      if (sel && sel.pointerId === e.pointerId) {
        e.stopPropagation();
        if (!sel.moved && Math.hypot(p.x - sel.down.x, p.y - sel.down.y) < 4) return;
        sel.moved = true;
        const caret = caretAt(p, true);
        if (!caret) return;
        if (sel.word) {
          // Extending a long-pressed word keeps the whole word selected.
          const w = sel.word;
          setRange(caret.page < w.start.page || (caret.page === w.start.page && caret.offset < w.start.offset) ? { start: caret, end: w.end } : { start: w.start, end: caret });
        } else {
          setRange(ordered(sel.anchor, caret));
        }
        return;
      }
      if (!pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId)!;
      pointers.set(e.pointerId, p);
      const zoom = r.current.zoom;
      if (!zoom?.active) return;
      moved += Math.hypot(p.x - prev.x, p.y - prev.y);
      if (pointers.size >= 2 && pinch) {
        const g = geometry();
        const z = zoomAbout(pinch.z, g.dist / pinch.dist, pinch.mid);
        zoom.set(panBy(z, g.mid.x - pinch.mid.x, g.mid.y - pinch.mid.y));
      } else if (last) {
        zoom.set(clampZoom(panBy(zoom.state, p.x - last.x, p.y - last.y), zoom.box, zoom.viewport));
        last = p;
      }
    };

    const onUp = (e: PointerEvent) => {
      if (press?.pointerId === e.pointerId) cancelPress();
      if (sel && sel.pointerId === e.pointerId) {
        e.stopPropagation();
        const s = sel;
        sel = null;
        pointers.delete(e.pointerId);
        const range = r.current.selection;
        if (!s.moved || !range || isEmpty(range)) {
          // A click on text without dragging is a tap.
          clearSelectionRef.current();
          if (e.type === 'pointerup') centerTapRef.current(local(e));
          return;
        }
        r.current.engine?.setInteractive(false);
        setMenu({ kind: 'selection' });
        return;
      }
      if (tap?.pointerId === e.pointerId) {
        const p = local(e);
        const isTap = e.type === 'pointerup' && e.timeStamp - tap.t < 300 && Math.hypot(p.x - tap.at.x, p.y - tap.at.y) < 8;
        tap = null;
        if (isTap) centerTapRef.current(p);
      }
      if (!pointers.delete(e.pointerId)) return;
      const zoom = r.current.zoom;
      if (!zoom?.active) return;
      if (pointers.size === 1) {
        // One finger lifted from a pinch: continue as a pan with the other.
        pinch = null;
        last = [...pointers.values()][0]!;
        return;
      }
      if (pointers.size > 0) return;
      pinch = null;
      last = null;
      const now = performance.now();
      if (moved < 8) {
        // Double-tap while zoomed: back to the page.
        if (now - lastTap < DOUBLE_TAP_MS) {
          exitZoomRef.current();
          lastTap = 0;
          return;
        }
        lastTap = now;
      }
      if (zoom.state.scale < 1.05) exitZoomRef.current();
      else zoom.settle();
    };

    // In Scroll mode the browser scrolls on touch; hold it back while the
    // finger is selecting text or pinching.
    const onTouchMove = (e: TouchEvent) => {
      if (e.cancelable && (sel || r.current.zoom?.active || e.touches.length > 1)) e.preventDefault();
    };

    const onWheel = (e: WheelEvent) => {
      const zoom = r.current.zoom;
      if (!zoom) return;
      const b = wrap.getBoundingClientRect();
      const p = { x: e.clientX - b.left, y: e.clientY - b.top };
      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch (and ctrl + wheel) on desktop.
        e.preventDefault();
        if (!zoom.active && e.deltaY > 0) return;
        if (!zoom.active && !enterZoomRef.current(p)) return;
        const z = zoomAbout(zoom.state, Math.exp(-e.deltaY * 0.01), p);
        if (z.scale < 1.02) exitZoomRef.current();
        else zoom.set(z);
      } else if (zoom.active) {
        e.preventDefault();
        zoom.set(clampZoom(panBy(zoom.state, -e.deltaX, -e.deltaY), zoom.box, zoom.viewport));
      }
    };
    wrap.addEventListener('pointerdown', onDown, true);
    wrap.addEventListener('pointermove', onMove, true);
    wrap.addEventListener('pointerup', onUp, true);
    wrap.addEventListener('pointercancel', onUp, true);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    scrollRef.current?.addEventListener('touchmove', onTouchMove, { passive: false });
    const scrollEl = scrollRef.current;
    return () => {
      cancelPress();
      wrap.removeEventListener('pointerdown', onDown, true);
      wrap.removeEventListener('pointermove', onMove, true);
      wrap.removeEventListener('pointerup', onUp, true);
      wrap.removeEventListener('pointercancel', onUp, true);
      wrap.removeEventListener('wheel', onWheel);
      scrollEl?.removeEventListener('touchmove', onTouchMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const enterZoomRef = useRef(enterZoom);
  enterZoomRef.current = enterZoom;
  const toPageRef = useRef(toPage);
  toPageRef.current = toPage;
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const flashRef = useRef(flash);
  flashRef.current = flash;

  // ------------------------------------------------------------ keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'f' || e.key === 'F') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setPanel('search');
        setChrome(true);
        return;
      }
      const on = e.target as HTMLElement;
      const inPanel = !!on.closest('.panel');
      if (inPanel && e.key === 'Escape') {
        e.preventDefault();
        setPanel(null);
        return;
      }
      // Keys in a panel, or on a control, belong to it: Space presses a button
      // reached with the keyboard. After a mouse click on one it still turns the page.
      if (inPanel || on.closest('input, select, textarea, dialog') || (e.key === ' ' && keyboardFocus.current && on.closest('button, a, summary'))) return;
      const engine = r.current.engine;
      if (!engine) return;
      if (e.key === 'Escape') {
        if (r.current.zoom?.active) exitZoom();
        else if (r.current.selection || menu) clearSelection();
        else setPanel(null);
        return;
      }
      if (r.current.zoom?.active || r.current.selection) return;
      const scroll = r.current.scroll;
      const step = { ArrowDown: 80, ArrowUp: -80, ArrowRight: 'screen', PageDown: 'screen', ' ': e.shiftKey ? '-screen' : 'screen', ArrowLeft: '-screen', PageUp: '-screen' }[e.key] as
        | number
        | 'screen'
        | '-screen'
        | undefined;
      if (scroll?.active && step !== undefined) {
        e.preventDefault();
        scroll.scrollBy(step);
      } else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) {
        e.preventDefault();
        engine.turn('forward');
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
        e.preventDefault();
        engine.turn('back');
      } else if (e.key === 'Home') goTo(0);
      else if (e.key === 'End') goTo(r.current.pageCount - 1);
      else if (e.key === 'g') {
        e.preventDefault(); // or the "g" lands in the field
        openGoto();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      keyboardFocus.current = e.target instanceof HTMLElement && e.target.matches(':focus-visible');
    };
    window.addEventListener('focusin', onFocus);
    return () => window.removeEventListener('focusin', onFocus);
  }, []);

  // The focus moves into a panel that opens, and back when it closes.
  useEffect(() => {
    if (panel) {
      const el = wrapRef.current?.querySelector<HTMLElement>('.panel');
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    } else {
      openerRef.current?.focus({ preventScroll: true });
      openerRef.current = null;
    }
  }, [panel]);

  useEffect(() => {
    if (!book) return;
    document.title = `${book.title} – Reader`;
    return () => {
      document.title = 'Reader';
    };
  }, [book]);

  // ------------------------------------------------------------ bookmarks
  const currentPages = useMemo(
    () => (pageCount ? viewPages(start, layout, pageCount).filter((p): p is number => p !== null) : []),
    [start, layout, pageCount],
  );
  // EPUB bookmarks are places in the text; find the pages they are on now.
  const bookmarks = useMemo(() => {
    const { epub } = r.current;
    if (!epub) return storedBookmarks;
    void layoutVersion;
    return storedBookmarks.map((b) => ({ ...b, page: epub.pageOf({ chapter: b.page, offset: b.offset }) }));
  }, [storedBookmarks, layoutVersion]);
  const bookmarkHere = bookmarks.find((b) => currentPages.includes(b.page)) ?? null;

  const toggleBookmark = async () => {
    const { store } = await getServices();
    if (bookmarkHere) {
      await store.removeBookmark(bookmarkHere.id);
    } else {
      const page = currentPages[0] ?? 0;
      const { epub } = r.current;
      const chapter = chapterFor(toc, page);
      if (epub) {
        const place = epub.placeOf(page);
        // No page number in the name: it changes with the text size.
        const words = cleanText(await epub.pageString(page)).slice(0, 48);
        await store.addBookmark(bookId, place.chapter, chapter ?? (words || 'Bookmark'), place.offset, epub.blockIdAt(place));
      } else await store.addBookmark(bookId, page, chapter ?? `Page ${page + 1}`);
    }
    setBookmarks(await store.bookmarks(bookId));
  };

  const removeBookmark = async (id: string) => {
    const { store } = await getServices();
    await store.removeBookmark(id);
    setBookmarks(await store.bookmarks(bookId));
  };

  /** G: show the controls and put the cursor in the page number. */
  const openGoto = () => {
    setChrome(true);
    gotoRef.current?.focus();
  };

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => updateSettings({ [k]: v } as Partial<Settings>);

  // ------------------------------------------------------------ overlays
  // Rectangles of the live selection and of a search result, in host coordinates.
  const overlay = useMemo(() => {
    void textsVersion;
    void scrollTick;
    const out: { sel: Box[]; flash: Box[] } = { sel: [], flash: [] };
    if (selection) {
      for (let p = selection.start.page; p <= selection.end.page; p++) {
        const t = r.current.texts.get(p);
        if (!t) continue;
        const s = p === selection.start.page ? selection.start.offset : 0;
        const e = p === selection.end.page ? selection.end.offset : t.text.length;
        out.sel.push(...toHost(p, rangeRects(t, Math.min(s, e), Math.max(s, e))));
      }
    }
    if (flash) {
      const t = r.current.texts.get(flash.page);
      if (t) out.flash = toHost(flash.page, rangeRects(t, flash.start, flash.end));
    }
    return out;
  }, [selection, flash, textsVersion, layoutVersion, scrollTick, visible, start, layout, toHost]);

  const menuHighlight = menu?.kind === 'highlight' ? highlights.find((h) => h.id === menu.id) ?? null : null;
  const menuAt = useMemo(() => {
    let rects: Box[] = overlay.sel;
    if (menuHighlight) rects = menuHighlight.selectors.pieces.flatMap((p) => toHost(p.page, p.rects));
    if (!rects.length || !menu) return null;
    const top = Math.min(...rects.map((b) => b.y));
    const bottom = Math.max(...rects.map((b) => b.y + b.h));
    const x = rects[0]!.x + rects[0]!.w / 2;
    return { top, bottom, x, width: wrapRef.current?.clientWidth ?? 400 };
  }, [overlay.sel, menu, menuHighlight, toHost]);

  // Drag handles to adjust a selection.
  const dragHandle = (which: 'start' | 'end') => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setMenu(null);
    const wrap = wrapRef.current!;
    const move = (ev: PointerEvent) => {
      const b = wrap.getBoundingClientRect();
      const caret = caretAt({ x: ev.clientX - b.left, y: ev.clientY - b.top - (which === 'end' ? 10 : -10) }, true);
      const cur = r.current.selection;
      if (!caret || !cur) return;
      const next = which === 'start' ? ordered(caret, cur.end) : ordered(cur.start, caret);
      r.current.selection = next;
      setSelection(next);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (r.current.selection) setMenu({ kind: 'selection' });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const pickSearchHit = (hit: SearchTarget) => {
    goTo(hit.page);
    if (r.current.scroll?.active) {
      // The match may be below the fold: bring its line into view.
      void r.current.textSource?.pageText(hit.page).then((t) => {
        const line = rangeRects(t, hit.start, hit.end)[0];
        if (line) goTo(hit.page, { y: line.y });
      });
    }
    setPanel(null);
    setFlash({ page: hit.page, start: hit.start, end: hit.end });
    window.setTimeout(() => setFlash((f) => (f && f.page === hit.page && f.start === hit.start ? null : f)), 4000);
  };

  revealRef.current = pickSearchHit;

  /** Where a passage of the search index is in the current pages. */
  const locateHit = (h: TextHit): SearchTarget => r.current.epub?.onPage(h.page, h.start, h.end) ?? h;

  /** The words of the pages on screen, in blocks, for screen readers. */
  const spokenPages = async (): Promise<SpokenBlock[]> => {
    const { epub, blocks, textSource } = r.current;
    const out: SpokenBlock[] = [];
    for (const p of currentPages) {
      const here = epub ? epub.blocksOn(p) : blocks.filter((b) => b.page === p);
      if (here.length) out.push(...here.map(({ kind, level, text }) => ({ kind, level, text: kind === 'code' ? text : cleanText(text) })).filter((b) => b.text));
      else if (textSource) {
        const text = cleanText(await textSource.pageString(p));
        out.push({ kind: 'paragraph', level: 0, text: text || 'This page has no text. It may be a picture or a scan.' });
      }
    }
    return out;
  };

  const debugSource = useRef<DebugSource>({
    engine: () => r.current.engine?.stats() ?? null,
    resetEngine: () => r.current.engine?.resetStats(),
    renderTimes: () => r.current.source?.renderTimes ?? [],
    pages: () => r.current.source?.held ?? { count: 0, bytes: 0 },
  });

  const exportNotes = () => {
    if (!book) return;
    downloadText(`${slug(book.title)}-notes.md`, exportMarkdown(book, highlights, chapterOf));
    showToast('Exported to Markdown');
  };

  if (error) {
    return (
      <div className="reader-error" role="alert">
        <p>{error}</p>
        <a href="#/">Back to the library</a>
      </div>
    );
  }

  /** Focus on a control that has stepped aside brings the controls back. */
  const showControls = () => {
    setAutoHide(false);
    setChrome(true);
  };
  const label = pageCount ? viewLabel(scrub ?? start, layout, pageCount) : '';
  const chapter = pageCount ? chapterFor(toc, scrub ?? start) : null;
  const selText = selection
    ? (() => {
        const s = buildSelectors(selection, r.current.texts);
        return s?.quote ?? '';
      })()
    : '';
  const firstSel = overlay.sel[0];
  const lastSel = overlay.sel.at(-1);

  return (
    <div className={`reader ${chrome ? 'show-chrome' : ''}`} ref={wrapRef}>
      <div className="reader-host" ref={hostRef} data-testid="reader-host" aria-hidden="true" />
      <div className="scroll-view" ref={scrollRef} hidden data-testid="scroll-view" aria-hidden="true" tabIndex={-1} />

      <div className="sel-layer" aria-hidden="true">
        {overlay.sel.map((b, i) => (
          <div key={`s${i}`} className="sel-rect" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />
        ))}
        {overlay.flash.map((b, i) => (
          <div key={`f${i}`} className="flash-rect" style={{ left: b.x - 2, top: b.y - 2, width: b.w + 4, height: b.h + 4 }} />
        ))}
        {selection && firstSel && lastSel && (
          <>
            <div className="sel-handle start" style={{ left: firstSel.x, top: firstSel.y + firstSel.h }} onPointerDown={dragHandle('start')} />
            <div className="sel-handle end" style={{ left: lastSel.x + lastSel.w, top: lastSel.y + lastSel.h }} onPointerDown={dragHandle('end')} />
          </>
        )}
      </div>

      {menu && menuAt && (
        <AnnotationMenu
          anchor={menuAt}
          existing={menuHighlight ? { style: menuHighlight.style, color: menuHighlight.color, hasNote: !!menuHighlight.note } : null}
          onColor={(c) => {
            if (menuHighlight) {
              void updateHighlight(menuHighlight.id, { color: c });
              clearSelection();
            } else void createHighlight('highlight', c);
          }}
          onStyle={(s) => {
            if (menuHighlight) {
              void updateHighlight(menuHighlight.id, { style: s });
              clearSelection();
            } else void createHighlight(s, s === 'strike' ? 'pink' : 'blue');
          }}
          onNote={() => {
            if (menuHighlight) openNote(menuHighlight);
            else void createHighlight('highlight', 'yellow').then((h) => h && openNote(h));
          }}
          onCopy={() => {
            void copyText(menuHighlight ? menuHighlight.selectors.quote : selText);
            if (!menuHighlight) clearSelection();
          }}
          {...(menuHighlight ? { onDelete: () => void deleteHighlight(menuHighlight.id) } : {})}
        />
      )}

      <header className="chrome top" onPointerDown={() => setAutoHide(false)} onFocus={showControls}>
        <a href="#/" className="icon-btn" aria-label="Back to the library">
          <Icon name="back" />
        </a>
        <div className="title-block">
          <span className="book-title">{book?.title ?? 'Opening…'}</span>
          {chapter && (
            <span className="chapter-title" data-testid="chapter-label">
              {chapter}
            </span>
          )}
        </div>
        <button type="button" className="icon-btn" aria-label="Reading settings" aria-expanded={panel === 'settings'} onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
          <Icon name="type" />
        </button>
      </header>

      {/* Reading progress along the bottom edge; a slider while the controls show. */}
      <nav aria-label="Position in the book">
      <input
        type="range"
        className="scrubber"
        min={1}
        max={Math.max(1, pageCount)}
        disabled={!settled}
        value={(scrub ?? start) + 1}
        aria-label="Page"
        tabIndex={chrome ? 0 : -1}
        style={{ '--p': `${pageCount > 1 ? ((scrub ?? start) / (pageCount - 1)) * 100 : 0}%` } as React.CSSProperties}
        onChange={(e) => setScrub(Number(e.target.value) - 1)}
        onPointerUp={() => {
          if (scrub !== null) goTo(scrub);
          setScrub(null);
        }}
        onKeyUp={() => {
          if (scrub !== null) goTo(scrub);
          setScrub(null);
        }}
        data-testid="scrubber"
      />
      </nav>

      {pageCount > 0 && (
        <PageForScreenReaders
          label={viewLabel(start, layout, pageCount)}
          chapter={chapterFor(toc, start)}
          version={`${currentPages.join()} ${layoutVersion}`}
          load={spokenPages}
          onPrevious={start > 0 ? () => goTo(currentPages[0]! - 1) : null}
          onNext={currentPages.at(-1)! < pageCount - 1 ? () => goTo(currentPages.at(-1)! + 1) : null}
        />
      )}
      {settings.debug && <DebugOverlay source={debugSource.current} scroller={scrollRef} />}

      <footer className="chrome bottom" onPointerDown={() => setAutoHide(false)} onFocus={showControls}>
        <div className="dock" role="toolbar" aria-label="Reading tools">
          <button type="button" className="icon-btn" aria-label="Contents and bookmarks" aria-expanded={panel === 'toc'} onClick={() => setPanel(panel === 'toc' ? null : 'toc')}>
            <Icon name="contents" />
          </button>
          <button type="button" className="icon-btn" aria-label="Search in this book" aria-expanded={panel === 'search'} onClick={() => setPanel(panel === 'search' ? null : 'search')}>
            <Icon name="search" />
          </button>
          <button type="button" className="icon-btn" aria-label="Notes and highlights" aria-expanded={panel === 'notes'} onClick={() => setPanel(panel === 'notes' ? null : 'notes')}>
            <Icon name="notes" />
          </button>
          <button
            type="button"
            className={`icon-btn bookmark ${bookmarkHere ? 'on' : ''}`}
            aria-label={bookmarkHere ? 'Remove bookmark' : 'Add bookmark'}
            aria-pressed={!!bookmarkHere}
            onClick={() => void toggleBookmark()}
            data-testid="bookmark-toggle"
          >
            <Icon name={bookmarkHere ? 'bookmarkFilled' : 'bookmark'} />
          </button>
          <span className="dock-sep" aria-hidden="true" />
          {!settled && <span className="page-field mono muted">…</span>}
          {pageCount > 0 && settled && <PageField value={label.split(' / ')[0] ?? ''} pageCount={pageCount} onGo={(p) => goTo(p)} inputRef={gotoRef} />}
        </div>
      </footer>

      {zoomed && (
        <button type="button" className="zoom-exit btn" onClick={exitZoom}>
          Done
        </button>
      )}

      {/* A tap outside an open panel closes it (and does not turn the page). */}
      {panel && <div className="panel-scrim" aria-hidden="true" onPointerDown={() => setPanel(null)} />}

      {panel === 'toc' && (
        <TocPanel
          toc={toc}
          detected={tocDetected}
          bookmarks={bookmarks}
          currentPage={currentPages[0] ?? 0}
          onGo={(p) => {
            goTo(p);
            setPanel(null);
          }}
          onRemoveBookmark={(id) => void removeBookmark(id)}
        />
      )}
      {panel === 'settings' && <SettingsPanel settings={settings} set={set} epub={book?.format === 'epub'} />}
      {panel === 'notes' && (
        <NotesPanel
          highlights={highlights}
          chapterOf={chapterOf}
          onGo={(h) => {
            const piece = h.selectors.pieces[0];
            const line = piece?.rects[0];
            if (line) goTo(h.page, { y: line.y });
            else goTo(h.page);
            setPanel(null);
            if (piece && !h.orphaned) setFlash({ page: piece.page, start: piece.start, end: piece.end });
          }}
          onEditNote={openNote}
          onDelete={(h) => void deleteHighlight(h.id)}
          onExport={exportNotes}
        />
      )}
      {panel === 'search' && r.current.textSource && (
        <SearchPanel
          bookId={bookId}
          indexed={indexed}
          locate={locateHit}
          pageCount={pageCount}
          getText={async (p) => {
            const text = await r.current.textSource!.pageString(p);
            const out = r.current.furniture.get(p);
            return out ? maskRanges(text, out.map(([s, e]) => [s, Math.min(e, text.length)] as const)) : text;
          }}
          chapterOf={chapterOf}
          onPick={pickSearchHit}
          initialQuery={searchQuery}
          onQueryChange={setSearchQuery}
        />
      )}

      {back && !panel && !zoomed && settled && (
        <button
          type="button"
          className="back-pill btn"
          onClick={() => {
            const { epub } = r.current;
            if (epub) goTo(epub.pageOf(back));
            setBack(null);
          }}
        >
          <Icon name="back" size={16} />
          Back to page {(r.current.epub?.pageOf(back) ?? 0) + 1}
        </button>
      )}

      {making !== null && making > 0 && making < 1 && (
        <p className="analysis-pill" role="status" data-testid="making-pages">
          Making pages… {Math.round(100 * making)}%
        </p>
      )}

      {analysis && (
        <p className="analysis-pill" role="status" data-testid="analysis-status">
          Analysing layout… {Math.round((100 * analysis.done) / Math.max(1, analysis.total))}%
        </p>
      )}

      {toast && (
        <div className="toasts" aria-live="polite">
          <p className="toast" data-testid="toast">
            {toast}
          </p>
        </div>
      )}

      <dialog
        ref={noteRef}
        className="note-dialog"
        aria-label="Note"
        onClose={() => {
          setNote(null);
          r.current.engine?.setInteractive(!r.current.zoom?.active);
        }}
      >
        <form
          method="dialog"
          onSubmit={() => {
            if (note) void updateHighlight(note.id, { note: note.text });
          }}
        >
          <h2>Note</h2>
          {note && (
            <blockquote className="note-quote-preview">
              {cleanText(highlights.find((h) => h.id === note.id)?.selectors.quote ?? '')}
            </blockquote>
          )}
          <textarea
            value={note?.text ?? ''}
            onChange={(e) => setNote((n) => (n ? { ...n, text: e.target.value } : n))}
            rows={5}
            aria-label="Note text"
            data-testid="note-input"
            autoFocus
          />
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={() => noteRef.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Save
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
