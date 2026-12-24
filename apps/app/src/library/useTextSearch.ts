import { useEffect, useRef, useState } from 'react';
import { getServices } from '../app/services';
import type { SearchResult } from './SearchIndex';

/**
 * Search while typing. One search runs at a time and the newest text is
 * always next, so slow devices skip letters instead of falling behind. The
 * last result stays until the next is there, so the list does not blink.
 */
export function useTextSearch(query: string, opts: { bookId?: string; enabled?: boolean; refresh?: unknown }): { result: SearchResult | null; for: string } {
  const { bookId, enabled = true, refresh } = opts;
  const [state, setState] = useState<{ result: SearchResult | null; for: string }>({ result: null, for: '' });
  const next = useRef<string | null>(null);
  const running = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      next.current = null;
      setState({ result: null, for: q });
      return;
    }
    // Keep a space at the end: it says that the word is complete.
    next.current = query.trimStart();
    if (running.current) return;
    running.current = true;
    void (async () => {
      const { search } = await getServices();
      while (next.current !== null && alive.current) {
        const text: string = next.current;
        next.current = null;
        const result = await search.search(text, bookId ? { bookId } : {}).catch((err: unknown) => {
          console.warn('search failed', err);
          return { hits: [], relaxed: false };
        });
        if (alive.current && next.current === null) setState({ result, for: text.trim() });
      }
      running.current = false;
    })();
  }, [query, bookId, enabled, refresh]);

  return state;
}
