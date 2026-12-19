# 0016 Parser benchmark

**Status:** Accepted · M4

## Decision
`bench/` measures every parser change on real documents:

- **Corpus**: `bench/manifest.json` lists 30 openly available test PDFs from
  the py-pdf sample files, pdf.js, pdfminer.six and pdfplumber test corpora
  (single-column books and theses, two- and three-column papers, slides,
  tables and reports, a transcript, scans, rotated, right-to-left and
  vertical text), pinned to commits and checked by SHA-256, plus the app's
  sample book. The PDFs are downloaded, not committed (several are third-party
  documents used only for testing; licences noted in the manifest).
- **Labels**: `bench/labels/*.json` give, for 12 pages, the start of every
  block in true reading order, written by hand from rendered page images.
  Pages that cannot be labelled are left out (a slide deck whose fonts do not
  render; a page whose fonts have no character mapping).
- **Metrics** (`cargo run -p reader-bench --release`, or `pnpm bench`):
  reading-order accuracy = share of consecutive labelled blocks found in the
  right order (missing labels count as wrong), compared with the order PDF.js
  returns text in; speed of the parser as WebAssembly and natively, and of
  PDF.js extraction; and the **re-anchoring test** from the brief: 30
  highlights per document made on one parse are re-found on another, both
  from the pre-parser text order to the parser, and from the parser to the
  parser with changed thresholds.
- `bench/results/latest.md` is the latest report; `history.csv` keeps one row
  per run so changes can be compared. CI runs the benchmark on every push and
  uploads the report.

## First results (parser version 1)
- Reading order: 12/12 labelled pages fully correct (PDF.js order: 97.1% of
  pairs). The labelled set is too easy to rank parsers; harder pages should
  be added before tuning further.
- Speed: ~800 pages/s as WebAssembly in Node, ~2,200 native, against targets
  of 20 (laptop) and 5 (phone). PDF.js extraction (~90 pages/s in Node) is
  the slower step.
- Re-anchoring: 90.5% of highlights survive a changed parser (most by block
  id). 75.3% of highlights made on the old PDF.js order are re-found, 89.6% of
  single-line ones; the rest span pieces (tables, formulas, figure labels)
  that are no longer adjacent and are kept as orphaned.
