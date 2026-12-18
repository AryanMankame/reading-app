/** App-wide services, created once: database, files, core and the book store. */
import { getCore } from '../core-bridge';
import type { CoreApi } from '../core-bridge/CoreApi';
import { BookStore } from '../library/BookStore';
import { openDb, type Db, type FileStore } from '../storage';
import { loadSettings } from './settings';

export interface Services {
  db: Db;
  files: FileStore;
  core: CoreApi;
  store: BookStore;
}

let services: Promise<Services> | undefined;

export function getServices(): Promise<Services> {
  services ??= (async () => {
    const core = getCore();
    const { db, files } = await openDb();
    await loadSettings(db);
    return { db, files, core, store: new BookStore(db, files, () => core.newId()) };
  })();
  return services;
}
