# 0008 Frame loop, input handling and latency

**Status:** Accepted · M1

## Context
Targets: 60 fps while dragging on a mid-range Android phone, touch-to-movement
under one frame, no dropped frames when the page lands.

## Decision
- **Draw only while something moves.** `requestAnimationFrame` runs while a
  drag or release animation is active and stops at rest. No idle GPU work, no
  battery drain, and idle gaps never count as dropped frames.
- **Pointer Events** for touch, mouse and pen. The host uses
  `touch-action: none` and pointer capture. Each `pointermove` feeds all its
  **coalesced** samples (touch screens sample at 120 to 240 Hz) into a
  velocity tracker.
- **Velocity** is a least-squares slope over the last 60 ms: steady enough for
  flick detection, unlike the difference of the last two samples.
- **Prediction.** At frame time the finger is extrapolated 16 ms ahead (capped
  at 25 ms and 40 px), so the page is drawn where the finger will be when the
  frame reaches the screen. It can be switched off in the demo to compare.
- **Release:** complete if the drag passed 40% of the width (and is not being
  flicked back), or if it is flicked faster than 0.45 px/ms in the turn
  direction. A damped spring (ω = 15, ζ = 0.72) takes over with the finger's
  velocity, so the motion continues seamlessly. Overshoot is reflected back,
  so the page lifts slightly and lands again: a small bounce that reads as
  weight. Taps use a slower spring (ω = 9.5), which lands in about 400 ms.
- **No GPU uploads during a turn.** `setPages()` uploads the bitmaps
  immediately. The engine swaps current/next itself on `turned`, so the first
  frame after a turn needs no new texture. Neighbours are pre-rendered in a
  worker with OffscreenCanvas.
- **Fill rate** is the main cost on phones: the canvas pixel ratio is capped
  at 2 by default (an option), the paper grain is a 128² texture instead of
  per-pixel noise, and the page underneath is one quad.
- **Measurement** (`FrameStats`): fps, frame-time percentiles, dropped frames
  (gap > 1.5 × the measured refresh interval, so 90/120 Hz screens are
  handled), CPU work per frame, and input-to-frame time (newest pointer event
  to the start of the frame that used it).

## Consequences and limits
- "Touch-to-movement under one frame" can only be partly verified from inside
  a web page: we measure our part (event → frame start) and hide one frame with
  prediction. The compositor and display add time that no web API exposes.
  Measuring that needs a high-speed camera on the real device.
- Performance numbers from this repository's CI are meaningless for the
  target: headless Chromium renders WebGL in software (SwiftShader). Real
  numbers come only from the devices listed in docs/m1-device-checklist.md.
- WebGL context loss (common on mobile when the app is backgrounded) is
  handled: resources are rebuilt and the current pages re-uploaded.
