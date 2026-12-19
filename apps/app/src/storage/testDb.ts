/** In-memory sqlite-wasm database for unit tests in Node (same handlers as the web worker). */
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { SerializedDb } from './Db';
import { CONNECTION_PRAGMAS, makeSqliteHandlers } from './sqliteHandlers';

export async function openTestDb(): Promise<SerializedDb> {
  const sqlite3 = await sqlite3InitModule();
  const db = new sqlite3.oo1.DB(':memory:', 'c');
  db.exec(CONNECTION_PRAGMAS);
  const h = makeSqliteHandlers(db, {
    sqliteVersion: sqlite3.version.libVersion,
    storage: 'memory',
    persistent: false,
  });
  return new SerializedDb({
    exec: async (sql, params) => h.exec(sql, params),
    select: async (sql, params) => h.select(sql, params),
    execScript: async (sql) => h.execScript(sql),
    execBatch: async (sql, rows) => h.execBatch(sql, rows),
    info: async () => h.info(),
  });
}
