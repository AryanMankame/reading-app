import { describe, expect, it } from 'vitest';
import { clampZoom, panBy, visibleRegion, zoomAbout } from './zoom';

const page = { width: 400, height: 600 };
const view = { width: 400, height: 600 };
const start = { scale: 1, origin: { x: 0, y: 0 } };

describe('zoom', () => {
  it('keeps the point under the fingers fixed while zooming', () => {
    const focus = { x: 300, y: 150 };
    const z = zoomAbout(start, 2.5, focus);
    // The page point that was under the focus (300,150) is still there.
    const q = { x: (focus.x - z.origin.x) / z.scale, y: (focus.y - z.origin.y) / z.scale };
    expect(q.x).toBeCloseTo(300, 6);
    expect(q.y).toBeCloseTo(150, 6);
  });

  it('never pans into empty space and centres a small page', () => {
    const z = clampZoom(panBy(zoomAbout(start, 2, { x: 0, y: 0 }), 500, -5000), page, view);
    expect(z.origin.x).toBe(0);
    expect(z.origin.y).toBe(view.height - page.height * 2);
    const small = clampZoom({ scale: 1, origin: { x: 37, y: 0 } }, { width: 300, height: 600 }, view);
    expect(small.origin.x).toBe(50);
  });

  it('limits the scale', () => {
    expect(clampZoom({ scale: 0.5, origin: { x: 0, y: 0 } }, page, view).scale).toBe(1);
    expect(zoomAbout(start, 100, { x: 0, y: 0 }).scale).toBe(6);
  });

  it('reports the visible part of the page', () => {
    const z = clampZoom(zoomAbout(start, 2, { x: 200, y: 300 }), page, view);
    expect(visibleRegion(z, page, view)).toEqual({ x: 100, y: 150, width: 200, height: 300 });
  });
});
