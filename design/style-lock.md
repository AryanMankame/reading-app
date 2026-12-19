# Style lock — Reader

Status: **provisional** (recorded from the app as built through M4, before
Margo's first audit). Margo proposes changes in her critique; once the user
approves a direction, this file is updated and becomes binding.

## Direction
Editorial "paper and ink": a quiet reading tool. Warm paper surfaces, dark
ink, one restrained accent, serif for reading and titles, system sans for
interface. Motion is reserved; the page curl is the signature.

## Color roles (app/app.css)

| Role | Light | Sepia | Dark |
|---|---|---|---|
| `--bg` page background | #eee8dc | #e4d9c0 | #121110 |
| `--surface` panels, cards | #fbf8f2 | #f4ecd8 | #1d1b18 |
| `--surface-2` hover, wells | #f3ede2 | #ebe0c7 | #27241f |
| `--ink` text | #29241e | #3a2d1e | #e8e0d2 |
| `--muted` secondary text | #6c6255 | #76664e | #a3998a |
| `--rule` borders, separators | #dcd2c1 | #d3c4a3 | #36322b |
| `--accent` the one accent | #8f3a2c | #8a4b25 | #e3907a |
| `--danger` destructive | #b23b2e | #a5402a | #ef7f71 |

Highlight colors (content, not chrome): marker yellow #ffe066, green #a9e5a0,
blue #a5d8ff, pink #ffb3d9, purple #d0bfff; ink variants for lines and chips.

## Type
- Display / titles: 'Iowan Old Style', Charter, Georgia, serif — 600.
- Interface: system sans (ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto).
- Reading surfaces show the book's own fonts (PDF pages are images).
- Scale: not yet formalised (sizes are ad hoc: 12–14px UI, 15px base,
  clamp() titles). **To define in the first audit.**

## Shape and depth
- Radius: 10px controls, 14px panels/dialogs, 6px covers, 999px pills.
- Depth: soft shadows on panels and covers; borders for structure.

## Motion tokens
Not yet defined. Planned: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`,
`--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`, durations 120 / 180 / 240 / 320ms.
Existing: page-turn engine (springs, see docs/adr/0007-0008), toolbar fade 200ms.

## Voice
Plain, short, helpful; sentence case; typographic punctuation.
