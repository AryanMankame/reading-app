# 0009 Turn modes and fallbacks

**Status:** Accepted · M1

## Decision
- Three modes, chosen in settings: **Curl** (default), **Slide** (the page
  slides off 1:1 with the finger, with an edge shadow) and **None** (a swipe
  or tap switches pages instantly).
- `prefers-reduced-motion: reduce` turns Curl into Slide automatically (it
  follows the setting live). The demo shows the mode actually in use.
- **No WebGL2** (very old browsers, some locked-down webviews): the engine
  falls back to a CSS 3D fold (the page rotates around the spine like a
  card), with the same gestures. The reason is logged and exposed as
  `engine.fallbackReason`, so a shader bug can never hide behind the
  fallback. (In M1 that is how a shader precision mismatch was found: the
  engine had silently fallen back.)
- All modes share the same controller, so gestures, thresholds and events
  (`turned`, `cancelled`, `tap`) behave the same everywhere.

## Consequences
- Paper sound and haptic tick (optional, off by default in the brief) are not
  in M1. Haptics need the Tauri shell (mobile phase); a sound can be added to
  the web build on the `turned` event if wanted.
