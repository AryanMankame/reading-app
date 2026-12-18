-- 0001_init
--
-- Schema conventions (see docs/adr/0006-ids-and-timestamps.md):
--   * STRICT tables, so SQLite enforces column types.
--   * Entity rows use a random UUID v7 `id TEXT PRIMARY KEY` made by reader-core.
--   * Every row has `updated_at INTEGER NOT NULL` (Unix ms) for future sync.
--   * The real tables (books, blocks, highlights, search index) are added by
--     the milestones that first use them, each as a new migration.

-- Small key/value store for app-level state (settings, first-run flags).
CREATE TABLE app_meta (
  key        TEXT PRIMARY KEY NOT NULL,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
