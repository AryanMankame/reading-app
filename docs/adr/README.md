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
| [0007](0007-page-curl-math.md) | Page-curl geometry: paper wrapped around a cylinder | Accepted |
| [0008](0008-render-loop-and-input-latency.md) | Frame loop, input handling and latency | Accepted |
| [0009](0009-turn-modes-and-fallbacks.md) | Turn modes and fallbacks | Accepted |
| [0010](0010-pdf-rendering-pipeline.md) | PDF rendering pipeline | Accepted |
| [0011](0011-library-storage.md) | Library storage: content hash, OPFS files, soft delete | Accepted |
| [0012](0012-spread-layout-and-page-themes.md) | Two-page spread and page themes | Accepted |
| [0013](0013-highlight-anchoring.md) | Highlight anchors that never get lost | Accepted |
| [0014](0014-selection-and-annotation-rendering.md) | Text selection and drawing annotations | Accepted |
| [0015](0015-parsing-pipeline.md) | Document parsing pipeline (rules first) | Accepted |
| [0016](0016-parser-benchmark.md) | Parser benchmark | Accepted |
| [0017](0017-reading-modes.md) | Reading modes: turn left, swipe up, scroll | Accepted |
| [0018](0018-epub-parser-and-page-textures.md) | EPUB: own parser, and how a page becomes a texture | Accepted |
| [0019](0019-epub-reading.md) | Reading EPUBs: places, pages and type | Accepted |
| [0020](0020-search.md) | Library search: index, ranking, snippets | Accepted |
| [0021](0021-offline.md) | Working offline, and new versions | Accepted |
| [0022](0022-accessibility.md) | Reading with a screen reader or the keyboard | Accepted |
