/**
 * Where book files live. On the web: the Origin Private File System, written
 * from the database worker with synchronous access handles (the only OPFS
 * write API Safari has supported for long). Names are content hashes, so the
 * same file is stored once.
 */
export interface FileStore {
  write(name: string, bytes: ArrayBuffer): Promise<void>;
  read(name: string): Promise<ArrayBuffer>;
  remove(name: string): Promise<void>;
  /** Total bytes stored (for the library footer). */
  usage(): Promise<number>;
}

/** In-memory FileStore for tests (and as the fallback when OPFS is missing). */
export class MemoryFileStore implements FileStore {
  private files = new Map<string, ArrayBuffer>();
  async write(name: string, bytes: ArrayBuffer) {
    this.files.set(name, bytes.slice(0));
  }
  async read(name: string) {
    const f = this.files.get(name);
    if (!f) throw new Error(`file not found: ${name}`);
    return f.slice(0);
  }
  async remove(name: string) {
    this.files.delete(name);
  }
  async usage() {
    let n = 0;
    for (const f of this.files.values()) n += f.byteLength;
    return n;
  }
  has(name: string) {
    return this.files.has(name);
  }
}
