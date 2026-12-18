/**
 * Driver functions over an open sqlite-wasm database. Used by the web worker
 * (OPFS) and by unit tests in Node (in-memory), so both run the same code.
 */
import type { Database } from '@sqlite.org/sqlite-wasm';
import type { DbInfo, ExecResult, Row, SqlValue } from './Db';

export function makeSqliteHandlers(db: Database, info: DbInfo) {
  // Omit `bind` entirely for statements without parameters.
  const withParams = (sql: string, params: readonly SqlValue[]) =>
    params.length ? { sql, bind: params } : { sql };
  return {
    exec(sql: string, params: readonly SqlValue[]): ExecResult {
      db.exec(withParams(sql, params));
      return { changes: Number(db.changes()) };
    },
    select(sql: string, params: readonly SqlValue[]): Row[] {
      return db.exec({
        ...withParams(sql, params),
        rowMode: 'object',
        returnValue: 'resultRows',
      }) as Row[];
    },
    execScript(sql: string): void {
      db.exec(sql);
    },
    info(): DbInfo {
      return info;
    },
  };
}

/** Connection settings applied to every database we open. */
export const CONNECTION_PRAGMAS = `
  PRAGMA foreign_keys = ON;
  PRAGMA temp_store = MEMORY;
`;
