import type { CoreInfo } from './generated/CoreInfo';
import type { Greeting } from './generated/Greeting';
import type { QuoteMatch } from './generated/QuoteMatch';

export type { CoreInfo, Greeting, QuoteMatch };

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
  dispose(): void;
}
