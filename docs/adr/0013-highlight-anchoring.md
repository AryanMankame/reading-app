# 0013 Highlight anchors that never get lost

**Status:** Accepted · M3

## Context
A highlight must survive the text around it changing: a new parser version
(M4 will change offsets and reading order), or a new edition of the file.
Storing only "page 12, characters 340–372" breaks at the first change.

## Decision
Store several selectors at once, following the W3C Web Annotation model
(`HighlightSelectors` in reader-core, saved as JSON in `highlights.selectors`):

| Selector | What it stores | Robust against |
|---|---|---|
| Block | block id + offsets inside the block (from M4) | re-layout of the page |
| Quote | the exact text + ~32 characters before and after | moved text |
| Position | per page: offsets into the page text + the exact text there | nothing; it is the fast path |
| Rectangles | per page: line rectangles as fractions of the page | needed to draw on PDF pages |

**Re-anchoring** runs when a book opens (`reader/reanchor.ts`, using
`reader_core::find_quote`), per page piece:

0. **Block** (from M4): the block with the stored stable id still holds the
   text at the stored offsets inside it.
1. **Offsets**: the stored offsets still contain exactly the stored text: done.
2. **Exact quote with context**: every exact occurrence on the page is scored
   by how much of the stored prefix/suffix matches around it and how close it
   is to the old position. This picks the right "the model" out of several.
3. **Fuzzy**: an approximate match (Wu-Manber Bitap, up to ~1 error per 8
   characters) on the page and its neighbours. Quotes longer than 64
   characters are matched by their first and last 64 characters.
4. **Orphaned**: kept and listed in the notes panel ("not found in this
   version of the book"), but not drawn. Never deleted.

Moved highlights get new offsets and rectangles and are saved.

**Offsets are UTF-16 code units** on both sides: JavaScript string indices
are UTF-16, and the Rust side takes `&[u16]`, so an offset means the same
thing everywhere (a test covers an emoji before the quote).

Since M4 the exact-quote step also matches when only whitespace differs
(a line break that became a space, a space inside a formula), comparing the
texts with whitespace removed and mapping back to the original offsets.

## Consequences
- With the same file and parser, step 0 or 1 succeeds, so opening a book
  costs one page-text extraction per annotated page.
- Highlights made before the parser (M3, PDF.js text order) move to the
  parser's order on first open via the quote steps.
- The re-anchoring test from the brief is part of the benchmark (ADR 0016).
