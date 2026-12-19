# M4 checklist: document parser

Open **https://aryanmankame.github.io/reading-app/** and import a few PDFs:
a two-column research paper, a book, something with tables or formulas.

- [ ] On first opening, "Analysing layout… %" appears at the bottom left and disappears when done; reading and turning pages stay smooth meanwhile.
- [ ] Reopen the book: no analysis this time.
- [ ] Two-column paper: select from the bottom of the left column to the top of the right column; only those words are selected (not the whole middle of the page).
- [ ] Search snippets of a two-column paper read in sentence order.
- [ ] A PDF without its own table of contents: ☰ shows headings found in the text and jumps to them.
- [ ] Highlights made before this update still appear on the right words.
- [ ] Very long book (500+ pages): analysis finishes in the background; note how long: ____

Developers: `pnpm bench` runs the parser benchmark (bench/results/latest.md).
