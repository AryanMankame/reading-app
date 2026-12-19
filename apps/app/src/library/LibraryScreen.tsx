import { Icon } from '../app/icons';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { formatBytes, timeAgo } from '../app/format';
import { bookHref } from '../app/router';
import { getServices } from '../app/services';
import { updateSettings, useSettings, type Settings } from '../app/settings';
import type { Book } from './BookStore';
import { importFile, UnsupportedFormatError } from './importBook';
import './library.css';

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

export function LibraryScreen() {
  const settings = useSettings();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [usage, setUsage] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dragging, setDragging] = useState(false);
  const [toDelete, setToDelete] = useState<Book | null>(null);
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
    const list = await store.list({ sort: settings.librarySort, format: settings.libraryFilter });
    setBooks(list);
    void files.usage().then(setUsage);
    for (const b of list) {
      if (coverUrls.current[b.id]) continue;
      const bytes = await store.cover(b.id);
      if (bytes) coverUrls.current[b.id] = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
    }
    setCovers({ ...coverUrls.current });
  }, [settings.librarySort, settings.libraryFilter]);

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

  const trySample = async () => {
    setBusy('Loading the sample book…');
    try {
      const res = await fetch('samples/field-guide.pdf');
      const blob = await res.blob();
      await importFiles([new File([blob], 'field-guide.pdf', { type: 'application/pdf' })], true);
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
      <header className="lib-head">
        <h1>Library</h1>
        <div className="lib-actions">
          <button type="button" className="btn primary" onClick={() => fileInput.current?.click()}>
            Import PDF
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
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

      <div className="lib-tools" role="toolbar" aria-label="Library view">
        <label>
          Sort{' '}
          <select value={settings.librarySort} onChange={(e) => set('librarySort', e.target.value as Settings['librarySort'])}>
            <option value="lastOpened">Last opened</option>
            <option value="title">Title</option>
            <option value="added">Date added</option>
          </select>
        </label>
        <label>
          Show{' '}
          <select value={settings.libraryFilter} onChange={(e) => set('libraryFilter', e.target.value as Settings['libraryFilter'])}>
            <option value="all">All</option>
            <option value="pdf">PDF</option>
            <option value="epub">EPUB</option>
          </select>
        </label>
        <div className="seg" role="group" aria-label="Layout">
          <button type="button" aria-pressed={settings.libraryView === 'grid'} onClick={() => set('libraryView', 'grid')}>
            Grid
          </button>
          <button type="button" aria-pressed={settings.libraryView === 'list'} onClick={() => set('libraryView', 'list')}>
            List
          </button>
        </div>
        <div className="seg" role="group" aria-label="Theme">
          {(['auto', 'light', 'sepia', 'dark'] as const).map((t) => (
            <button key={t} type="button" aria-pressed={settings.theme === t} onClick={() => set('theme', t)}>
              {t[0]!.toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {busy && (
        <p className="lib-busy" role="status">
          {busy}
        </p>
      )}

      {books && books.length === 0 && !busy && (
        <section className="lib-empty">
          <h2>Your library is empty</h2>
          <p>Import a PDF from your device, or drag one onto this page. Books stay on this device.</p>
          <div className="lib-empty-actions">
            <button type="button" className="btn primary" onClick={() => fileInput.current?.click()}>
              Import PDF
            </button>
            <button type="button" className="btn" onClick={() => void trySample()}>
              Try a sample book
            </button>
          </div>
        </section>
      )}

      {books && books.length > 0 && (
        <ul className={`lib-books ${settings.libraryView}`} data-testid="books">
          {books.map((b) => (
            <li key={b.id} className="book" data-testid="book">
              <a href={bookHref(b.id)} className="book-link">
                <span className="cover">
                  {covers[b.id] ? (
                    <img src={covers[b.id]} alt="" />
                  ) : (
                    <span className="cover-fallback">{b.title}</span>
                  )}
                  {b.progress > 0 && (
                    <span className="progress" aria-hidden="true">
                      <span style={{ width: `${Math.round(b.progress * 100)}%` }} />
                    </span>
                  )}
                </span>
                <span className="book-text">
                  <span className="title" data-testid="book-title">
                    {b.title}
                  </span>
                  {b.authors.length > 0 && <span className="authors">{b.authors.join(', ')}</span>}
                  <span className="meta">
                    {b.lastOpenedAt ? `${Math.round(b.progress * 100)}% · ${timeAgo(b.lastOpenedAt)}` : 'New'} ·{' '}
                    {b.pageCount} pages
                  </span>
                </span>
              </a>
              <button type="button" className="icon-btn delete" aria-label={`Delete ${b.title}`} onClick={() => confirmDelete(b)}>
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <footer className="lib-foot">
        {books && `${books.length} ${books.length === 1 ? 'book' : 'books'}`}
        {usage !== null && ` · ${formatBytes(usage)} on this device`}
        {books && books.length > 0 && (
          <>
            {' · '}
            <button type="button" className="link" onClick={() => void trySample()}>
              Add the sample book
            </button>
          </>
        )}
        {' · '}
        <a href="#/system">System check</a> · <a href="#/pageturn">Page-turn demo</a>
      </footer>

      {dragging && (
        <div className="lib-drop" aria-hidden="true">
          Drop PDFs to add them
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
