import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Icon } from '../app/icons';
import { useDismiss } from '../app/useDismiss';
import { formatBytes, timeAgo } from '../app/format';
import { bookHref } from '../app/router';
import { getServices } from '../app/services';
import { applyUpdate, installApp, useOffline } from '../app/offline';
import { TextResults } from './TextResults';
import { usePrepareBooks } from './usePrepareBooks';
import { useTextSearch } from './useTextSearch';
import { updateSettings, useSettings, type Settings } from '../app/settings';
import type { Book } from './BookStore';
import { importFile, UnsupportedFormatError } from './importBook';
import './library.css';


const THEMES = ['auto', 'light', 'sepia', 'dark'] as const;
const TAB_NAME = { all: 'All', reading: 'Reading', finished: 'Finished' } as const;

/** On the last view of the book (a spread starts one page before the end). */
const isFinished = (b: Book) => b.lastOpenedAt !== null && b.progress * Math.max(0, b.pageCount - 1) >= b.pageCount - 2.5;
const isReading = (b: Book) => b.lastOpenedAt !== null && !isFinished(b);
const currentPage = (b: Book) => Math.round(b.progress * Math.max(0, b.pageCount - 1)) + 1;
function metaLine(b: Book): string {
  if (isFinished(b)) return 'Finished';
  if (b.lastOpenedAt === null) return `New · ${b.format === 'epub' ? 'about ' : ''}${b.pageCount} pages`;
  return `${Math.round(b.progress * 100)}% · ${timeAgo(b.lastOpenedAt)}`;
}
const THEME_NAME = { auto: 'Auto', light: 'Light', sepia: 'Sepia', dark: 'Dark' } as const;

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

/** Kept while a book is open, to come back to the same results. */
let lastQuery = '';

export function LibraryScreen() {
  const settings = useSettings();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [usage, setUsage] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dragging, setDragging] = useState(false);
  const [toDelete, setToDelete] = useState<Book | null>(null);
  const [query, setQuery] = useState(lastQuery);
  lastQuery = query;
  const [tab, setTab] = useState<'all' | 'reading' | 'finished'>('all');
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const coverUrls = useRef<Record<string, string>>({});

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const load = useCallback(async () => {
    const { store, files } = await getServices();
    const list = await store.list({ sort: settings.librarySort, format: 'all' });
    setBooks(list);
    void files.usage().then(setUsage);
    for (const b of list) {
      if (coverUrls.current[b.id]) continue;
      const bytes = await store.cover(b.id);
      if (bytes) coverUrls.current[b.id] = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
    }
    setCovers({ ...coverUrls.current });
  }, [settings.librarySort]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () => () => {
      for (const url of Object.values(coverUrls.current)) URL.revokeObjectURL(url);
    },
    [],
  );

  const importFiles = async (files: File[], openAfter = false) => {
    if (!files.length) return;
    const { store } = await getServices();
    let last: Book | null = null;
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Importing ${i + 1} of ${files.length}: ${file.name}` : `Importing ${file.name}…`);
      try {
        const r = await importFile(file, store);
        last = r.book;
        if (r.kind === 'duplicate') toast(`“${r.book.title}” is already in your library.`);
        else if (r.kind === 'restored') toast(`Restored “${r.book.title}” with its bookmarks.`);
        else toast(`Added “${r.book.title}”.`);
      } catch (err) {
        const msg = err instanceof UnsupportedFormatError || err instanceof Error ? err.message : String(err);
        toast(`Could not import ${file.name}: ${msg}`, 'error');
      }
    }
    setBusy(null);
    await load();
    if (openAfter && last) location.hash = bookHref(last.id);
  };

  const trySample = async (kind: 'pdf' | 'epub', open: boolean) => {
    setBusy('Loading the sample book…');
    const name = kind === 'pdf' ? 'field-guide.pdf' : 'field-notes.epub';
    try {
      const res = await fetch(`samples/${name}`);
      if (!res.ok) throw new Error(res.statusText);
      await importFiles([new File([await res.blob()], name)], open);
    } catch {
      setBusy(null);
      toast('Could not load the sample book.', 'error');
    }
  };

  const confirmDelete = (book: Book) => {
    setToDelete(book);
    dialog.current?.showModal();
  };

  const doDelete = async () => {
    const book = toDelete;
    dialog.current?.close();
    setToDelete(null);
    if (!book) return;
    const { store } = await getServices();
    await store.delete(book.id);
    const url = coverUrls.current[book.id];
    if (url) URL.revokeObjectURL(url);
    delete coverUrls.current[book.id];
    toast(`Removed “${book.title}”.`);
    await load();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void importFiles(Array.from(e.dataTransfer.files));
  };

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => updateSettings({ [k]: v } as Partial<Settings>);

  const offline = useOffline();
  const preparing = usePrepareBooks(books, busy !== null);
  const text = useTextSearch(query, { refresh: preparing.ready });

  const empty = books !== null && books.length === 0;
  // The filter is offered (and applied) only when there is something to tell apart.
  const mixed = new Set(books?.map((b) => b.format)).size > 1;
  const format = mixed ? settings.libraryFilter : 'all';
  const q = query.trim().toLowerCase();
  const matching = (books ?? []).filter((b) => (format === 'all' || b.format === format) && (!q || b.title.toLowerCase().includes(q) || b.authors.join(' ').toLowerCase().includes(q)));
  const counts = { all: matching.length, reading: matching.filter(isReading).length, finished: matching.filter(isFinished).length };
  const shown = matching.filter((b) => (tab === 'reading' ? isReading(b) : tab === 'finished' ? isFinished(b) : true));
  const resume = (books ?? []).filter(isReading).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0] ?? null;

  return (
    <div
      className="lib"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="lib-top">
        <a href="#/" className="wordmark" aria-label="Reader, library">
          <Mark />
          <span>Reader</span>
        </a>
        {!empty && (
          <label className="lib-search">
            <Icon name="search" size={18} />
            <input
              type="search"
              placeholder="Search your library"
              aria-label="Search your library"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="library-search"
            />
          </label>
        )}
        <div className="lib-actions">
          <DisplayMenu settings={settings} set={set} mixed={mixed} />
          {!empty && (
            <button type="button" className="btn primary" onClick={() => fileInput.current?.click()}>
              <Icon name="plus" size={18} />
              Import book
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf,application/epub+zip,.epub"
            multiple
            hidden
            data-testid="import-input"
            onChange={(e) => {
              void importFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <main className="lib-main">
        <h1>Library</h1>

        {offline.update && (
          <p className="lib-busy lib-update" role="status">
            A new version is ready.
            <button type="button" className="btn" onClick={applyUpdate}>
              Update
            </button>
          </p>
        )}

        {busy && (
          <p className="lib-busy" role="status">
            {busy}
          </p>
        )}

        {empty && !busy && (
          <section className="lib-empty">
            <EmptyArt />
            <h2>Your library is empty</h2>
            <p>Import a PDF or EPUB to start reading. Your books stay on this device.</p>
            <div className="lib-empty-actions">
              <button type="button" className="btn primary" onClick={() => fileInput.current?.click()}>
                <Icon name="plus" size={18} />
                Import book
              </button>
              <button type="button" className="btn" onClick={() => void trySample('pdf', true)}>
                Try a sample book
              </button>
            </div>
            <p className="lib-empty-hint">Or drop files anywhere on this page.</p>
          </section>
        )}

        {resume && !q && (
          <section className="resume" aria-label="Continue reading">
            <a href={bookHref(resume.id)} className="resume-cover" tabIndex={-1} aria-hidden="true">
              <Cover book={resume} url={covers[resume.id]} />
            </a>
            <div className="resume-text">
              <p className="eyebrow">Continue reading</p>
              <h2>
                <a href={bookHref(resume.id)}>{resume.title}</a>
              </h2>
              {resume.authors.length > 0 && <p className="by">{resume.authors.join(', ')}</p>}
              <div className="bar" aria-hidden="true">
                <span style={{ width: `${Math.round(resume.progress * 100)}%` }} />
              </div>
              <p className="meta mono">
                Page {currentPage(resume)} of {resume.pageCount} · {Math.round(resume.progress * 100)}%
              </p>
            </div>
            <a href={bookHref(resume.id)} className="btn resume-go">
              Resume
            </a>
          </section>
        )}

        {books && books.length > 0 && !(q && matching.length === 0) && (
          <div className="lib-tools">
            <div className="tabs-line" role="tablist" aria-label="Show">
              {(['all', 'reading', 'finished'] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                  {TAB_NAME[t]}
                  <span className="n">{counts[t]}</span>
                </button>
              ))}
            </div>
            <div className="lib-tools-right">
              <select
                className="plain-select"
                aria-label="Sort by"
                value={settings.librarySort}
                onChange={(e) => set('librarySort', e.target.value as Settings['librarySort'])}
              >
                <option value="lastOpened">Recent</option>
                <option value="title">Title</option>
                <option value="added">Date added</option>
              </select>
              {mixed && (
                <select
                  className="plain-select"
                  aria-label="Format"
                  value={settings.libraryFilter}
                  onChange={(e) => set('libraryFilter', e.target.value as Settings['libraryFilter'])}
                >
                  <option value="all">All formats</option>
                  <option value="pdf">PDF</option>
                  <option value="epub">EPUB</option>
                </select>
              )}
              <div className="seg icons" role="group" aria-label="Layout">
                <button type="button" aria-label="Grid" aria-pressed={settings.libraryView === 'grid'} onClick={() => set('libraryView', 'grid')}>
                  <Icon name="grid" size={18} />
                </button>
                <button type="button" aria-label="List" aria-pressed={settings.libraryView === 'list'} onClick={() => set('libraryView', 'list')}>
                  <Icon name="list" size={18} />
                </button>
              </div>
            </div>
          </div>
        )}

        {books && books.length > 0 && shown.length === 0 && !(q && text.result?.hits.length) && (
          <p className="lib-none" role="status">
            {q ? `No titles or authors match “${query.trim()}”.` : tab === 'finished' ? 'No finished books yet.' : 'Nothing here yet.'}
          </p>
        )}

        {shown.length > 0 && (
          <ul className={`lib-books ${settings.libraryView}`} data-testid="books">
            {shown.map((b) => (
              <li key={b.id} className="book" data-testid="book">
                <a href={bookHref(b.id)} className="book-link">
                  <Cover book={b} url={covers[b.id]} />
                  <span className="book-text">
                    <span className="title" data-testid="book-title">
                      {b.title}
                    </span>
                    {b.authors.length > 0 && <span className="authors">{b.authors.join(', ')}</span>}
                    <span className="meta">{metaLine(b)}</span>
                    {isReading(b) && (
                      <span className="pbar" aria-hidden="true">
                        <span style={{ width: `${Math.round(b.progress * 100)}%` }} />
                      </span>
                    )}
                  </span>
                </a>
                <BookMenu book={b} onDelete={() => confirmDelete(b)} />
              </li>
            ))}
          </ul>
        )}

        {q.length >= 2 && text.result && (
          <TextResults
            result={text.result}
            query={text.for}
            books={new Map((books ?? []).filter((b) => format === 'all' || b.format === format).map((b) => [b.id, b]))}
            preparing={preparing.left}
          />
        )}
      </main>

      <footer className="lib-foot">
        <p>
          {books && `${books.length} ${books.length === 1 ? 'book' : 'books'}`}
          {usage !== null && ` · ${formatBytes(usage)} on this device`}
          {preparing.left > 0 && (
            <span data-testid="preparing">
              {` · Preparing ${preparing.left === 1 ? 'a book' : `${preparing.left} books`} for search…`}
              {preparing.share > 0 && ` ${Math.round(preparing.share * 100)}%`}
            </span>
          )}
          {books && books.length > 0 && (
            <>
              {' · '}
              Add a sample{' '}
              <button type="button" className="link" onClick={() => void trySample('pdf', false)}>
                PDF
              </button>
              {' or '}
              <button type="button" className="link" onClick={() => void trySample('epub', false)}>
                EPUB
              </button>
            </>
          )}
        </p>
        {offline.ready && (
          <p data-testid="offline-ready">
            Works offline
            {offline.installable && (
              <>
                {' · '}
                <button type="button" className="link" onClick={() => void installApp()}>
                  Install the app
                </button>
              </>
            )}
          </p>
        )}
        <details className="lib-diag">
          <summary>Diagnostics</summary>
          <a href="#/system">System check</a> · <a href="#/pageturn">Page-turn demo</a>
        </details>
      </footer>

      {dragging && (
        <div className="lib-drop" aria-hidden="true">
          Drop books to add them
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id} className={`toast ${t.tone}`} data-testid="toast">
            {t.text}
          </p>
        ))}
      </div>

      <dialog ref={dialog} className="confirm" onClose={() => setToDelete(null)}>
        <h2>Delete “{toDelete?.title}”?</h2>
        <p>
          The file is removed from this device. Your bookmarks are kept and come back if you import the same file
          again.
        </p>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className="btn danger" onClick={() => void doDelete()}>
            Delete
          </button>
        </div>
      </dialog>
    </div>
  );
}

const SORTS = [
  ['lastOpened', 'Recent'],
  ['title', 'Title'],
  ['added', 'Added'],
] as const;

/**
 * Display settings in the library header: the theme, and on phones (where the
 * toolbar has room only for the tabs) the sort order and grid or list.
 */
function DisplayMenu(props: { settings: Settings; mixed: boolean; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const { settings, set } = props;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, [button, pop], close);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-btn"
        aria-label="Display"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="type" />
      </button>
      {open && (
        <div ref={pop} className="popover display-pop" role="dialog" aria-label="Display">
          <h2 className="pop-title">Theme</h2>
          <div className="seg" role="group" aria-label="Theme">
            {THEMES.map((t) => (
              <button key={t} type="button" aria-pressed={settings.theme === t} onClick={() => set('theme', t)}>
                {THEME_NAME[t]}
              </button>
            ))}
          </div>
          <div className="narrow-only">
            <h2 className="pop-title">Sort by</h2>
            <div className="seg" role="group" aria-label="Sort by">
              {SORTS.map(([v, l]) => (
                <button key={v} type="button" aria-pressed={settings.librarySort === v} onClick={() => set('librarySort', v)}>
                  {l}
                </button>
              ))}
            </div>
            {props.mixed && (
              <>
                <h2 className="pop-title">Show</h2>
                <div className="seg" role="group" aria-label="Format">
                  {([['all', 'All'], ['pdf', 'PDF'], ['epub', 'EPUB']] as const).map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={settings.libraryFilter === v} onClick={() => set('libraryFilter', v)}>
                      {l}
                    </button>
                  ))}
                </div>
              </>
            )}
            <h2 className="pop-title">View</h2>
            <div className="seg" role="group" aria-label="View">
              <button type="button" aria-pressed={settings.libraryView === 'grid'} onClick={() => set('libraryView', 'grid')}>
                Grid
              </button>
              <button type="button" aria-pressed={settings.libraryView === 'list'} onClick={() => set('libraryView', 'list')}>
                List
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** A book's "⋯" menu. Delete lives here, away from the cover a thumb taps to open the book. */
function BookMenu(props: { book: Book; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, [button, menu], close);
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);
  return (
    <div className="book-more pop-anchor">
      <button
        ref={button}
        type="button"
        className="icon-btn"
        aria-label={`More for ${props.book.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div
          ref={menu}
          className="popover menu"
          role="menu"
          aria-label={props.book.title}
          onKeyDown={(e) => {
            if (e.key === 'Escape') button.current?.focus();
          }}
        >
          <button
            type="button"
            role="menuitem"
            className="menu-item danger"
            onClick={() => {
              setOpen(false);
              props.onDelete();
            }}
          >
            <Icon name="trash" size={18} />
            Delete…
          </button>
        </div>
      )}
    </div>
  );
}

/** A book's cover: its first page, or its title set in type until that exists. */
function Cover({ book, url }: { book: Book; url: string | undefined }) {
  return (
    <span className="cover">
      {url ? <img src={url} alt="" /> : <span className="cover-fallback">{book.title}</span>}
    </span>
  );
}

/** The app's mark: a page with its corner turning. */
function Mark() {
  return (
    <svg className="mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M4 2.5h9.5L18 7v10.5a2 2 0 01-2 2H6a2 2 0 01-2-2v-13a2 2 0 012-2z" fill="currentColor" />
      <path d="M13.5 2.5V5a2 2 0 002 2H18" fill="none" stroke="var(--bg)" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** Three loose pages, for the empty library. */
function EmptyArt() {
  return (
    <svg className="empty-art" width="132" height="96" viewBox="0 0 132 96" aria-hidden="true">
      <g fill="var(--surface)" stroke="var(--rule-strong)" strokeWidth="1.2">
        <rect x="18" y="14" width="48" height="66" rx="5" transform="rotate(-9 42 47)" />
        <rect x="66" y="14" width="48" height="66" rx="5" transform="rotate(8 90 47)" />
        <path d="M45 8h30l12 12v58a5 5 0 01-5 5H45a5 5 0 01-5-5V13a5 5 0 015-5z" />
      </g>
      <path d="M75 8v9a3 3 0 003 3h9" fill="none" stroke="var(--rule-strong)" strokeWidth="1.2" />
      <g stroke="var(--rule)" strokeWidth="3" strokeLinecap="round">
        <path d="M50 34h26M50 43h30M50 52h22" />
      </g>
      <rect x="50" y="62" width="18" height="4" rx="2" fill="var(--accent)" />
    </svg>
  );
}
