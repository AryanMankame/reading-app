# 0015 Document parsing pipeline (rules first)

**Status:** Accepted · M4

## Context
Every later feature (reading-order selection, stable highlight anchors,
contents for PDFs without an outline, reflow, grounded AI answers, search
results that open at a block) needs a document model: blocks in reading
order with stable ids. PDFs only store glyphs at positions, often in an
order that jumps between columns.

## Decision
A rule-based pipeline in `reader-core/src/layout/`, written once in Rust,
run as WebAssembly in the core worker:

1. **Extraction** (`apps/app/src/reader/extract.ts`, shared with the
   benchmark): PDF.js text runs with font names, sizes and glyph widths, plus
   the boxes of images and drawn paths from the operator list.
2. **Lines** (`lines.rs`): runs on the same row with gaps under 0.7 em.
   Word gaps stay below that even in justified text; LaTeX's default column
   gap (10 pt at 10 pt type) is 1 em, so columns stay separate.
3. **Regions** read as one unit: **figures** (`graphics.rs`, merged image and
   path boxes, hairlines join but do not make a figure, text-dense regions
   are tables, not figures) and **displayed equations** (math-font lines with
   their indices and exponents, which the XY-cut would otherwise scatter).
4. **Reading order** (`xycut.rs`): recursive XY-cut over line and region
   boxes. Columns are cut before rows (aligned paragraph gaps in two columns
   would otherwise read across); a column must have at least two lines and
   an eighth of the width on each side (so list numbers and line-number
   margins are not columns); rows split at the widest gap first.
5. **Blocks** (`page.rs`): consecutive lines group until a gap clearly above
   the page's usual line spacing, a size or weight change, an indented first
   line, a list marker or a caption label. Fragments side by side on one row
   join with a space. The **page text** is written in this order with a box
   per UTF-16 unit; selection, highlights and search use it.
6. **Document pass** (`document.rs`): body size over the whole book; running
   headers/footers (text in the top/bottom 9% repeating on 30%+ of pages,
   digits ignored, or whose part before or after a separator • · | – —
   repeats, as in "Book title • Chapter title"; parser v2) and lone page
   numbers are dropped; search in the reader skips the text outside the
   remaining blocks; blocks are classified
   (heading by relative size or bold, list item, caption, footnote, reference
   after a "References" heading, figure, equation); heading levels by size;
   each block gets a parent heading and a **stable id** (`ids.rs`: FNV-1a of
   the normalised text + page + repeat count, deliberately not the block's
   position, so a parser change that splits one paragraph does not renumber
   the rest).
7. **Model hook** (`detector.rs`): a `LayoutDetector` trait where a small ONNX
   layout model can plug in behind a cargo feature. Not added in Phase 1:
   the benchmark does not show the rules failing yet (ADR 0016).

In the app, the page text for the visible pages is laid out on demand;
the whole book is analysed in the background the first time it is opened
(pausing during page turns), stored in the `blocks` table with the parser
version, and re-done when `PARSER_VERSION` changes.

## Consequences
- Selection now follows columns; contents fall back to detected headings;
  reading positions and new highlights also store a block id.
- Robustness rules learned from real PDFs: text from fonts without a
  character mapping is dropped (it is control codes, not text); every input
  is handled without panicking (a panic aborts the whole WASM worker; a
  randomized test feeds odd pages to the pipeline).
- Rules have limits: right-to-left scripts are ordered left to right,
  rotated text is kept but appended after the flow, scans have no text (no
  OCR in Phase 1), and very irregular layouts (posters, magazines) may need
  the model hook.
