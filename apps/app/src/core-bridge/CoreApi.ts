import type { CoreInfo } from './generated/CoreInfo';
import type { Greeting } from './generated/Greeting';
import type { QuoteMatch } from './generated/QuoteMatch';
import type { DocumentModel } from './generated/DocumentModel';
import type { PageInput } from './generated/PageInput';
import type { PageLayout } from './generated/PageLayout';
import type { EpubBook } from './generated/EpubBook';
import type { Candidate } from './generated/Candidate';
import type { IndexedText } from './generated/IndexedText';
import type { IndexStats } from './generated/IndexStats';
import type { ParsedQuery } from './generated/ParsedQuery';
import type { RankedHit } from './generated/RankedHit';

export type { Candidate, IndexedText, IndexStats, ParsedQuery, RankedHit };
export type { CoreInfo, DocumentModel, EpubBook, Greeting, PageInput, PageLayout, QuoteMatch };

export interface QuoteQuery {
  text: string;
  quote: string;
  prefix: string;
  suffix: string;
  /** Old start offset, used to break ties. */
  hint?: number | undefined;
}

/** Which implementation is serving the core. */
export type CoreBackend = 'wasm' | 'tauri';

/**
 * The one interface the UI uses to talk to reader-core.
 *
 * Two implementations will exist:
 *   - WasmCore:  reader-core compiled to WASM, running in a Web Worker (web).
 *   - TauriCore: reader-core compiled natively, called through Tauri commands
 *                (Android and iOS; added in the mobile milestone).
 *
 * Every method is async because both implementations cross a thread or
 * process boundary. Argument and result types are generated from the Rust
 * structs by ts-rs (see ./generated), so they cannot drift.
 */
export interface CoreApi {
  readonly backend: CoreBackend;
  coreInfo(): Promise<CoreInfo>;
  hello(name: string): Promise<Greeting>;
  /** A new random, time-sortable UUID v7 for a database row. */
  newId(): Promise<string>;
  /**
   * Find each quote in its text: exact with context first, then fuzzy
   * (reader-core/src/anchor.rs). null where it cannot be found.
   */
  findQuotes(queries: QuoteQuery[]): Promise<(QuoteMatch | null)[]>;
  /** Lay out one page: reading order, blocks, text with character boxes (reader-core layout). */
  layoutPage(input: PageInput): Promise<PageLayout>;
  /** Parse a whole book page by page: start, add every page, finish. */
  analysisStart(): Promise<number>;
  analysisAddPage(id: number, input: PageInput): Promise<void>;
  analysisFinish(id: number): Promise<DocumentModel>;
  analysisCancel(id: number): Promise<void>;
  /**
   * Open an EPUB (the buffer is moved, do not reuse it) and parse its text.
   * Rejects with a message for the reader if it cannot be opened.
   */
  epubOpen(bytes: ArrayBuffer): Promise<{ id: number; book: EpubBook }>;
  /** A file inside an open EPUB, such as an image. */
  epubResource(id: number, path: string): Promise<Uint8Array | null>;
  epubClose(id: number): Promise<void>;
  /** The terms of each text, as the search index stores them (reader-core search). */
  indexTexts(texts: string[]): Promise<IndexedText[]>;
  parseQuery(input: string): Promise<ParsedQuery>;
  /** Score candidates with BM25 and make their snippets, best first. */
  rankHits(query: ParsedQuery, stats: IndexStats, candidates: Candidate[], limit: number): Promise<RankedHit[]>;
  dispose(): void;
}
