import { RpcClient } from '../lib/rpc';
import type { CoreApi, CoreInfo, DocumentModel, Greeting, PageInput, PageLayout, QuoteMatch, QuoteQuery } from './CoreApi';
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

  dispose(): void {
    this.rpc.terminate();
  }
}
