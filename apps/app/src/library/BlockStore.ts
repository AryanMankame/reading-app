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

export class BlockStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  /** Replace a book's blocks with a new parse and record the parser version. */
  async replace(bookId: string, model: DocumentModel): Promise<void> {
    const now = this.now();
    await this.db.transaction(async (tx) => {
      await tx.exec('DELETE FROM blocks WHERE book_id = ?', [bookId]);
      await tx.execBatch(
        `INSERT INTO blocks (book_id, id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        model.blocks.map((b) => [
          bookId,
          b.id,
          b.page,
          b.order,
          b.kind,
          b.level,
          b.text,
          b.bbox.x,
          b.bbox.y,
          b.bbox.w,
          b.bbox.h,
          b.parentId,
          b.start,
          b.end,
          now,
        ]),
      );
      await tx.exec('UPDATE books SET parser_version = ?, updated_at = ? WHERE id = ?', [model.parserVersion, now, bookId]);
    });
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
