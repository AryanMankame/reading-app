import { describe, expect, it } from 'vitest';
import { FrameStats } from './FrameStats';

describe('FrameStats', () => {
  it('counts dropped frames at 60 Hz', () => {
    const s = new FrameStats();
    let t = 0;
    for (let i = 0; i < 60; i++) s.record((t += 16.7), 2, 1);
    s.record((t += 50), 2, 1); // two frames missed
    const snap = s.snapshot(t);
    expect(snap.dropped).toBe(2);
    expect(snap.refreshHz).toBe(60);
    expect(snap.frameP50).toBeCloseTo(16.7, 5);
  });

  it('does not count idle time between animations', () => {
    const s = new FrameStats();
    let t = 0;
    for (let i = 0; i < 20; i++) s.record((t += 16.7), 1, 1);
    s.burstStart();
    t += 5000;
    for (let i = 0; i < 20; i++) s.record((t += 16.7), 1, 1);
    expect(s.snapshot(t).dropped).toBe(0);
  });

  it('recognises a 120 Hz display', () => {
    const s = new FrameStats();
    let t = 0;
    for (let i = 0; i < 120; i++) s.record((t += 8.33), 1, 1);
    expect(s.snapshot(t).refreshHz).toBe(120);
    expect(s.snapshot(t).dropped).toBe(0);
  });
});
