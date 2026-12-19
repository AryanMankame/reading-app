import { describe, expect, it } from 'vitest';
import type { Block } from '../core-bridge/generated/Block';
import { contentCrop, fullPageRect } from './crop';

const block = (page: number, x: number, y: number, w: number, h: number): Block => ({
  id: `${page}-${x}-${y}`,
  page,
  order: 0,
  kind: 'paragraph',
  level: 0,
  text: 'text',
  bbox: { x, y, w, h },
  parentId: null,
  start: 0,
  end: 4,
});

describe('trim margins', () => {
  it('takes the union of the content on every page, with a little padding', () => {
    const c = contentCrop([block(0, 0.2, 0.15, 0.5, 0.6), block(1, 0.25, 0.1, 0.55, 0.7)])!;
    expect(c.x).toBeCloseTo(0.2 - 0.035);
    expect(c.y).toBeCloseTo(0.1 - 0.035);
    expect(c.x + c.w).toBeCloseTo(0.8 + 0.035);
    expect(c.y + c.h).toBeCloseTo(0.8 + 0.035);
  });

  it('ignores a full-bleed cover so the other pages still get trimmed', () => {
    const c = contentCrop([block(0, 0, 0, 1, 1), block(1, 0.2, 0.15, 0.6, 0.7), block(2, 0.2, 0.15, 0.6, 0.7)]);
    expect(c).not.toBeNull();
    expect(c!.w).toBeLessThan(0.8);
  });

  it('does not trim when it would gain little or there is no content', () => {
    expect(contentCrop([block(0, 0.03, 0.03, 0.93, 0.86), block(1, 0.1, 0.1, 0.2, 0.2)])).toBeNull();
    expect(contentCrop([])).toBeNull();
  });

  it('maps the visible crop back to the whole page', () => {
    const crop = { x: 0.1, y: 0.2, w: 0.8, h: 0.5 };
    const full = fullPageRect({ x: 10, y: 20, w: 400, h: 300 }, crop);
    expect(full.w).toBeCloseTo(500);
    expect(full.h).toBeCloseTo(600);
    // The crop's top-left corner is where the visible rectangle starts.
    expect(full.x + crop.x * full.w).toBeCloseTo(10);
    expect(full.y + crop.y * full.h).toBeCloseTo(20);
  });
});
