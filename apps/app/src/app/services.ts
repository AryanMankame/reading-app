/** App-wide services, created once: database, files, core and the book store. */
import { getCore } from '../core-bridge';
import type { CoreApi } from '../core-bridge/CoreApi';
import { BlockStore } from '../library/BlockStore';
import { BookStore } from '../library/BookStore';
import { SearchIndex } from '../library/SearchIndex';
import { HighlightStore } from '../library/HighlightStore';
import { openDb, type Db, type FileStore } from '../storage';
import { loadSettings } from './settings';

export interface Services {
  db: Db;
  files: FileStore;
  core: CoreApi;
  store: BookStore;
  highlights: HighlightStore;
  blocks: BlockStore;
  search: SearchIndex;
}

let services: Promise<Services> | undefined;

export function getServices(): Promise<Services> {
  services ??= (async () => {
    const core = getCore();
    const { db, files } = await openDb();
    await loadSettings(db);
    const newId = () => core.newId();
    return { db, files, core, store: new BookStore(db, files, newId), highlights: new HighlightStore(db, newId), blocks: new BlockStore(db), search: new SearchIndex(db, core) };
  })();
  return services;
}
