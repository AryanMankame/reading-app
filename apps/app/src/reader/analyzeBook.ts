/**
 * Parse a whole book in the background: every page is extracted and handed
 * to reader-core's Analyzer (in the core worker), then the document pass
 * builds the model (headers/footers dropped, headings and levels, stable
 * ids). Pauses while a page is turning, so it never competes with the curl.
 */
import type { CoreApi, DocumentModel } from '../core-bridge/CoreApi';
import type { Block } from '../core-bridge/generated/Block';
import type { TocItem } from './BookDocument';
import type { PdfDocument } from './PdfDocument';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function analyzeBook(
  doc: PdfDocument,
  core: CoreApi,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
  isBusy: () => boolean,
): Promise<DocumentModel | null> {
  const id = await core.analysisStart();
  try {
    for (let i = 0; i < doc.pageCount; i++) {
      while (isBusy() && !signal.aborted) await sleep(120);
      if (signal.aborted) {
        await core.analysisCancel(id);
        return null;
      }
      await core.analysisAddPage(id, await doc.pageInput(i));
      onProgress(i + 1, doc.pageCount);
      if (i % 4 === 3) await sleep(0); // let the page breathe
    }
    return await core.analysisFinish(id);
  } catch (err) {
    await core.analysisCancel(id).catch(() => undefined);
    throw err;
  }
}

/** A table of contents from detected headings, nested by level. */
export function tocFromHeadings(headings: readonly Block[]): TocItem[] {
  const root: TocItem[] = [];
  const stack: { level: number; item: TocItem }[] = [];
  for (const h of headings) {
    const title = h.text.replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const item: TocItem = { title, page: h.page, children: [] };
    while (stack.length && stack.at(-1)!.level >= h.level) stack.pop();
    (stack.length ? stack.at(-1)!.item.children : root).push(item);
    stack.push({ level: h.level, item });
  }
  return root;
}
