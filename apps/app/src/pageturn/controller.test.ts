import { describe, expect, it } from 'vitest';
import { TurnController, type TurnFrame } from './controller';
import { curlPoint } from './curl';
import type { Layout } from './controller';
import { DEFAULT_OPTIONS, type Direction, type TurnMode } from './types';

const page = { width: 400, height: 600 };

function setup(mode: TurnMode = 'curl', canTurn = (_d: Direction) => true, layout: Layout = 'single') {
  const events: string[] = [];
  const c = new TurnController(page, mode, DEFAULT_OPTIONS.physics, {
    canTurn,
    onTurned: (d) => events.push(`turned:${d}`),
    onCancelled: (d) => events.push(`cancelled:${d}`),
    onTap: (z) => events.push(`tap:${z}`),
  });
  c.setLayout(layout);
  let now = 0;
  const frames: TurnFrame[] = [];
  const tick = (ms = 1000 / 60) => {
    now += ms;
    const f = c.frame(now);
    if (f) frames.push(f);
    return f;
  };
  /** Drag from (x0,y0) to (x1,y1) over `ms` with 8 ms input events, one frame per 16.7 ms. */
  const drag = (x0: number, y0: number, x1: number, y1: number, ms: number, release = true, side?: 'left' | 'right') => {
    c.pointerDown(now, x0, y0, side);
    const steps = Math.max(1, Math.round(ms / 8));
    for (let i = 1; i <= steps; i++) {
      now += 8;
      c.pointerMove(now, x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      if (i % 2 === 0) {
        const f = c.frame(now);
        if (f) frames.push(f);
      }
    }
    if (release) c.pointerUp(now, x1, y1);
  };
  const settle = () => {
    for (let i = 0; i < 300 && c.busy; i++) tick();
  };
  return { c, events, frames, tick, drag, settle, get now() { return now; } };
}

describe('TurnController', () => {
  it('completes a forward turn dragged past 40% of the width', () => {
    const s = setup();
    s.drag(380, 560, 150, 520, 400);
    s.settle();
    expect(s.events).toEqual(['turned:forward']);
  });

  it('falls back when released early and slowly', () => {
    const s = setup();
    s.drag(380, 560, 300, 550, 600);
    s.settle();
    expect(s.events).toEqual(['cancelled:forward']);
  });

  it('completes a short drag with a fast flick', () => {
    const s = setup();
    s.drag(380, 560, 330, 555, 40);
    s.settle();
    expect(s.events).toEqual(['turned:forward']);
  });

  it('cancels a long drag that flicks back', () => {
    const s = setup();
    s.drag(380, 300, 120, 300, 500, false);
    s.drag(120, 300, 200, 300, 40); // continue the same gesture quickly rightwards
    s.settle();
    expect(s.events.at(-1)).toBe('cancelled:forward');
  });

  it('turns backwards when dragged from the left side', () => {
    const s = setup();
    s.drag(20, 300, 260, 310, 400);
    s.settle();
    expect(s.events).toEqual(['turned:back']);
  });

  it('keeps the grabbed corner under the finger during a forward drag', () => {
    const s = setup();
    // Grab right at the bottom corner, so the finger offset is zero.
    s.drag(400, 600, 220, 500, 300, false);
    const f = s.tick(0);
    expect(f?.kind).toBe('curl');
    if (f?.kind === 'curl') {
      const q = curlPoint(400, 600, f.curl);
      // Prediction adds up to one frame of motion ahead of the finger.
      expect(Math.hypot(q.x - 220, q.y - 500)).toBeLessThan(12);
    }
  });

  it('tap on the right edge turns forward, left edge back, centre reports a tap', () => {
    const s = setup();
    s.c.pointerDown(0, 380, 500);
    s.c.pointerUp(80, 380, 500);
    s.settle();
    s.c.pointerDown(s.now + 1, 20, 500);
    s.c.pointerUp(s.now + 60, 20, 500);
    s.settle();
    s.c.pointerDown(s.now + 1, 200, 300);
    s.c.pointerUp(s.now + 60, 200, 300);
    expect(s.events).toEqual(['turned:forward', 'turned:back', 'tap:center']);
  });

  it('a tap turn takes about 350-450 ms', () => {
    const s = setup();
    s.c.autoTurn('forward');
    let t = 0;
    while (s.c.busy && t < 2000) {
      s.tick(1000 / 120);
      t += 1000 / 120;
    }
    expect(t).toBeGreaterThan(300);
    expect(t).toBeLessThan(460);
  });

  it('does not start a turn that is not possible (first or last page)', () => {
    const s = setup('curl', (d) => d === 'back');
    s.drag(380, 560, 100, 520, 300);
    s.settle();
    s.c.pointerDown(s.now, 380, 500);
    s.c.pointerUp(s.now + 50, 380, 500);
    expect(s.events).toEqual(['tap:right']);
    expect(s.frames).toHaveLength(0);
  });

  it('ignores touches while a turn is animating', () => {
    const s = setup();
    s.c.autoTurn('forward');
    s.tick();
    s.c.pointerDown(s.now, 20, 300);
    s.c.pointerMove(s.now + 8, 200, 300);
    s.settle();
    expect(s.events).toEqual(['turned:forward']);
  });

  it('slide mode moves the page 1:1 with the finger', () => {
    const s = setup('slide');
    s.drag(300, 300, 200, 300, 300, false);
    const f = s.tick(0);
    expect(f?.kind).toBe('slide');
    if (f?.kind === 'slide') expect(f.offset).toBeLessThan(-90);
    s.c.pointerUp(s.now, 200, 300);
    s.settle();
    expect(s.events).toEqual(['cancelled:forward']);
  });

  it('none mode turns instantly on a swipe and draws nothing', () => {
    const s = setup('none');
    s.drag(380, 300, 100, 300, 200);
    expect(s.events).toEqual(['turned:forward']);
    expect(s.frames).toHaveLength(0);
  });

  it('the page bounces slightly when it falls back', () => {
    const s = setup();
    s.drag(400, 600, 320, 560, 600);
    const lifts: number[] = [];
    while (s.c.busy) {
      const f = s.tick();
      if (f?.kind === 'curl') lifts.push(f.curl.progress);
    }
    // progress falls to ~0, rises a little (bounce), then settles.
    const minIdx = lifts.findIndex((p, i) => i > 0 && p <= Math.min(...lifts) + 1e-9);
    expect(Math.max(...lifts.slice(minIdx))).toBeGreaterThan(lifts[minIdx]!);
    expect(s.events).toEqual(['cancelled:forward']);
  });

  describe('two-page spread', () => {
    it('turns the right page forward over the spine, with a visible landing bounce', () => {
      const s = setup('curl', () => true, 'spread');
      s.drag(390, 560, 100, 540, 300, true, 'right');
      const lifts: number[] = [];
      while (s.c.busy) {
        const f = s.tick();
        if (f?.kind === 'curl') lifts.push(f.curl.progress);
      }
      expect(s.events).toEqual(['turned:forward']);
      // It reaches the left side (progress 1) and bounces before settling.
      const top = lifts.indexOf(Math.max(...lifts));
      expect(Math.max(...lifts)).toBeGreaterThan(0.97);
      expect(Math.min(...lifts.slice(top))).toBeLessThan(Math.max(...lifts));
    });

    it('turns the left page back in a mirrored frame', () => {
      const s = setup('curl', () => true, 'spread');
      // Sheet-frame coordinates: the left page, measured from the spine.
      s.drag(380, 300, 120, 300, 300, false, 'left');
      const f = s.tick(0);
      expect(f).toMatchObject({ kind: 'curl', dir: 'back', flip: true });
      s.c.pointerUp(s.now, 120, 300);
      s.settle();
      expect(s.events).toEqual(['turned:back']);
    });

    it('taps on the outer edge of either page turn that way', () => {
      const s = setup('curl', () => true, 'spread');
      s.c.pointerDown(0, 380, 300, 'left');
      s.c.pointerUp(50, 380, 300);
      s.settle();
      s.c.pointerDown(s.now + 1, 380, 300, 'right');
      s.c.pointerUp(s.now + 50, 380, 300);
      s.settle();
      s.c.pointerDown(s.now + 1, 100, 300, 'right');
      s.c.pointerUp(s.now + 50, 100, 300);
      expect(s.events).toEqual(['turned:back', 'turned:forward', 'tap:center']);
    });
  });

  it('cancelGesture lets a dragged page fall back', () => {
    const s = setup();
    s.drag(380, 560, 150, 520, 300, false);
    s.c.cancelGesture();
    s.settle();
    expect(s.events).toEqual(['cancelled:forward']);
  });
});

describe('TurnController, direction by motion (swipe up)', () => {
  it('turns forward when the finger moves towards the spine, wherever it starts', () => {
    const s = setup('slide');
    s.c.setDirectionByMotion(true);
    s.drag(150, 200, 20, 200, 200, true, 'left'); // starts on the "back" half
    s.settle();
    expect(s.events).toEqual(['turned:forward']);
  });

  it('turns back when the finger moves away from the spine', () => {
    const s = setup('slide');
    s.c.setDirectionByMotion(true);
    s.drag(250, 200, 380, 200, 200, true, 'right'); // starts on the "forward" half
    s.settle();
    expect(s.events).toEqual(['turned:back']);
  });

  it('slides the page along the turn axis while dragging', () => {
    const s = setup('slide');
    s.c.setDirectionByMotion(true);
    s.drag(300, 200, 200, 200, 120, false);
    const f = s.frames.at(-1)!;
    expect(f.kind).toBe('slide');
    expect(f.kind === 'slide' && f.offset).toBeLessThan(0);
  });
});
