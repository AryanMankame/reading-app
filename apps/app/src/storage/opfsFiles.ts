/**
 * OPFS file operations, run inside the database worker. Writing uses a
 * synchronous access handle (available in workers on all current browsers,
 * including Safari 15.2+); reading uses File.arrayBuffer().
 */
import { withTransfer } from '../lib/rpc';

const DIR = 'books';

type SyncHandle = {
  truncate(size: number): void;
  write(buffer: ArrayBufferView | ArrayBuffer, options?: { at?: number }): number;
  flush(): void;
  close(): void;
};

export function makeFileHandlers() {
  const memory = new Map<string, ArrayBuffer>();
  let dirPromise: Promise<FileSystemDirectoryHandle | null> | undefined;
  const dir = () =>
    (dirPromise ??= (async () => {
      try {
        const root = await navigator.storage.getDirectory();
        return await root.getDirectoryHandle(DIR, { create: true });
      } catch {
        return null; // no OPFS: keep files in memory for this session
      }
    })());

  return {
    async fileWrite(name: string, bytes: ArrayBuffer): Promise<void> {
      const d = await dir();
      if (!d) {
        memory.set(name, bytes);
        return;
      }
      const handle = await d.getFileHandle(name, { create: true });
      const access = (await (
        handle as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }
      ).createSyncAccessHandle()) as SyncHandle;
      try {
        access.truncate(0);
        access.write(new Uint8Array(bytes), { at: 0 });
        access.flush();
      } finally {
        access.close();
      }
    },
    async fileRead(name: string): Promise<ArrayBuffer> {
      const d = await dir();
      if (!d) {
        const m = memory.get(name);
        if (!m) throw new Error(`file not found: ${name}`);
        return m.slice(0);
      }
      const handle = await d.getFileHandle(name);
      const buf = await (await handle.getFile()).arrayBuffer();
      return withTransfer(buf, [buf]);
    },
    async fileRemove(name: string): Promise<void> {
      const d = await dir();
      if (!d) {
        memory.delete(name);
        return;
      }
      await d.removeEntry(name).catch(() => undefined);
    },
    async fileUsage(): Promise<number> {
      const d = await dir();
      if (!d) return [...memory.values()].reduce((a, b) => a + b.byteLength, 0);
      let total = 0;
      for await (const entry of (d as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        if (entry.kind === 'file') total += (await (entry as FileSystemFileHandle).getFile()).size;
      }
      return total;
    },
  };
}
