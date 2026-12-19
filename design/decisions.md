# Design decisions

Margo appends every design decision here with the date, what was decided,
why, and the user's verdict (accepted / rejected / changed). Rejected ideas
are never proposed again unless the user brings them back.

| Date | Decision | Why | User verdict |
|---|---|---|---|
| 2026-12-19 | Margo set up as the project's UI expert; current visual system recorded as a provisional style lock | User asked for an expert that follows curated design-skill rules and learns from feedback | Requested by user |
| 2026-12-19 | "Go to page" becomes a direct page-number entry (instead of a dialog) | User request, ahead of M5 | Requested by user; done |
| 2026-12-19 | First audit (overall 5.8/10); 20 findings and a 7-step plan proposed in critiques/2026-12-19-full-app.md | Baseline before UI upgrade | Accepted ("Fix the ui") |
| 2026-12-19 | Page number is a field in the bottom bar ("[12] of 40"); chapter moves under the book title; bookmark moves next to the page number | Direct entry, scrubber gets the bar's width, title gets room on phones | Done in the upgrade |
| 2026-12-19 | Leaving the page field after changing it also jumps | Phone number pads often have no Enter key | Done |
| 2026-12-19 | Drawn SVG icon set instead of Unicode glyphs; "Aa"-style type icon kept for display settings | Consistent size and weight on every OS | Done |
| 2026-12-19 | Accent fills only the primary action; selection is a raised thumb in a recessed track | One colour, one meaning | Done |
| 2026-12-19 | Theme moves out of the library toolbar into a Display menu (type icon) | Hick: 11 controls before the first book | Done |
| 2026-12-19 | Delete lives in a per-book "More" menu (one item for now) | Keep a destructive action off the cover a thumb taps to open | Done; one-item menu accepted as room for later actions |
| 2026-12-19 | Notes list shows each quote the way it is marked (highlighter / underline / strike) instead of a coloured side bar | Mirrors the page; removes the "coloured left border" pattern | Done |
| 2026-12-19 | Panels: one sheet pattern (right on wide, full width on phones) with a tap-out scrim | Spatial consistency; tap outside must not turn the page | Done |
| 2026-12-19 | Search skips text outside parsed blocks; parser v2 detects "Book • Chapter" running headers by their repeating part | Snippets showed running headers | Done; benchmark unchanged (reading order 100%) |
| 2026-12-19 | Reader bars keep overlaying the pages (pages are not shrunk to fit between them) | Bars hide on the first page turn; full-size pages matter more than an always-visible running head | Kept on purpose |
| 2026-12-19 | Reduced motion: keep the engine rule (Curl becomes Slide) and say so in reading settings | The first audit missed that the engine already did this | Done |
| 2026-12-19 | Enter transitions only; panels and menus leave instantly | Exits would need delayed unmounting; instant exits are fast and honest | Open for later |
| 2026-12-19 | **User did not like the look after the upgrade** ("I myself didn't like it"): the warm "paper and ink" direction (beige, brick red, serif titles) is rejected as a whole; mode becomes Redesign · Overhaul | The polish fixed craft, not taste; the direction itself was wrong for the user | Rejected; do not propose paper-and-ink again |
| 2026-12-19 | Three new directions mocked up with the real sample page (design/directions/2026-12-19): A "Gallery" (light, crisp sans, cobalt, floating reader dock), B "Reading room" (deep green + brass, serif display, shelves), C "Night desk" (dark, Plex Sans/Mono, amber, sidebar + table) | Let the user point at a look instead of describing one | Awaiting choice |
