import { describe, expect, it } from 'vitest';
import { MemoryFileStore } from '../storage/FileStore';
import { migrate } from '../storage/migrate';
import { MIGRATIONS } from '../storage/migrations';
import { openTestDb } from '../storage/testDb';
import { BookStore } from './BookStore';
import { HighlightStore, type HighlightSelectors } from './HighlightStore';

const sel = (page: number, start: number, quote = 'the quote'): HighlightSelectors => ({
  blockId: null,
  blockStart: null,
  blockEnd: null,
  quote,
  prefix: 'before ',
  suffix: ' after',
  pieces: [{ page, start, end: start + quote.length, exact: quote, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }] }],
});

async function setup() {
  const db = await openTestDb();
  await migrate(db, MIGRATIONS);
  let n = 0;
  const ids = async () => `id-${++n}`;
  const books = new BookStore(db, new MemoryFileStore(), ids);
  const { book } = await books.add(
    { contentHash: 'h', format: 'pdf', title: 'T', authors: [], pageCount: 10, fileName: 'f.pdf', fileSize: 1, cover: null },
    new ArrayBuffer(1),
  );
  return { books, book, store: new HighlightStore(db, ids) };
}

describe('HighlightStore', () => {
  it('adds highlights and lists them in reading order', async () => {
    const { store, book } = await setup();
    await store.add(book.id, { style: 'highlight', color: 'yellow', selectors: sel(4, 100) });
    await store.add(book.id, { style: 'underline', color: 'blue', selectors: sel(2, 50) });
    await store.add(book.id, { style: 'strike', color: 'pink', note: 'wrong', selectors: sel(4, 10) });
    const list = await store.list(book.id);
    expect(list.map((h) => [h.page, h.selectors.pieces[0]!.start, h.style])).toEqual([
      [2, 50, 'underline'],
      [4, 10, 'strike'],
      [4, 100, 'highlight'],
    ]);
    expect(list[1]!.note).toBe('wrong');
    expect(list[0]!.selectors.pieces[0]!.rects[0]!.w).toBeCloseTo(0.3);
  });

  it('updates colour, style and note, and clears empty notes', async () => {
    const { store, book } = await setup();
    const h = await store.add(book.id, { style: 'highlight', color: 'yellow', selectors: sel(1, 1) });
    await store.update(h.id, { color: 'green', style: 'underline', note: 'Key idea' });
    expect((await store.list(book.id))[0]).toMatchObject({ color: 'green', style: 'underline', note: 'Key idea' });
    await store.update(h.id, { note: '   ' });
    expect((await store.list(book.id))[0]!.note).toBeNull();
  });

  it('re-anchoring updates the selectors and the page', async () => {
    const { store, book } = await setup();
    const h = await store.add(book.id, { style: 'highlight', color: 'yellow', selectors: sel(1, 1) });
    await store.update(h.id, { selectors: sel(3, 7), orphaned: false });
    expect((await store.list(book.id))[0]).toMatchObject({ page: 3, orphaned: false });
    await store.update(h.id, { orphaned: true });
    expect((await store.list(book.id))[0]!.orphaned).toBe(true);
  });

  it('removes (softly) and survives the book being deleted and restored', async () => {
    const { store, books, book } = await setup();
    const a = await store.add(book.id, { style: 'highlight', color: 'yellow', selectors: sel(1, 1) });
    await store.add(book.id, { style: 'highlight', color: 'purple', selectors: sel(2, 1) });
    await store.remove(a.id);
    await books.delete(book.id);
    await books.add(
      { contentHash: 'h', format: 'pdf', title: 'T', authors: [], pageCount: 10, fileName: 'f.pdf', fileSize: 1, cover: null },
      new ArrayBuffer(1),
    );
    expect((await store.list(book.id)).map((h) => h.color)).toEqual(['purple']);
  });
});
