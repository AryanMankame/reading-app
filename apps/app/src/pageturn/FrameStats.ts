/**
 * Frame timing for the debug overlay and the demo's FPS counter.
 *
 * Only frames inside a continuous animation (drag or release) count; the
 * engine draws nothing when the page is at rest, so idle time is not a
 * "dropped frame". A frame counts as dropped when the gap since the previous
 * one is more than 1.5 display refresh intervals. The refresh interval is
 * estimated from the frames themselves, so 90 and 120 Hz screens work.
 *
 * "Input to frame" is the time from the newest pointer event to the start
 * of the frame that used it (frames with no new input are not counted). It covers our part of the latency only; the
 * browser's compositor and the display add their own time after that,
 * which a web page cannot measure.
 */
export interface FrameStatsSnapshot {
  fps: number;
  refreshHz: number;
  frameP50: number;
  frameP95: number;
  frameP99: number;
  dropped: number;
  frames: number;
  workP95: number;
  inputToFrameP95: number;
}

const WINDOW = 240;

export class FrameStats {
  private intervals: number[] = [];
  private work: number[] = [];
  private inputAge: number[] = [];
  private lastFrame: number | undefined;
  private recent: number[] = [];
  private dropped = 0;
  private frames = 0;

  /** Call when an animation burst starts, so the idle gap is not counted. */
  burstStart(): void {
    this.lastFrame = undefined;
  }

  record(now: number, workMs: number, inputAgeMs: number | undefined): void {
    this.frames++;
    if (this.lastFrame !== undefined) {
      const dt = now - this.lastFrame;
      push(this.intervals, dt);
      if (dt > 1.5 * this.refreshInterval()) this.dropped += Math.round(dt / this.refreshInterval()) - 1;
    }
    this.lastFrame = now;
    push(this.work, workMs);
    if (inputAgeMs !== undefined && inputAgeMs >= 0) push(this.inputAge, inputAgeMs);
    this.recent.push(now);
    while (this.recent.length && this.recent[0]! < now - 1000) this.recent.shift();
  }

  /** Estimated display refresh interval in ms (assumes 60 Hz until measured). */
  refreshInterval(): number {
    if (this.intervals.length < 10) return 1000 / 60;
    // The fastest common interval is the refresh rate; a low percentile is
    // robust against dropped frames.
    return Math.max(4, percentile(this.intervals, 0.1));
  }

  snapshot(now = performance.now()): FrameStatsSnapshot {
    const live = this.recent.filter((t) => t >= now - 1000);
    return {
      fps: live.length,
      refreshHz: Math.round(1000 / this.refreshInterval()),
      frameP50: percentile(this.intervals, 0.5),
      frameP95: percentile(this.intervals, 0.95),
      frameP99: percentile(this.intervals, 0.99),
      dropped: this.dropped,
      frames: this.frames,
      workP95: percentile(this.work, 0.95),
      inputToFrameP95: percentile(this.inputAge, 0.95),
    };
  }

  reset(): void {
    this.intervals = [];
    this.work = [];
    this.inputAge = [];
    this.recent = [];
    this.dropped = 0;
    this.frames = 0;
    this.lastFrame = undefined;
  }
}

function push(list: number[], v: number): void {
  list.push(v);
  if (list.length > WINDOW) list.shift();
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx]!;
}
