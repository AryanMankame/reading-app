# 0017: Reading modes: turn left, swipe up, scroll

**Status:** accepted

Readers used to Shorts expect to move upwards; others like the page curl.
One setting (`flow`) picks the mode; the rest of the reader is shared.

- **Turn left / Swipe up** use the page-turn engine. Swipe up feeds it
  coordinates turned a quarter and slides along y.
- **Scroll** is a separate `ScrollView`: native scrolling (momentum and
  overscroll as on the rest of the device), pages at fixed offsets from
  `scrollLayout.ts`, canvases only for visible pages and one either side.
- **Shared geometry.** `viewRects()` says where each page is on screen in
  every mode; selection, highlights, search and zoom depend only on it.
- **Theme colours** are blended into each page's canvas once, matching
  `common.glsl`, so scrolling needs no live CSS filter.
- **Scroll or select?** The browser scrolls (`touch-action: pan-y`) unless
  a long press started a selection; then `touchmove` is cancelled.
- The current page is the one crossing the middle of the window; a layout
  change (trimming, rotation) keeps the spot at the top. Only the page is
  saved, so reopening a book returns to the top of that page.
- Screen-sized key steps are animated here: the browser's smooth scroll
  cannot be stopped reliably, and a jump during it landed pixels off.
