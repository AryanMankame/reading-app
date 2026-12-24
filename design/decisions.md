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
| 2026-12-19 | Three new directions mocked up with the real sample page (design/directions/2026-12-19): A "Gallery" (light, crisp sans, cobalt, floating reader dock), B "Reading room" (deep green + brass, serif display, shelves), C "Night desk" (dark, Plex Sans/Mono, amber, sidebar + table) | Let the user point at a look instead of describing one | **Chose A "Gallery"** |
| 2026-12-19 | User's dislikes of the old look: beige and brown colours; layout felt plain; "the paper is not full screen, it should be full screen" | Asked directly | Avoid warm beige/brown chrome; give the home screen something to look at; the reading surface must fill the screen |
| 2026-12-19 | Full-screen paper: the reader background takes the page's own colour in every theme (no letterbox, no card edge); "Trim margins" (default on) cuts the PDF's empty margins using the parser's block boxes | Interprets "paper should be full screen" both ways: no visible frame, and bigger text on phones | Done |
| 2026-12-19 | Gallery built: cool white/grey UI, ink pill primary, cobalt for progress/state, Geist + Geist Mono (bundled) | User chose A | Done |
| 2026-12-19 | Library adds search (title/author filter), "Continue reading" card and All/Reading/Finished tabs | "Layout felt plain": give the home screen something to look at and do | Done |
| 2026-12-19 | Reader tools move to a floating bottom dock; top bar keeps back, title/chapter, Aa | Mockup A; frees the top, keeps tools near the thumb | Done |
| 2026-12-19 | Reader controls hide 4 s after a book opens unless used | With trimmed, full-screen pages the bars covered text on wide screens | Done |
| 2026-12-19 | Margins are trimmed by default, from the parser's block boxes, one crop per book | Bigger text, true full-screen paper; uniform so text size does not jump | Done; "Full page" in Reading settings |
| 2026-12-19 | Sort and grid/list move into the Display menu on phones under 560px | They overflowed the tabs row | Done |
| 2026-12-21 | Reading setting: "Turn left" (current) or "Swipe up" (Shorts-style, one page, slides vertically); "Scroll" (continuous) comes next | User asked for a scroll-up option for people used to Shorts; chose both paged and continuous | Swipe up done |
| 2026-12-21 | Swipe up reuses the page engine: the finger's coordinates are turned a quarter, direction comes from the swipe's motion; Curl falls back to Slide; one page across | Smallest change to proven code | Done |
| 2026-12-23 | Scroll mode: one continuous column, native scrolling, hairline between pages, column capped at 820px on wide screens; bars hide as soon as you scroll | User asked for both Swipe up and continuous Scroll | Done |
| 2026-12-23 | EPUB pages set in Literata by default (Geist as the sans choice), 19px, lines at most about 70 letters, ragged right; settings: text size, font, spacing, margins, shown only for EPUBs | User approved M5 with Literata | Done |
| 2026-12-23 | Following a link shows a "Back to page N" pill until used | A footnote must not cost the reader their place | Done |
| 2026-12-23 | "Import PDF" becomes "Import book"; the PDF/EPUB filter shows only when the library has both | A filter with one choice is noise | Done |
| 2026-12-24 | One search field in the library: matching titles first, then "Inside your books" with up to three passages per book and "More in this book" | One place to look; a long book must not fill the list | Done, not yet seen by the user |
| 2026-12-24 | Reader search shows "Best" (ranked) or "In order"; search marks are #ffe066 everywhere | The brief asks for ranking; reading order is still what "find" is used for | Done, not yet seen by the user |
| 2026-12-24 | Sizes of interface text are in rem (1rem = 15px at the default setting), never px | People who set larger text must get it | Done; rule for new styles |
| 2026-12-24 | New version: one line with an Update button in the library, never inside a book | Reading is not interrupted | Done, not yet seen by the user |
| 2026-12-24 | App icon and tab icon: white page with a cobalt corner on ink, the library's mark | The old icon was the rejected brown look | Done, not yet seen by the user |
| 2026-12-24 | Performance numbers sit behind Aa, Advanced | Needed for testing on phones, noise for everybody else | Done |
