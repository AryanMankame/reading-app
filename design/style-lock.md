# Style lock — Reader ("Gallery")

Status: **binding** since 2026-12-19. The user chose direction A "Gallery"
from three mockups (design/directions/2026-12-19) after rejecting the
earlier warm "paper and ink" look. Change only with the user's approval,
in the same commit as the code.

## Direction
A light, crisp, modern reading tool. The interface is quiet cool white and
grey; the **books bring the colour** (covers, the page itself). In the
reader the **paper fills the screen**: no frame, no letterbox, controls
float over it and get out of the way.

What the user disliked and must not come back: beige and brown chrome,
a plain or empty-feeling home screen, a page that sits small inside the
screen.

## Color roles (`apps/app/src/app/app.css`)

| Role | Light | Sepia | Dark | Use |
|---|---|---|---|---|
| `--bg` | #f7f7f5 | #f3ede1 | #0f0f10 | App background (library) |
| `--surface` | #ffffff | #faf6ee | #18181a | Cards, panels, fields |
| `--surface-2` | #efefec | #ebe4d6 | #232326 | Tracks, wells, hover |
| `--raised` | #ffffff | #fffdf8 | #2c2c30 | Selected segment thumb |
| `--ink` | #0f0f10 | #2b261f | #ededef | Text |
| `--muted` | #6b6b70 | #6e6558 | #9c9ca3 | Secondary text (≥ 4.6:1) |
| `--rule` | #e6e6e2 | #e2d9c8 | #2a2a2e | Separators (structure only) |
| `--rule-strong` | #8e8e93 | #968b78 | #6a6a70 | Borders that identify a control (≥ 3:1) |
| `--accent` / `--accent-ink` | #3346ff / #fff | #3346ff / #fff | #8b98ff / #0f0f10 | Progress, focus, links, "on" states (cobalt) |
| `--primary` / `--primary-ink` | #0f0f10 / #fff | #2b261f / #faf6ee | #ededef / #0f0f10 | The one primary action (ink pill) |
| `--danger` / `--danger-ink` | #d12f2f / #fff | #b8322a / #fff | #ff7b72 / #0f0f10 | Destructive |
| `--paper` | #ffffff | #f4ecd8 | #21201f | The reading surface = a page's colour in the theme |

Rules: cobalt means progress and state, never a fill for big areas; the
primary action is an ink pill; only one per view. The reader background is
exactly the page colour after the theme filter (`LOOKS` in ReaderScreen:
white, `vec3(0.957, 0.925, 0.847)`, `vec3(0.13, 0.126, 0.12)`), with no grain.
Highlight colours stay content: marker #ffe066 #a9e5a0 #a5d8ff #ffb3d9
#d0bfff, ink #d9a400 #2f9e44 #1c7ed6 #d6336c #7048e8.

## Type
- Geist Variable (interface and display) and Geist Mono Variable (page
  numbers, counts), bundled via @fontsource-variable (OFL), so offline works.
- Scale: 12.5–13 (meta, labels) · 14 (secondary) · 15 (base) · 16 (fields on
  touch, quotes) · 17 (wordmark) · 22 (resume title) · clamp(36–46) library
  title at 650, −0.04em. Display sizes ≥ 22px get −0.02 to −0.04em.
- Sentence case everywhere; no uppercase labels.
- Book page text is the PDF's own; note quotes use the serif stack at 16/1.5.

## Shape, depth, size
- Pills (999px) for buttons, search, dock, page field; 10–11 for selects
  and segmented tracks; 16–20 for cards, panels, popovers; 24 empty state;
  5 covers.
- Covers carry depth (hairline + soft long shadow, lift on hover); cards use
  a hairline border; floating controls (dock, panels) use blur + shadow.
- Targets: 40 on fine pointers, 44 on coarse.

## Components
- **Library top bar**: mark (a page with its corner turning) + "Reader",
  centred search (own row on phones), Display (Aa), Import PDF pill.
- **Continue reading card**: cover, title, author, cobalt bar, mono
  "Page n of N · p%", Resume (hidden on phones; the card links).
- **Tabs**: All / Reading / Finished with counts; ink underline.
- **Reader top bar**: back · centred title + chapter · Aa (settings).
- **Dock**: floating pill at the bottom: contents, search, notes,
  bookmark | page field "n / N".
- **Progress**: hairline on the bottom edge while reading; a slider while
  the controls show.
- **Panels**: from the dock they rise above it (centred, 440 wide on wide
  screens); settings drop from Aa (top right). Scrim behind; tap out closes.
- **Trim margins**: on by default; one crop per book from parsed content.

## Motion
Tokens unchanged: `--ease-out` cubic-bezier(0.23, 1, 0.32, 1), `--ease-in-out`
cubic-bezier(0.77, 0, 0.175, 1); 120 / 160 / 220ms. Bars fade and slide
220ms; the controls hide 4 s after a book opens unless used; panels rise
8px from the dock or drop 6px from Aa; covers lift 3px on hover; press
scale 0.97. Reduced motion keeps fades only.

## Voice
Plain, short, sentence case, typographic punctuation (… “ ” – —).

## EPUB pages
- Reading fonts: Literata Variable (default), Geist Variable; code in Geist
  Mono at 0.8. Sizes 14 to 32, default 19. Spacing 1.35 / 1.55 / 1.8.
- Headings 650, 1.7 / 1.42 / 1.22 / 1.1 of the text; captions and notes
  0.86 in #4a4a4d; links #2438d6; code on #f3f3f1; table rules #c9c9c5.
  Drawn dark on white; themes recolour the page as they do PDFs.

## Search results
- "Inside your books": 22/650 title, column at most 760px; per book a 15/600
  name, then passages: meta line 13 muted (place in mono, then section), text
  15/1.5, hover `--surface-2` radius 12. Marks #ffe066 with #0f0f10 text in
  every theme.
