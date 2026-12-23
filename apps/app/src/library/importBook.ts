/**
 * Import a file into the library:
 *   1. hash it (SHA-256, the browser's native implementation),
 *   2. stop early if the library already has it,
 *   3. read its title, authors and page count, and make a cover,
 *   4. store the file and the row.
 */
import type { PdfDocument } from '../reader/PdfDocument';
import type { AddResult, BookStore } from './BookStore';

export class UnsupportedFormatError extends Error {}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatOf(file: File): 'pdf' | 'epub' | null {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (file.type === 'application/epub+zip' || name.endsWith('.epub')) return 'epub';
  return null;
}

/** "my_paper-v2.pdf" -> "my paper v2" */
export function titleFromFileName(name: string): string {
  return (
    name
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s*-\s*/g, ' – ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled'
  );
}

async function renderCover(doc: PdfDocument): Promise<Uint8Array | null> {
  try {
    const bitmap = await doc.renderPage(0, 240, 1);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

interface Details {
  title: string | null;
  authors: string[];
  pageCount: number;
  cover: Uint8Array | null;
}

/** Characters on a typical page, for a first guess until the book is laid out. */
const PAGE_CHARS = 1500;

async function readPdf(bytes: ArrayBuffer): Promise<Details> {
  // Loaded on first use. PDF.js takes ownership of the buffer it is given.
  const { PdfDocument } = await import('../reader/PdfDocument');
  const doc = await PdfDocument.open(bytes.slice(0));
  try {
    return { ...(await doc.info()), pageCount: doc.pageCount, cover: await renderCover(doc) };
  } finally {
    doc.destroy();
  }
}

async function readEpub(bytes: ArrayBuffer): Promise<Details> {
  const [{ EpubDocument }, { getCore }] = await Promise.all([import('../epub/EpubDocument'), import('../core-bridge')]);
  const doc = await EpubDocument.open(bytes.slice(0), getCore());
  try {
    const { title, authors, blocks } = doc.book;
    const chars = blocks.reduce((n, b) => n + b.text.length, 0);
    return { title, authors, pageCount: Math.max(1, Math.ceil(chars / PAGE_CHARS)), cover: await doc.cover(240) };
  } finally {
    doc.destroy();
  }
}

let persistRequested = false;

export async function importFile(file: File, store: BookStore): Promise<AddResult> {
  const format = formatOf(file);
  if (!format) throw new UnsupportedFormatError('only PDF and EPUB files can be read.');

  const bytes = await file.arrayBuffer();
  const hash = await sha256Hex(bytes);
  const existing = await store.findByHash(hash);
  if (existing && !existing.deleted) return { kind: 'duplicate', book: existing.book };

  const { title, authors, pageCount, cover } = await (format === 'pdf' ? readPdf(bytes) : readEpub(bytes));

  if (!persistRequested) {
    persistRequested = true;
    // Ask the browser not to evict our storage under pressure (best effort).
    void navigator.storage?.persist?.().catch(() => undefined);
  }

  return store.add(
    {
      contentHash: hash,
      format,
      title: title ?? titleFromFileName(file.name),
      authors,
      pageCount,
      fileName: file.name,
      fileSize: bytes.byteLength,
      cover,
    },
    bytes,
  );
}
