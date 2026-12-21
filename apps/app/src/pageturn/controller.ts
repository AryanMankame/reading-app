/**
 * The turn state machine: pointer input in, "what to draw" out.
 *
 * It knows nothing about the DOM, WebGL or documents. The engine feeds it
 * pointer samples (page coordinates, ms timestamps) and asks it once per
 * animation frame for a `TurnFrame`. That makes the whole interaction
 * testable with synthetic finger paths (see controller.test.ts).
 *
 *   idle ──down──▶ pressing ──moves past slop──▶ dragging ──up──▶ animating ──▶ idle
 *                     │                              (complete or fall back)
 *                     └──up quickly──▶ tap: auto turn (edges) or onTap (centre)
 *
 * The turning sheet is the current page for a forward turn and the previous
 * page for a backward one. In both cases its corner G is dragged to a point P
 * (see curl.ts); forward starts flat (P = G), backward starts fully turned
 * (P = G mirrored over the spine).
 */
import { mirrorOverSpine, solveCurl, type CurlState } from './curl';
import { VelocityTracker } from './gesture';
import { reflectInto01, Spring } from './spring';
import type { Direction, PageSize, PhysicsOptions, TurnMode, Vec2 } from './types';

/**
 * What to draw. Coordinates are in the *sheet frame*: origin at the top of
 * the spine, x pointing away from the spine across the turning page. When
 * `flip` is true (the left page of a spread turning back) the frame is
 * mirrored, so the same geometry serves both directions.
 */
export type TurnFrame =
  | { kind: 'curl'; dir: Direction; flip: boolean; curl: CurlState }
  | { kind: 'slide'; dir: Direction; flip: boolean; offset: number; progress: number };

/** One page shown at a time, or two side by side with the spine between them. */
export type Layout = 'single' | 'spread';

/** Which side of the view a touch started on. */
export type Side = 'left' | 'right';

export type TapZone = 'left' | 'center' | 'right';

export interface ControllerCallbacks {
  canTurn(dir: Direction): boolean;
  onTurned(dir: Direction): void;
  onCancelled(dir: Direction): void;
  onTap(zone: TapZone): void;
}

/** Movement (px) before a press becomes a drag. */
const SLOP = 6;
/** Longest press (ms) that still counts as a tap. */
const TAP_MS = 300;
/** Tap zones: outer 30% on each side turn the page. */
const EDGE_ZONE = 0.3;

/**
 * lift:   the sheet starts flat and is lifted by its outer corner (forward
 *         turns, and backward turns of a spread's left page).
 * return: the sheet starts fully turned and comes back (backward turns in
 *         single-page layout, where the previous page is off-screen).
 */
type Gesture = 'lift' | 'return';

interface Sheet {
  dir: Direction;
  gesture: Gesture;
  flip: boolean;
  grab: Vec2;
  tilt: number;
}

type Phase =
  | { name: 'idle' }
  | { name: 'pressing'; t: number; x: number; y: number; side: Side }
  | { name: 'blocked' }
  | ({ name: 'dragging'; t0: Vec2 } & Sheet)
  | ({
      name: 'animating';
      from: Vec2;
      to: Vec2;
      arc: number;
      spring: Spring;
      complete: boolean;
      /** Stop at first arrival (the landing is off-screen, no bounce needed). */
      stopOnArrival: boolean;
    } & Sheet);

export class TurnController {
  private phase: Phase = { name: 'idle' };
  private readonly tracker = new VelocityTracker();
  private lastFrameTime: number | undefined;
  /** Corner position drawn in the last frame (for a seamless release). */
  private lastP: Vec2 | undefined;

  private layout: Layout = 'single';
  /** Decide forward/back by which way the finger moves, not where it starts (vertical swipes). */
  private dirByMotion = false;

  constructor(
    private page: PageSize,
    private mode: TurnMode,
    private physics: PhysicsOptions,
    private readonly cb: ControllerCallbacks,
    private predictionMs = 16,
  ) {}

  setPage(page: PageSize): void {
    this.page = page;
  }

  setLayout(layout: Layout): void {
    this.layout = layout;
  }

  setDirectionByMotion(on: boolean): void {
    this.dirByMotion = on;
  }

  setMode(mode: TurnMode): void {
    this.mode = mode;
  }

  setPhysics(physics: PhysicsOptions, predictionMs: number): void {
    this.physics = physics;
    this.predictionMs = predictionMs;
  }

  /** True while something moves, i.e. the engine must keep drawing frames. */
  get busy(): boolean {
    if (this.mode === 'none') return false;
    return this.phase.name === 'dragging' || this.phase.name === 'animating';
  }

  get phaseName(): Phase['name'] {
    return this.phase.name;
  }

  // ---------------------------------------------------------------- input

  /**
   * A touch started at (x, y) in the sheet frame of `side`. In single layout
   * both sides share one frame (the page); in a spread, left-side
   * coordinates are mirrored at the spine.
   */
  pointerDown(t: number, x: number, y: number, side: Side = x >= this.page.width / 2 ? 'right' : 'left'): void {
    if (this.phase.name !== 'idle') return; // ignore touches during an animation
    this.tracker.reset();
    this.tracker.add(t, x, y);
    this.phase = { name: 'pressing', t, x, y, side };
  }

  /** Abandon the current gesture (e.g. a second finger starts a pinch). */
  cancelGesture(): void {
    const ph = this.phase;
    if (ph.name === 'dragging') this.release(ph, ph.t0.x, true);
    else if (ph.name === 'pressing' || ph.name === 'blocked') this.phase = { name: 'idle' };
  }

  pointerMove(t: number, x: number, y: number): void {
    const ph = this.phase;
    if (ph.name === 'pressing') {
      this.tracker.add(t, x, y);
      if (Math.hypot(x - ph.x, y - ph.y) < SLOP) return;
      // Forward moves towards the spine (x decreasing in the sheet frame).
      const dir: Direction = this.dirByMotion ? (x < ph.x ? 'forward' : 'back') : ph.side === 'right' ? 'forward' : 'back';
      // `none` still turns on release (swipe), it just never draws a drag.
      this.phase = this.cb.canTurn(dir) ? this.startDrag(dir, ph) : { name: 'blocked' };
    } else if (ph.name === 'dragging') {
      this.tracker.add(t, x, y);
    }
  }

  pointerUp(t: number, x: number, y: number): void {
    const ph = this.phase;
    if (ph.name === 'pressing') {
      this.phase = { name: 'idle' };
      if (t - ph.t <= TAP_MS) this.tap(x, y, ph.side);
      return;
    }
    if (ph.name === 'blocked') {
      this.phase = { name: 'idle' };
      return;
    }
    if (ph.name !== 'dragging') return;
    this.tracker.add(t, x, y);
    this.release(ph, x);
  }

  pointerCancel(): void {
    this.cancelGesture();
  }

  /** Full automatic turn, as for a tap on the edge. Returns false if it cannot turn. */
  autoTurn(dir: Direction, y = this.page.height): boolean {
    if (this.phase.name !== 'idle' || !this.cb.canTurn(dir)) return false;
    if (this.mode === 'none') {
      this.cb.onTurned(dir);
      return true;
    }
    const gesture = this.gestureFor(dir);
    const slide = this.mode === 'slide';
    const grab = this.cornerFor(y);
    const flat = slide ? { x: 0, y: 0 } : grab;
    const turned = slide ? { x: -this.page.width, y: 0 } : mirrorOverSpine(grab);
    const lift = gesture === 'lift';
    // The corner rises a little in the middle of the turn, which gives the
    // diagonal fold of a hand-turned page.
    const arc = slide ? 0 : (grab.y > 0 ? -1 : 1) * 0.12 * this.page.height;
    this.phase = {
      name: 'animating',
      dir,
      gesture,
      flip: this.flipFor(dir),
      grab,
      tilt: 1,
      from: lift ? flat : turned,
      to: lift ? turned : flat,
      arc,
      spring: new Spring(0, 1, this.physics.autoTurnOmega, this.physics.springZeta),
      complete: true,
      stopOnArrival: lift && this.layout === 'single',
    };
    this.lastFrameTime = undefined;
    return true;
  }

  // ---------------------------------------------------------------- frames

  /**
   * State to draw at animation-frame time `now` (ms, same clock as the
   * pointer events). Returns null when the page is at rest.
   */
  frame(now: number): TurnFrame | null {
    const ph = this.phase;
    const dt = this.lastFrameTime === undefined ? 0 : Math.max(0, now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;

    if (ph.name === 'dragging') {
      if (this.mode === 'none') return null; // swipes turn on release; nothing moves
      const finger =
        (this.predictionMs > 0 ? this.tracker.predict(now + this.predictionMs) : this.tracker.last) ??
        ph.t0;
      return this.draw(ph, this.cornerFromFinger(ph, finger));
    }

    if (ph.name === 'animating') {
      ph.spring.step(dt);
      const u = ph.spring.value;
      const arrived = u >= 1;
      const v = reflectInto01(u);
      const p = {
        x: ph.from.x + (ph.to.x - ph.from.x) * v,
        y: ph.from.y + (ph.to.y - ph.from.y) * v + ph.arc * Math.sin(Math.PI * v),
      };
      if ((ph.stopOnArrival && arrived) || ph.spring.settled()) {
        this.phase = { name: 'idle' };
        this.lastFrameTime = undefined;
        this.lastP = undefined;
        if (ph.complete) this.cb.onTurned(ph.dir);
        else this.cb.onCancelled(ph.dir);
        return null; // the engine swaps pages; the next frame is static
      }
      return this.draw(ph, p);
    }

    this.lastFrameTime = undefined;
    return null;
  }

  // ---------------------------------------------------------------- internals

  private gestureFor(dir: Direction): Gesture {
    return dir === 'back' && this.layout === 'single' ? 'return' : 'lift';
  }

  private flipFor(dir: Direction): boolean {
    return dir === 'back' && this.layout === 'spread';
  }

  private startDrag(dir: Direction, press: { x: number; y: number }): Phase {
    this.lastFrameTime = undefined;
    const grab = this.cornerFor(press.y);
    return {
      name: 'dragging',
      dir,
      gesture: this.gestureFor(dir),
      flip: this.flipFor(dir),
      grab,
      tilt: this.tiltFor(press.y),
      t0: { x: press.x, y: press.y },
    };
  }

  /** The corner nearest the touch height: (W, 0) or (W, H). */
  private cornerFor(y: number): Vec2 {
    return { x: this.page.width, y: y < this.page.height / 2 ? 0 : this.page.height };
  }

  /**
   * How freely the fold may lean: 1 when grabbed near a corner, 0 near the
   * middle of the edge (the whole edge then lifts together).
   */
  private tiltFor(y: number): number {
    const d = Math.min(y, this.page.height - y) / this.page.height; // 0 at corners, 0.5 mid-edge
    const t = Math.min(1, Math.max(0, (d - 0.1) / (0.35 - 0.1)));
    return 1 - t * t * (3 - 2 * t);
  }

  /** Map the finger to the dragged corner P (or the slide offset, stored in x). */
  private cornerFromFinger(s: Sheet & { t0: Vec2 }, f: Vec2): Vec2 {
    const W = this.page.width;
    const dx = f.x - s.t0.x;
    const dy = f.y - s.t0.y;
    if (this.mode === 'slide' || this.mode === 'none') {
      const offset = s.gesture === 'lift' ? clamp(dx, -W, 0) : -W + clamp(dx, 0, W);
      return { x: offset, y: 0 };
    }
    if (s.gesture === 'lift') {
      // The corner moves exactly as the finger does.
      return { x: Math.min(s.grab.x + dx, s.grab.x), y: s.grab.y + dy };
    }
    // Return: the previous page starts fully turned. Its corner moves twice
    // as fast as the finger, so the fold (half-way between corner and its
    // flat position) moves with the finger.
    const start = mirrorOverSpine(s.grab);
    return { x: clamp(start.x + 2 * dx, start.x, s.grab.x), y: s.grab.y + dy };
  }

  private draw(s: Sheet, p: Vec2): TurnFrame {
    this.lastP = p;
    if (this.mode === 'slide' || this.mode === 'none') {
      const W = this.page.width;
      const progress = -p.x / W; // 0 flat .. 1 fully over
      return { kind: 'slide', dir: s.dir, flip: s.flip, offset: p.x, progress };
    }
    return {
      kind: 'curl',
      dir: s.dir,
      flip: s.flip,
      curl: solveCurl(s.grab, p, this.page, this.physics, s.tilt),
    };
  }

  private release(ph: Extract<Phase, { name: 'dragging' }>, x: number, cancelled = false): void {
    const W = this.page.width;
    const lift = ph.gesture === 'lift';
    // Travel and speed in the turn direction (in the sheet frame a lift
    // moves towards the spine, a return away from it).
    const travel = lift ? ph.t0.x - x : x - ph.t0.x;
    const v = this.tracker.velocity();
    const vDir = lift ? -v.x : v.x;
    const { completeFraction, flickVelocity } = this.physics;
    const complete =
      !cancelled &&
      ((travel >= completeFraction * W && vDir > -flickVelocity) ||
        (vDir >= flickVelocity && travel > 0.02 * W));

    if (this.mode === 'none') {
      this.phase = { name: 'idle' };
      if (complete) this.cb.onTurned(ph.dir);
      else this.cb.onCancelled(ph.dir);
      return;
    }

    const slide = this.mode === 'slide';
    const flat = slide ? { x: 0, y: 0 } : ph.grab;
    const turned = slide ? { x: -W, y: 0 } : mirrorOverSpine(ph.grab);
    const restsTurned = lift === complete; // lifted and turned, or returned and given up
    const from = this.lastP ?? this.cornerFromFinger(ph, { x, y: ph.t0.y });
    const to = restsTurned ? turned : flat;

    // Start the spring with the finger's speed, so the motion continues.
    const pathX = to.x - from.x;
    const pathY = to.y - from.y;
    const len2 = pathX * pathX + pathY * pathY;
    const speedScale = !slide && !lift ? 2 : 1; // a returning corner moves 2x
    const pv = { x: v.x * 1000 * speedScale, y: slide ? 0 : v.y * 1000 };
    const du = len2 > 1e-6 ? (pv.x * pathX + pv.y * pathY) / len2 : 0;

    this.phase = {
      name: 'animating',
      dir: ph.dir,
      gesture: ph.gesture,
      flip: ph.flip,
      grab: ph.grab,
      tilt: ph.tilt,
      from,
      to,
      arc: 0,
      spring: new Spring(0, 1, this.physics.springOmega, this.physics.springZeta, clamp(du, -2, 12)),
      complete,
      // In single layout a fully turned page is off-screen: no need to bounce.
      stopOnArrival: restsTurned && this.layout === 'single',
    };
  }

  private tap(x: number, y: number, side: Side): void {
    const W = this.page.width;
    const outer = x >= W * (1 - EDGE_ZONE);
    if (this.layout === 'spread') {
      // In a spread, x is measured from the spine on both sides.
      if (outer) {
        const dir: Direction = side === 'right' ? 'forward' : 'back';
        if (!this.autoTurn(dir, y)) this.cb.onTap(side);
      } else {
        this.cb.onTap('center');
      }
      return;
    }
    if (outer) {
      if (!this.autoTurn('forward', y)) this.cb.onTap('right');
    } else if (x <= W * EDGE_ZONE) {
      if (!this.autoTurn('back', y)) this.cb.onTap('left');
    } else {
      this.cb.onTap('center');
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
