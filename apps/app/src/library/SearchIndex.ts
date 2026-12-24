/**
 * Full-text search over the parsed blocks of all books (docs/adr/0020).
 *
 * SQLite's FTS5 finds the paragraphs with the words and proposes the best
 * few hundred; reader-core ranks those with BM25 and makes the snippets.
 */
import type { CoreApi } from '../core-bridge/CoreApi';
import type { BlockKind } from '../core-bridge/generated/BlockKind';
import type { Snippet } from '../core-bridge/generated/Snippet';
import type { Db, SqlValue } from '../storage';
import type { Book } from '../core-bridge/generated/Book';

export interface TextHit {
  bookId: string;
  blockId: string;
  kind: BlockKind;
  /** Zero-based page (EPUB: chapter) and the range of its text that matched. */
  page: number;
  start: number;
  end: number;
  /** The heading it is under. */
  section: string | null;
  /** How far into the book (0..1). */
  share: number;
  snippet: Snippet;
  score: number;
}

export interface SearchResult {
  hits: TextHit[];
  /** No paragraph has all the words; these have some. */
  relaxed: boolean;
}

/** Paragraphs handed to the ranking. */
const CANDIDATES = 200;
/** Paragraphs FTS5 may score per search, which keeps broad queries fast. */
const BUDGET = 4_000;
/** Blocks indexed at a time, so that other queries are not kept waiting. */
const CHUNK = 250;

interface Range {
  lo: number;
  hi: number;
}

interface Found {
  rid: number;
  kind: BlockKind;
  text: string;
}

/** What is shown with a hit, looked up only for the ones that are shown. */
interface Detail {
  rid: number;
  book_id: string;
  id: string;
  page: number;
  ord: number;
  start: number;
  section: string | null;
  blocks: number;
}

export class SearchIndex {
  private version: Promise<number> | null = null;
  private indexing: Promise<unknown> = Promise.resolve();
  /** Paragraphs per term, until the index changes. */
  private counts = new Map<string, number>();

  constructor(
    private readonly db: Db,
    private readonly core: Pick<CoreApi, 'coreInfo' | 'indexTexts' | 'parseQuery' | 'rankHits'>,
  ) {}

  /** What an up-to-date index is marked with: it depends on the parser and on the terms. */
  currentVersion(): Promise<number> {
    return (this.version ??= this.core.coreInfo().then((i) => i.parserVersion * 1000 + i.searchVersion));
  }

  async isReady(bookId: string): Promise<boolean> {
    const rows = await this.db.select<{ v: number }>('SELECT index_version AS v FROM books WHERE id = ?', [bookId]);
    return rows[0]?.v === (await this.currentVersion());
  }

  /** Books that cannot be searched yet, the most recently used first. */
  async pending(): Promise<string[]> {
    const rows = await this.db.select<{ id: string }>(
      `SELECT id FROM books WHERE deleted_at IS NULL AND index_version <> ?
       ORDER BY COALESCE(last_opened_at, added_at) DESC`,
      [await this.currentVersion()],
    );
    return rows.map((r) => r.id);
  }

  /** Index the stored blocks of a book. Resolves to false if stopped before the end. */
  index(bookId: string, signal?: AbortSignal): Promise<boolean> {
    // One at a time: two for the same book would index it twice.
    const run = this.indexing.then(() => this.indexNow(bookId, signal));
    this.indexing = run.catch(() => undefined);
    return run;
  }

  private async indexNow(bookId: string, signal?: AbortSignal): Promise<boolean> {
    if (await this.isReady(bookId)) return true;
    // Left over from an earlier attempt that was stopped.
    await this.db.exec('DELETE FROM blocks_fts WHERE rowid IN (SELECT rid FROM blocks WHERE book_id = ?)', [bookId]);
    let last = 0;
    let blocks = 0;
    let terms = 0;
    for (;;) {
      if (signal?.aborted) return false;
      const rows = await this.db.select<{ rid: number; kind: string; text: string }>(
        `SELECT rid, kind, text FROM blocks WHERE book_id = ? AND rid > ? ORDER BY rid LIMIT ${CHUNK}`,
        [bookId, last],
      );
      if (!rows.length) break;
      const indexed = await this.core.indexTexts(rows.map((r) => r.text));
      const lines = rows.flatMap((r, i) => {
        const { terms: t, count } = indexed[i]!;
        if (!count) return []; // a picture
        blocks++;
        terms += count;
        return [r.kind === 'heading' ? [r.rid, t, null] : [r.rid, null, t]];
      });
      const written = await this.db.transaction(async (tx) => {
        // Parsed again or removed in the meantime?
        const there = await tx.select('SELECT 1 FROM blocks WHERE rid = ?', [rows[0]!.rid]);
        if (!there.length) return false;
        await tx.execBatch('INSERT INTO blocks_fts (rowid, heading, body) VALUES (?, ?, ?)', lines);
        return true;
      });
      if (!written) return false;
      last = rows.at(-1)!.rid;
    }
    await this.db.exec(
      'UPDATE books SET index_version = ?, index_blocks = ?, index_terms = ? WHERE id = ? AND deleted_at IS NULL',
      [await this.currentVersion(), blocks, terms, bookId],
    );
    this.counts.clear();
    return true;
  }

  /** Paragraphs that match an FTS5 query. */
  private async count(fts: string, range: Range | null): Promise<number> {
    const key = `${range?.lo ?? ''}:${fts}`;
    let n = this.counts.get(key);
    if (n === undefined) {
      const rows = await this.db.select<{ n: number }>(
        `SELECT COUNT(*) AS n FROM blocks_fts WHERE blocks_fts MATCH ?${range ? ' AND rowid BETWEEN ? AND ?' : ''}`,
        range ? [fts, range.lo, range.hi] : [fts],
      );
      n = rows[0]!.n;
      if (this.counts.size > 500) this.counts.clear();
      this.counts.set(key, n);
    }
    return n;
  }

  private candidates(fts: string, every: number, range: Range | null, limit = CANDIDATES): Promise<Found[]> {
    const params: SqlValue[] = [fts];
    let where = '';
    if (range) {
      where += ' AND rowid BETWEEN ? AND ?';
      params.push(range.lo, range.hi);
    }
    if (every > 1) {
      where += ' AND rowid % ? = 0';
      params.push(every);
    }
    return this.db.select<Found>(
      `SELECT b.rid, b.kind, b.text
         FROM (SELECT rowid AS r FROM blocks_fts WHERE blocks_fts MATCH ?${where}
               ORDER BY bm25(blocks_fts, 2.0, 1.0) LIMIT ${limit}) AS f
         CROSS JOIN blocks AS b ON b.rid = f.r
        ORDER BY b.rid`,
      params,
    );
  }

  private async details(rids: number[]): Promise<Map<number, Detail>> {
    const rows = await this.db.select<Detail>(
      `SELECT b.rid, b.book_id, b.id, b.page, b.ord, b.start, p.text AS section,
              (SELECT MAX(ord) + 1 FROM blocks WHERE book_id = b.book_id) AS blocks
         FROM blocks AS b LEFT JOIN blocks AS p ON p.book_id = b.book_id AND p.id = b.parent_id
        WHERE b.rid IN (${rids.map(() => '?').join()})`,
      rids,
    );
    return new Map(rows.map((r) => [r.rid, r]));
  }

  /** The best paragraphs for what was typed, in one book or in all. */
  async search(input: string, opts: { bookId?: string; limit?: number } = {}): Promise<SearchResult> {
    const { bookId, limit = 60 } = opts;
    const none: SearchResult = { hits: [], relaxed: false };
    if (input.trim().length < 2) return none;
    const query = await this.core.parseQuery(input);
    if (!query.terms.length) return none;

    // A book's blocks are stored together, so a book is a range of numbers.
    let range: Range | null = null;
    if (bookId) {
      const [r] = await this.db.select<{ lo: number | null; hi: number }>(
        'SELECT MIN(rid) AS lo, MAX(rid) AS hi FROM blocks WHERE book_id = ?',
        [bookId],
      );
      if (!r || r.lo === null) return none;
      range = { lo: r.lo, hi: r.hi };
    }

    let fts = query.all;
    let matching = await this.count(fts, range);
    let relaxed = false;
    if (!matching && query.any !== query.all) {
      fts = query.any;
      matching = await this.count(fts, range);
      relaxed = true;
    }
    if (!matching) return none;

    // Too many to score them all: every heading, and an even sample of the rest.
    const every = Math.ceil(matching / BUDGET);
    const found = await this.candidates(fts, every, range, every > 1 ? CANDIDATES / 2 : CANDIDATES);
    if (every > 1) {
      const seen = new Set(found.map((f) => f.rid));
      const headings = await this.candidates(`{heading} : (${fts})`, 1, range, CANDIDATES / 2);
      found.push(...headings.filter((h) => !seen.has(h.rid)));
    }

    const df: number[] = [];
    for (const t of query.terms) df.push(await this.count(t.fts, range));
    const [size] = await this.db.select<{ blocks: number | null; terms: number }>(
      `SELECT SUM(index_blocks) AS blocks, SUM(index_terms) AS terms FROM books ${bookId ? 'WHERE id = ?' : ''}`,
      bookId ? [bookId] : [],
    );
    const blocks = Math.max(1, size?.blocks ?? 0);
    const ranked = await this.core.rankHits(
      query,
      { blocks, average: (size?.terms ?? 0) / blocks, df },
      found.map(({ text, kind }) => ({ text, kind })),
      limit,
    );
    const details = await this.details(ranked.map((h) => found[h.index]!.rid));
    const hits = ranked.flatMap((h): TextHit[] => {
      const { rid, kind } = found[h.index]!;
      const f = details.get(rid);
      if (!f) return []; // removed just now
      return [
        {
          bookId: f.book_id,
          blockId: f.id,
          kind,
          page: f.page,
          start: f.start + h.start,
          end: f.start + h.end,
          section: f.section?.replace(/\s+/g, ' ').trim() || null,
          share: f.ord / Math.max(1, f.blocks),
          snippet: h.snippet,
          score: h.score,
        },
      ];
    });
    return { hits, relaxed: relaxed && hits.length > 0 };
  }
}

/** Hits by book: the book with the best hit first, its hits in order of rank. */
export function groupByBook(hits: readonly TextHit[], books: ReadonlyMap<string, Book>): { book: Book; hits: TextHit[] }[] {
  const groups = new Map<string, { book: Book; hits: TextHit[] }>();
  for (const h of hits) {
    const book = books.get(h.bookId);
    if (!book) continue;
    const g = groups.get(h.bookId);
    if (g) g.hits.push(h);
    else groups.set(h.bookId, { book, hits: [h] });
  }
  return [...groups.values()];
}
