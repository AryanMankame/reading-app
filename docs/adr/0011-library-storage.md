# 0011 Library storage: content hash, OPFS files, soft delete

**Status:** Accepted · M2

## Decision
- **Identity is the content.** A book's `content_hash` is the SHA-256 of
  the file (WebCrypto, native speed). Importing the same file again finds
  the existing book instead of adding a copy.
- **Files live in OPFS** under `books/<hash>.<format>`, written from the
  database worker with a synchronous access handle. That is the one OPFS
  write API available in workers on every current browser (Safari's
  `createWritable` support is recent). The buffer is *moved* to the worker,
  not copied (transferable RPC). Without OPFS, files are kept in memory
  for the session and the system check says so.
- **Rows in SQLite** (migration 0002): `books`, `reading_positions`,
  `bookmarks`. The cover is a small JPEG in the `books` row (a few KB).
- **Soft delete.** Deleting removes the file and sets `deleted_at` on the
  row. Bookmarks (and, from M3, highlights) stay, so importing the same file
  later restores everything. This is also what Phase 3 sync needs:
  deletions must be recorded to be propagated.
- **Persistent storage** is requested (`navigator.storage.persist()`) on
  the first import, so the browser does not evict the library under
  storage pressure.
- **Types** (`Book`, `Bookmark`, `ReadingPos`) are Rust structs in
  reader-core with generated TypeScript (ADR 0003). The SQL lives in one
  place, `library/BookStore.ts`.

## Consequences
- Re-import after delete is instant to reason about: same bytes, same book.
- A *new edition* of a file has a new hash and is a new book. Carrying
  highlights across editions is the re-anchoring work in M3/M4.
