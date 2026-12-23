# 0019: Reading EPUBs: places, pages and type

**Status:** accepted

- **Places, not pages.** An EPUB's pages depend on the screen and text size,
  so everything stored (position, bookmarks, highlights) is a chapter and a
  UTF-16 offset in its text (migration 0005). A page's text is an exact
  slice of its chapter's, so converting is adding or subtracting its start.
- **The place only moves when the reader does.** Re-paging looks the place
  up; it never saves the page it lands on, so larger and back again returns
  to the same page.
- **Typesetting** (`src/epub`) is pure: text widths come in as a function.
  Line ends of a paragraph are chosen together (fewest lines, then most
  even). Pages avoid single stray lines, stranded headings, and pictures
  apart from their captions. Tables that cannot fit become plain text.
- **Long books** are made in 12 ms slices. After 250 ms the current chapter
  is shown alone; page numbers appear when all pages are made.
- **`BookDocument`** is what the reader needs from any format;
  `PdfDocument` and `EpubDocument` implement it.
- **Fonts:** Literata (OFL, bundled, default), Geist, Geist Mono for code.
- **Parsed on every open** (under 0.4 s for the largest book tried) rather
  than stored; library-wide search (M6) will need the text in the database.

Real books, 390x844 at 2x, headless Chromium, ms from tap:

| Book | Pages | First page | All pages | 4x slower CPU: first / all |
|---|---|---|---|---|
| Moby-Dick | 1699 | 878 | 1465 | 1428 / 5357 |
| A First Course in Linear Algebra | 1566 | 1099 | 1499 | 1633 / 4137 |
| Accessible EPUB 3 | 302 | 784 | 882 | |
| The Waste Land | 53 | 537 | 666 | |

**Not yet:** MathML layout (shown as text), right-to-left scripts and fixed
layout (refused with a message), hyphenation, justified text. Safari and
Firefox were not measured.
