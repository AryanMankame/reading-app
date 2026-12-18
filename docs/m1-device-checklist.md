# M1 device checklist: page-turn engine

Open **https://aryanmankame.github.io/reading-app/#/pageturn** on each device.
The overlay at the bottom left shows fps, refresh rate, frame-time p95,
dropped frames, input→frame time and the renderer in use.

Before each run: Settings → **Reset stats**.

## Devices

| Device | Browser | Renderer shown | Drag fps / p95 | Dropped (10 turns) | Notes |
|---|---|---|---|---|---|
| Mid-range Android (Snapdragon 7-series) | Chrome | | | | |
| iPhone | Safari | | | | |
| Laptop | Chrome | | | | |
| Mac | Safari | | | | |

## Feel (tick when it feels right)

- [ ] The corner lifts under the finger the moment you drag, with no visible lag.
- [ ] Bottom corner, top corner and middle of the edge give different folds.
- [ ] The back of the page shows faded, mirrored text.
- [ ] Highlight on the curve, darker inside the fold, shadow on the page below growing as it lifts.
- [ ] Releasing before ~40% falls back; past it, or with a flick, it completes.
- [ ] The page lands with a slight bounce, no stutter.
- [ ] Dragging from the left side brings the previous page back.
- [ ] A tap on the right/left edge turns in about 0.4 s; a tap in the middle opens Settings.
- [ ] Dark paper looks right.
- [ ] With "Reduce motion" turned on in the OS, the mode changes to slide.
- [ ] Rotate the phone: pages re-render at the new size.

## Performance runs

1. Settings → Reset stats, then **Auto-turn ×10**; note the line it prints.
2. Reset stats, then drag pages by hand for ~20 s; note fps, p95 and dropped.
3. If fps < 60: try Pixel ratio cap 1.5 and 1, and Curl segments 24; note which
   setting brings it to 60. That tells us whether the GPU fill rate or the
   vertex work is the limit.
