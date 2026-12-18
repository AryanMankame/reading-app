/**
 * M0 system check: exercises every layer of the skeleton once and reports
 * what happened, with timings. Shown by the demo screen and asserted by the
 * Playwright smoke test.
 */
import { getCore } from './core-bridge';
import type { CoreInfo } from './core-bridge/CoreApi';
import { openDb, type DbInfo } from './storage';
import { probeFts5, type Fts5ProbeResult } from './storage/probes';

export interface SystemCheck {
  backend: string;
  coreInfo: CoreInfo;
  greeting: string;
  sampleId: string;
  db: DbInfo;
  schemaVersion: number;
  migrationsAppliedNow: number[];
  visitCount: number;
  firstVisitAt: number;
  fts5: Fts5ProbeResult;
  timingsMs: { coreReady: number; dbReady: number; total: number };
}

const VISIT_KEY = 'm0.visit_count';
const FIRST_VISIT_KEY = 'm0.first_visit_at';

async function run(): Promise<SystemCheck> {
  const t0 = performance.now();
  const core = getCore();

  const corePart = (async () => {
    const coreInfo = await core.coreInfo();
    const ready = performance.now() - t0;
    const [greeting, sampleId] = await Promise.all([core.hello('reader'), core.newId()]);
    return { coreInfo, ready, greeting: greeting.message, sampleId };
  })();

  const dbPart = (async () => {
    const { db, migrations } = await openDb();
    const ready = performance.now() - t0;
    const now = Date.now();
    const meta = await db.transaction(async (tx) => {
      await tx.exec(
        `INSERT INTO app_meta (key, value, updated_at) VALUES (?, '1', ?)
         ON CONFLICT (key) DO UPDATE
           SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = excluded.updated_at`,
        [VISIT_KEY, now],
      );
      await tx.exec(
        'INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING',
        [FIRST_VISIT_KEY, String(now), now],
      );
      return tx.select<{ key: string; value: string }>(
        'SELECT key, value FROM app_meta WHERE key IN (?, ?)',
        [VISIT_KEY, FIRST_VISIT_KEY],
      );
    });
    const get = (k: string) => Number(meta.find((r) => r.key === k)?.value ?? NaN);
    const [info, fts5] = await Promise.all([db.info(), probeFts5(db)]);
    return {
      ready,
      info,
      fts5,
      migrations,
      visitCount: get(VISIT_KEY),
      firstVisitAt: get(FIRST_VISIT_KEY),
    };
  })();

  const [c, d] = await Promise.all([corePart, dbPart]);
  return {
    backend: core.backend,
    coreInfo: c.coreInfo,
    greeting: c.greeting,
    sampleId: c.sampleId,
    db: d.info,
    schemaVersion: d.migrations.currentVersion,
    migrationsAppliedNow: d.migrations.applied,
    visitCount: d.visitCount,
    firstVisitAt: d.firstVisitAt,
    fts5: d.fts5,
    timingsMs: { coreReady: c.ready, dbReady: d.ready, total: performance.now() - t0 },
  };
}

let once: Promise<SystemCheck> | undefined;

/** Runs the check once per page load (React StrictMode mounts effects twice in dev). */
export function runSystemCheck(): Promise<SystemCheck> {
  once ??= run();
  return once;
}
