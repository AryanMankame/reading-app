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
import { DARK_LOOK, LIGHT_LOOK, PageTurnEngine, SEPIA_LOOK, type LookOptions } from '../pageturn';
import { PdfDocument, type TocItem } from './PdfDocument';
import { PdfPageSource } from './PdfPageSource';
import { autoLayout, nextViewStart, previousViewStart, viewLabel, viewPages, viewStart, type ReaderLayout } from './views';
import { clampZoom, panBy, zoomAbout, type ZoomState } from './zoom';
import { ZoomLayer } from './ZoomLayer';
import './reader.css';

declare global {
  interface Window {
    __reader?: { engine: PageTurnEngine; page: () => number; layout: () => ReaderLayout; zoomed: () => boolean };
  }
}

type Panel = null | 'toc' | 'settings';

// Page looks for documents: subtle grain (PDF pages are flat white) and a
// margin colour matching the app theme (--bg in app.css).
const LOOKS: Record<Theme, LookOptions> = {
  light: { ...LIGHT_LOOK, grain: 0.018, background: [0.933, 0.91, 0.863] },
  sepia: { ...SEPIA_LOOK, grain: 0.02, background: [0.894, 0.851, 0.753] },
  dark: { ...DARK_LOOK, filter: 'dark', grain: 0.025, background: [0.071, 0.067, 0.063] },
};
const ZOOM_CSS_FILTER: Record<Theme, string> = {
  light: 'none',
  sepia: 'sepia(0.45) brightness(0.97)',
  dark: 'invert(0.88) hue-rotate(180deg)',
};
const DOUBLE_TAP_MS = 280;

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

export function ReaderScreen({ bookId }: { bookId: string }) {
  const settings = useSettings();
  const theme = useResolvedTheme();
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const gotoRef = useRef<HTMLDialogElement>(null);

  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const [layout, setLayout] = useState<ReaderLayout>('single');
  const [chrome, setChrome] = useState(true);
  const [panel, setPanel] = useState<Panel>(null);
  const [tocTab, setTocTab] = useState<'contents' | 'bookmarks'>('contents');
  const [toc, setToc] = useState<TocItem[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [scrub, setScrub] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [gotoValue, setGotoValue] = useState('');

  // Mutable state shared with event handlers.
  const r = useRef({
    engine: null as PageTurnEngine | null,
    doc: null as PdfDocument | null,
    source: null as PdfPageSource | null,
    zoom: null as ZoomLayer | null,
    start: 0,
    layout: 'single' as ReaderLayout,
    pageCount: 0,
    saveTimer: 0,
    pendingRefresh: false,
    tapTimer: 0,
  });

  const pageCount = book?.pageCount ?? 0;

  /** Hand the engine the current view and its neighbours, rendered or not (yet). */
  const refresh = useCallback(() => {
    const { engine, source, start: s, layout: lay, pageCount: n } = r.current;
    if (!engine || !source || n === 0) return;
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

  const savePosition = useCallback(() => {
    window.clearTimeout(r.current.saveTimer);
    r.current.saveTimer = window.setTimeout(async () => {
      const { store } = await getServices();
      await store.setPosition(bookId, r.current.start, r.current.pageCount);
    }, 400);
  }, [bookId]);

  const goTo = useCallback(
    (page: number) => {
      const n = r.current.pageCount;
      if (!n) return;
      r.current.zoom?.active && exitZoom();
      r.current.start = viewStart(Math.min(n - 1, Math.max(0, page)), r.current.layout);
      refresh();
      savePosition();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refresh, savePosition],
  );

  const exitZoom = useCallback(() => {
    r.current.zoom?.exit();
    r.current.engine?.setInteractive(true);
    setZoomed(false);
  }, []);

  /** Start zooming the page under `point` (host coordinates). */
  const enterZoom = useCallback(
    (point: { x: number; y: number }) => {
      const { engine, source, zoom, start: s, layout: lay, pageCount: n } = r.current;
      if (!engine || !source || !zoom || zoom.active) return null;
      const L = engine.getLayout();
      const pages = viewPages(s, lay, n);
      const right = lay === 'single' || point.x >= L.spineX;
      const page = lay === 'single' ? pages[0] : right ? pages[1] : pages[0];
      if (page === null || page === undefined) return null;
      const x = lay === 'single' || right ? L.spineX : L.spineX - L.page.width;
      engine.setInteractive(false);
      zoom.enter(page, source.peek(page) ?? null, { x, y: L.top, width: L.page.width, height: L.page.height }, ZOOM_CSS_FILTER[theme]);
      setZoomed(true);
      // The zoomed page gets the whole screen; "Done" stays on top.
      setChrome(false);
      setPanel(null);
      return zoom;
    },
    [theme],
  );

  // ------------------------------------------------------------ open the book
  useEffect(() => {
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    (async () => {
      try {
        const { store } = await getServices();
        const b = await store.get(bookId);
        if (!b) throw new Error('This book is not in your library.');
        if (b.format !== 'pdf') throw new Error('Only PDF books can be opened in this version.');
        const bytes = await store.readFile(b);
        const doc = await PdfDocument.open(bytes);
        if (cancelled) {
          doc.destroy();
          return;
        }
        const pos = await store.getPosition(bookId);
        const host = hostRef.current!;
        const wrap = wrapRef.current!;
        const first = doc.firstPageSize;
        const aspect = first.width / first.height;
        const s = getSettingsSnapshot();
        const engine = new PageTurnEngine(host, {
          mode: s.turnMode,
          look: LOOKS[resolvedThemeNow()],
          pageAspect: aspect,
          layout: 'single',
        });
        const source = new PdfPageSource(doc);
        const zoom = new ZoomLayer(wrap, async (page, devicePerCss, ox, oy, w, h, signal) => {
          const pt = await doc.pageSize(page);
          const scale = devicePerCss * (zoom.box.width / pt.width);
          return doc.renderRegion(page, scale, ox, oy, w, h, signal);
        });
        Object.assign(r.current, { engine, doc, source, zoom, pageCount: doc.pageCount, start: pos?.page ?? 0 });
        window.__reader = {
          engine,
          page: () => r.current.start,
          layout: () => r.current.layout,
          zoomed: () => !!r.current.zoom?.active,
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
          }),
          engine.on('cancelled', onSettled),
          engine.on('tap', (zone, point) => {
            if (zone !== 'center') return;
            // A second tap soon after the first is a double-tap: zoom in there.
            if (r.current.tapTimer) {
              window.clearTimeout(r.current.tapTimer);
              r.current.tapTimer = 0;
              const z = enterZoomRef.current(point);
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
          }),
        );

        const relayout = () => {
          const rect = host.getBoundingClientRect();
          const pref = getSettingsSnapshot().layout;
          const lay: ReaderLayout =
            pref === 'auto' ? autoLayout(rect.width, rect.height, aspect, doc.pageCount) : pref === 'spread' && doc.pageCount > 1 ? 'spread' : 'single';
          r.current.layout = lay;
          setLayout(lay);
          engine.setOptions({ layout: lay });
          const L = engine.getLayout();
          source.setTarget(L.page.width, Math.min(window.devicePixelRatio || 1, 2));
          r.current.start = viewStart(r.current.start, lay);
          if (r.current.zoom?.active) exitZoomRef.current();
          refresh();
        };
        relayoutRef.current = relayout;
        let resizeTimer = 0;
        const ro = new ResizeObserver(() => {
          window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(relayout, 80);
        });
        ro.observe(host);
        cleanups.push(() => ro.disconnect());
        relayout();

        setBook(b);
        await store.markOpened(bookId);
        void doc.outline().then((t) => !cancelled && setToc(t));
        void store.bookmarks(bookId).then((bm) => !cancelled && setBookmarks(bm));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
      for (const c of cleanups) c();
      const { engine, source, doc, zoom, saveTimer, pageCount: n, start: s } = r.current;
      if (saveTimer && n) {
        window.clearTimeout(saveTimer);
        void getServices().then(({ store }) => store.setPosition(bookId, s, n));
      }
      engine?.destroy();
      source?.dispose();
      zoom?.destroy();
      doc?.destroy();
      r.current.engine = null;
      r.current.source = null;
      r.current.doc = null;
      r.current.zoom = null;
      delete window.__reader;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // Stable references to the latest callbacks for the long-lived handlers above.
  const enterZoomRef = useRef(enterZoom);
  enterZoomRef.current = enterZoom;
  const exitZoomRef = useRef(exitZoom);
  exitZoomRef.current = exitZoom;
  const relayoutRef = useRef<() => void>(() => undefined);

  // Theme and turn style follow the settings live.
  useEffect(() => {
    r.current.engine?.setOptions({ look: LOOKS[theme], mode: settings.turnMode });
    if (r.current.zoom?.active) r.current.zoom.el.style.filter = ZOOM_CSS_FILTER[theme];
  }, [theme, settings.turnMode]);
  useEffect(() => {
    relayoutRef.current();
  }, [settings.layout]);

  // ------------------------------------------------------------ zoom gestures
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { dist: number; mid: { x: number; y: number }; z: ZoomState } | null = null;
    let last: { x: number; y: number } | null = null;
    let lastTap = 0;
    let moved = 0;
    const local = (e: PointerEvent) => {
      const b = wrap.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const geometry = () => {
      const [a, b] = [...pointers.values()];
      return { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
    };
    const onDown = (e: PointerEvent) => {
      // Controls keep their own clicks; only the page area takes gestures.
      if ((e.target as HTMLElement).closest('.chrome, .panel, dialog, button, a, input')) return;
      pointers.set(e.pointerId, local(e));
      const zoom = r.current.zoom;
      if (!zoom) return;
      if (!zoom.active && pointers.size === 2) {
        // Second finger down: this is a pinch, not a page turn.
        const g = geometry();
        if (!enterZoomRef.current(g.mid)) return;
      }
      if (!zoom.active) return;
      wrap.setPointerCapture(e.pointerId);
      moved = 0;
      if (pointers.size >= 2) {
        const g = geometry();
        pinch = { ...g, z: zoom.state };
      } else {
        last = local(e);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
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
    return () => {
      wrap.removeEventListener('pointerdown', onDown, true);
      wrap.removeEventListener('pointermove', onMove, true);
      wrap.removeEventListener('pointerup', onUp, true);
      wrap.removeEventListener('pointercancel', onUp, true);
      wrap.removeEventListener('wheel', onWheel);
    };
  }, []);

  // ------------------------------------------------------------ keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea, dialog')) return;
      const engine = r.current.engine;
      if (!engine) return;
      if (e.key === 'Escape') {
        if (r.current.zoom?.active) exitZoom();
        else setPanel(null);
        return;
      }
      if (r.current.zoom?.active) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) {
        e.preventDefault();
        engine.turn('forward');
      } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
        e.preventDefault();
        engine.turn('back');
      } else if (e.key === 'Home') goTo(0);
      else if (e.key === 'End') goTo(r.current.pageCount - 1);
      else if (e.key === 'g') openGoto();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ------------------------------------------------------------ bookmarks
  const currentPages = useMemo(
    () => (pageCount ? viewPages(start, layout, pageCount).filter((p): p is number => p !== null) : []),
    [start, layout, pageCount],
  );
  const bookmarkHere = bookmarks.find((b) => currentPages.includes(b.page)) ?? null;

  const toggleBookmark = async () => {
    const { store } = await getServices();
    if (bookmarkHere) {
      await store.removeBookmark(bookmarkHere.id);
    } else {
      const page = currentPages[0] ?? 0;
      const label = chapterFor(toc, page) ?? `Page ${page + 1}`;
      await store.addBookmark(bookId, page, label);
    }
    setBookmarks(await store.bookmarks(bookId));
  };

  const removeBookmark = async (id: string) => {
    const { store } = await getServices();
    await store.removeBookmark(id);
    setBookmarks(await store.bookmarks(bookId));
  };

  const openGoto = () => {
    setGotoValue(String((currentPages[0] ?? 0) + 1));
    gotoRef.current?.showModal();
  };

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => updateSettings({ [k]: v } as Partial<Settings>);

  if (error) {
    return (
      <div className="reader-error" role="alert">
        <p>{error}</p>
        <a href="#/">Back to the library</a>
      </div>
    );
  }

  const label = pageCount ? viewLabel(scrub ?? start, layout, pageCount) : '';
  const chapter = pageCount ? chapterFor(toc, scrub ?? start) : null;

  return (
    <div className={`reader ${chrome ? 'show-chrome' : ''}`} ref={wrapRef}>
      <div className="reader-host" ref={hostRef} data-testid="reader-host" aria-label={book ? `${book.title}, ${label}` : 'Loading'} role="img" />

      <header className="chrome top">
        <a href="#/" className="icon-btn" aria-label="Back to the library">
          ‹
        </a>
        <span className="book-title">{book?.title ?? 'Opening…'}</span>
        <button type="button" className="icon-btn" aria-label="Contents and bookmarks" aria-expanded={panel === 'toc'} onClick={() => setPanel(panel === 'toc' ? null : 'toc')}>
          ☰
        </button>
        <button type="button" className="icon-btn" aria-label={bookmarkHere ? 'Remove bookmark' : 'Add bookmark'} aria-pressed={!!bookmarkHere} onClick={() => void toggleBookmark()} data-testid="bookmark-toggle">
          {bookmarkHere ? '★' : '☆'}
        </button>
        <button type="button" className="icon-btn" aria-label="Reading settings" aria-expanded={panel === 'settings'} onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>
          Aa
        </button>
      </header>

      <footer className="chrome bottom">
        <input
          type="range"
          className="scrubber"
          min={1}
          max={Math.max(1, pageCount)}
          value={(scrub ?? start) + 1}
          aria-label="Page"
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
        <button type="button" className="page-label" onClick={openGoto} data-testid="page-label" title="Go to page">
          {label}
          {chapter && <span className="chapter"> · {chapter}</span>}
        </button>
      </footer>

      {zoomed && (
        <button type="button" className="zoom-exit btn" onClick={exitZoom}>
          Done
        </button>
      )}

      {panel === 'toc' && (
        <aside className="panel toc" aria-label="Contents and bookmarks">
          <div className="seg tabs" role="tablist">
            <button type="button" role="tab" aria-pressed={tocTab === 'contents'} aria-selected={tocTab === 'contents'} onClick={() => setTocTab('contents')}>
              Contents
            </button>
            <button type="button" role="tab" aria-pressed={tocTab === 'bookmarks'} aria-selected={tocTab === 'bookmarks'} onClick={() => setTocTab('bookmarks')}>
              Bookmarks ({bookmarks.length})
            </button>
          </div>
          {tocTab === 'contents' ? (
            toc.length ? (
              <TocList
                items={toc}
                current={currentPages[0] ?? 0}
                onPick={(p) => {
                  goTo(p);
                  setPanel(null);
                }}
              />
            ) : (
              <p className="muted">This PDF has no table of contents. Headings detected from the text arrive with the parser.</p>
            )
          ) : bookmarks.length ? (
            <ul className="bm-list">
              {bookmarks.map((bm) => (
                <li key={bm.id}>
                  <button
                    type="button"
                    className="bm-go"
                    onClick={() => {
                      goTo(bm.page);
                      setPanel(null);
                    }}
                  >
                    <span>{bm.label}</span>
                    <span className="muted">p. {bm.page + 1}</span>
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Remove bookmark ${bm.label}`} onClick={() => void removeBookmark(bm.id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No bookmarks yet. Tap ☆ at the top to bookmark the page you are on.</p>
          )}
        </aside>
      )}

      {panel === 'settings' && (
        <aside className="panel settings" aria-label="Reading settings">
          <h2>Theme</h2>
          <div className="seg" role="group" aria-label="Theme">
            {(['auto', 'light', 'sepia', 'dark'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={settings.theme === t} onClick={() => set('theme', t)}>
                {t[0]!.toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <h2>Page turn</h2>
          <div className="seg" role="group" aria-label="Page turn">
            {(['curl', 'slide', 'none'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={settings.turnMode === m} onClick={() => set('turnMode', m)}>
                {m[0]!.toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
          <h2>Pages</h2>
          <div className="seg" role="group" aria-label="Pages on screen">
            {(
              [
                ['auto', 'Auto'],
                ['single', 'One'],
                ['spread', 'Two'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={settings.layout === v} onClick={() => set('layout', v)}>
                {l}
              </button>
            ))}
          </div>
          <p className="muted small">Pinch or double-tap to zoom. Arrow keys, Page Up/Down and G (go to page) work on a keyboard.</p>
        </aside>
      )}

      <dialog ref={gotoRef} className="goto" aria-label="Go to page">
        <form
          method="dialog"
          onSubmit={() => {
            const p = Number(gotoValue);
            if (Number.isFinite(p)) goTo(p - 1);
          }}
        >
          <h2>Go to page</h2>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={pageCount}
            value={gotoValue}
            onChange={(e) => setGotoValue(e.target.value)}
            aria-label={`Page number, 1 to ${pageCount}`}
            data-testid="goto-input"
            autoFocus
          />
          <div className="confirm-actions">
            <button type="button" className="btn" onClick={() => gotoRef.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Go
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

function TocList({ items, current, onPick }: { items: TocItem[]; current: number; onPick: (page: number) => void }) {
  return (
    <ul className="toc-list">
      {items.map((it, i) => (
        <li key={`${it.title}-${i}`}>
          <button type="button" disabled={it.page === null} aria-current={it.page === current ? 'page' : undefined} onClick={() => it.page !== null && onPick(it.page)}>
            <span>{it.title}</span>
            {it.page !== null && <span className="muted">{it.page + 1}</span>}
          </button>
          {it.children.length > 0 && <TocList items={it.children} current={current} onPick={onPick} />}
        </li>
      ))}
    </ul>
  );
}

// Snapshots for code that runs outside React's render.
function getSettingsSnapshot(): Settings {
  return getSettings();
}
function resolvedThemeNow(): Theme {
  return resolvedTheme();
}
