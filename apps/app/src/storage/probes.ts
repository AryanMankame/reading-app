import type { Db } from './Db';

export interface Fts5ProbeResult {
  ok: boolean;
  snippet?: string;
  error?: string;
}

/**
 * Checks that this SQLite build has FTS5 (full-text search), which the
 * search milestone depends on. Uses a TEMP table so nothing is persisted.
 */
export async function probeFts5(db: Db): Promise<Fts5ProbeResult> {
  try {
    return await db.transaction(async (tx) => {
      await tx.exec('CREATE VIRTUAL TABLE temp.fts5_probe USING fts5(body)');
      await tx.exec('INSERT INTO temp.fts5_probe (body) VALUES (?), (?)', [
        'Recursive XY-cut splits a page along its widest whitespace gaps.',
        'Spaced repetition schedules reviews just before you would forget.',
      ]);
      const rows = await tx.select<{ snip: string }>(
        `SELECT snippet(fts5_probe, 0, '[', ']', '…', 6) AS snip
           FROM temp.fts5_probe WHERE fts5_probe MATCH ?`,
        ['whitespace'],
      );
      await tx.exec('DROP TABLE temp.fts5_probe');
      const snippet = rows[0]?.snip;
      return snippet ? { ok: true, snippet } : { ok: false, error: 'no match returned' };
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
