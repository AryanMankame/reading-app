import { bookHref } from '../app/router';
import type { Book } from '../core-bridge/generated/Book';
import type { Snippet } from '../core-bridge/generated/Snippet';
import { groupByBook, type SearchResult, type TextHit } from './SearchIndex';

/** The words around a match, with the words themselves marked. */
export function SnippetText({ snippet }: { snippet: Snippet }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  snippet.marks.forEach(([start, end], i) => {
    out.push(snippet.text.slice(at, start), <mark key={i}>{snippet.text.slice(start, end)}</mark>);
    at = end;
  });
  return (
    <span>
      {out}
      {snippet.text.slice(at)}
    </span>
  );
}

const PER_BOOK = 3;

/** An EPUB has no fixed pages, so say how far into the book instead. */
const where = (book: Book, h: TextHit) => (book.format === 'epub' ? `${Math.round(h.share * 100)}%` : `p. ${h.page + 1}`);

export function TextResults(props: { result: SearchResult; query: string; books: ReadonlyMap<string, Book>; preparing: number }) {
  const { result, query, books, preparing } = props;
  const groups = groupByBook(result.hits, books);
  return (
    <section className="found" aria-label="Inside your books" data-testid="text-results">
      <h2>Inside your books</h2>
      <p className="meta" role="status" data-testid="text-status">
        {groups.length === 0
          ? `Nothing inside your books matches “${query}”.`
          : result.relaxed
            ? 'No passage has all these words. These have some of them.'
            : `Best passages, from ${groups.length} ${groups.length === 1 ? 'book' : 'books'}`}
        {preparing > 0 && ` ${groups.length ? '· ' : ''}${preparing} ${preparing === 1 ? 'book is' : 'books are'} still being prepared.`}
      </p>
      {groups.map(({ book, hits }) => (
        <section key={book.id} className="found-book" aria-label={book.title}>
          <h3>{book.title}</h3>
          <ul>
            {hits.slice(0, PER_BOOK).map((h) => (
              <li key={h.blockId}>
                <a href={bookHref(book.id, { query, at: h })} data-testid="text-hit">
                  <span className="meta">
                    <span className="mono">{where(book, h)}</span>
                    {h.section && ` · ${h.section}`}
                  </span>
                  <SnippetText snippet={h.snippet} />
                </a>
              </li>
            ))}
          </ul>
          {hits.length > PER_BOOK && (
            <a className="more" href={bookHref(book.id, { query, at: null })}>
              More in this book
            </a>
          )}
        </section>
      ))}
    </section>
  );
}
