import { describe, expect, it } from 'vitest';
import { MemoryFileStore } from '../storage/FileStore';
import { migrate } from '../storage/migrate';
import { MIGRATIONS } from '../storage/migrations';
import { openTestDb } from '../storage/testDb';
import { BookStore, fileNameFor, type NewBook } from './BookStore';

async function setup() {
  const db = await openTestDb();
  await migrate(db, MIGRATIONS);
  const files = new MemoryFileStore();
  let n = 0;
  let clock = 1_000;
  const store = new BookStore(db, files, async () => `id-${++n}`, () => (clock += 10));
  return { db, files, store };
}

const sample = (over: Partial<NewBook> = {}): NewBook => ({
  contentHash: 'aa11',
  format: 'pdf',
  title: 'Signals and Systems',
  authors: ['A. Author', 'B. Author'],
  pageCount: 120,
  fileName: 'signals.pdf',
  fileSize: 4,
  cover: new Uint8Array([1, 2, 3]),
  ...over,
});
const bytes = () => new Uint8Array([9, 8, 7, 6]).buffer;

describe('BookStore', () => {
  it('adds a book and stores its file under the content hash', async () => {
    const { store, files } = await setup();
    const r = await store.add(sample(), bytes());
    expect(r.kind).toBe('added');
    expect(r.book).toMatchObject({ title: 'Signals and Systems', authors: ['A. Author', 'B. Author'], pageCount: 120 });
    expect(files.has('aa11.pdf')).toBe(true);
    expect(new Uint8Array(await store.readFile(r.book))).toEqual(new Uint8Array([9, 8, 7, 6]));
    expect(await store.cover(r.book.id)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('recognises the same file instead of adding it twice', async () => {
    const { store } = await setup();
    const first = await store.add(sample(), bytes());
    const again = await store.add(sample({ fileName: 'copy.pdf' }), bytes());
    expect(again).toEqual({ kind: 'duplicate', book: first.book });
    expect(await store.list()).toHaveLength(1);
  });

  it('restores a deleted book with its bookmarks when re-imported', async () => {
    const { store, files } = await setup();
    const { book } = await store.add(sample(), bytes());
    await store.addBookmark(book.id, 7, 'Fourier');
    await store.setPosition(book.id, 30, book.pageCount);
    await store.delete(book.id);
    expect(await store.list()).toHaveLength(0);
    expect(files.has(fileNameFor(book))).toBe(false);

    const back = await store.add(sample(), bytes());
    expect(back.kind).toBe('restored');
    expect(back.book.id).toBe(book.id);
    expect((await store.bookmarks(book.id)).map((b) => b.label)).toEqual(['Fourier']);
    expect((await store.getPosition(book.id))?.page).toBe(30);
  });

  it('sorts and filters', async () => {
    const { store } = await setup();
    const a = await store.add(sample({ contentHash: 'h1', title: 'beta' }), bytes());
    const b = await store.add(sample({ contentHash: 'h2', title: 'Alpha', format: 'epub' }), bytes());
    await store.markOpened(a.book.id);
    expect((await store.list({ sort: 'title' })).map((x) => x.title)).toEqual(['Alpha', 'beta']);
    expect((await store.list({ sort: 'added' })).map((x) => x.title)).toEqual(['Alpha', 'beta']);
    expect((await store.list({ sort: 'lastOpened' })).map((x) => x.title)).toEqual(['beta', 'Alpha']);
    expect((await store.list({ format: 'epub' })).map((x) => x.id)).toEqual([b.book.id]);
  });

  it('saves the reading position and progress', async () => {
    const { store } = await setup();
    const { book } = await store.add(sample({ pageCount: 11 }), bytes());
    await store.setPosition(book.id, 5, 11);
    await store.setPosition(book.id, 10, 11);
    expect((await store.getPosition(book.id))?.page).toBe(10);
    const saved = (await store.get(book.id))!;
    expect(saved.progress).toBe(1);
    expect(saved.lastOpenedAt).not.toBeNull();
  });

  it('adds, renames and removes bookmarks in page order', async () => {
    const { store } = await setup();
    const { book } = await store.add(sample(), bytes());
    const late = await store.addBookmark(book.id, 50, 'Late');
    await store.addBookmark(book.id, 3, 'Early');
    await store.renameBookmark(late.id, 'Later');
    expect((await store.bookmarks(book.id)).map((b) => b.label)).toEqual(['Early', 'Later']);
    await store.removeBookmark(late.id);
    expect((await store.bookmarks(book.id)).map((b) => b.label)).toEqual(['Early']);
  });
});
