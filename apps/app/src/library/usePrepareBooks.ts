import { useEffect, useState } from 'react';
import { getServices } from '../app/services';
import type { Book } from '../core-bridge/generated/Book';
import { prepareBook } from './prepareBook';

// Not tried again until the app is reloaded.
const failed = new Set<string>();

/**
 * While the library is open, make books searchable one by one. `left` is how
 * many remain, `ready` counts the finished ones, `share` is the current one's progress.
 */
export function usePrepareBooks(books: Book[] | null, paused: boolean): { left: number; share: number; ready: number } {
  const [state, setState] = useState({ left: 0, share: 0, ready: 0 });

  useEffect(() => {
    if (!books || paused) return;
    const abort = new AbortController();
    void (async () => {
      const services = await getServices();
      const byId = new Map(books.map((b) => [b.id, b]));
      const todo = (await services.search.pending()).filter((id) => byId.has(id) && !failed.has(id));
      for (const [i, id] of todo.entries()) {
        if (abort.signal.aborted) return;
        setState((s) => ({ ...s, left: todo.length - i, share: 0 }));
        try {
          let shown = 0;
          await prepareBook(byId.get(id)!, services, abort.signal, (share) => {
            if (abort.signal.aborted || share - shown < 0.05) return;
            shown = share;
            setState((s) => ({ ...s, share }));
          });
        } catch (err) {
          if (abort.signal.aborted) return;
          console.warn('could not prepare a book for search', err);
          failed.add(id);
        }
        if (!abort.signal.aborted) setState((s) => ({ ...s, ready: s.ready + 1 }));
      }
      if (!abort.signal.aborted) setState((s) => ({ ...s, left: 0, share: 0 }));
    })();
    return () => abort.abort();
  }, [books, paused]);

  return state;
}
