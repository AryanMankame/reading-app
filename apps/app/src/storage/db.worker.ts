/**
 * Web Worker that owns the SQLite database on the web build.
 *
 * Storage: the official sqlite-wasm build with the "opfs-sahpool" VFS, which
 * keeps the database in the Origin Private File System. Unlike the plain
 * "opfs" VFS it needs no COOP/COEP headers, so the static build works on any
 * host. See docs/adr/0005-web-storage-opfs-sahpool.md.
 *
 * If OPFS is unavailable (old browser, some private modes, or another tab
 * already holds the database) we fall back to an in-memory database and say
 * so, rather than failing to start.
 */
import sqlite3InitModule, { type Database } from '@sqlite.org/sqlite-wasm';
import { serveRpc } from '../lib/rpc';
import type { DbInfo } from './Db';
import { makeFileHandlers } from './opfsFiles';
import { CONNECTION_PRAGMAS, makeSqliteHandlers } from './sqliteHandlers';

const DB_FILE = '/reader.sqlite3';
const VFS_NAME = 'reader-sahpool';

async function open() {
  const sqlite3 = await sqlite3InitModule();
  const sqliteVersion = sqlite3.version.libVersion;

  let db: Database;
  let info: DbInfo;
  try {
    const pool = await sqlite3.installOpfsSAHPoolVfs({ name: VFS_NAME });
    db = new pool.OpfsSAHPoolDb(DB_FILE);
    info = { sqliteVersion, storage: 'opfs-sahpool', persistent: true };
  } catch (err) {
    db = new sqlite3.oo1.DB(':memory:', 'c');
    info = {
      sqliteVersion,
      storage: 'memory',
      persistent: false,
      note: `OPFS unavailable, data will not be saved: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  db.exec(CONNECTION_PRAGMAS);
  return { ...makeSqliteHandlers(db, info), ...makeFileHandlers() };
}

export type DbWorkerHandlers = Awaited<ReturnType<typeof open>>;

serveRpc(open());
