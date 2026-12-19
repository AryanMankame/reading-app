-- 0004_blocks: the parsed document model (reader-core's Block).
--
-- Block ids are stable hashes of a block's text and page (see
-- crates/reader-core/src/layout/ids.rs), not random: re-parsing the same file
-- gives the same ids, which highlights and reading positions refer to.
-- The whole set is replaced when a book is re-parsed (books.parser_version).

CREATE TABLE blocks (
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
  start      INTEGER NOT NULL,             -- range in the page text (UTF-16 units)
  end_       INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (book_id, id)
) STRICT;

CREATE INDEX blocks_by_order ON blocks (book_id, ord);
CREATE INDEX blocks_headings ON blocks (book_id, kind, ord);
