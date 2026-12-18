import { RpcClient } from '../lib/rpc';
import { SerializedDb, type DbDriver } from './Db';
import type { DbWorkerHandlers } from './db.worker';

/** Opens the web database: sqlite-wasm in a worker, stored in OPFS. */
export function openWasmSqliteDb(): SerializedDb {
  const worker = new Worker(new URL('./db.worker.ts', import.meta.url), {
    type: 'module',
    name: 'reader-db',
  });
  const rpc = new RpcClient<DbWorkerHandlers>(worker);
  const driver: DbDriver = {
    exec: (sql, params) => rpc.call('exec', sql, params),
    select: (sql, params) => rpc.call('select', sql, params),
    execScript: (sql) => rpc.call('execScript', sql),
    info: () => rpc.call('info'),
  };
  return new SerializedDb(driver);
}
