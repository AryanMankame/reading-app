/**
 * Web Worker that hosts reader-core (compiled to WASM).
 *
 * Running the core off the main thread keeps the UI (and later the page-curl
 * animation) smooth even while the core parses a 1,000-page book.
 */
import init, { Analyzer, coreInfo, EpubFile, findQuote, hello, indexTexts, layoutPage, parseQuery, rankHits, uuidV7 } from './wasm-pkg/reader_wasm.js';
import { serveRpc, withTransfer } from '../lib/rpc';
import type { CoreInfo } from './generated/CoreInfo';
import type { Greeting } from './generated/Greeting';
import type { QuoteMatch } from './generated/QuoteMatch';
import type { Candidate, IndexedText, IndexStats, ParsedQuery, QuoteQuery, RankedHit } from './CoreApi';
import type { DocumentModel } from './generated/DocumentModel';
import type { EpubBook } from './generated/EpubBook';
import type { PageInput } from './generated/PageInput';
import type { PageLayout } from './generated/PageLayout';

/** JS string -> UTF-16 code units (what the Rust side indexes). */
function utf16(s: string): Uint16Array {
  const a = new Uint16Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

/** reader-core needs 10 random bytes per UUID v7 (74 random bits). */
const ID_RANDOM_BYTES = 10;

// Book analyses in progress, by id (one per open book, normally).
const analyses = new Map<number, Analyzer>();
let nextAnalysis = 1;
// Open EPUBs, kept for their images.
const epubs = new Map<number, EpubFile>();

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
  /** One page in reading order (blocks, text, character boxes). */
  layoutPage: (input: PageInput): PageLayout => JSON.parse(layoutPage(JSON.stringify(input))) as PageLayout,
  analysisStart: (): number => {
    const id = nextAnalysis++;
    analyses.set(id, new Analyzer());
    return id;
  },
  analysisAddPage: (id: number, input: PageInput): void => {
    const a = analyses.get(id);
    if (!a) throw new Error('no such analysis');
    a.addPage(JSON.stringify(input));
  },
  analysisFinish: (id: number): DocumentModel => {
    const a = analyses.get(id);
    if (!a) throw new Error('no such analysis');
    const model = JSON.parse(a.finish()) as DocumentModel;
    a.free();
    analyses.delete(id);
    return model;
  },
  analysisCancel: (id: number): void => {
    analyses.get(id)?.free();
    analyses.delete(id);
  },
  epubOpen: (bytes: ArrayBuffer): { id: number; book: EpubBook } => {
    const file = new EpubFile(new Uint8Array(bytes));
    try {
      const book = JSON.parse(file.book()) as EpubBook;
      const id = nextAnalysis++;
      epubs.set(id, file);
      return { id, book };
    } catch (err) {
      file.free();
      throw err;
    }
  },
  epubResource: (id: number, path: string): Uint8Array | null => {
    const data = epubs.get(id)?.resource(path);
    return data ? withTransfer(data, [data.buffer]) : null;
  },
  epubClose: (id: number): void => {
    epubs.get(id)?.free();
    epubs.delete(id);
  },
  indexTexts: (texts: string[]): IndexedText[] => JSON.parse(indexTexts(JSON.stringify(texts))) as IndexedText[],
  parseQuery: (input: string): ParsedQuery => JSON.parse(parseQuery(input)) as ParsedQuery,
  rankHits: (query: ParsedQuery, stats: IndexStats, candidates: Candidate[], limit: number): RankedHit[] =>
    JSON.parse(rankHits(JSON.stringify(query), JSON.stringify(stats), JSON.stringify(candidates), limit)) as RankedHit[],
};

export type CoreWorkerHandlers = typeof handlers;

serveRpc(init().then(() => handlers));
