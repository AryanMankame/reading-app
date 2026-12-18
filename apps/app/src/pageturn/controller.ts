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

export type TurnFrame =
  | { kind: 'curl'; dir: Direction; curl: CurlState }
  | { kind: 'slide'; dir: Direction; offset: number; progress: number };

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

interface Sheet {
  dir: Direction;
  grab: Vec2;
  tilt: number;
}

type Phase =
  | { name: 'idle' }
  | { name: 'pressing'; t: number; x: number; y: number }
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

  pointerDown(t: number, x: number, y: number): void {
    if (this.phase.name !== 'idle') return; // ignore touches during an animation
    this.tracker.reset();
    this.tracker.add(t, x, y);
    this.phase = { name: 'pressing', t, x, y };
  }

  pointerMove(t: number, x: number, y: number): void {
    const ph = this.phase;
    if (ph.name === 'pressing') {
      this.tracker.add(t, x, y);
      if (Math.hypot(x - ph.x, y - ph.y) < SLOP) return;
      const dir: Direction = ph.x >= this.page.width / 2 ? 'forward' : 'back';
      if (!this.cb.canTurn(dir) || this.mode === 'none') {
        // `none` still turns on release (swipe), but never draws a drag.
        this.phase = this.mode === 'none' && this.cb.canTurn(dir) ? this.startDrag(dir, ph) : { name: 'blocked' };
        return;
      }
      this.phase = this.startDrag(dir, ph);
    } else if (ph.name === 'dragging') {
      this.tracker.add(t, x, y);
    }
  }

  pointerUp(t: number, x: number, y: number): void {
    const ph = this.phase;
    if (ph.name === 'pressing') {
      this.phase = { name: 'idle' };
      if (t - ph.t <= TAP_MS) this.tap(x, y);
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
    const ph = this.phase;
    if (ph.name === 'dragging') this.release(ph, ph.t0.x, true);
    else if (ph.name !== 'animating') this.phase = { name: 'idle' };
  }

  /** Full automatic turn, as for a tap on the edge. Returns false if it cannot turn. */
  autoTurn(dir: Direction, y = this.page.height): boolean {
    if (this.phase.name !== 'idle' || !this.cb.canTurn(dir)) return false;
    if (this.mode === 'none') {
      this.cb.onTurned(dir);
      return true;
    }
    const grab = this.cornerFor(y);
    const flat = grab;
    const turned = mirrorOverSpine(grab);
    const forward = dir === 'forward';
    // The corner rises a little in the middle of the turn, which gives the
    // diagonal fold of a hand-turned page.
    const arc = (grab.y > 0 ? -1 : 1) * 0.12 * this.page.height;
    this.phase = {
      name: 'animating',
      dir,
      grab,
      tilt: 1,
      from: forward ? flat : turned,
      to: forward ? turned : flat,
      arc,
      spring: new Spring(0, 1, this.physics.autoTurnOmega, this.physics.springZeta),
      complete: true,
      stopOnArrival: forward,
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

  private startDrag(dir: Direction, press: { x: number; y: number }): Phase {
    this.lastFrameTime = undefined;
    const grab = this.cornerFor(press.y);
    return { name: 'dragging', dir, grab, tilt: this.tiltFor(press.y), t0: { x: press.x, y: press.y } };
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
      const offset = s.dir === 'forward' ? clamp(dx, -W, 0) : -W + clamp(dx, 0, W);
      return { x: offset, y: 0 };
    }
    if (s.dir === 'forward') {
      // The corner moves exactly as the finger does.
      return { x: Math.min(s.grab.x + dx, s.grab.x), y: s.grab.y + dy };
    }
    // Backward: the previous page starts fully turned. Its corner moves twice
    // as fast as the finger, so the fold (half-way between corner and its
    // flat position) moves with the finger.
    const start = mirrorOverSpine(s.grab);
    return { x: clamp(start.x + 2 * dx, start.x, s.grab.x), y: s.grab.y + dy };
  }

  private draw(s: Sheet, p: Vec2): TurnFrame {
    this.lastP = p;
    if (this.mode === 'slide' || this.mode === 'none') {
      const W = this.page.width;
      const progress = s.dir === 'forward' ? -p.x / W : 1 + p.x / W;
      return { kind: 'slide', dir: s.dir, offset: p.x, progress };
    }
    return { kind: 'curl', dir: s.dir, curl: solveCurl(s.grab, p, this.page, this.physics, s.tilt) };
  }

  private release(ph: Extract<Phase, { name: 'dragging' }>, x: number, cancelled = false): void {
    const W = this.page.width;
    const forward = ph.dir === 'forward';
    const travel = forward ? ph.t0.x - x : x - ph.t0.x;
    const v = this.tracker.velocity();
    const vDir = forward ? -v.x : v.x; // px/ms in the turn direction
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
    const restsTurned = forward === complete; // forward+complete or back+cancel
    const from = this.lastP ?? this.cornerFromFinger(ph, { x, y: ph.t0.y });
    const to = restsTurned ? turned : flat;

    // Start the spring with the finger's speed, so the motion continues.
    const pathX = to.x - from.x;
    const pathY = to.y - from.y;
    const len2 = pathX * pathX + pathY * pathY;
    const speedScale = !slide && !forward ? 2 : 1; // the backward corner moves 2x
    const pv = { x: v.x * 1000 * speedScale, y: slide ? 0 : v.y * 1000 };
    const du = len2 > 1e-6 ? (pv.x * pathX + pv.y * pathY) / len2 : 0;

    this.phase = {
      name: 'animating',
      dir: ph.dir,
      grab: ph.grab,
      tilt: ph.tilt,
      from,
      to,
      arc: 0,
      spring: new Spring(0, 1, this.physics.springOmega, this.physics.springZeta, clamp(du, -2, 12)),
      complete,
      stopOnArrival: restsTurned,
    };
  }

  private tap(x: number, y: number): void {
    const W = this.page.width;
    if (x >= W * (1 - EDGE_ZONE)) {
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
