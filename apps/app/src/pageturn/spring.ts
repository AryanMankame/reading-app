/**
 * A damped spring, used for every release animation.
 *
 * A spring pulls a value x towards a target with a force proportional to the
 * distance (stiffness) and slows it with a force proportional to its speed
 * (damping):   x'' = −ω²·(x − target) − 2ζω·x'
 *
 *   ω (omega)  natural frequency: higher = snappier.
 *   ζ (zeta)   damping ratio: 1 = arrives without overshoot (critically
 *              damped), < 1 = overshoots a little and settles, which is what
 *              makes a page feel like it has weight.
 *
 * Unlike a fixed-duration tween, a spring starts with whatever speed the
 * finger had at release, so the motion continues seamlessly.
 *
 * We integrate with small fixed sub-steps (semi-implicit Euler), which is
 * stable for these stiffness values and independent of the frame rate.
 */
export class Spring {
  value: number;
  velocity: number;

  constructor(
    value: number,
    public target: number,
    public omega: number,
    public zeta: number,
    velocity = 0,
  ) {
    this.value = value;
    this.velocity = velocity;
  }

  /** Advance by dt seconds. */
  step(dt: number): void {
    const h = 1 / 960; // sub-step: 16 per 60 Hz frame
    let remaining = Math.min(dt, 0.1); // a long pause must not explode the motion
    while (remaining > 1e-9) {
      const s = Math.min(h, remaining);
      const accel =
        -this.omega * this.omega * (this.value - this.target) - 2 * this.zeta * this.omega * this.velocity;
      this.velocity += accel * s;
      this.value += this.velocity * s;
      remaining -= s;
    }
  }

  /** At rest: close to the target and barely moving. */
  settled(eps = 1e-3): boolean {
    return Math.abs(this.value - this.target) < eps && Math.abs(this.velocity) < eps * 10;
  }
}

/**
 * Overshoot past an end of [0, 1] is reflected back, so a page that "passes"
 * its resting place lifts back up a little and lands again (a small bounce)
 * instead of going through the paper below.
 */
export function reflectInto01(u: number): number {
  if (u > 1) return Math.max(0, 2 - u);
  if (u < 0) return Math.min(1, -u);
  return u;
}
