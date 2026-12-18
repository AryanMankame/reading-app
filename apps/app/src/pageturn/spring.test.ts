import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from './types';
import { reflectInto01, Spring } from './spring';

function run(spring: Spring, seconds: number, fps = 60) {
  let peak = spring.value;
  let firstArrival = Infinity;
  for (let t = 0; t < seconds; t += 1 / fps) {
    spring.step(1 / fps);
    peak = Math.max(peak, spring.value);
    if (firstArrival === Infinity && spring.value >= spring.target) firstArrival = t + 1 / fps;
  }
  return { peak, firstArrival };
}

describe('Spring', () => {
  const { springOmega, springZeta, autoTurnOmega } = DEFAULT_OPTIONS.physics;

  it('settles on the target with a small overshoot', () => {
    const s = new Spring(0, 1, springOmega, springZeta);
    const { peak } = run(s, 2);
    expect(s.settled()).toBe(true);
    expect(peak).toBeGreaterThan(1.01); // it overshoots: the page has weight
    expect(peak).toBeLessThan(1.1); // but only slightly
  });

  it('is independent of the frame rate', () => {
    const a = new Spring(0, 1, springOmega, springZeta);
    const b = new Spring(0, 1, springOmega, springZeta);
    run(a, 0.25, 60);
    run(b, 0.25, 120);
    expect(a.value).toBeCloseTo(b.value, 2);
  });

  it('makes a tap turn arrive in about 350-450 ms', () => {
    const s = new Spring(0, 1, autoTurnOmega, springZeta);
    const { firstArrival } = run(s, 2, 240);
    expect(firstArrival).toBeGreaterThan(0.3);
    expect(firstArrival).toBeLessThan(0.45);
  });

  it('carries the release velocity', () => {
    const still = new Spring(0, 1, springOmega, springZeta, 0);
    const flung = new Spring(0, 1, springOmega, springZeta, 6);
    still.step(0.05);
    flung.step(0.05);
    expect(flung.value).toBeGreaterThan(still.value);
  });
});

describe('reflectInto01', () => {
  it('bounces overshoot back into range', () => {
    expect(reflectInto01(0.4)).toBe(0.4);
    expect(reflectInto01(1.05)).toBeCloseTo(0.95);
    expect(reflectInto01(-0.03)).toBeCloseTo(0.03);
  });
});
