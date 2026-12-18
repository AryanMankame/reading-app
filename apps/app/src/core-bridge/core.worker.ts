/**
 * Web Worker that hosts reader-core (compiled to WASM).
 *
 * Running the core off the main thread keeps the UI (and later the page-curl
 * animation) smooth even while the core parses a 1,000-page book.
 */
import init, { coreInfo, findQuote, hello, uuidV7 } from './wasm-pkg/reader_wasm.js';
import { serveRpc } from '../lib/rpc';
import type { CoreInfo } from './generated/CoreInfo';
import type { Greeting } from './generated/Greeting';
import type { QuoteMatch } from './generated/QuoteMatch';
import type { QuoteQuery } from './CoreApi';

/** JS string -> UTF-16 code units (what the Rust side indexes). */
function utf16(s: string): Uint16Array {
  const a = new Uint16Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

/** reader-core needs 10 random bytes per UUID v7 (74 random bits). */
const ID_RANDOM_BYTES = 10;

const handlers = {
  coreInfo: (): CoreInfo => JSON.parse(coreInfo()) as CoreInfo,
  hello: (name: string): Greeting => JSON.parse(hello(name)) as Greeting,
  // The core is pure: the platform supplies the clock and the randomness.
  newId: (): string => uuidV7(Date.now(), crypto.getRandomValues(new Uint8Array(ID_RANDOM_BYTES))),
  /** Re-find quotes (highlight anchoring), many at once to save round trips. */
  findQuotes: (queries: QuoteQuery[]): (QuoteMatch | null)[] =>
    queries.map(
      (q) =>
        JSON.parse(findQuote(utf16(q.text), utf16(q.quote), utf16(q.prefix), utf16(q.suffix), q.hint)) as QuoteMatch | null,
    ),
};

export type CoreWorkerHandlers = typeof handlers;

serveRpc(init().then(() => handlers));
