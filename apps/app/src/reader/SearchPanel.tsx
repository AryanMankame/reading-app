import { useEffect, useRef, useState } from 'react';
import { SnippetText } from '../library/TextResults';
import type { TextHit } from '../library/SearchIndex';
import { useTextSearch } from '../library/useTextSearch';
import { MAX_HITS, searchBook, type SearchHit } from './search';

/** A range of a page's text to go to. */
export type SearchTarget = Pick<SearchHit, 'page' | 'start' | 'end'>;

/**
 * Search inside the open book, in two ways:
 *   - "Best": ranked passages from the search index, once the book is in it;
 *   - "In order": every place with exactly these letters, streaming in as
 *     pages are read. Also used when the index finds nothing.
 */
export function SearchPanel(props: {
  bookId: string;
  /** The book is in the search index. */
  indexed: boolean;
  pageCount: number;
  getText: (page: number) => Promise<string>;
  chapterOf: (page: number) => string | null;
  /** Where a passage of the index is in the current pages. */
  locate: (hit: TextHit) => SearchTarget;
  onPick: (hit: SearchTarget) => void;
  initialQuery: string;
  onQueryChange: (q: string) => void;
}) {
  const [query, setQuery] = useState(props.initialQuery);
  const [order, setOrder] = useState<'best' | 'order'>('best');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [done, setDone] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const q = query.trim();
  const wantBest = props.indexed && order === 'best';
  const best = useTextSearch(query, { bookId: props.bookId, enabled: wantBest });
  const passages = wantBest && best.result?.hits.length ? best.result.hits : null;
  // The index knows words, not signs or parts of words: then look letter by letter.
  const literal = q.length >= 2 && (!wantBest || (best.for === q && !passages));

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    props.onQueryChange(query);
  }, [query]);

  useEffect(() => {
    setHits([]);
    setDone(0);
    if (!literal) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      const found: SearchHit[] = [];
      void searchBook(
        props.pageCount,
        props.getText,
        q,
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
  }, [q, literal, props.pageCount]);

  const searching = literal && done < props.pageCount && hits.length < MAX_HITS;
  const count = (n: number, more: boolean) => `${n}${more ? '+' : ''} ${n === 1 ? 'result' : 'results'}`;
  const status =
    q.length < 2
      ? 'Type at least two letters.'
      : passages
        ? best.result!.relaxed
          ? 'No passage has all these words. These have some of them.'
          : count(passages.length, passages.length >= 60)
        : !literal
          ? 'Searching…'
          : searching
            ? `Searching… page ${done} of ${props.pageCount}${hits.length ? `, ${hits.length} found` : ''}`
            : count(hits.length, hits.length >= MAX_HITS);

  return (
    <aside tabIndex={-1} className="panel search" aria-label="Search in this book" data-testid="search-panel">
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
      <div className="search-bar">
        <p className="muted small" role="status" data-testid="search-status">
          {status}
        </p>
        {props.indexed && (
          <div className="seg" role="group" aria-label="Order of results">
            <button type="button" aria-pressed={order === 'best'} onClick={() => setOrder('best')}>
              Best
            </button>
            <button type="button" aria-pressed={order === 'order'} onClick={() => setOrder('order')}>
              In order
            </button>
          </div>
        )}
      </div>
      <ul className="search-results">
        {passages
          ? passages.map((h) => {
              const at = props.locate(h);
              return (
                <li key={h.blockId}>
                  <button type="button" onClick={() => props.onPick(at)} data-testid="search-hit">
                    <span className="muted small">
                      p. {at.page + 1}
                      {h.section && ` · ${h.section}`}
                    </span>
                    <SnippetText snippet={h.snippet} />
                  </button>
                </li>
              );
            })
          : hits.map((h) => (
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
