/**
 * Finger tracking: velocity and one-frame-ahead prediction.
 *
 * Why predict: an input event arrives, we draw a frame, and the compositor
 * shows it roughly one frame later. By then the finger has moved on, so the
 * page appears to lag behind it. Extrapolating the finger's recent motion by
 * one frame lets the page land where the finger *will be* when the frame is
 * on screen. Prediction is clamped so a sudden stop never overshoots much.
 *
 * Velocity is the slope of a least-squares line through the samples of the
 * last ~60 ms, which is much steadier than the difference of the last two
 * events (those are noisy, especially with coalesced high-rate touch input).
 */
import type { Vec2 } from './types';

interface Sample {
  t: number;
  x: number;
  y: number;
}

const WINDOW_MS = 60;
const MAX_PREDICT_MS = 25;
const MAX_PREDICT_PX = 40;

export class VelocityTracker {
  private samples: Sample[] = [];

  reset(): void {
    this.samples = [];
  }

  add(t: number, x: number, y: number): void {
    const last = this.samples.at(-1);
    if (last && t < last.t) return; // out of order
    if (last && t === last.t) {
      last.x = x;
      last.y = y;
    } else {
      this.samples.push({ t, x, y });
    }
    const cutoff = t - 4 * WINDOW_MS;
    while (this.samples.length > 2 && this.samples[0]!.t < cutoff) this.samples.shift();
  }

  get last(): Vec2 | undefined {
    const s = this.samples.at(-1);
    return s && { x: s.x, y: s.y };
  }

  get lastTime(): number | undefined {
    return this.samples.at(-1)?.t;
  }

  /** Velocity in px/ms over the recent window (zero when there is not enough data). */
  velocity(): Vec2 {
    const end = this.samples.at(-1);
    if (!end) return { x: 0, y: 0 };
    const recent = this.samples.filter((s) => s.t >= end.t - WINDOW_MS);
    if (recent.length < 2) return { x: 0, y: 0 };
    const n = recent.length;
    const mt = recent.reduce((a, s) => a + s.t, 0) / n;
    const mx = recent.reduce((a, s) => a + s.x, 0) / n;
    const my = recent.reduce((a, s) => a + s.y, 0) / n;
    let stt = 0;
    let stx = 0;
    let sty = 0;
    for (const s of recent) {
      const dt = s.t - mt;
      stt += dt * dt;
      stx += dt * (s.x - mx);
      sty += dt * (s.y - my);
    }
    if (stt < 1e-9) return { x: 0, y: 0 };
    return { x: stx / stt, y: sty / stt };
  }

  /** Where the finger will probably be at time `t` (same clock as the samples). */
  predict(t: number): Vec2 | undefined {
    const end = this.samples.at(-1);
    if (!end) return undefined;
    const ahead = Math.min(Math.max(0, t - end.t), MAX_PREDICT_MS);
    const v = this.velocity();
    let dx = v.x * ahead;
    let dy = v.y * ahead;
    const d = Math.hypot(dx, dy);
    if (d > MAX_PREDICT_PX) {
      dx *= MAX_PREDICT_PX / d;
      dy *= MAX_PREDICT_PX / d;
    }
    return { x: end.x + dx, y: end.y + dy };
  }
}
