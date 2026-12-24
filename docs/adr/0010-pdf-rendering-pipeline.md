# 0010 PDF rendering pipeline

**Status:** Accepted · M2

## Context
The page-turn engine needs page images (bitmaps) for the current view and
its neighbours, ready before a turn starts. Targets: open a 1,000-page PDF to
its first page in under 1 s, memory that stays flat while reading, no jank
during a turn, sharp text when zoomed.

## Decision
- **PDF.js 6** (`pdfjs-dist`) in two workers: its parser worker, and its
  *renderer worker*, which rasterises pages with OffscreenCanvas and draws
  the finished frame onto our canvas. PDF.js checks support itself and
  falls back to rendering on the main thread (older Safari).
- **Open fast:** only the document header and the first page's size are
  read before showing the reader. The outline loads in the background.
  Nothing walks the whole file.
- **`PdfPageSource`** keeps a window of pages around the reading position:
  the visible view first, then forwards, then backwards, one render at a
  time. Pages beyond the window (3 each side; 4 in a spread) are released
  with `bitmap.close()`. A render that is no longer wanted (the reader jumped
  away) is cancelled. Memory stays flat however long the book is.
- **Never during a turn:** a page that finishes while a page is turning is
  only handed to the engine (GPU upload) once the turn has settled.
- **Render size** is the page's on-screen CSS width × device pixel ratio
  (capped at 2). Changing size (rotation, window resize) drops the cache.
- **Zoom:** while the fingers move, the existing bitmap is scaled with a CSS
  transform (instant). When they stop, only the visible region is rendered
  again at full resolution (`renderRegion`, PDF.js viewport offsets), capped
  at 16 megapixels, so zooming never renders a huge page.
- **Themes** are applied to the page image in the page-turn shader (see
  ADR 0012), so the same bitmaps serve every theme without re-rendering.

## Consequences
- The first page appears after: read file from OPFS + PDF.js open + one
  page render. On the 40-page sample in headless Chromium (software
  rendering) the PDF.js open took ~0.23 s and a page render 11-38 ms. The
  1,000-page target is not measured yet; it needs real books on real devices
  (docs/device-checklist.md).
- Pages are drawn at the first page's aspect ratio. Documents that mix page
  sizes (a landscape table in a portrait book) are stretched to fit; handling
  per-page sizes is a follow-up.
- Password-protected PDFs are refused with a clear message.
