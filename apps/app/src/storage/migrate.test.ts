import { describe, expect, it } from 'vitest';
import { fnv1a, migrate, parseMigrations } from './migrate';
import { MIGRATIONS } from './migrations';
import { probeFts5 } from './probes';
import { openTestDb } from './testDb';

describe('parseMigrations', () => {
  it('sorts by version and extracts names', () => {
    const list = parseMigrations({
      './migrations/0002_books.sql': 'B',
      './migrations/0001_init.sql': 'A',
    });
    expect(list.map((m) => [m.version, m.name])).toEqual([
      [1, 'init'],
      [2, 'books'],
    ]);
  });

  it('rejects gaps, duplicates and bad names', () => {
    expect(() => parseMigrations({ './0001_a.sql': '', './0003_c.sql': '' })).toThrow(/gaps/);
    expect(() => parseMigrations({ './0001_a.sql': '', 'x/0001_b.sql': '' })).toThrow(/gaps/);
    expect(() => parseMigrations({ './init.sql': '' })).toThrow(/bad migration file name/);
  });

  it('accepts the real migrations folder', () => {
    expect(MIGRATIONS[0]?.name).toBe('init');
  });
});

describe('migrate', () => {
  const v1 = parseMigrations({
    './0001_init.sql': 'CREATE TABLE a (id TEXT PRIMARY KEY) STRICT;',
  });
  const v2 = parseMigrations({
    './0001_init.sql': 'CREATE TABLE a (id TEXT PRIMARY KEY) STRICT;',
    './0002_more.sql': 'CREATE TABLE b (id TEXT PRIMARY KEY) STRICT; CREATE INDEX b_id ON b (id);',
  });

  it('applies pending migrations once, in order', async () => {
    const db = await openTestDb();
    expect(await migrate(db, v1, () => 1)).toEqual({ applied: [1], currentVersion: 1 });
    expect(await migrate(db, v2, () => 2)).toEqual({ applied: [2], currentVersion: 2 });
    expect(await migrate(db, v2, () => 3)).toEqual({ applied: [], currentVersion: 2 });
    const rows = await db.select('SELECT version, applied_at FROM schema_migrations');
    expect(rows).toEqual([
      { version: 1, applied_at: 1 },
      { version: 2, applied_at: 2 },
    ]);
  });

  it('rolls back a failing migration completely', async () => {
    const db = await openTestDb();
    const broken = parseMigrations({
      './0001_init.sql': 'CREATE TABLE a (id TEXT) STRICT; THIS IS NOT SQL;',
    });
    await expect(migrate(db, broken)).rejects.toThrow();
    const tables = await db.select("SELECT name FROM sqlite_schema WHERE name = 'a'");
    expect(tables).toEqual([]);
  });

  it('refuses a database from a newer app version', async () => {
    const db = await openTestDb();
    await migrate(db, v2);
    await expect(migrate(db, v1)).rejects.toThrow(/newer than this app knows/);
  });

  it('detects an edited migration', async () => {
    const db = await openTestDb();
    await migrate(db, v1);
    const edited = parseMigrations({ './0001_init.sql': 'CREATE TABLE a (id INTEGER) STRICT;' });
    await expect(migrate(db, edited)).rejects.toThrow(/edited after it was applied/);
  });

  it('runs the real migrations on a fresh database', async () => {
    const db = await openTestDb();
    const result = await migrate(db, MIGRATIONS);
    expect(result.currentVersion).toBe(MIGRATIONS.length);
  });
});

describe('SerializedDb', () => {
  it('keeps other statements out of an open transaction', async () => {
    const db = await openTestDb();
    await db.exec('CREATE TABLE t (n INTEGER) STRICT');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const tx = db
      .transaction(async (t) => {
        await t.exec('INSERT INTO t VALUES (1)');
        await gate;
        throw new Error('abort');
      })
      .catch(() => 'rolled back');
    // Issued while the transaction is open; must not be swallowed by its rollback.
    const outside = db.exec('INSERT INTO t VALUES (2)');
    release();
    expect(await tx).toBe('rolled back');
    await outside;
    expect(await db.select('SELECT n FROM t')).toEqual([{ n: 2 }]);
  });

  it('rejects nested transactions', async () => {
    const db = await openTestDb();
    await expect(db.transaction((tx) => tx.transaction(async () => 1))).rejects.toThrow(/nested/);
  });
});

describe('probes', () => {
  it('finds FTS5 in this SQLite build', async () => {
    const result = await probeFts5(await openTestDb());
    expect(result).toMatchObject({ ok: true });
    expect(result.snippet).toContain('[whitespace]');
  });
});

describe('fnv1a', () => {
  it('matches known vectors', () => {
    expect(fnv1a('')).toBe('811c9dc5');
    expect(fnv1a('a')).toBe('e40c292c');
  });
});
