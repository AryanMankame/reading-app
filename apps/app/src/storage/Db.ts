/**
 * The storage interface the app uses on every platform.
 *
 * The SQL is identical everywhere; only the driver underneath changes:
 *   - web:    official sqlite-wasm in a Web Worker, stored in OPFS
 *   - mobile: Tauri SQL plugin (added in the mobile milestone)
 *
 * Placeholders are positional `?`, which both drivers accept.
 */

export type SqlValue = string | number | bigint | Uint8Array | null;
export type Row = Record<string, SqlValue>;

export interface ExecResult {
  /** Rows changed by the statement (sqlite3_changes). */
  changes: number;
}

export type StorageKind = 'opfs-sahpool' | 'memory' | 'tauri';

export interface DbInfo {
  sqliteVersion: string;
  storage: StorageKind;
  /** False when data will be lost on reload (e.g. OPFS unavailable). */
  persistent: boolean;
  /** Why we fell back to non-persistent storage, if we did. */
  note?: string;
}

export interface Db {
  /** Run one statement that returns no rows. */
  exec(sql: string, params?: readonly SqlValue[]): Promise<ExecResult>;
  /** Run one query and return its rows as objects keyed by column name. */
  select<T extends object = Row>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  /** Run a script of several statements with no parameters (used by migrations). */
  execScript(sql: string): Promise<void>;
  /** Run one statement once per parameter row, in one round trip (bulk inserts). */
  execBatch(sql: string, rows: readonly (readonly SqlValue[])[]): Promise<void>;
  /**
   * Run `fn` inside BEGIN/COMMIT. If `fn` throws, the transaction is rolled
   * back and the error is re-thrown. Other callers wait until it finishes, so
   * their statements never land inside someone else's transaction.
   */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  info(): Promise<DbInfo>;
}

/**
 * The minimum a platform driver must provide. `SerializedDb` turns any
 * driver into a full `Db` with safe transactions, so that logic is written
 * once for every platform.
 */
export interface DbDriver {
  exec(sql: string, params: readonly SqlValue[]): Promise<ExecResult>;
  select(sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  execScript(sql: string): Promise<void>;
  execBatch(sql: string, rows: readonly (readonly SqlValue[])[]): Promise<void>;
  info(): Promise<DbInfo>;
}

/**
 * Wraps a driver with a queue so that operations run one at a time in call
 * order. This matters because a transaction spans several async round trips
 * to the worker: without the queue, an unrelated `exec` issued in between
 * would silently become part of the transaction.
 */
export class SerializedDb implements Db {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly driver: DbDriver) {}

  exec(sql: string, params: readonly SqlValue[] = []): Promise<ExecResult> {
    return this.enqueue(() => this.driver.exec(sql, params));
  }

  select<T extends object = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.enqueue(() => this.driver.select(sql, params) as Promise<T[]>);
  }

  execScript(sql: string): Promise<void> {
    return this.enqueue(() => this.driver.execScript(sql));
  }

  execBatch(sql: string, rows: readonly (readonly SqlValue[])[]): Promise<void> {
    return this.enqueue(() => this.driver.execBatch(sql, rows));
  }

  info(): Promise<DbInfo> {
    return this.driver.info();
  }

  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const tx = new TransactionDb(this.driver);
      await this.driver.exec('BEGIN IMMEDIATE', []);
      try {
        const result = await fn(tx);
        await this.driver.exec('COMMIT', []);
        return result;
      } catch (err) {
        await this.driver.exec('ROLLBACK', []).catch(() => {
          // The original error is more useful than a failed rollback.
        });
        throw err;
      } finally {
        tx.close();
      }
    });
  }

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.tail.then(op, op);
    this.tail = run.catch(() => undefined);
    return run;
  }
}

/** The `Db` handed to a transaction callback: talks to the driver directly. */
class TransactionDb implements Db {
  private open = true;

  constructor(private readonly driver: DbDriver) {}

  exec(sql: string, params: readonly SqlValue[] = []): Promise<ExecResult> {
    return this.guard(() => this.driver.exec(sql, params));
  }

  select<T extends object = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.guard(() => this.driver.select(sql, params) as Promise<T[]>);
  }

  execScript(sql: string): Promise<void> {
    return this.guard(() => this.driver.execScript(sql));
  }

  execBatch(sql: string, rows: readonly (readonly SqlValue[])[]): Promise<void> {
    return this.guard(() => this.driver.execBatch(sql, rows));
  }

  info(): Promise<DbInfo> {
    return this.driver.info();
  }

  transaction<T>(): Promise<T> {
    return Promise.reject(new Error('nested transactions are not supported'));
  }

  close(): void {
    this.open = false;
  }

  private guard<T>(op: () => Promise<T>): Promise<T> {
    if (!this.open) return Promise.reject(new Error('transaction already finished'));
    return op();
  }
}
