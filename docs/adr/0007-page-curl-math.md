# 0007 Page-curl geometry: paper wrapped around a cylinder

**Status:** Accepted · M1

## Context
The signature feature is a page that bends like real paper under the finger.
Real paper bends but does not stretch, it stays attached at the spine, and the
point you hold stays under your finger. We need a model that is exact about
those three things, cheap enough to evaluate per vertex at 60 fps on a phone,
and simple enough to explain.

## Decision
The cylinder model, implemented once in `src/pageturn/curl.ts` (tested) and
mirrored line by line in `renderers/shaders/sheet.vert.glsl`.

```
          side view, looking along the fold axis
                      ___
                    /     \        θ = s / r  (arc length = radius × angle)
   flat paper      |   A   |  ←  the part past the axis wraps around a
  ─────────────────┘       |      cylinder of radius r, then lies flat,
                   ←───────┘      upside down, at height 2r
        s ≤ 0        0 < s ≤ πr        s > πr
```

1. **Mapping.** For a paper point X at signed distance `s = (X − A)·n` from
   the axis (n points into the lifted part):
   `s ≤ 0` stays; `0 < s ≤ πr` goes to angle `θ = s/r`, position
   `foot + n·r·sin θ`, height `r(1 − cos θ)`; `s > πr` lies flat at height
   `2r`, at `foot − n·(s − πr)`. Distances along the paper are preserved
   exactly, so nothing stretches (a unit test walks along the paper and checks
   this).
2. **Fold from grab point and finger.** The fold axis is perpendicular to
   the drag, `n = (G − P)/|G − P|`, placed so G lands under the finger P. If
   G went over the top, `s_g = (D + πr)/2` (closed form). If it is still on
   the cylinder, `s_g − r·sin(s_g/r) = D` is solved by Newton's method with a
   bisection fallback (the function only increases, so there is exactly one
   root).
3. **Grab at a corner.** G is the page corner nearest the touch. If G were
   inside the page, everything beyond it would flip over as soon as the drag
   started (a visible jump; the tests caught this). The corner moves 1:1 with
   the finger. A `tilt` factor makes the grab height matter: near a corner the
   fold may lean freely (diagonal fold); near the middle of the edge it is
   held vertical (the whole edge lifts together).
4. **Radius follows the turn.** `r = W·(rMin + (rMax − rMin)·sin(π·progress))`:
   a tight bend as the page leaves, a loose curl mid-turn, flat as it lands.
5. **The spine stays down.** (a) The finger is kept within reach of each spine
   corner (paper cannot stretch past its own length). (b) A round curl reaches
   πr/2 further than a sharp fold; if that would lift the spine, the radius is
   reduced (bisection) until it doesn't, which is how paper creases near the
   binding.

### Rendering details that follow from the model
- **Mesh aligned with the fold.** A square grid makes the curl's outline
  zigzag on diagonal folds (stair-steps the size of a grid cell). Instead the
  mesh is a strip whose columns sit at fixed distances from the axis: one
  column for the flat part, 48 around the cylinder, one for the flap. The
  outline is then always a mesh line, and the whole page is about 100
  vertices. The strip covers the page's bounding box in fold coordinates; the
  fragment shader cuts it to the page with a one-pixel soft edge.
- **Back side for free.** The back samples the same paper point as the front.
  Seen from behind, it is mirrored automatically, then faded towards a paper
  tint (`backShowThrough`), like thin paper.
- **Lighting** uses the analytic normal `(−sin θ·n, cos θ)`: diffuse light
  normalised so flat paper keeps its true colour, a soft highlight on the
  curve, and the inside of the curl darkens as it turns away from the light.
- **Shadows without a shadow map.** The page underneath darkens beyond the
  roll (`s − r`), wider and darker as the page lifts. The flap's shadow on the
  flat part uses the fact that the flap is the mirror image of the paper
  beyond the cylinder across the line `s = πr/2`: a point is near the flap's
  edge exactly when its mirror image is near the page's edge.

## Consequences
- One CPU solve per frame (a few dozen flops) and two draw calls.
- The curl is a cylinder, not a cone, so a corner fold has a constant radius
  along the fold. A cone gives a slightly more "pinched" corner; it is a
  contained change in curl.ts and the vertex shader if we want it later.
- Physics constants (radii, spring, thresholds) are options with live sliders
  in the demo so they can be tuned by feel on a real phone.
