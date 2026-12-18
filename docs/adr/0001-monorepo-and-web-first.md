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
- **Web first, for all of Phase 1.** Every milestone (M0–M7) is built and
  validated on the web build. The Tauri shell for Android and iOS, together
  with `TauriCore` and the Tauri SQL driver, is built only after all phases
  are validated on the web. The seams for them (`CoreApi`, `DbDriver`)
  exist from M0, so adding them should not change any UI code.
- Work lands on `main`.

## Consequences
- One CI pipeline and one pull request can change Rust and TS together.
- Contributors need both toolchains (Rust + `wasm32-unknown-unknown` target +
  `wasm-bindgen-cli`, Node + pnpm).
- Mobile-only problems (webview quirks, IPC cost, NDK/Xcode setup, touch
  latency and 60 fps on a mid-range phone) are found late. To reduce that
  risk, each milestone keeps to APIs that mobile webviews support (WebGL2,
  OPFS, Pointer Events) and checks touch behaviour with Chrome's device
  emulation and, where possible, a phone's browser.
