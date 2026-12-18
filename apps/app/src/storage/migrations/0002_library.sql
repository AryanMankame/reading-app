-- 0002_library: books, reading positions and bookmarks.
--
-- Deletes are soft (deleted_at): a deleted book keeps its row, so importing
-- the same file again restores it with its bookmarks and (from M3) its
-- highlights, and Phase 3 sync can propagate the deletion.

CREATE TABLE books (
  id             TEXT PRIMARY KEY NOT NULL,
  content_hash   TEXT NOT NULL UNIQUE,      -- SHA-256 of the file, hex
  format         TEXT NOT NULL CHECK (format IN ('pdf', 'epub')),
  title          TEXT NOT NULL,
  authors        TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
  page_count     INTEGER NOT NULL,
  file_name      TEXT NOT NULL,
  file_size      INTEGER NOT NULL,
  parser_version INTEGER NOT NULL DEFAULT 0,
  added_at       INTEGER NOT NULL,
  last_opened_at INTEGER,
  progress       REAL NOT NULL DEFAULT 0,
  cover          BLOB,                      -- small JPEG thumbnail
  deleted_at     INTEGER,
  updated_at     INTEGER NOT NULL
) STRICT;

CREATE TABLE reading_positions (
  book_id    TEXT PRIMARY KEY NOT NULL REFERENCES books (id),
  block_id   TEXT,                          -- filled in once the parser exists (M4)
  page       INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE bookmarks (
  id         TEXT PRIMARY KEY NOT NULL,
  book_id    TEXT NOT NULL REFERENCES books (id),
  block_id   TEXT,
  page       INTEGER NOT NULL,
  label      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;

CREATE INDEX bookmarks_by_book ON bookmarks (book_id, page);
