import { describe, expect, it } from 'vitest';
import { VelocityTracker } from './gesture';

describe('VelocityTracker', () => {
  it('measures steady motion', () => {
    const v = new VelocityTracker();
    for (let t = 0; t <= 100; t += 8) v.add(t, 500 - t * 1.5, 300 + t * 0.2);
    const vel = v.velocity();
    expect(vel.x).toBeCloseTo(-1.5, 6);
    expect(vel.y).toBeCloseTo(0.2, 6);
  });

  it('ignores noise better than the last two samples would', () => {
    const v = new VelocityTracker();
    for (let t = 0; t <= 60; t += 4) v.add(t, t * 1 + (t % 8 === 0 ? 1.5 : -1.5), 0);
    expect(v.velocity().x).toBeGreaterThan(0.7);
    expect(v.velocity().x).toBeLessThan(1.3);
  });

  it('predicts one frame ahead, with limits', () => {
    const v = new VelocityTracker();
    for (let t = 0; t <= 48; t += 8) v.add(t, t * 1, 0);
    expect(v.predict(48 + 16)!.x).toBeCloseTo(64, 6);
    // Never more than 25 ms ahead...
    expect(v.predict(48 + 500)!.x).toBeCloseTo(73, 6);
    // ...or 40 px.
    const fast = new VelocityTracker();
    for (let t = 0; t <= 48; t += 8) fast.add(t, t * 5, 0);
    expect(fast.predict(48 + 16)!.x).toBeCloseTo(240 + 40, 6);
  });

  it('reports no velocity for a finger at rest', () => {
    const v = new VelocityTracker();
    v.add(0, 10, 10);
    expect(v.velocity()).toEqual({ x: 0, y: 0 });
    v.add(100, 10, 10);
    expect(v.velocity()).toEqual({ x: 0, y: 0 });
  });
});
