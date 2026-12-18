# 0014 Text selection and drawing annotations

**Status:** Accepted · M3

## Page text before the parser
Until the parser (M4) provides blocks in reading order, a page's text comes
from PDF.js text runs, in the order the PDF stores them. Each character gets
a box: the run's true width (from the PDF) is split between its characters in
proportion to their widths measured with canvas `measureText` in the PDF's
generic font family. Splitting evenly drifted by a whole character on long
lines in proportional fonts. Boxes are stored as fractions of the page.

Limitation, until M4: on PDFs whose internal text order jumps between
columns, a selection follows that order.

## Gestures
The page-turn engine and selection share the same touches, so the reader
decides first (capture-phase listeners on the reader):

- **Mouse / pen:** a drag that starts on text selects it (the engine never
  sees the press); a drag from the margins turns the page. A click on text
  without moving is a tap.
- **Touch:** a press held for 450 ms without moving selects the word under
  the finger (the engine's pending press is cancelled) and further movement
  extends the selection word-wise. Any earlier movement is a page turn.
- **Two fingers:** zoom, as before.
- While a selection or a highlight's menu is open, page turns are paused; a
  tap elsewhere closes it. Handles at both ends adjust the selection.
- A tap on an existing highlight opens its menu (colour, style, note, copy,
  delete).

Selections work within the visible view, so across both pages of a spread.
Selecting across a page turn is not supported.

## Drawing
Annotations are painted into the page bitmap (`PdfPageSource` keeps the plain
render and a decorated copy), so they curl with the page and appear in the
zoomed view. Changing an annotation only repaints that page, it never
re-renders the PDF. Highlights use `multiply` blending so ink stays dark;
underline and strike-through are solid lines in a stronger shade.

## Search
In-book search reads page text page by page (cached as plain strings for
the whole book, while character boxes are kept only for the ~24 most recently
used pages), streams results with snippets, and flashes the match on the
page. Library-wide ranked search (FTS5 + BM25) is M6.
