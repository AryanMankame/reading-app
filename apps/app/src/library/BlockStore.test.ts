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
});
