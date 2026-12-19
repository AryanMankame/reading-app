# Style lock — Reader

Status: **superseded** — the user did not like this direction (2026-12-19).
It describes the app as it is until a new direction is chosen and built;
see design/directions/2026-12-19 and decisions.md.

## Direction
Editorial "paper and ink": a quiet reading tool. Warm paper surfaces, dark
ink, one restrained accent, serif for reading and titles, system sans for
interface. Motion is reserved; the page curl is the signature.

## Color roles (`apps/app/src/app/app.css`)

| Role | Light | Sepia | Dark | Use |
|---|---|---|---|---|
| `--bg` | #eee8dc | #e4d9c0 | #121110 | Page background |
| `--surface` | #fbf8f2 | #f4ecd8 | #1d1b18 | Panels, cards, fields |
| `--surface-2` | #f3ede2 | #ebe0c7 | #27241f | Hover, recessed tracks |
| `--raised` | #ffffff | #fbf7ee | #3b362e | Selected segment thumb |
| `--ink` | #29241e | #3a2d1e | #e8e0d2 | Text |
| `--muted` | #6c6255 | #6a5a43 | #a3998a | Secondary text (≥4.5:1 on bg and surface-2) |
| `--rule` | #dcd2c1 | #d3c4a3 | #36322b | Separators, card edges (structure only) |
| `--rule-strong` | #968770 | #8e7d5f | #726a5c | Borders that identify a control (≥3:1) |
| `--accent` | #8f3a2c | #8a4b25 | #e3907a | The one primary action; links; "on" state of the bookmark |
| `--accent-ink` | #fff | #fff | #1b1a18 | Text on accent |
| `--danger` / `--danger-ink` | #b23b2e / #fff | #a5402a / #fff | #ef7f71 / #1b1a18 | Destructive |

Rules: the accent **fills** only the primary action of a view. Selection
state is a raised thumb, not a fill. Highlight colours are content: marker
#ffe066 #a9e5a0 #a5d8ff #ffb3d9 #d0bfff (fills, swatches), ink #d9a400
#2f9e44 #1c7ed6 #d6336c #7048e8 (lines); text on a marker is #1d1a16 in
every theme.

## Type
- Display and titles: 'Iowan Old Style', Charter, Georgia, serif — 600,
  −0.01 to −0.015em tracking at ≥ 24px. Note quotes use it at 16px/1.5.
- Interface: system sans, 15px/1.45 base.
- Scale: 12 (pills) · 13 (meta, section labels, small links) · 14 (control
  labels, help) · 15 (base) · 16 (quotes; every field on touch, so iOS does
  not zoom) · 24 (empty-state heading) · clamp(28–36) (library title).
- Section labels: sentence case, 13px, 600, `--muted`. No uppercase labels.
- Changing numbers use `tabular-nums` (page field, counters).

## Icons (`app/icons.tsx`)
Drawn for the app: 24-unit grid, 1.6 stroke, round caps and joins,
`currentColor`, 20px in bars, 18px in menus. Decorative (`aria-hidden`);
the button carries the name. No emoji or Unicode glyphs as icons.

## Shape, depth, size
- Radius: 8 fields, 9–10 controls, 12 segmented tracks, 14 panels and
  popovers, 16 drop zone, 6 covers, 999 pills/chips.
- Depth: shadows for things that float (panels, popovers, menus, covers);
  borders for structure.
- Targets: 40px on fine pointers, 44px on coarse pointers.

## Components
- **Segmented control**: recessed track (`--surface-2`, 1px `--rule`), raised
  thumb for the chosen option (`--raised`, ink, 600, hairline + 1px shadow).
- **Panel**: sheet under the top bar; right-aligned 400px from 640px wide,
  full width below; light scrim behind closes it.
- **Popover / menu**: anchored under its button, right-aligned; Escape or a
  pointer outside closes (`app/useDismiss.ts`).
- **Page field**: bordered numeric field + "of N"; Enter or leaving jumps,
  Escape reverts.

## Motion
- Tokens: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (enter/exit),
  `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` (on-screen movement);
  `--dur-press` 120ms, `--dur-fast` 160ms, `--dur-panel` 220ms.
- Enter with `@starting-style`: panels translateY(−6px) scale(0.98) from top
  right; popovers translateY(−4px) scale(0.97); selection menu scale(0.96)
  from the selection; dialogs scale(0.97); toasts translateY(8px).
- Press: scale(0.97). Hover colour: 160ms ease, hover-capable pointers only.
- Reduced motion: fades stay, movement and press scale go; the engine turns
  Curl into Slide (docs/adr/0009).
- Never animate keyboard-driven page turns beyond the engine's own turn.

## Voice
Plain, short, helpful; sentence case; typographic punctuation (… “ ” – —).
