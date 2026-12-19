# Critique — after the UI upgrade, 2026-12-19

Same scope and method as [the first audit](2026-12-19-full-app.md): a
production build captured at 390×844, 834×1112 and 1280×800 in light, dark
and sepia, plus 320×640; touch emulated below 1000px. Before/after sheets in
`2026-12-19-after-upgrade/`. No console errors in any state. 27 browser
tests, 89 unit tests, 63 core tests pass.

## Scores (before → after)

| Dimension | Before | After | What moved it |
|---|---|---|---|
| Hierarchy | 6 | 7.5 | One filled action per view; title + chapter in the reader bar |
| Layout & spacing | 6 | 7.5 | One library toolbar row; one panel pattern; footer on the content edge |
| Typography | 6 | 7 | Sentence case; serif empty-state heading; 16px fields on touch; system-check styles no longer leak |
| Color & contrast | 6 | 8 | Every measured pair passes (sepia muted 4.75:1, field borders 3:1, danger text in dark 6.6:1) |
| Affordance & states | 5 | 7.5 | Page number is a field; drawn icons; raised segmented thumb; book menu |
| Accessibility | 5 | 7.5 | 44px touch targets; reduced motion; tab ARIA fixed; tap-out and Escape close panels |
| Motion | 6 | 7.5 | Enter transitions with purpose and origin; press feedback; gated |
| Coherence / originality | 6 | 7 | One icon language, one accent meaning, one sheet pattern |
| **Overall** | **5.8** | **7.4** | |

## Findings status

| # | Finding | Status |
|---|---|---|
| 1 | Go to page hidden behind a dialog | Fixed: page field in the bottom bar (G focuses it) |
| 2 | Unicode glyph icons | Fixed: `app/icons.tsx` |
| 3 | Sepia muted contrast | Fixed: #6a5a43 |
| 4 | Touch targets < 44px | Fixed on coarse pointers |
| 5 | Library toolbar overload | Fixed: sort + view; theme in Display menu; filter hidden until M5 |
| 6 | Accent fill meant three things | Fixed: raised thumb for selection |
| 7 | Two primaries in empty state | Fixed |
| 8 | Dev links on home screen | Fixed: under Diagnostics |
| 9 | Delete on the cover | Fixed: book "More" menu |
| 10 | Panels in different places | Fixed: one sheet pattern + scrim |
| 11 | Search snippets show running headers | Fixed: search skips text outside parsed blocks; parser v2 also catches "Book • Chapter" headers |
| 12 | Controls barely bounded | Fixed: `--rule-strong`, recessed tracks |
| 13 | No reduced motion | Corrected: the engine already turned Curl into Slide (ADR 0009); CSS now gated too, and settings explain it |
| 14 | Uppercase micro-labels | Fixed (the cause was the system-check stylesheet's global `h2`) |
| 15 | Swatches differ | Fixed: marker swatches everywhere; quotes shown as marked |
| 16 | Wide library alignment, small covers | Fixed |
| 17 | Phone title truncation | Better (bookmark moved to the bottom bar); still short at 320px |
| 18 | No transitions | Fixed (enter only, see below) |
| 19 | Spread runs under the bars | Kept on purpose: the bars hide on the first turn; full-size pages win (decisions.md) |
| 20 | Keyboard paragraph | Fixed: "Gestures and keys" disclosure |

## Still open
- Panels and menus leave instantly (they unmount); an exit fade needs them to stay mounted briefly.
- Panels other than search do not move focus into themselves (they act as disclosures from their button).
- The type scale is written down (style lock) but not yet CSS tokens.
- The page field and a phone's on-screen keyboard: check on real devices in the Tauri phase.
- The "notes" (pencil) and "note" (sticky) icons are close in meaning; watch for confusion.
