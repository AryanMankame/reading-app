import { describe, expect, it } from 'vitest';
import { MemoryFileStore } from '../storage/FileStore';
import { migrate } from '../storage/migrate';
import { MIGRATIONS } from '../storage/migrations';
import { openTestDb } from '../storage/testDb';
import { BlockStore, type DocumentModel } from './BlockStore';
import { BookStore } from './BookStore';

const model = (version: number, texts: string[]): DocumentModel => ({
  parserVersion: version,
  pageCount: 2,
  bodySize: 10,
  blocks: texts.map((t, i) => ({
    id: `p${i % 2}-${i}`,
    page: i % 2,
    order: i,
    kind: i === 0 ? 'heading' : 'paragraph',
    level: i === 0 ? 1 : 0,
    text: t,
    bbox: { x: 0.1, y: 0.1 * i, w: 0.8, h: 0.05 },
    parentId: i === 0 ? null : 'p0-0',
    start: 0,
    end: t.length,
  })),
});

describe('BlockStore', () => {
  it('stores a parse in one batch, replaces it on re-parse, and records the version', async () => {
    const db = await openTestDb();
    await migrate(db, MIGRATIONS);
    const books = new BookStore(db, new MemoryFileStore(), async () => 'b1');
    const { book } = await books.add(
      { contentHash: 'h', format: 'pdf', title: 'T', authors: [], pageCount: 2, fileName: 'f', fileSize: 1, cover: null },
      new ArrayBuffer(1),
    );
    const blocks = new BlockStore(db);
    await blocks.replace(book.id, model(1, ['Intro', 'Body one', 'Body two']));
    expect(await blocks.count(book.id)).toBe(3);
    expect((await blocks.headings(book.id)).map((b) => b.text)).toEqual(['Intro']);
    expect((await books.get(book.id))!.parserVersion).toBe(1);

    await blocks.replace(book.id, model(2, ['Intro', 'Changed']));
    const all = await blocks.all(book.id);
    expect(all.map((b) => b.text)).toEqual(['Intro', 'Changed']);
    expect(all[1]!.parentId).toBe('p0-0');
    expect((await books.get(book.id))!.parserVersion).toBe(2);
  });

  async function longBook(n: number) {
    const db = await openTestDb();
    await migrate(db, MIGRATIONS);
    const books = new BookStore(db, new MemoryFileStore(), async () => 'b1');
    const { book } = await books.add(
      { contentHash: 'h', format: 'pdf', title: 'T', authors: [], pageCount: 2, fileName: 'f', fileSize: 1, cover: null },
      new ArrayBuffer(1),
    );
    return { books, id: book.id, blocks: new BlockStore(db), long: model(3, Array.from({ length: n }, (_, i) => `text ${i}`)) };
  }

  it('lets other writes through while a long book is stored, and marks it done only at the end', async () => {
    const { books, id, blocks, long } = await longBook(3000);
    const writing = blocks.replace(id, long);
    while ((await blocks.count(id)) === 0); // each look waits its turn between the steps
    await books.setPosition(id, 1, 2);
    expect(await blocks.count(id)).toBeLessThan(3000);
    expect((await books.get(id))!.parserVersion).toBe(0);
    await writing;
    expect(await blocks.count(id)).toBe(3000);
    expect((await books.get(id))!.parserVersion).toBe(3);
  });

  it('starts again after being stopped, and leaves nothing when the book is removed meanwhile', async () => {
    const { books, id, blocks, long } = await longBook(1000);
    let checks = 0;
    const signal = { get aborted() { return ++checks > 2; } } as AbortSignal;
    await blocks.replace(id, long, { signal });
    expect(await blocks.count(id)).toBe(600);
    expect((await books.get(id))!.parserVersion).toBe(0);
    await blocks.replace(id, long);
    expect(await blocks.count(id)).toBe(1000);

    const again = blocks.replace(id, long);
    await books.delete(id);
    await again;
    expect(await blocks.count(id)).toBe(0);
  });
});
