import type { Db } from './Db';
import { MIGRATIONS } from './migrations';
import { migrate, type MigrateResult } from './migrate';
import { openWasmSqliteDb } from './WasmSqliteDb';

import type { FileStore } from './FileStore';

export type { Db, DbInfo, Row, SqlValue } from './Db';
export type { FileStore } from './FileStore';

export interface OpenedDb {
  db: Db;
  files: FileStore;
  migrations: MigrateResult;
}

let opened: Promise<OpenedDb> | undefined;

/** Open the platform database and bring its schema up to date (once per app run). */
export function openDb(): Promise<OpenedDb> {
  opened ??= (async () => {
    const { db, files } = openWasmSqliteDb();
    const migrations = await migrate(db, MIGRATIONS);
    return { db, files, migrations };
  })();
  return opened;
}
