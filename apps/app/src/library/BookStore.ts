/**
 * All library data access: books, reading positions and bookmarks.
 *
 * Plain SQL over the `Db` interface, so it runs unchanged on every platform
 * and in unit tests (in-memory sqlite-wasm). Row ↔ type mapping is done here;
 * the types themselves are generated from Rust (core-bridge/generated).
 */
import { clearBlocks } from './BlockStore';
import type { Book } from '../core-bridge/generated/Book';
import type { BookFormat } from '../core-bridge/generated/BookFormat';
import type { Bookmark } from '../core-bridge/generated/Bookmark';
import type { ReadingPos } from '../core-bridge/generated/ReadingPos';
import type { Db, FileStore } from '../storage';

export type { Book, BookFormat, Bookmark, ReadingPos };

export type SortKey = 'lastOpened' | 'title' | 'added';

export interface NewBook {
  contentHash: string;
  format: BookFormat;
  title: string;
  authors: string[];
  pageCount: number;
  fileName: string;
  fileSize: number;
  cover: Uint8Array | null;
}

export type AddResult =
  | { kind: 'added'; book: Book }
  | { kind: 'restored'; book: Book }
  | { kind: 'duplicate'; book: Book };

interface BookRow {
  id: string;
  content_hash: string;
  format: string;
  title: string;
  authors: string;
  page_count: number;
  file_name: string;
  file_size: number;
  parser_version: number;
  added_at: number;
  last_opened_at: number | null;
  progress: number;
  updated_at: number;
  deleted_at: number | null;
}

const BOOK_COLUMNS = `id, content_hash, format, title, authors, page_count, file_name, file_size,
  parser_version, added_at, last_opened_at, progress, updated_at, deleted_at`;

function toBook(r: BookRow): Book {
  let authors: string[] = [];
  try {
    const parsed: unknown = JSON.parse(r.authors);
    if (Array.isArray(parsed)) authors = parsed.filter((a): a is string => typeof a === 'string');
  } catch {
    // keep []
  }
  return {
    id: r.id,
    contentHash: r.content_hash,
    format: r.format === 'epub' ? 'epub' : 'pdf',
    title: r.title,
    authors,
    pageCount: r.page_count,
    fileName: r.file_name,
    fileSize: r.file_size,
    parserVersion: r.parser_version,
    addedAt: r.added_at,
    lastOpenedAt: r.last_opened_at,
    progress: r.progress,
    updatedAt: r.updated_at,
  };
}

/** File name of a book inside the FileStore. */
export const fileNameFor = (b: Pick<Book, 'contentHash' | 'format'>) => `${b.contentHash}.${b.format}`;

export class BookStore {
  constructor(
    private readonly db: Db,
    private readonly files: FileStore,
    private readonly newId: () => Promise<string>,
    private readonly now: () => number = Date.now,
  ) {}

  async list(opts: { sort?: SortKey; format?: BookFormat | 'all' } = {}): Promise<Book[]> {
    const order =
      opts.sort === 'title'
        ? 'title COLLATE NOCASE ASC'
        : opts.sort === 'added'
          ? 'added_at DESC'
          : 'COALESCE(last_opened_at, added_at) DESC';
    const filter = opts.format && opts.format !== 'all' ? 'AND format = ?' : '';
    const rows = await this.db.select<BookRow>(
      `SELECT ${BOOK_COLUMNS} FROM books WHERE deleted_at IS NULL ${filter} ORDER BY ${order}`,
      filter ? [opts.format!] : [],
    );
    return rows.map(toBook);
  }

  async get(id: string): Promise<Book | null> {
    const rows = await this.db.select<BookRow>(
      `SELECT ${BOOK_COLUMNS} FROM books WHERE id = ? AND deleted_at IS NULL`,
      [id],
    );
    return rows[0] ? toBook(rows[0]) : null;
  }

  /** Any book with this hash, including deleted ones. */
  async findByHash(hash: string): Promise<{ book: Book; deleted: boolean } | null> {
    const rows = await this.db.select<BookRow>(`SELECT ${BOOK_COLUMNS} FROM books WHERE content_hash = ?`, [hash]);
    const r = rows[0];
    return r ? { book: toBook(r), deleted: r.deleted_at !== null } : null;
  }

  /**
   * Add a book, or recognise it: the same file (same hash) is never stored
   * twice, and a previously deleted book comes back with its bookmarks.
   * `bytes` is moved to the file store (do not reuse it).
   */
  async add(input: NewBook, bytes: ArrayBuffer): Promise<AddResult> {
    const existing = await this.findByHash(input.contentHash);
    if (existing && !existing.deleted) return { kind: 'duplicate', book: existing.book };

    const now = this.now();
    // Write the file first: if that fails there is no row pointing at nothing.
    await this.files.write(fileNameFor(input), bytes);

    if (existing) {
      await this.db.exec(
        `UPDATE books SET deleted_at = NULL, file_name = ?, cover = COALESCE(?, cover), updated_at = ? WHERE id = ?`,
        [input.fileName, input.cover, now, existing.book.id],
      );
      return { kind: 'restored', book: (await this.get(existing.book.id))! };
    }

    const id = await this.newId();
    await this.db.exec(
      `INSERT INTO books (id, content_hash, format, title, authors, page_count, file_name, file_size,
         parser_version, added_at, last_opened_at, progress, cover, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, 0, ?, ?)`,
      [
        id,
        input.contentHash,
        input.format,
        input.title,
        JSON.stringify(input.authors),
        input.pageCount,
        input.fileName,
        input.fileSize,
        now,
        input.cover,
        now,
      ],
    );
    return { kind: 'added', book: (await this.get(id))! };
  }

  /** Remove from the library. The row stays (soft delete) so a re-import restores annotations. */
  async delete(id: string): Promise<void> {
    const book = await this.get(id);
    if (!book) return;
    const now = this.now();
    await this.db.transaction(async (tx) => {
      await clearBlocks(tx, id);
      await tx.exec('UPDATE books SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
    });
    await this.files.remove(fileNameFor(book));
  }

  async cover(id: string): Promise<Uint8Array | null> {
    const rows = await this.db.select<{ cover: Uint8Array | null }>('SELECT cover FROM books WHERE id = ?', [id]);
    return rows[0]?.cover ?? null;
  }

  readFile(book: Book): Promise<ArrayBuffer> {
    return this.files.read(fileNameFor(book));
  }

  // ------------------------------------------------------------ position

  async getPosition(bookId: string): Promise<ReadingPos | null> {
    const rows = await this.db.select<{ book_id: string; block_id: string | null; page: number; char_offset: number; updated_at: number }>(
      'SELECT book_id, block_id, page, char_offset, updated_at FROM reading_positions WHERE book_id = ?',
      [bookId],
    );
    const r = rows[0];
    return r ? { bookId: r.book_id, blockId: r.block_id, page: r.page, offset: r.char_offset, updatedAt: r.updated_at } : null;
  }

  /**
   * Save the reading position and the book's progress (0..1) and last-opened time.
   * For an EPUB, `page` and `pageCount` are those of the current text size
   * (for progress and the library), and `place` is where that is in the text.
   */
  async setPosition(
    bookId: string,
    page: number,
    pageCount: number,
    blockId: string | null = null,
    place?: { chapter: number; offset: number },
  ): Promise<void> {
    const now = this.now();
    const progress = pageCount > 1 ? Math.min(1, Math.max(0, page / (pageCount - 1))) : 1;
    await this.db.transaction(async (tx) => {
      await tx.exec(
        `INSERT INTO reading_positions (book_id, block_id, page, char_offset, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (book_id) DO UPDATE SET block_id = excluded.block_id, page = excluded.page, char_offset = excluded.char_offset, updated_at = excluded.updated_at`,
        [bookId, blockId, place?.chapter ?? page, place?.offset ?? 0, now],
      );
      if (place) await tx.exec('UPDATE books SET page_count = ? WHERE id = ?', [pageCount, bookId]);
      await tx.exec('UPDATE books SET progress = ?, last_opened_at = ?, updated_at = ? WHERE id = ?', [
        progress,
        now,
        now,
        bookId,
      ]);
    });
  }

  async markOpened(bookId: string): Promise<void> {
    const now = this.now();
    await this.db.exec('UPDATE books SET last_opened_at = ?, updated_at = ? WHERE id = ?', [now, now, bookId]);
  }

  /** Which parser the saved places and highlights of an EPUB were made with. */
  async setParserVersion(bookId: string, version: number): Promise<void> {
    await this.db.exec('UPDATE books SET parser_version = ?, updated_at = ? WHERE id = ?', [version, this.now(), bookId]);
  }

  // ------------------------------------------------------------ bookmarks

  async bookmarks(bookId: string): Promise<Bookmark[]> {
    const rows = await this.db.select<{
      id: string;
      book_id: string;
      block_id: string | null;
      page: number;
      char_offset: number;
      label: string;
      created_at: number;
      updated_at: number;
    }>(
      `SELECT id, book_id, block_id, page, char_offset, label, created_at, updated_at FROM bookmarks
       WHERE book_id = ? AND deleted_at IS NULL ORDER BY page, char_offset, created_at`,
      [bookId],
    );
    return rows.map((r) => ({
      id: r.id,
      bookId: r.book_id,
      blockId: r.block_id,
      page: r.page,
      offset: r.char_offset,
      label: r.label,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async addBookmark(bookId: string, page: number, label: string, offset = 0, blockId: string | null = null): Promise<Bookmark> {
    const id = await this.newId();
    const now = this.now();
    await this.db.exec(
      `INSERT INTO bookmarks (id, book_id, block_id, page, char_offset, label, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, bookId, blockId, page, offset, label, now, now],
    );
    return { id, bookId, blockId, page, offset, label, createdAt: now, updatedAt: now };
  }

  async removeBookmark(id: string): Promise<void> {
    const now = this.now();
    await this.db.exec('UPDATE bookmarks SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
  }

  async renameBookmark(id: string, label: string): Promise<void> {
    await this.db.exec('UPDATE bookmarks SET label = ?, updated_at = ? WHERE id = ?', [label, this.now(), id]);
  }
}
