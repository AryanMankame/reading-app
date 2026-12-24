/** The parsed document model of each book (blocks in reading order). */
import type { Block } from '../core-bridge/generated/Block';
import type { BlockKind } from '../core-bridge/generated/BlockKind';
import type { DocumentModel } from '../core-bridge/generated/DocumentModel';
import type { Db } from '../storage';

export type { Block, BlockKind, DocumentModel };

interface Row {
  id: string;
  page: number;
  ord: number;
  kind: string;
  level: number;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  parent_id: string | null;
  start: number;
  end_: number;
}

const toBlock = (r: Row): Block => ({
  id: r.id,
  page: r.page,
  order: r.ord,
  kind: r.kind as BlockKind,
  level: r.level,
  text: r.text,
  bbox: { x: r.x, y: r.y, w: r.w, h: r.h },
  parentId: r.parent_id,
  start: r.start,
  end: r.end_,
});

/** Remove a book's blocks and its part of the search index. */
export async function clearBlocks(tx: Db, bookId: string): Promise<void> {
  // The index has no text of its own, so its rows go first, found by number.
  await tx.exec('DELETE FROM blocks_fts WHERE rowid IN (SELECT rid FROM blocks WHERE book_id = ?)', [bookId]);
  await tx.exec('DELETE FROM blocks WHERE book_id = ?', [bookId]);
  await tx.exec('UPDATE books SET index_version = 0, index_blocks = 0, index_terms = 0 WHERE id = ?', [bookId]);
}

/** Blocks written at a time. */
const STEP = 300;

export class BlockStore {
  private writing: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Replace a book's blocks with a new parse and record the parser version.
   * For EPUBs the reader records it, after moving highlights to the new parse.
   *
   * Written in small steps: a long book in one transaction would keep other
   * writes, such as the reading position, waiting. Until the last step the
   * version is 0, so a parse that was interrupted is done again.
   */
  replace(
    bookId: string,
    model: Pick<DocumentModel, 'blocks' | 'parserVersion'>,
    opts: { recordVersion?: boolean; signal?: AbortSignal } = {},
  ): Promise<void> {
    // One book at a time, so that a book's row numbers are consecutive.
    const run = this.writing.then(() => this.write(bookId, model, opts.recordVersion ?? true, opts.signal));
    this.writing = run.catch(() => undefined);
    return run;
  }

  private async write(
    bookId: string,
    model: Pick<DocumentModel, 'blocks' | 'parserVersion'>,
    recordVersion: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    const now = this.now();
    // The book may be removed while it is being parsed or written.
    const inBook = (step: (tx: Db) => Promise<void>) =>
      this.db.transaction(async (tx) => {
        const there = await tx.select('SELECT 1 FROM books WHERE id = ? AND deleted_at IS NULL', [bookId]);
        if (there.length) await step(tx);
        return there.length > 0;
      });
    const started = await inBook(async (tx) => {
      await clearBlocks(tx, bookId);
      if (recordVersion) await tx.exec('UPDATE books SET parser_version = 0 WHERE id = ?', [bookId]);
    });
    if (!started) return;
    for (let i = 0; i < model.blocks.length; i += STEP) {
      if (signal?.aborted) return;
      const rows = model.blocks
        .slice(i, i + STEP)
        .map((b) => [bookId, b.id, b.page, b.order, b.kind, b.level, b.text, b.bbox.x, b.bbox.y, b.bbox.w, b.bbox.h, b.parentId, b.start, b.end, now]);
      const written = await inBook((tx) =>
        tx.execBatch(
          `INSERT INTO blocks (book_id, id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          rows,
        ),
      );
      if (!written) return;
    }
    if (recordVersion) await this.db.exec('UPDATE books SET parser_version = ?, updated_at = ? WHERE id = ?', [model.parserVersion, now, bookId]);
  }

  async all(bookId: string): Promise<Block[]> {
    const rows = await this.db.select<Row>(
      `SELECT id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_
         FROM blocks WHERE book_id = ? ORDER BY ord`,
      [bookId],
    );
    return rows.map(toBlock);
  }

  async headings(bookId: string): Promise<Block[]> {
    const rows = await this.db.select<Row>(
      `SELECT id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_
         FROM blocks WHERE book_id = ? AND kind = 'heading' ORDER BY ord`,
      [bookId],
    );
    return rows.map(toBlock);
  }

  async count(bookId: string): Promise<number> {
    const rows = await this.db.select<{ n: number }>('SELECT COUNT(*) AS n FROM blocks WHERE book_id = ?', [bookId]);
    return rows[0]?.n ?? 0;
  }
}
