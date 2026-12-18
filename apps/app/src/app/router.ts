import { useEffect, useState } from 'react';

export type Route =
  | { name: 'library' }
  | { name: 'reader'; bookId: string }
  | { name: 'system' }
  | { name: 'pageturn' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  const book = /^\/book\/([^/?#]+)/.exec(path);
  if (book) return { name: 'reader', bookId: decodeURIComponent(book[1]!) };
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

export const bookHref = (id: string) => `#/book/${encodeURIComponent(id)}`;
