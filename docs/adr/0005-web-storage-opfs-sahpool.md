# 0005 Web storage: sqlite-wasm with the OPFS SAH-pool VFS

**Status:** Accepted · M0

## Context
On the web, SQLite must persist across reloads. The official sqlite-wasm
build offers several storage back ends ("VFS"):

| VFS | Persists | Needs COOP/COEP headers | Speed | Multiple tabs |
|---|---|---|---|---|
| `opfs` | yes | **yes** (SharedArrayBuffer) | good | yes, with locking |
| `opfs-sahpool` | yes | no | best | **one tab at a time** |
| `kvvfs` (localStorage) | yes | no | poor, ~5 MB cap | — |
| in-memory | no | no | best | — |

COOP/COEP headers cannot be set on many static hosts (GitHub Pages, for
example), and they also block cross-origin resources we may want later.

## Decision
- Use `opfs-sahpool`. The database lives in the Origin Private File System as
  `/reader.sqlite3`, opened in a dedicated Web Worker (`db.worker.ts`).
- If OPFS is unavailable or locked, fall back to an in-memory database,
  report `persistent: false` with the reason, and show it in the UI rather
  than failing to start.
- Book files (M2) will also be stored in OPFS, next to the database.

## Consequences
- Works on any static host. Needs a browser with OPFS sync access handles:
  Chrome/Edge 108+, Firefox 111+, Safari 16.4+.
- **Open issue: one tab owns the database.** A second tab of the app cannot
  open it and currently falls back to memory (checked manually in M0). Before
  M2 (when real data is stored) we must fix this, most likely by electing one
  tab as the owner with the Web Locks API and forwarding other tabs' queries
  to it over a `BroadcastChannel`, or by telling the user the app is open
  elsewhere.
- The sqlite-wasm binary adds ~900 KB (uncompressed) to the first load. It is
  loaded by the worker, in parallel with the UI.
