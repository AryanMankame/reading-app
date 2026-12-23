/**
 * Page text in reading order, from the parser in reader-core: the PDF page is
 * extracted (runs, fonts, graphics), laid out by `layoutPage` (lines, XY-cut,
 * blocks) and returned with a box per character. Selection, highlights and
 * search all use this, so they follow columns the way a reader does.
 */
import type { CoreApi } from '../core-bridge/CoreApi';
import type { PageLayout } from '../core-bridge/generated/PageLayout';
import type { TextSource } from './BookDocument';
import type { PageText } from './pageText';
import type { PdfDocument } from './PdfDocument';

interface Entry {
  layout: PageLayout;
  text: PageText;
}

/** Laid-out pages kept with their character boxes (boxes are large). */
const KEEP = 24;

export class PageTextSource implements TextSource {
  private entries = new Map<number, Promise<Entry>>();
  /** Plain strings for search: small, kept for the whole book. */
  private strings = new Map<number, string>();

  constructor(
    private readonly doc: PdfDocument,
    private readonly core: CoreApi,
  ) {}

  private entry(index: number): Promise<Entry> {
    let p = this.entries.get(index);
    if (p) {
      this.entries.delete(index); // most recently used goes last
      this.entries.set(index, p);
      return p;
    }
    p = (async () => {
      const layout = await this.core.layoutPage(await this.doc.pageInput(index));
      this.strings.set(index, layout.text);
      return { layout, text: { text: layout.text, boxes: Float32Array.from(layout.boxes) } };
    })();
    p.catch(() => this.entries.delete(index));
    this.entries.set(index, p);
    while (this.entries.size > KEEP) this.entries.delete(this.entries.keys().next().value!);
    return p;
  }

  async pageText(index: number): Promise<PageText> {
    return (await this.entry(index)).text;
  }

  async layout(index: number): Promise<PageLayout> {
    return (await this.entry(index)).layout;
  }

  async pageString(index: number): Promise<string> {
    return this.strings.get(index) ?? (await this.entry(index)).layout.text;
  }
}
