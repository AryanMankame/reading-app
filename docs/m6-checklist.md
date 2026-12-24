# M6 checklist: search

Checked by tests (`e2e/search.spec.ts`, `SearchIndex.test.ts`, reader-core `search`):
- [x] Books are searchable without having been opened
- [x] Other forms of a word, half-typed words, "quoted words"
- [x] Results show the words marked, the section and page, and open at the passage (PDF and EPUB)
- [x] Going back returns to the same results; reloading a book does not jump again
- [x] In a book: best first, or every place in order; parts of words still found
- [x] Removed and re-parsed books leave nothing behind
- [x] Under 50 ms per keystroke with 200 books (ADR 0020, desktop-class machine)

To check by hand on a real phone:
- [ ] Results keep up with typing
- [ ] Preparing a long PDF does not make the library stutter
