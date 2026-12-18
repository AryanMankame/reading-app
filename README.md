# Reader

A local-first reader for technical PDFs and EPUBs (research papers, textbooks,
technical books). It understands document structure, keeps highlights
anchored even when a book is re-parsed, and searches the whole library
offline. One codebase targets the web, Android and iOS.

> **Status: M1, page-turn engine (awaiting device validation).** M0's
> foundation (reader-core as WASM in a worker, SQLite in OPFS with
> migrations, FTS5) plus a standalone WebGL2 page-curl engine with a demo at
> [`#/pageturn`](https://aryanmankame.github.io/reading-app/#/pageturn). Every milestone is
> built and validated on the web first; Android and iOS (Tauri 2) follow once
> all of them are done. See [the roadmap](#roadmap).

**Live web build:** https://aryanmankame.github.io/reading-app/ (deployed from `main` by CI).

## Architecture

```
crates/
  reader-core/     Rust: document model, parsing, anchoring, search ranking.
                   No UI, no platform code.
  reader-wasm/     wasm-bindgen wrapper around reader-core for the web.
apps/
  app/             React + Vite UI shared by every platform
    src/core-bridge/   CoreApi interface, WasmCore (+ TauriCore later),
                       generated/ = TS types generated from Rust (ts-rs)
    src/storage/       Db interface, sqlite-wasm driver, migrations
    src/pageturn/      WebGL2 page-curl engine (no React, no PDF/EPUB inside)
    src/demo/          page-turn demo with generated test pages
    src/lib/rpc.ts     typed postMessage RPC used by both workers
docs/adr/          Architecture Decision Records
bench/             parser benchmarks (from M3)
```

The UI talks to the core only through `CoreApi`, and to storage only through
`Db`. On the web both run in their own Web Workers, so the main thread stays
free for rendering. See [docs/adr](docs/adr/README.md) for the reasons behind
each choice.

## Getting started

Requirements: Rust (stable, installed via `rustup`), Node 22+, pnpm 10.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
pnpm install
pnpm build:wasm        # compile reader-core to WASM (re-run after Rust changes)
pnpm dev               # http://localhost:5173
```

The M0 screen runs a system check: it calls reader-core, makes a UUID v7,
opens the database, applies migrations, counts visits (reload to see the
count persist) and probes FTS5.

## Tests

```sh
cargo test --workspace         # Rust unit tests; also regenerates TS types
pnpm --filter app test         # storage unit tests (sqlite-wasm in Node)
pnpm --filter app e2e          # Playwright against the production build
```

CI (`.github/workflows/ci.yml`) runs all of these, checks formatting and
clippy, and fails if the generated TS types are out of date.

## Roadmap

| Milestone | Scope | Status |
|---|---|---|
| M0 | Skeleton: monorepo, core callable from the UI, SQLite, CI | done (web) |
| M1 | WebGL page-curl engine, standalone demo | built; device check in [docs/m1-device-checklist.md](docs/m1-device-checklist.md) |
| M2 | PDF reading: library, PDF.js, curl on real pages, zoom, themes | |
| M3 | Parsing pipeline: blocks, XY-cut reading order, stable ids, bench | |
| M4 | EPUB | |
| M5 | Highlights and notes with multi-selector anchors | |
| M6 | Search: FTS5 + BM25 in reader-core | |
| M7 | Polish, performance pass, accessibility | |
| Mobile | Tauri 2 shell for Android and iOS, `TauriCore`, Tauri SQL driver | after M7 |
