# 0018: EPUB: own parser, and how a page becomes a texture

**Status:** parser accepted; texture choice proposed (way B)

## Parser
`reader-core/src/epub` reads the zip and XHTML into `EpubBlock`s: the same
kinds and id scheme as PDF blocks (chapter in place of page), plus tables,
code, inline marks and images. Blocks have no page or position; those
depend on screen and text size.

- `miniz_oxide` inflates and `quick-xml` tokenises; zip directory, tree,
  CSS subset and block building are ours.
- We keep meaning (bold, italic, code, centred, hidden), not publishers'
  fonts, colours or sizes.
- Scripts are skipped, references cannot leave the book, unpacked size is
  capped. DRM and fixed layout give a clear message.
- MathML becomes plain text for now.

## Page textures: two ways, measured
The page engine needs bitmaps. `bench/epub-texture` draws the same blocks
both ways (342x760 pt page, 2x, Geist 18, headless Chromium).

- **A.** The browser lays out HTML; a page is an SVG `<foreignObject>`.
- **B.** Our own line breaking; canvas `fillText`.

| Median per page | A, laptop | B, laptop | A, 4x slower CPU | B, 4x slower CPU |
|---|---|---|---|---|
| Draw, Moby-Dick | 6.3 ms | 2.8 ms | 34.5 ms | 12.1 ms |
| Draw, Linear Algebra | 8.2 ms | 1.8 ms | 47.6 ms | 11.8 ms |
| Find every letter, Moby-Dick | 2.9 ms | 1.5 ms | 18.5 ms | 5.7 ms |
| Find every letter, Linear Algebra | 8.5 ms | 0.4 ms | 43.5 ms | 3.8 ms |
| Page breaks per 100k characters | 22-40 ms | 11-25 ms | 126-130 ms | 87-95 ms |

- Text looks equally sharp: both use the browser's font renderer.
- An `ImageBitmap` of a `<foreignObject>` is tainted: WebGL refuses it with
  a SecurityError, for data and blob URLs. A data-URL `<img>` is accepted
  directly, so A needs a detour the timings above leave out.
- A must embed every font in every page's SVG and needs the main thread.
  B can run in a worker.
- A gets tables, right-to-left text and justification from the browser; in
  B they are our work. B draws each word shaped by the browser, so Arabic
  letters join, but we must order the words.

Limits: Chromium only (Safari and Firefox were not measured); A was given
60k characters at a time, B whole books.

**Proposal: B.** Faster, works with our bitmaps, and we know where every
letter is, which selection and highlights depend on.
