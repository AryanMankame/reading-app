# 0012 Two-page spread and page themes

**Status:** Accepted · M2

## Two-page spread
- The reader chooses **one page** or **two** ("Auto" picks two when the
  screen is wider than about 1.6 page widths per height and at least 700 px
  wide; the user can force either).
- Spreads pair pages (1,2), (3,4)… The spine is in the middle.
- **Forward:** the right page lifts and curls over the spine. Its back shows
  the next left page (as a real leaf would), the next right page is revealed
  underneath, and the left page receives the landing flap's shadow.
- **Backward:** the left page does the same towards the right. Instead of a
  second copy of the curl maths, the engine mirrors the coordinate frame at
  the spine (`flip`), so the same solver and shaders serve both directions.
  Texture coordinates are mirrored accordingly.
- In a spread the landing is visible, so the release spring's small bounce
  is kept; in single-page layout the turned page is off-screen and the
  animation ends on arrival.

## Page themes (light, sepia, dark)
- Applied in the shaders to any page image, so the engine stays
  document-agnostic and no page is re-rendered when the theme changes.
- **Sepia** maps black..white to brown ink..cream paper per channel.
- **Dark** converts to YIQ, flips only the brightness (Y) and keeps the
  colour (I, Q). A plain invert would turn a red figure cyan; this keeps it
  red while white paper becomes dark and black ink becomes light. Contrast
  is softened (paper 0.13, ink 0.86).
- The zoom view and the CSS fallback use the closest CSS filter.
