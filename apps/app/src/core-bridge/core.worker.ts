/**
 * Web Worker that hosts reader-core (compiled to WASM).
 *
 * Running the core off the main thread keeps the UI (and later the page-curl
 * animation) smooth even while the core parses a 1,000-page book.
 */
import init, { coreInfo, hello, uuidV7 } from './wasm-pkg/reader_wasm.js';
import { serveRpc } from '../lib/rpc';
import type { CoreInfo } from './generated/CoreInfo';
import type { Greeting } from './generated/Greeting';

/** reader-core needs 10 random bytes per UUID v7 (74 random bits). */
const ID_RANDOM_BYTES = 10;

const handlers = {
  coreInfo: (): CoreInfo => JSON.parse(coreInfo()) as CoreInfo,
  hello: (name: string): Greeting => JSON.parse(hello(name)) as Greeting,
  // The core is pure: the platform supplies the clock and the randomness.
  newId: (): string => uuidV7(Date.now(), crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))),
};

export type CoreWorkerHandlers = typeof handlers;

serveRpc(init().then(() => handlers));
