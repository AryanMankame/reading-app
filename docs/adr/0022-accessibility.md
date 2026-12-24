# 0022: Reading with a screen reader or the keyboard

**Status:** accepted

**In simple words.** The page is drawn as a picture so that it can curl. A
screen reader cannot read a picture, so the same words are also in the
document, where only assistive technology finds them.

## Decision
- `PageForScreenReaders` holds the text of the visible pages as headings,
  paragraphs and code, from the parser's blocks. Until a new PDF is analysed
  it is the plain text of the page. A page without text says so.
- Page changes are announced ("Page 12 of 40, Chapter 3"). "Previous page" and
  "Next page" buttons exist because a swipe belongs to the screen reader; after
  them the focus is at the top of the new page.
- A panel takes the focus when it opens. Escape closes it and gives the focus
  back to the button that opened it. Keys inside a panel do not turn pages.
- Space presses a button reached with the keyboard. After a mouse click on a
  button it still turns the page, as before.
- Interface sizes are in rem, so the browser's font size setting works;
  `forced-colors` (Windows high contrast) keeps the chosen option visible.
- `axe-core` (a test-only dependency) checks the library, the reader and all
  panels in three themes on every push.

## Limits
- axe-core finds only part of all problems. Nobody has used the app with
  TalkBack or VoiceOver yet; that is in the device checklist.
- Figures without a description in the file are not described. Formulas in
  PDFs are read as loose characters.
- Selecting and highlighting text needs a pointer.
