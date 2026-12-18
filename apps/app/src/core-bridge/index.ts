import type { CoreApi } from './CoreApi';
import { WasmCore } from './WasmCore';

export type { CoreApi } from './CoreApi';

/** True when the UI runs inside the Tauri webview (Android / iOS builds). */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

let instance: CoreApi | undefined;

/**
 * Returns the CoreApi for this platform. This is the only place that knows
 * which implementation exists; the rest of the UI depends on CoreApi alone.
 */
export function getCore(): CoreApi {
  if (!instance) {
    if (isTauri()) {
      // TauriCore (native reader-core via Tauri commands) lands with the
      // mobile milestone. Until then the web build is the only target.
      throw new Error('TauriCore is not implemented yet');
    }
    instance = new WasmCore();
  }
  return instance;
}
