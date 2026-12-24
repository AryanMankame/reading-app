/**
 * Make a book searchable: parse it if that has not been done (PDFs otherwise
 * are when first opened) and index its blocks. Used by the library for new
 * books, in the background.
 */
import type { Services } from '../app/services';
import type { EpubBook } from '../core-bridge/CoreApi';
import type { Block } from '../core-bridge/generated/Block';
import type { Book } from '../core-bridge/generated/Book';

/** An EPUB's text as stored blocks: the page is the chapter, and there is no box. */
export async function epubBlocks(book: EpubBook): Promise<Block[]> {
  const { chaptersOf } = await import('../epub/typeset');
  return chaptersOf(book.blocks).flatMap((c) =>
    c.blocks.map(({ block: b, at }) => ({
      id: b.id,
      page: b.chapter,
      order: b.order,
      kind: b.kind,
      level: b.level,
      text: b.text,
      bbox: { x: 0, y: 0, w: 0, h: 0 },
      parentId: b.parentId,
      start: at,
      end: at + b.text.length,
    })),
  );
}

export async function prepareBook(
  book: Book,
  { store, core, blocks, search }: Services,
  signal: AbortSignal,
  onProgress: (share: number) => void = () => undefined,
): Promise<void> {
  const { parserVersion } = await core.coreInfo();
  if (book.format === 'epub') {
    const { id, book: parsed } = await core.epubOpen(await store.readFile(book));
    await core.epubClose(id);
    if (signal.aborted) return;
    await blocks.replace(book.id, { blocks: await epubBlocks(parsed), parserVersion }, { recordVersion: false, signal });
  } else if (book.parserVersion !== parserVersion || !(await blocks.count(book.id))) {
    const [{ PdfDocument }, { analyzeBook }] = await Promise.all([import('../reader/PdfDocument'), import('../reader/analyzeBook')]);
    const doc = await PdfDocument.open(await store.readFile(book));
    try {
      const model = await analyzeBook(doc, core, (done, total) => onProgress(done / total), signal, () => false);
      if (!model || signal.aborted) return;
      await blocks.replace(book.id, model);
    } finally {
      doc.destroy();
    }
  }
  if (signal.aborted) return; // maybe only partly stored
  await search.index(book.id, signal);
}
