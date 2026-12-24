import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App as SystemCheck } from './App';
import { startOffline } from './app/offline';
import { useRoute } from './app/router';
import { LibraryScreen } from './library/LibraryScreen';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist/wght-italic.css';
import '@fontsource-variable/literata';
import '@fontsource-variable/literata/wght-italic.css';
import '@fontsource-variable/geist-mono';
import './app/app.css';
import './styles.css';

// Screens that pull in PDF.js or the demo are loaded when first visited.
const ReaderScreen = lazy(() => import('./reader/ReaderScreen').then((m) => ({ default: m.ReaderScreen })));
const PageTurnDemo = lazy(() => import('./demo/PageTurnDemo').then((m) => ({ default: m.PageTurnDemo })));

function Root() {
  const route = useRoute();
  switch (route.name) {
    case 'reader':
      return (
        <Suspense fallback={null}>
          <ReaderScreen key={route.bookId} bookId={route.bookId} target={route.target} />
        </Suspense>
      );
    case 'pageturn':
      return (
        <Suspense fallback={null}>
          <PageTurnDemo />
        </Suspense>
      );
    case 'system':
      return <SystemCheck />;
    default:
      return <LibraryScreen />;
  }
}

void startOffline();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
