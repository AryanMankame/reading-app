/** Highlights, underlines and strike-throughs (with notes) for a book. */
import type { Highlight } from '../core-bridge/generated/Highlight';
import type { HighlightColor } from '../core-bridge/generated/HighlightColor';
import type { HighlightSelectors } from '../core-bridge/generated/HighlightSelectors';
import type { HighlightStyle } from '../core-bridge/generated/HighlightStyle';
import type { Db } from '../storage';

export type { Highlight, HighlightColor, HighlightSelectors, HighlightStyle };

export const COLORS: readonly HighlightColor[] = ['yellow', 'green', 'blue', 'pink', 'purple'];

interface Row {
  id: string;
  book_id: string;
  page: number;
  style: string;
  color: string;
  note: string | null;
  selectors: string;
  orphaned: number;
  created_at: number;
  updated_at: number;
}

function toHighlight(r: Row): Highlight {
  return {
    id: r.id,
    bookId: r.book_id,
    page: r.page,
    style: r.style as HighlightStyle,
    color: r.color as HighlightColor,
    note: r.note,
    selectors: JSON.parse(r.selectors) as HighlightSelectors,
    orphaned: r.orphaned !== 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export class HighlightStore {
  constructor(
    private readonly db: Db,
    private readonly newId: () => Promise<string>,
    private readonly now: () => number = Date.now,
  ) {}

  /** A book's annotations in reading order. */
  async list(bookId: string): Promise<Highlight[]> {
    const rows = await this.db.select<Row>(
      `SELECT id, book_id, page, style, color, note, selectors, orphaned, created_at, updated_at
         FROM highlights WHERE book_id = ? AND deleted_at IS NULL`,
      [bookId],
    );
    return rows.map(toHighlight).sort(compareReadingOrder);
  }

  async add(
    bookId: string,
    input: { style: HighlightStyle; color: HighlightColor; note?: string | null; selectors: HighlightSelectors },
  ): Promise<Highlight> {
    const id = await this.newId();
    const now = this.now();
    const page = input.selectors.pieces[0]?.page ?? 0;
    await this.db.exec(
      `INSERT INTO highlights (id, book_id, page, style, color, note, selectors, orphaned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [id, bookId, page, input.style, input.color, input.note ?? null, JSON.stringify(input.selectors), now, now],
    );
    return {
      id,
      bookId,
      page,
      style: input.style,
      color: input.color,
      note: input.note ?? null,
      selectors: input.selectors,
      orphaned: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  async update(
    id: string,
    patch: Partial<Pick<Highlight, 'style' | 'color' | 'note' | 'selectors' | 'orphaned'>>,
  ): Promise<void> {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.style !== undefined) sets.push('style = ?') && params.push(patch.style);
    if (patch.color !== undefined) sets.push('color = ?') && params.push(patch.color);
    if (patch.note !== undefined) sets.push('note = ?') && params.push(patch.note?.trim() ? patch.note : null);
    if (patch.selectors !== undefined) {
      sets.push('selectors = ?', 'page = ?');
      params.push(JSON.stringify(patch.selectors), patch.selectors.pieces[0]?.page ?? 0);
    }
    if (patch.orphaned !== undefined) sets.push('orphaned = ?') && params.push(patch.orphaned ? 1 : 0);
    if (!sets.length) return;
    sets.push('updated_at = ?');
    params.push(this.now(), id);
    await this.db.exec(`UPDATE highlights SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async remove(id: string): Promise<void> {
    const now = this.now();
    await this.db.exec('UPDATE highlights SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
  }
}

/** Page, then position on the page. */
export function compareReadingOrder(a: Highlight, b: Highlight): number {
  if (a.page !== b.page) return a.page - b.page;
  return (a.selectors.pieces[0]?.start ?? 0) - (b.selectors.pieces[0]?.start ?? 0);
}
