-- 0006_search: the full-text index over all books.
--
-- `blocks` gets a real integer key (`rid`), because the index refers to rows
-- by number, and holds the text of EPUBs too (page = chapter, no box).
--
-- The index stores no text of its own (content=''). It is fed the terms
-- reader-core makes ("Vectors" -> "vector"), so SQLite only splits at spaces
-- and ranking, stemming and snippets are ours. Headings are a separate
-- column so they can count for more when candidates are chosen.

CREATE TABLE blocks_2 (
  rid        INTEGER PRIMARY KEY AUTOINCREMENT, -- a book's are consecutive
  book_id    TEXT NOT NULL REFERENCES books (id),
  id         TEXT NOT NULL,
  page       INTEGER NOT NULL,
  ord        INTEGER NOT NULL,             -- position in the book's reading order
  kind       TEXT NOT NULL,
  level      INTEGER NOT NULL DEFAULT 0,   -- heading level, 0 for other blocks
  text       TEXT NOT NULL,
  x          REAL NOT NULL,                -- bounding box as fractions of the page
  y          REAL NOT NULL,
  w          REAL NOT NULL,
  h          REAL NOT NULL,
  parent_id  TEXT,
  start      INTEGER NOT NULL,             -- range in the page's (chapter's) text, UTF-16 units
  end_       INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (book_id, id)
) STRICT;
INSERT INTO blocks_2 (book_id, id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_, updated_at)
  SELECT book_id, id, page, ord, kind, level, text, x, y, w, h, parent_id, start, end_, updated_at
  FROM blocks ORDER BY book_id, ord;
DROP TABLE blocks;
ALTER TABLE blocks_2 RENAME TO blocks;
CREATE INDEX blocks_by_order ON blocks (book_id, ord);
CREATE INDEX blocks_headings ON blocks (book_id, kind, ord);

CREATE VIRTUAL TABLE blocks_fts USING fts5 (
  heading, body,
  content = '', contentless_delete = 1,
  tokenize = 'unicode61 remove_diacritics 0',
  prefix = '2 3'
);

-- What a book's index was made with (0 = not indexed), and its size.
ALTER TABLE books ADD COLUMN index_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN index_blocks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN index_terms INTEGER NOT NULL DEFAULT 0;
