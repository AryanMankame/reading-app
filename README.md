# Reader

A local-first reader for technical PDFs and EPUBs (research papers, textbooks,
technical books). It understands document structure, keeps highlights
anchored even when a book is re-parsed, and searches the whole library
offline. One codebase targets the web, Android and iOS.

**[Open the app](https://aryanmankame.github.io/reading-app/)** (deployed from
`main` by CI). It works offline and can be installed from the browser. Your
books never leave the device.

| Turning a page | Searching all books |
|---|---|
| ![A page curling over as it is dragged](docs/media/page-turn.gif) | ![Typing a search, opening the passage found](docs/media/search.gif) |

(Photographed step by step by `scripts/make-gifs.mjs`; they show the look, not the speed.)

> **Status: M7, polish.** All milestones of the web version are built. Next
> are the tests on a real phone, then the Android and iOS apps.

## Numbers

Measured on a cloud machine without a graphics chip
([app](bench/results/app.md), [parser](bench/results/latest.md), `bench/search/latency.mjs`).

| Target | Measured | Met |
|---|---|---|
| Page turn at 60 fps, no dropped frames when it lands | **Not known yet**: needs a real phone ([checklist](docs/device-checklist.md)). Our own work per frame: 0.50 ms | open |
| 1,000-page PDF: first page in under 1 s | 516 ms (slowest of 7: 621); with the page slowed 4 times: 700 ms (slowest of 7: 821) | yes, here |
| Parse 20 pages/s on a laptop, 5 on a phone | at least 173 pages/s, text extraction included; phone not measured | yes, here |
| Search in under 50 ms with 200 books | median 10 ms, 95% under 24 ms; 1 of 548 keystrokes took 50 ms (the first one after starting) | nearly |
| Memory stays flat while reading | flat for pages of pictures; a few KB more per page of text | nearly |

## Architecture

```
crates/
  reader-core/     Rust: document parser (layout/: lines, XY-cut, blocks, ids),
                   highlight anchoring (anchor.rs), search ranking (M6).
                   No UI, no platform code.
  reader-wasm/     wasm-bindgen wrapper around reader-core for the web.
apps/
  app/             React + Vite UI shared by every platform
    src/core-bridge/   CoreApi interface, WasmCore (+ TauriCore later),
                       generated/ = TS types generated from Rust (ts-rs)
    src/storage/       Db interface, sqlite-wasm driver, migrations
    src/pageturn/      WebGL2 page-curl engine (no React, no PDF/EPUB inside)
    src/library/       library screen, import, BookStore (books, positions, bookmarks)
    src/reader/        reader screen, PDF.js wrapper, page source, zoom,
                       page text, selection, annotations, notes, search
    offline/           service worker and the build step that fills it in
    src/demo/          page-turn demo with generated test pages
    src/lib/rpc.ts     typed postMessage RPC used by both workers
docs/adr/          Architecture Decision Records
bench/             parser benchmark: 31 real PDFs, hand labels, report in bench/results/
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

## Parser benchmark

```sh
pnpm bench     # downloads the PDFs, extracts, parses, writes bench/results/latest.md
```

Latest results are in [bench/results/latest.md](bench/results/latest.md):
reading-order accuracy on hand-labelled pages, pages per second (WebAssembly
and native), and how many highlights survive a changed parser.

## App and search benchmarks

```sh
pnpm --filter app build && node bench/app/run.mjs   # writes bench/results/app.md
node bench/search/latency.mjs                       # 200 books (after pnpm bench)
```

To see numbers on your own device: open a book, **Aa → Advanced → Show
performance numbers**.

## Tests

```sh
cargo test --workspace         # Rust unit tests; also regenerates TS types
pnpm --filter app test         # storage unit tests (sqlite-wasm in Node)
pnpm --filter app e2e          # Playwright against the production build
```

CI (`.github/workflows/ci.yml`) runs all of these, checks formatting and
clippy, and fails if the generated TS types are out of date.

## Roadmap

Every milestone is built and validated on the web first; the Android and iOS
apps (Tauri 2) come after M7.

| Milestone | Scope | Status |
|---|---|---|
| M0 | Skeleton: monorepo, core callable from the UI, SQLite, CI | done |
| M1 | WebGL page-curl engine, standalone demo | done |
| M2 | PDF reader: library, import, curl on real pages, spread, zoom, themes, contents, bookmarks, position | done |
| M3 | Annotations: highlight (5 colours), underline, strike-through, notes, notes panel, Markdown export, in-book search | done |
| M4 | Parsing pipeline: blocks, XY-cut reading order, stable ids, bench, re-anchoring test | done |
| UI upgrade | Page number entry, drawn icons, one panel pattern, library cleanup, motion, contrast and touch targets (design notes in [design/](design/)) | done |
| Redesign | "Gallery" look, library search and continue reading, full-screen paper with trimmed margins, floating dock | done |
| M5 | EPUB: own parser and typesetting, type settings, places that survive any text size | done |
| M6 | Search inside all books: FTS5 index, own BM25 ranking and snippets, opens at the passage | done |
| M7 | Offline and installable, accessibility, performance numbers, memory leak fixed, benchmarks | done; to be checked on a phone ([checklist](docs/device-checklist.md)) |
| Mobile | Tauri 2 shell for Android and iOS | after the phone check |
