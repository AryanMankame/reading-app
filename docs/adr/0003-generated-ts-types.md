# 0003 TypeScript types generated from Rust with ts-rs

**Status:** Accepted · M0

## Context
Data structures (Book, Block, Highlight, selectors…) are defined in Rust and
used in TypeScript. Hand-written copies drift apart silently.

## Decision
- Every struct that crosses the core boundary derives `ts_rs::TS` with
  `#[ts(export)]`.
- `cargo test` writes the `.ts` files to
  `apps/app/src/core-bridge/generated/` (path set in `.cargo/config.toml`).
- The generated files are committed, so the UI typechecks without running
  Cargo. CI regenerates them and fails if `git diff` shows a change.
- Fields use `camelCase` on both sides (`serde(rename_all)` + ts-rs
  `rename_all`), so the JSON matches the TS types exactly.

ts-rs was chosen over specta because we only need types: our own `CoreApi`
replaces the command bindings that specta / tauri-specta generate.

## Consequences
- Adding a field to a Rust struct is a compile error in the UI until the UI
  handles it. This is the point.
- ts-rs is a build-time dependency only; nothing ships in the bundle.
