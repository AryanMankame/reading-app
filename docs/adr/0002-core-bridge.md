# 0002 One `CoreApi`, two implementations

**Status:** Accepted · M0

## Context
reader-core runs as WASM on the web and natively on mobile. The UI must not
care which one it is talking to, and heavy core work (parsing a 1,000-page
PDF) must never block the UI thread, or the page-curl animation will drop
frames.

## Decision
- The UI depends only on the `CoreApi` interface
  (`apps/app/src/core-bridge/CoreApi.ts`). Every method is async.
- `WasmCore` (web): reader-core compiled to WASM, loaded in a dedicated Web
  Worker (`core.worker.ts`), called through a small typed RPC layer
  (`src/lib/rpc.ts`, ~100 lines, no dependency). TypeScript checks method
  names, argument types and result types against the worker's handler
  object.
- `TauriCore` (mobile, later): Tauri commands that call the same Rust
  functions natively.
- `getCore()` in `core-bridge/index.ts` is the only place that picks one.
- Structs cross the WASM boundary as JSON strings. This keeps the wrapper
  trivial. If profiling shows JSON costs too much for large results (the
  document model in M3), individual calls can move to typed arrays without
  touching `CoreApi`.
- The core is pure: platform services such as the clock and random numbers
  are passed in by the wrapper (see `reader-core/src/id.rs`). This keeps the
  core deterministic in tests and avoids APIs that panic on
  `wasm32-unknown-unknown`.

## Consequences
- Every call costs a `postMessage` round trip (well under 1 ms), so the API
  is shaped around few, coarse calls rather than many tiny ones.
- Storage runs in a separate worker (ADR 0005). Search (M6) needs FTS5
  candidates from SQLite and BM25 ranking from the core; if two workers add
  too much latency against the 50 ms target, we will host both in one worker
  and record that here.
