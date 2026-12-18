/**
 * A tiny typed request/response layer over postMessage.
 *
 * The main thread holds an `RpcClient`; the worker calls `serveRpc` with an
 * object of handler functions. TypeScript checks method names, argument
 * types and return types against that handler object, so a typo or a changed
 * signature is a compile error instead of a runtime mystery.
 *
 * Wire format:
 *   request   { id, method, args }
 *   response  { id, ok: true, value } | { id, ok: false, error }
 */

export type Handlers = Record<string, (...args: any[]) => unknown>;

interface RpcRequest {
  id: number;
  method: string;
  args: unknown[];
}

type RpcResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string };

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

export class RpcClient<H extends Handlers> {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly worker: Worker) {
    worker.addEventListener('message', (event: MessageEvent<RpcResponse>) => {
      const msg = event.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(new Error(msg.error));
    });
    worker.addEventListener('error', (event) => {
      // A worker that fails to load (bad import, missing .wasm) lands here.
      this.failAll(new Error(`worker error: ${event.message || 'failed to load'}`));
    });
  }

  call<K extends keyof H & string>(
    method: K,
    ...args: Parameters<H[K]>
  ): Promise<Awaited<ReturnType<H[K]>>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const request: RpcRequest = { id, method, args };
      this.worker.postMessage(request);
    });
  }

  terminate(): void {
    this.worker.terminate();
    this.failAll(new Error('worker terminated'));
  }

  private failAll(error: Error): void {
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }
}

/** The bits of the worker global scope we use (avoids mixing DOM and WebWorker libs). */
interface WorkerScope {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<RpcRequest>) => void): void;
}

/**
 * Serve handlers from inside a worker. `ready` may be a promise (e.g. while
 * WASM loads); calls that arrive early wait for it. If it rejects, every
 * call fails with that error, so the UI can show why the worker is broken.
 */
export function serveRpc<H extends Handlers>(ready: H | Promise<H>): void {
  const scope = globalThis as unknown as WorkerScope;
  const handlersPromise = Promise.resolve(ready);
  scope.addEventListener('message', async (event) => {
    const { id, method, args } = event.data;
    let response: RpcResponse;
    try {
      const handlers = await handlersPromise;
      const fn = handlers[method];
      if (typeof fn !== 'function') throw new Error(`unknown method "${method}"`);
      response = { id, ok: true, value: await fn(...args) };
    } catch (err) {
      response = { id, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    scope.postMessage(response);
  });
}
