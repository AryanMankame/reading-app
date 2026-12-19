import { RpcClient } from '../lib/rpc';
import { SerializedDb, type DbDriver } from './Db';
import type { DbWorkerHandlers } from './db.worker';
import type { FileStore } from './FileStore';

/** Opens the web database: sqlite-wasm in a worker, stored in OPFS. Book files share the worker. */
export function openWasmSqliteDb(): { db: SerializedDb; files: FileStore } {
  const worker = new Worker(new URL('./db.worker.ts', import.meta.url), {
    type: 'module',
    name: 'reader-db',
  });
  const rpc = new RpcClient<DbWorkerHandlers>(worker);
  const driver: DbDriver = {
    exec: (sql, params) => rpc.call('exec', sql, params),
    select: (sql, params) => rpc.call('select', sql, params),
    execScript: (sql) => rpc.call('execScript', sql),
    execBatch: (sql, rows) => rpc.call('execBatch', sql, rows),
    info: () => rpc.call('info'),
  };
  const files: FileStore = {
    // The buffer is moved to the worker, not copied; the caller must not reuse it.
    write: (name, bytes) => rpc.callTransfer('fileWrite', [bytes], name, bytes),
    read: (name) => rpc.call('fileRead', name),
    remove: (name) => rpc.call('fileRemove', name),
    usage: () => rpc.call('fileUsage'),
  };
  return { db: new SerializedDb(driver), files };
}
