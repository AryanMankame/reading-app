# Architecture Decision Records

One short record per choice that would be costly to undo. Format: context,
decision, consequences. Superseded records stay, marked as such.

| # | Decision | Status |
|---|---|---|
| [0001](0001-monorepo-and-web-first.md) | Monorepo layout, web first | Accepted |
| [0002](0002-core-bridge.md) | One `CoreApi`, two implementations | Accepted |
| [0003](0003-generated-ts-types.md) | TypeScript types generated from Rust with ts-rs | Accepted |
| [0004](0004-sqlite-everywhere.md) | SQLite on every platform, migrations run from TS | Accepted |
| [0005](0005-web-storage-opfs-sahpool.md) | Web storage: sqlite-wasm with the OPFS SAH-pool VFS | Accepted |
| [0006](0006-ids-and-timestamps.md) | UUID v7 ids and `updated_at` on every row | Accepted |
