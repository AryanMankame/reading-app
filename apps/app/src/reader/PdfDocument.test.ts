import { describe, expect, it, vi } from 'vitest';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '' }));
vi.mock('pdfjs-dist/build/pdf.renderer.min.mjs?url', () => ({ default: '' }));
vi.mock('./extract', () => ({ extractPage: (page: { extract: () => Promise<unknown> }) => page.extract() }));

const { PdfDocument } = await import('./PdfDocument');

/** A PDF.js page that answers when told to. */
function fakePage() {
  const waiting: { resolve: (v: unknown) => void; reject: (e: Error) => void }[] = [];
  return { waiting, cleanup: vi.fn(), extract: () => new Promise((resolve, reject) => waiting.push({ resolve, reject })) };
}

function open(page: ReturnType<typeof fakePage>) {
  const Doc = PdfDocument as unknown as new (doc: unknown, size: unknown) => { pageInput: (index: number) => Promise<unknown> };
  return new Doc({ getPage: async () => page }, { width: 1, height: 1 });
}

// PDF.js keeps the decoded pictures of a page until cleanup() is called: a
// book of pictures grew by about 8 MB with every page read.
describe('PdfDocument lets go of pages', () => {
  it('when the last of several uses ends', async () => {
    const page = fakePage();
    const doc = open(page);
    const a = doc.pageInput(3);
    const b = doc.pageInput(3);
    await vi.waitFor(() => expect(page.waiting).toHaveLength(2));
    page.waiting[0]!.resolve('a');
    expect(await a).toBe('a');
    expect(page.cleanup).not.toHaveBeenCalled();
    page.waiting[1]!.resolve('b');
    expect(await b).toBe('b');
    expect(page.cleanup).toHaveBeenCalledTimes(1);
  });

  it('when a use fails', async () => {
    const page = fakePage();
    const p = open(page).pageInput(0);
    await vi.waitFor(() => expect(page.waiting).toHaveLength(1));
    page.waiting[0]!.reject(new Error('broken page'));
    await expect(p).rejects.toThrow('broken page');
    expect(page.cleanup).toHaveBeenCalledTimes(1);
  });
});
