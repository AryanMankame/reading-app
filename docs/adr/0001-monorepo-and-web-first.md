# 0001 Monorepo layout, web first

**Status:** Accepted · M0

## Context
The app ships to the web, Android and iOS from one codebase. The document
logic (parsing, anchoring, ranking) is written once in Rust; the UI is React.
Both halves share types and must change together.

## Decision
- One repository with a Cargo workspace (`crates/`) and a pnpm workspace
  (`apps/`).
- `crates/reader-core`: all document logic, no UI or platform code.
- `crates/reader-wasm`: wasm-bindgen wrapper, no logic.
- `apps/app`: the React + Vite UI shared by every platform.
- `apps/tauri` (later): the Tauri 2 shell for Android and iOS.
- `bench/` for parser benchmarks, `docs/adr/` for these records.
- **Web first.** M0 ships the web build and validates the architecture there.
  The Tauri shell, `TauriCore` and the Tauri SQL driver come in a later
  milestone. The seams for them (`CoreApi`, `DbDriver`) exist already, so
  adding them should not change any UI code.

## Consequences
- One CI pipeline and one pull request can change Rust and TS together.
- Contributors need both toolchains (Rust + `wasm32-unknown-unknown` target +
  `wasm-bindgen-cli`, Node + pnpm).
- Mobile-only problems (webview quirks, IPC cost, NDK/Xcode setup) are found
  later than they would be if all three platforms were built from day one.
