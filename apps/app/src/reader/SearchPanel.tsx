import { useEffect, useRef, useState } from 'react';
import { MAX_HITS, searchBook, type SearchHit } from './search';

/** Search inside the open book; results stream in as pages are read. */
export function SearchPanel(props: {
  pageCount: number;
  getText: (page: number) => Promise<string>;
  chapterOf: (page: number) => string | null;
  onPick: (hit: SearchHit) => void;
  initialQuery: string;
  onQueryChange: (q: string) => void;
}) {
  const [query, setQuery] = useState(props.initialQuery);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [done, setDone] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    props.onQueryChange(query);
    setHits([]);
    setDone(0);
    if (query.trim().length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      const found: SearchHit[] = [];
      void searchBook(
        props.pageCount,
        props.getText,
        query,
        (h, pages) => {
          if (ctrl.signal.aborted) return;
          if (h.length) {
            found.push(...h);
            setHits(found.slice(0, MAX_HITS));
          }
          setDone(pages);
        },
        ctrl.signal,
      );
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  const searching = query.trim().length >= 2 && done < props.pageCount && hits.length < MAX_HITS;
  return (
    <aside className="panel search" aria-label="Search in this book" data-testid="search-panel">
      <input
        ref={input}
        type="search"
        className="search-input"
        placeholder="Search in this book"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search in this book"
        data-testid="search-input"
      />
      <p className="muted small" role="status" data-testid="search-status">
        {query.trim().length < 2
          ? 'Type at least two letters.'
          : searching
            ? `Searching… page ${done} of ${props.pageCount}${hits.length ? `, ${hits.length} found` : ''}`
            : `${hits.length}${hits.length >= MAX_HITS ? '+' : ''} ${hits.length === 1 ? 'result' : 'results'}`}
      </p>
      <ul className="search-results">
        {hits.map((h) => (
          <li key={`${h.page}-${h.start}`}>
            <button type="button" onClick={() => props.onPick(h)} data-testid="search-hit">
              <span className="muted small">
                p. {h.page + 1}
                {props.chapterOf(h.page) && ` · ${props.chapterOf(h.page)}`}
              </span>
              <span>
                {h.snippet[0]}
                <mark>{h.snippet[1]}</mark>
                {h.snippet[2]}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
