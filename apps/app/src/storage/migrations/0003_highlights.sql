-- 0003_highlights: highlights, underlines and strike-throughs, with notes.
--
-- `selectors` is JSON (HighlightSelectors in reader-core): the quote with its
-- context, per-page offsets and rectangles, and (from M4) the block id. Kept
-- as one JSON value because it is always read and written whole.

CREATE TABLE highlights (
  id         TEXT PRIMARY KEY NOT NULL,
  book_id    TEXT NOT NULL REFERENCES books (id),
  page       INTEGER NOT NULL,              -- first page, for ordering and grouping
  style      TEXT NOT NULL CHECK (style IN ('highlight', 'underline', 'strike')),
  color      TEXT NOT NULL CHECK (color IN ('yellow', 'green', 'blue', 'pink', 'purple')),
  note       TEXT,
  selectors  TEXT NOT NULL,
  orphaned   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;

CREATE INDEX highlights_by_book ON highlights (book_id, page);
