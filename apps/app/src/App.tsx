import { useEffect, useState, type ReactNode } from 'react';
import { runSystemCheck, type SystemCheck } from './checks';

type State =
  | { status: 'running' }
  | { status: 'done'; check: SystemCheck }
  | { status: 'failed'; error: string };

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function App() {
  const [state, setState] = useState<State>({ status: 'running' });

  useEffect(() => {
    runSystemCheck().then(
      (check) => setState({ status: 'done', check }),
      (err: unknown) =>
        setState({ status: 'failed', error: err instanceof Error ? err.message : String(err) }),
    );
  }, []);

  return (
    <div className="syscheck">
    <main className="page">
      <header>
        <p className="eyebrow">System check</p>
        <h1>Reader</h1>
        <p className="lede">
          A local-first reader for technical books and papers. This screen checks that every layer
          of the foundation works in your browser.
        </p>
        <p className="lede">
          <a href="#/">← Library</a> · <a href="#/pageturn">Page-turn demo</a>
        </p>
      </header>
      {state.status === 'running' && (
        <p className="overall" data-testid="overall" role="status">
          Running checks…
        </p>
      )}
      {state.status === 'failed' && (
        <p className="overall bad" data-testid="overall" role="alert">
          Check failed: {state.error}
        </p>
      )}
      {state.status === 'done' && <Report check={state.check} />}
    </main>
    </div>
  );
}

function Report({ check }: { check: SystemCheck }) {
  const results = {
    core: check.greeting.includes(check.coreInfo.coreVersion),
    id: UUID_V7.test(check.sampleId),
    db: check.schemaVersion > 0,
    persistent: check.db.persistent,
    fts5: check.fts5.ok,
  };
  const allOk = Object.values(results).every(Boolean);
  const ms = (n: number) => `${n.toFixed(0)} ms`;

  return (
    <>
      <p className={`overall ${allOk ? 'good' : 'warn'}`} data-testid="overall" role="status">
        {allOk ? 'All checks passed' : 'Some checks need attention'}
      </p>

      <section aria-labelledby="core-h">
        <h2 id="core-h">reader-core</h2>
        <dl>
          <Row label="Backend" ok={results.core}>
            <span data-testid="core-backend">{check.backend}</span>
          </Row>
          <Row label="Versions">
            core <span data-testid="core-version">{check.coreInfo.coreVersion}</span> · parser{' '}
            {check.coreInfo.parserVersion}
          </Row>
          <Row label="hello()">
            <span data-testid="hello">{check.greeting}</span>
          </Row>
          <Row label="newId()" ok={results.id}>
            <code data-testid="sample-id">{check.sampleId}</code>
          </Row>
          <Row label="Ready in">{ms(check.timingsMs.coreReady)}</Row>
        </dl>
      </section>

      <section aria-labelledby="db-h">
        <h2 id="db-h">SQLite</h2>
        <dl>
          <Row label="Version">{check.db.sqliteVersion}</Row>
          <Row label="Storage" ok={results.persistent}>
            <span data-testid="db-storage">{check.db.storage}</span>
            {check.db.persistent ? ' (saved between visits)' : ' (not saved)'}
            {check.db.note && <span className="note">{check.db.note}</span>}
          </Row>
          <Row label="Schema" ok={results.db}>
            version <span data-testid="schema-version">{check.schemaVersion}</span>
            {check.migrationsAppliedNow.length > 0 &&
              ` (just applied ${check.migrationsAppliedNow.join(', ')})`}
          </Row>
          <Row label="Visits">
            opened <span data-testid="visit-count">{check.visitCount}</span>{' '}
            {check.visitCount === 1 ? 'time' : 'times'} since{' '}
            {new Date(check.firstVisitAt).toLocaleString()}
            <span className="note">Reload the page: the number goes up if storage persists.</span>
          </Row>
          <Row label="FTS5" ok={results.fts5}>
            <span data-testid="fts5">{check.fts5.ok ? 'ok' : 'missing'}</span>
            {check.fts5.snippet && <span className="note">{check.fts5.snippet}</span>}
            {check.fts5.error && <span className="note">{check.fts5.error}</span>}
          </Row>
          <Row label="Ready in">{ms(check.timingsMs.dbReady)}</Row>
        </dl>
      </section>

      <p className="footer">All checks finished in {ms(check.timingsMs.total)}.</p>
    </>
  );
}

function Row({ label, ok, children }: { label: string; ok?: boolean; children: ReactNode }) {
  return (
    <div className="row">
      <dt>{label}</dt>
      <dd>
        {ok !== undefined && (
          <span className={`mark ${ok ? 'good' : 'bad'}`} aria-label={ok ? 'pass' : 'fail'}>
            {ok ? '✓' : '✕'}
          </span>
        )}
        {children}
      </dd>
    </div>
  );
}
