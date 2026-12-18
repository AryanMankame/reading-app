import { RpcClient } from '../lib/rpc';
import type { CoreApi, CoreInfo, Greeting, QuoteMatch, QuoteQuery } from './CoreApi';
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

  dispose(): void {
    this.rpc.terminate();
  }
}
