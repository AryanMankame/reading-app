/**
 * Versioned schema migrations.
 *
 * Each migration is a file `migrations/NNNN_name.sql`. Versions start at 1
 * and have no gaps. The runner records every applied migration in
 * `schema_migrations` together with a checksum of its SQL, and applies the
 * pending ones in order, each inside its own transaction.
 *
 * Rule: never edit a migration that has shipped. Add a new one instead.
 * The checksum turns an accidental edit into a loud error at startup.
 */
import type { Db } from './Db';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrateResult {
  applied: number[];
  currentVersion: number;
}

const FILE_RE = /(?:^|\/)(\d{4})_([a-z0-9_]+)\.sql$/;

/** Turn `{ './migrations/0001_init.sql': '...sql...' }` into a checked, sorted list. */
export function parseMigrations(files: Record<string, string>): Migration[] {
  const migrations: Migration[] = [];
  for (const [path, sql] of Object.entries(files)) {
    const m = FILE_RE.exec(path);
    if (!m) throw new Error(`bad migration file name "${path}" (expected NNNN_name.sql)`);
    migrations.push({ version: Number(m[1]), name: m[2]!, sql, checksum: fnv1a(sql) });
  }
  migrations.sort((a, b) => a.version - b.version);
  migrations.forEach((mig, i) => {
    if (mig.version !== i + 1) {
      throw new Error(
        `migration versions must be 1..n without gaps or duplicates; found ${mig.version} at position ${i + 1}`,
      );
    }
  });
  return migrations;
}

interface AppliedRow {
  version: number;
  name: string;
  checksum: string;
}

export async function migrate(
  db: Db,
  migrations: readonly Migration[],
  now: () => number = Date.now,
): Promise<MigrateResult> {
  await db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version    INTEGER PRIMARY KEY,
       name       TEXT NOT NULL,
       checksum   TEXT NOT NULL,
       applied_at INTEGER NOT NULL
     ) STRICT`,
  );

  const applied = await db.select<AppliedRow>(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
  );
  const known = new Map(migrations.map((m) => [m.version, m]));
  for (const row of applied) {
    const mig = known.get(row.version);
    if (!mig) {
      throw new Error(
        `database is at schema version ${row.version}, newer than this app knows; update the app`,
      );
    }
    if (mig.checksum !== row.checksum) {
      throw new Error(
        `migration ${row.version}_${mig.name} was edited after it was applied; add a new migration instead`,
      );
    }
  }

  const done = new Set(applied.map((r) => r.version));
  const newlyApplied: number[] = [];
  for (const mig of migrations) {
    if (done.has(mig.version)) continue;
    await db.transaction(async (tx) => {
      await tx.execScript(mig.sql);
      await tx.exec(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        [mig.version, mig.name, mig.checksum, now()],
      );
    });
    newlyApplied.push(mig.version);
  }

  return { applied: newlyApplied, currentVersion: migrations.at(-1)?.version ?? 0 };
}

/** 32-bit FNV-1a hash as 8 hex chars. Only for change detection, not security. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
