import { useEffect, useState } from 'react';

/** Where to open a book, instead of where the reader left off. */
export interface ReaderTarget {
  /** What was searched for. */
  query: string;
  /** A range of a page's text (EPUB: a chapter's). Without it, the search panel opens. */
  at: { page: number; start: number; end: number } | null;
}

export type Route =
  | { name: 'library' }
  | { name: 'reader'; bookId: string; target: ReaderTarget }
  | { name: 'system' }
  | { name: 'pageturn' };

function parseTarget(path: string): ReaderTarget {
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const at = /^(\d+)\.(\d+)\.(\d+)$/.exec(q.get('at') ?? '');
  return { query: q.get('q') ?? '', at: at && { page: Number(at[1]), start: Number(at[2]), end: Number(at[3]) } };
}

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  const book = /^\/book\/([^/?#]+)/.exec(path);
  if (book) return { name: 'reader', bookId: decodeURIComponent(book[1]!), target: parseTarget(path) };
  if (path.startsWith('/system')) return { name: 'system' };
  if (path.startsWith('/pageturn')) return { name: 'pageturn' };
  return { name: 'library' };
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return parseRoute(hash);
}

export const bookHref = (id: string, target?: ReaderTarget) => {
  const at = target?.at;
  const query = target && new URLSearchParams({ q: target.query, ...(at && { at: `${at.page}.${at.start}.${at.end}` }) }).toString();
  return `#/book/${encodeURIComponent(id)}${query ? `?${query}` : ''}`;
};
