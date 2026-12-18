# 0004 SQLite on every platform, migrations run from TS

**Status:** Accepted · M0

## Context
Books, blocks, highlights and the search index need a real database: indexes,
transactions, and full-text search (FTS5). The same schema should run on the
web and on mobile.

## Decision
- SQLite everywhere: the official sqlite-wasm build on the web (ADR 0005),
  the Tauri SQL plugin on mobile (later).
- The app talks to the `Db` interface (`apps/app/src/storage/Db.ts`):
  `exec`, `select`, `execScript`, `transaction`, `info`. A platform only
  implements the small `DbDriver`; `SerializedDb` adds transactions on top
  once for all platforms.
- **Transactions are serialised.** A transaction spans several async round
  trips. `SerializedDb` queues all operations so another caller's statement
  can never land inside an open transaction (and be rolled back with it).
  There is a unit test for exactly this.
- **Migrations** are numbered SQL files (`storage/migrations/NNNN_name.sql`)
  bundled at build time and applied in order by `migrate.ts`, each in its own
  transaction. `schema_migrations` records the version, name, checksum and
  time. Startup fails loudly if a database is newer than the app or if an
  applied migration was edited.
- Tables use `STRICT` so SQLite enforces column types.
- Only `?` positional placeholders, which both drivers accept.
- FTS5 availability is checked at startup by a probe on a temp table.

## Consequences
- One schema and one SQL dialect to test.
- On mobile, a search will cross from SQLite (Rust, inside the plugin) to JS
  and then to reader-core. We will measure this in M6; the fallback is to let
  reader-core open SQLite directly on native.
