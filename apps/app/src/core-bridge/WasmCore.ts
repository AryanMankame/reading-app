import { RpcClient } from '../lib/rpc';
import type { Candidate, CoreApi, IndexedText, IndexStats, ParsedQuery, RankedHit, CoreInfo, DocumentModel, EpubBook, Greeting, PageInput, PageLayout, QuoteMatch, QuoteQuery } from './CoreApi';
import type { CoreWorkerHandlers } from './core.worker';

/** CoreApi backed by reader-core compiled to WASM, running in a Web Worker. */
export class WasmCore implements CoreApi {
  readonly backend = 'wasm' as const;
  private readonly rpc: RpcClient<CoreWorkerHandlers>;

  constructor() {
    const worker = new Worker(new URL('./core.worker.ts', import.meta.url), {
      type: 'module',
      name: 'reader-core',
    });
    this.rpc = new RpcClient<CoreWorkerHandlers>(worker);
  }

  coreInfo(): Promise<CoreInfo> {
    return this.rpc.call('coreInfo');
  }

  hello(name: string): Promise<Greeting> {
    return this.rpc.call('hello', name);
  }

  newId(): Promise<string> {
    return this.rpc.call('newId');
  }

  findQuotes(queries: QuoteQuery[]): Promise<(QuoteMatch | null)[]> {
    return this.rpc.call('findQuotes', queries);
  }

  layoutPage(input: PageInput): Promise<PageLayout> {
    return this.rpc.call('layoutPage', input);
  }

  analysisStart(): Promise<number> {
    return this.rpc.call('analysisStart');
  }

  analysisAddPage(id: number, input: PageInput): Promise<void> {
    return this.rpc.call('analysisAddPage', id, input);
  }

  analysisFinish(id: number): Promise<DocumentModel> {
    return this.rpc.call('analysisFinish', id);
  }

  analysisCancel(id: number): Promise<void> {
    return this.rpc.call('analysisCancel', id);
  }

  epubOpen(bytes: ArrayBuffer): Promise<{ id: number; book: EpubBook }> {
    return this.rpc.callTransfer('epubOpen', [bytes], bytes);
  }

  epubResource(id: number, path: string): Promise<Uint8Array | null> {
    return this.rpc.call('epubResource', id, path);
  }

  epubClose(id: number): Promise<void> {
    return this.rpc.call('epubClose', id);
  }

  indexTexts(texts: string[]): Promise<IndexedText[]> {
    return this.rpc.call('indexTexts', texts);
  }

  parseQuery(input: string): Promise<ParsedQuery> {
    return this.rpc.call('parseQuery', input);
  }

  rankHits(query: ParsedQuery, stats: IndexStats, candidates: Candidate[], limit: number): Promise<RankedHit[]> {
    return this.rpc.call('rankHits', query, stats, candidates, limit);
  }

  dispose(): void {
    this.rpc.terminate();
  }
}
