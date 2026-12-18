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

## Consequences
- With the same file (same hash) step 1 always succeeds, so opening a book
  costs one page-text extraction per annotated page.
- M4 adds the block selector as step 0 and the test from the brief:
  re-parse the benchmark books with a changed parser and report the share
  of highlights re-found.
