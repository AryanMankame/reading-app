/**
 * The page-curl geometry, in plain TypeScript.
 *
 * The vertex shader (renderers/shaders/sheet.vert.glsl) runs exactly the same
 * mapping on the GPU. This file is the readable, unit-tested reference for it,
 * and the engine uses it on the CPU to compute the per-frame uniforms.
 * docs/adr/0007-page-curl-math.md explains the model with diagrams.
 *
 * Coordinates: page pixels, origin at the top-left of the page, x to the
 * right, y down, z towards the viewer. The spine (the edge the page is bound
 * at) is the line x = 0.
 *
 * ## The model: paper wrapped around a cylinder
 *
 * Imagine a pencil lying on the page. Lift the part of the page on one side
 * of the pencil and wrap it around the pencil. The pencil is a cylinder of
 * radius r whose axis lies in the page; `n` is the unit vector, in the page
 * plane, perpendicular to the axis, pointing into the part that is lifted.
 *
 * For a point X of the paper, let s = (X - A)·n be its signed distance from
 * the axis (A is any point on the axis):
 *
 *   s <= 0        the point is not lifted: it stays where it is.
 *   0 < s <= πr   it is wrapped around the cylinder. The angle around the
 *                 cylinder is θ = s / r (arc length = radius × angle, so the
 *                 paper does not stretch). Position:
 *                   xy = foot + n · r·sin θ,   z = r · (1 − cos θ)
 *                 where foot = X − n·s is the point straight below on the axis.
 *   s > πr        it has gone all the way over the top (θ = π) and now lies
 *                 flat, upside down, at height 2r, heading back:
 *                   xy = foot − n · (s − πr),  z = 2r
 *
 * ## Where the cylinder goes: from the grab point and the finger
 *
 * The user grabbed the paper at point G and the finger is now at P. The fold
 * must be placed so that G lands exactly under the finger. By symmetry the
 * axis is perpendicular to the drag, so n = (G − P) / |G − P|. Let
 * D = |G − P| and let s_g be G's distance past the axis. Then:
 *
 *   If G went over the top (s_g > πr), G moves back by s_g + (s_g − πr):
 *       D = 2·s_g − πr      →   s_g = (D + πr) / 2
 *   If G is still on the cylinder, it sits at r·sin(s_g/r) past the axis:
 *       D = s_g − r·sin(s_g / r)
 *     which has no closed form; we solve it with a few Newton steps (the left
 *     side always increases with s_g, so there is exactly one answer).
 *
 * Then A = G − n·s_g. Different grab points give different folds for free:
 * grabbing the bottom corner and dragging left and up gives a diagonal fold;
 * grabbing the middle of the edge and dragging straight left gives a
 * vertical one.
 *
 * ## The radius changes during the turn
 *
 * Real paper has a tight bend when you first lift it, a loose round curl in
 * the middle of a turn, and flattens again as it lands. We use
 *   r = W · (rMin + (rMax − rMin) · sin(π · progress)),  progress = D / (2·G.x)
 * where progress goes from 0 (flat) to 1 (fully turned over the spine).
 *
 * ## Grab at a corner, steer the fold angle
 *
 * The grab point G is always a page corner (the engine picks the one nearest
 * the touch and moves the finger by the same offset, so the paper still moves
 * 1:1 with the finger). If G were inside the page, everything beyond it would
 * flip over the moment the drag started, which looks like a glitch.
 * `tilt` (0..1) limits how far the fold may lean: 1 near a corner (a free
 * diagonal fold), 0 near the middle of the edge (the whole edge lifts
 * together, so the fold stays parallel to the spine). With a limited tilt the
 * grab point follows the finger's component along n.
 *
 * ## The page is bound at the spine
 *
 * The spine edge (x = 0) must never lift, or the page would tear out.
 *   1. The finger is kept within reach: paper cannot stretch, so the distance
 *      from each spine corner to the grab point (on the paper) is the farthest
 *      that grab point can be from that corner. `constrainFinger` pulls P back
 *      onto that circle when the finger goes further. For a sharp fold (r→0)
 *      this alone keeps the spine flat.
 *   2. A round curl reaches a little further than a sharp fold (its axis sits
 *      πr/2 further back). When that would lift the spine, the radius is
 *      reduced until it doesn't: near the binding the paper creases tightly,
 *      as real paper does. The grab point stays exactly under the finger.
 */
import type { PageSize, PhysicsOptions, Vec2 } from './types';

export interface CurlState {
  /** A point on the cylinder axis, in page pixels. */
  axis: Vec2;
  /** Unit vector in the page plane, perpendicular to the axis, pointing into the lifted part. */
  n: Vec2;
  /** Cylinder radius in pixels. */
  r: number;
  /** 0 = page flat, 1 = page fully turned over the spine. */
  progress: number;
  /** Where the grab point is drawn (the finger, after the spine and tilt limits). */
  finger: Vec2;
}

export interface CurledPoint {
  x: number;
  y: number;
  z: number;
  /** Angle around the cylinder: 0 = flat, π = upside down. */
  theta: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Curl radius in pixels for drag distance D on a page of width W. */
export function curlRadius(
  dragDistance: number,
  grabX: number,
  width: number,
  physics: Pick<PhysicsOptions, 'radiusMin' | 'radiusMax'>,
): number {
  const progress = clamp01(dragDistance / Math.max(2 * grabX, 1e-6));
  const f = physics.radiusMin + (physics.radiusMax - physics.radiusMin) * Math.sin(Math.PI * progress);
  return width * f;
}

/**
 * Distance s_g of the grab point past the axis such that the grab point ends
 * up a distance D (in the page plane) from where it started.
 */
export function grabDistance(D: number, r: number): number {
  if (D <= 0) return 0;
  const halfTurn = Math.PI * r;
  if (D >= halfTurn) return (D + halfTurn) / 2;
  // Solve f(s) = s − r·sin(s/r) − D = 0 on [0, πr]. f is increasing.
  // For small s, f ≈ s³/(6r²) − D, which gives a good first guess.
  let lo = 0;
  let hi = halfTurn;
  let s = Math.min(hi, Math.cbrt(6 * r * r * D));
  for (let i = 0; i < 40; i++) {
    const f = s - r * Math.sin(s / r) - D;
    if (Math.abs(f) < 1e-9) break;
    if (f > 0) hi = s;
    else lo = s;
    const df = 1 - Math.cos(s / r);
    const next = df > 1e-12 ? s - f / df : NaN;
    // Newton when it stays inside the bracket, bisection otherwise.
    s = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  return s;
}

/**
 * Keep the finger within reach of the spine: the grab point cannot be
 * farther from a spine corner than it is on the flat paper.
 */
export function constrainFinger(finger: Vec2, grab: Vec2, page: PageSize): Vec2 {
  let p = { ...finger };
  const corners: Vec2[] = [
    { x: 0, y: 0 },
    { x: 0, y: page.height },
  ];
  // Two passes are enough: projecting onto one circle rarely pushes the
  // point far outside the other, and the second pass corrects that.
  for (let pass = 0; pass < 2; pass++) {
    for (const c of corners) {
      const reach = Math.hypot(grab.x - c.x, grab.y - c.y);
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const d = Math.hypot(dx, dy);
      if (d > reach && d > 0) {
        p = { x: c.x + (dx / d) * reach, y: c.y + (dy / d) * reach };
      }
    }
  }
  return p;
}

/** Signed distance past the axis of the furthest spine point (> 0 means the spine lifts). */
function spineOverreach(axis: Vec2, n: Vec2, height: number): number {
  const sTop = -axis.x * n.x - axis.y * n.y;
  const sBottom = -axis.x * n.x + (height - axis.y) * n.y;
  return Math.max(sTop, sBottom);
}

/** Restrict the fold direction: lean limited by `tilt`, never folding the grabbed corner inwards. */
export function foldDirection(grab: Vec2, finger: Vec2, page: PageSize, tilt: number): Vec2 {
  const dx = grab.x - finger.x;
  let dy = grab.y - finger.y;
  // A bottom corner can only be lifted upwards, a top corner downwards.
  if (grab.y >= page.height && dy < 0) dy = 0;
  if (grab.y <= 0 && dy > 0) dy = 0;
  dy *= Math.min(1, Math.max(0, tilt));
  const len = Math.hypot(dx, dy);
  // With no drag yet any n works because nothing is lifted; use the natural
  // one (fold parallel to the spine).
  return len > 1e-9 && dx >= 0 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 };
}

/** Where the cylinder is, given the grab point and the finger. */
export function solveCurl(
  grab: Vec2,
  finger: Vec2,
  page: PageSize,
  physics: Pick<PhysicsOptions, 'radiusMin' | 'radiusMax'>,
  tilt = 1,
): CurlState {
  const p = constrainFinger(finger, grab, page);
  const n = foldDirection(grab, p, page, tilt);
  // How far the grab point travels along n (the part of the drag we follow).
  const D = Math.max(0, (grab.x - p.x) * n.x + (grab.y - p.y) * n.y);
  const progress = clamp01(D / Math.max(2 * grab.x, 1e-6));

  const axisFor = (r: number): Vec2 => {
    const sg = grabDistance(D, r);
    return { x: grab.x - n.x * sg, y: grab.y - n.y * sg };
  };

  let r = curlRadius(D, grab.x, page.width, physics);
  let axis = axisFor(r);
  if (spineOverreach(axis, n, page.height) > 0) {
    // Guard 2: tighten the curl until the spine stays down. Overreach grows
    // with r, so bisection finds the largest radius that fits.
    let lo = 0;
    let hi = r;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (spineOverreach(axisFor(mid), n, page.height) > 0) hi = mid;
      else lo = mid;
    }
    r = lo;
    axis = axisFor(r);
    // Numerical safety: never leave the spine lifted by rounding.
    const left = spineOverreach(axis, n, page.height);
    if (left > 0) axis = { x: axis.x + n.x * left, y: axis.y + n.y * left };
  }

  const reached = curlPoint(grab.x, grab.y, { axis, n, r });
  return { axis, n, r, progress, finger: { x: reached.x, y: reached.y } };
}

/** Map a point of the flat page onto the curled page (CPU twin of the vertex shader). */
export function curlPoint(x: number, y: number, c: Pick<CurlState, 'axis' | 'n' | 'r'>): CurledPoint {
  const s = (x - c.axis.x) * c.n.x + (y - c.axis.y) * c.n.y;
  if (s <= 0) return { x, y, z: 0, theta: 0 };
  const footX = x - c.n.x * s;
  const footY = y - c.n.y * s;
  const halfTurn = Math.PI * c.r;
  if (s < halfTurn) {
    // (Only reached when r > 0, since s > 0 here.)
    const theta = s / c.r;
    const along = c.r * Math.sin(theta);
    return { x: footX + c.n.x * along, y: footY + c.n.y * along, z: c.r * (1 - Math.cos(theta)), theta };
  }
  const back = s - halfTurn;
  return { x: footX - c.n.x * back, y: footY - c.n.y * back, z: 2 * c.r, theta: Math.PI };
}

/** The position of grab point G when the page is fully turned over the spine. */
export function mirrorOverSpine(p: Vec2): Vec2 {
  return { x: -p.x, y: p.y };
}
