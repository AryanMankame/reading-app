import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { coreInfo, indexTexts, initSync, parseQuery, rankHits } from '../core-bridge/wasm-pkg/reader_wasm.js';
import type { CoreApi } from '../core-bridge/CoreApi';
import type { Block } from '../core-bridge/generated/Block';
import type { BlockKind } from '../core-bridge/generated/BlockKind';
import { MemoryFileStore } from '../storage/FileStore';
import { migrate } from '../storage/migrate';
import { MIGRATIONS } from '../storage/migrations';
import { openTestDb } from '../storage/testDb';
import { BlockStore } from './BlockStore';
import { BookStore } from './BookStore';
import { SearchIndex } from './SearchIndex';

// The real core, as in the worker.
const core: Pick<CoreApi, 'coreInfo' | 'indexTexts' | 'parseQuery' | 'rankHits'> = {
  coreInfo: async () => JSON.parse(coreInfo()),
  indexTexts: async (t) => JSON.parse(indexTexts(JSON.stringify(t))),
  parseQuery: async (q) => JSON.parse(parseQuery(q)),
  rankHits: async (q, s, c, n) => JSON.parse(rankHits(JSON.stringify(q), JSON.stringify(s), JSON.stringify(c), n)),
};

beforeAll(() => {
  initSync({ module: readFileSync(new URL('../core-bridge/wasm-pkg/reader_wasm_bg.wasm', import.meta.url)) });
});

const blocksOf = (list: [BlockKind, string][]): Block[] => {
  let at = 0;
  return list.map(([kind, text], i) => {
    const start = at;
    at += text.length + 1;
    return { id: `b${i}`, page: 0, order: i, kind, level: kind === 'heading' ? 1 : 0, text, bbox: { x: 0, y: 0, w: 1, h: 1 }, parentId: i ? 'b0' : null, start, end: start + text.length };
  });
};

async function setup() {
  const db = await openTestDb();
  await migrate(db, MIGRATIONS);
  let n = 0;
  const books = new BookStore(db, new MemoryFileStore(), async () => `book${++n}`);
  const blocks = new BlockStore(db);
  const search = new SearchIndex(db, core);
  const add = async (title: string, list: [BlockKind, string][]) => {
    const { book } = await books.add({ contentHash: title, format: 'pdf', title, authors: [], pageCount: 1, fileName: 'f', fileSize: 1, cover: null }, new ArrayBuffer(1));
    await blocks.replace(book.id, { blocks: blocksOf(list), parserVersion: 1 });
    await search.index(book.id);
    return book.id;
  };
  const rows = async () => (await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM blocks_fts'))[0]!.n;
  return { db, books, blocks, search, add, rows };
}

const ALGEBRA: [BlockKind, string][] = [
  ['heading', 'Linear independence'],
  ['paragraph', 'A set of vectors is linearly independent if no vector is a combination of the others.'],
  ['paragraph', 'The determinant of a matrix tells whether its columns are independent.'],
  ['figure', ''],
];
const SAILING: [BlockKind, string][] = [
  ['heading', 'Setting sail'],
  ['paragraph', 'Every sailor keeps some independence from the shore.'],
];

describe('SearchIndex', () => {
  it('finds other forms of a word in all books, headings first, at the exact text', async () => {
    const { search, add } = await setup();
    const algebra = await add('Algebra', ALGEBRA);
    const sailing = await add('Sailing', SAILING);
    const { hits, relaxed } = await search.search('independent');
    expect(relaxed).toBe(false);
    expect(hits[0]).toMatchObject({ bookId: algebra, kind: 'heading', section: null });
    expect(new Set(hits.map((h) => h.bookId))).toEqual(new Set([algebra, sailing]));

    const [det] = (await search.search('determinants')).hits;
    expect(det).toMatchObject({ section: 'Linear independence' });
    const page = ALGEBRA.map(([, t]) => t).join('\n');
    expect(page.slice(det!.start, det!.end)).toBe('determinant');
    const [a, b] = det!.snippet.marks[0]!;
    expect(det!.snippet.text.slice(a, b)).toBe('determinant');
  });

  it('searches one book, while a word is typed, and relaxes when no passage has all words', async () => {
    const { search, add } = await setup();
    const algebra = await add('Algebra', ALGEBRA);
    const sailing = await add('Sailing', SAILING);
    for (const part of ['inde', 'indepen', 'independenc', 'independence']) {
      expect((await search.search(part, { bookId: sailing })).hits.map((h) => h.bookId), part).toEqual([sailing]);
    }
    const some = await search.search('determinant sailor ');
    expect(some.relaxed).toBe(true);
    expect(some.hits).toHaveLength(2);
    expect((await search.search('determinant sailor ', { bookId: algebra })).hits).toHaveLength(1);
    expect((await search.search('zebra')).hits).toEqual([]);
    expect((await search.search('"" OR * NEAR(')).hits).toEqual([]);
  });

  it('forgets removed and re-parsed text, and never indexes twice', async () => {
    const { search, add, books, blocks, rows } = await setup();
    const algebra = await add('Algebra', ALGEBRA);
    const sailing = await add('Sailing', SAILING);
    expect(await rows()).toBe(5); // the picture has no words
    await Promise.all([search.index(algebra), search.index(algebra)]);
    expect(await rows()).toBe(5);

    await blocks.replace(algebra, { blocks: blocksOf([['paragraph', 'Only tensors now.']]), parserVersion: 1 });
    expect(await search.pending()).toEqual([algebra]);
    await search.index(algebra);
    expect((await search.search('determinant')).hits).toEqual([]);
    expect((await search.search('tensor')).hits).toHaveLength(1);

    await books.delete(sailing);
    expect((await search.search('sailor')).hits).toEqual([]);
    expect(await rows()).toBe(1);
    // A parse that finishes after the book was removed leaves nothing behind.
    await blocks.replace(sailing, { blocks: blocksOf(SAILING), parserVersion: 1 });
    expect(await blocks.count(sailing)).toBe(0);
  });

  it('starts over cleanly after being stopped half-way', async () => {
    const { search, add, blocks, rows } = await setup();
    const id = await add('Long', [['paragraph', 'x']]);
    await blocks.replace(id, { blocks: blocksOf(Array.from({ length: 700 }, (_, i) => ['paragraph', `whale number${i}`])), parserVersion: 1 });
    let checks = 0;
    const stop = { get aborted() { return ++checks > 2; } } as AbortSignal;
    expect(await search.index(id, stop)).toBe(false);
    expect(await search.isReady(id)).toBe(false);
    expect(await rows()).toBe(500);
    expect(await search.index(id)).toBe(true);
    expect(await rows()).toBe(700);
  });

  it('keeps blocks stored before the index existed', async () => {
    const db = await openTestDb();
    await migrate(db, MIGRATIONS.slice(0, 5));
    await db.exec(`INSERT INTO books (id, content_hash, format, title, authors, page_count, file_name, file_size, parser_version, added_at, progress, updated_at)
                   VALUES ('old', 'h', 'pdf', 'Old', '[]', 1, 'f', 1, 1, 0, 0, 0)`);
    await db.exec(`INSERT INTO blocks (book_id, id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_, updated_at)
                   VALUES ('old', 'b', 3, 0, 'paragraph', 0, 'A forgotten theorem', 0, 0, 1, 1, NULL, 10, 29, 0)`);
    await migrate(db, MIGRATIONS);
    const search = new SearchIndex(db, core);
    expect(await search.pending()).toEqual(['old']);
    await search.index('old');
    expect((await search.search('theorems')).hits[0]).toMatchObject({ page: 3, start: 22, end: 29 });
  });
});
