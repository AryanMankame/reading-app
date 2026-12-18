import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// The page-turn demo is loaded only when visited.
const PageTurnDemo = lazy(() => import('./demo/PageTurnDemo').then((m) => ({ default: m.PageTurnDemo })));

/** Minimal hash routing: #/ = system check, #/pageturn = page-turn demo. */
function Root() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  if (hash.startsWith('#/pageturn')) {
    return (
      <Suspense fallback={null}>
        <PageTurnDemo />
      </Suspense>
    );
  }
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
