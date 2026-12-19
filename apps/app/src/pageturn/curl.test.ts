import { describe, expect, it } from 'vitest';
import {
  constrainFinger,
  curlPoint,
  curlRadius,
  grabDistance,
  mirrorOverSpine,
  solveCurl,
} from './curl';
import { DEFAULT_OPTIONS } from './types';

const page = { width: 400, height: 600 };
const physics = DEFAULT_OPTIONS.physics;

describe('grabDistance', () => {
  it('solves D = s − r·sin(s/r) on the cylinder and the closed form past it', () => {
    const r = 30;
    for (const D of [0.01, 0.5, 5, 40, 80, Math.PI * r - 1e-3, Math.PI * r, 150, 700]) {
      const s = grabDistance(D, r);
      const back =
        s <= Math.PI * r ? s - r * Math.sin(s / r) : 2 * s - Math.PI * r;
      expect(back).toBeCloseTo(D, 6);
    }
  });

  it('is continuous at the top of the cylinder', () => {
    const r = 25;
    const edge = Math.PI * r;
    expect(grabDistance(edge - 1e-7, r)).toBeCloseTo(grabDistance(edge + 1e-7, r), 4);
  });
});

describe('solveCurl', () => {
  const corners = [
    { x: 400, y: 600 }, // bottom corner
    { x: 400, y: 0 }, // top corner
  ];
  const fingers = [
    { x: 395, y: 590 },
    { x: 300, y: 500 },
    { x: 150, y: 300 },
    { x: 20, y: 280 },
    { x: -200, y: 200 },
    { x: -390, y: 610 },
    { x: 380, y: 40 },
    { x: 100, y: 20 },
  ];

  it('puts the grabbed corner exactly under the (reachable) finger', () => {
    for (const g of corners) {
      for (const f of fingers) {
        const reachable = constrainFinger(f, g, page);
        const n = (g.x - reachable.x) * 1;
        const c = solveCurl(g, f, page, physics);
        const q = curlPoint(g.x, g.y, c);
        // Fingers that would fold the corner inwards (e.g. below a bottom
        // corner) are followed only along the allowed direction.
        const inward = (g.y === 600 && reachable.y > 600) || (g.y === 0 && reachable.y < 0);
        if (n > 0 && !inward) {
          expect(q.x).toBeCloseTo(reachable.x, 6);
          expect(q.y).toBeCloseTo(reachable.y, 6);
        }
        expect(c.finger.x).toBeCloseTo(q.x, 9);
      }
    }
  });

  it('never lifts the spine', () => {
    for (const g of corners) {
      for (const f of fingers) {
        for (const tilt of [0, 0.5, 1]) {
          const c = solveCurl(g, f, page, physics, tilt);
          for (let y = 0; y <= page.height; y += 25) {
            const q = curlPoint(0, y, c);
            expect(q.z).toBe(0);
            expect(q.x).toBe(0);
          }
        }
      }
    }
  });

  it('tightens the curl near the spine instead of tearing', () => {
    const free = solveCurl({ x: 400, y: 600 }, { x: 250, y: 520 }, page, physics);
    const nearSpine = solveCurl({ x: 400, y: 600 }, { x: 40, y: 250 }, page, physics);
    expect(nearSpine.r).toBeLessThan(free.r);
    expect(nearSpine.r).toBeGreaterThanOrEqual(0);
  });

  it('does not stretch the paper', () => {
    // Walk along the paper in the n direction in small steps; the 3D distance
    // between neighbouring points must equal the step on the flat page.
    const c = solveCurl({ x: 400, y: 600 }, { x: 180, y: 470 }, page, physics);
    expect(c.r).toBeGreaterThan(5);
    const step = 0.25;
    let prev = curlPoint(c.axis.x - c.n.x * 20, c.axis.y - c.n.y * 20, c);
    for (let t = -20 + step; t < 300; t += step) {
      const q = curlPoint(c.axis.x + c.n.x * t, c.axis.y + c.n.y * t, c);
      const d = Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
      expect(d).toBeCloseTo(step, 2);
      prev = q;
    }
  });

  it('moves the paper smoothly as the finger moves', () => {
    // For 1 px of finger motion, no point of the page may jump.
    const grid: [number, number][] = [];
    for (let x = 0; x <= 400; x += 20) for (let y = 0; y <= 600; y += 30) grid.push([x, y]);
    for (const [g, tilt] of [
      [{ x: 400, y: 600 }, 1],
      [{ x: 400, y: 0 }, 1],
      [{ x: 400, y: 600 }, 0],
    ] as const) {
      // The largest jump of any grid point over the whole drag, checked once
      // (an expect per point made this test 1.6 million expects and slow).
      let worst = { jump: 0, step: 0, x: 0, y: 0 };
      let prev = solveCurl(g, g, page, physics, tilt);
      for (let i = 1; i <= 780; i++) {
        const f = { x: g.x - i, y: g.y + (g.y === 0 ? 0.25 : -0.25) * i };
        const c = solveCurl(g, f, page, physics, tilt);
        for (const [x, y] of grid) {
          const a = curlPoint(x, y, prev);
          const b = curlPoint(x, y, c);
          const jump = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          if (jump > worst.jump) worst = { jump, step: i, x, y };
        }
        prev = c;
      }
      expect(worst.jump, `grab ${g.x},${g.y} tilt ${tilt}: point ${worst.x},${worst.y} at step ${worst.step}`).toBeLessThan(6);
    }
  });

  it('is flat at rest and fully turned at the mirror position', () => {
    const g = { x: 400, y: 600 };
    const rest = solveCurl(g, g, page, physics);
    expect(rest.progress).toBe(0);
    expect(curlPoint(399, 599, rest).z).toBeLessThan(1);

    const done = solveCurl(g, mirrorOverSpine(g), page, physics);
    expect(done.progress).toBeCloseTo(1, 6);
    // Every point of the page is now on the other side of the spine (or on it).
    for (const [x, y] of [
      [400, 0],
      [400, 600],
      [200, 300],
    ] as const) {
      expect(curlPoint(x, y, done).x).toBeLessThanOrEqual(1e-6);
    }
  });

  it('folds diagonally from a corner and straight when grabbed mid-edge', () => {
    const corner = solveCurl({ x: 400, y: 600 }, { x: 250, y: 520 }, page, physics, 1);
    expect(Math.abs(corner.n.y)).toBeGreaterThan(0.3);
    const middle = solveCurl({ x: 400, y: 600 }, { x: 250, y: 520 }, page, physics, 0);
    expect(middle.n.x).toBeCloseTo(1, 9);
    expect(middle.n.y).toBeCloseTo(0, 9);
  });
});

describe('constrainFinger', () => {
  it('keeps the finger within reach of both spine corners', () => {
    const g = { x: 400, y: 600 };
    const p = constrainFinger({ x: -500, y: 900 }, g, page);
    expect(Math.hypot(p.x, p.y - 600)).toBeLessThanOrEqual(400 + 1e-6);
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(Math.hypot(400, 600) + 1e-6);
  });

  it('leaves reachable fingers alone', () => {
    expect(constrainFinger({ x: 100, y: 300 }, { x: 400, y: 300 }, page)).toEqual({ x: 100, y: 300 });
  });
});

describe('curlRadius', () => {
  it('is tight at the start and end and widest in the middle', () => {
    const start = curlRadius(0, 400, 400, physics);
    const mid = curlRadius(400, 400, 400, physics);
    const end = curlRadius(800, 400, 400, physics);
    expect(start).toBeCloseTo(400 * physics.radiusMin);
    expect(end).toBeCloseTo(400 * physics.radiusMin);
    expect(mid).toBeCloseTo(400 * physics.radiusMax);
  });
});
