/** A book's highlights and notes as Markdown, grouped by chapter. */
import type { Book } from '../library/BookStore';
import type { Highlight } from '../library/HighlightStore';
import { cleanText } from './pageText';

const STYLE_LABEL = { highlight: '', underline: ' · underlined', strike: ' · struck through' } as const;

export function exportMarkdown(
  book: Pick<Book, 'title' | 'authors'>,
  highlights: readonly Highlight[],
  chapterOf: (page: number) => string | null,
  date = new Date(),
): string {
  const lines: string[] = [`# ${book.title}`, ''];
  if (book.authors.length) lines.push(`*${book.authors.join(', ')}*`, '');
  lines.push(`${highlights.length} ${highlights.length === 1 ? 'note' : 'notes'}, exported ${date.toISOString().slice(0, 10)}.`, '');
  let chapter: string | null | undefined;
  for (const h of highlights) {
    const c = chapterOf(h.page);
    if (c !== chapter) {
      chapter = c;
      lines.push(`## ${c ?? 'Notes'}`, '');
    }
    const quote = cleanText(h.selectors.quote);
    lines.push(...quote.split('\n').map((l) => `> ${l}`));
    lines.push('', `— p. ${h.page + 1} · ${h.color}${STYLE_LABEL[h.style]}${h.orphaned ? ' · not found in this version' : ''}`, '');
    if (h.note?.trim()) lines.push(h.note.trim(), '');
  }
  return lines.join('\n');
}

export function downloadText(fileName: string, text: string, type = 'text/markdown'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'book'
  );
}
