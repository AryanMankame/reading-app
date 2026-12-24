import { useEffect, useRef, useState, type RefObject } from 'react';
import type { EngineStats } from '../pageturn/PageTurnEngine';
import { FrameStats, percentile } from '../pageturn/FrameStats';

export interface DebugSource {
  engine: () => EngineStats | null;
  resetEngine: () => void;
  /** Milliseconds of the latest page renders. */
  renderTimes: () => readonly number[];
  /** Page bitmaps held, and their size in bytes. */
  pages: () => { count: number; bytes: number };
}

/**
 * Measured numbers over the page (a setting, off by default). Frames count
 * only while a page turns or the book scrolls: at rest nothing is drawn.
 */
export function DebugOverlay({ source, scroller }: { source: DebugSource; scroller: RefObject<HTMLElement | null> }) {
  const [, tick] = useState(0);
  const [copied, setCopied] = useState(false);
  const scroll = useRef(new FrameStats());

  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 400);
    const el = scroller.current;
    let frame = 0;
    let last = 0;
    const loop = (now: number) => {
      scroll.current.record(now, 0, undefined);
      frame = performance.now() - last < 120 ? requestAnimationFrame(loop) : 0;
    };
    const onScroll = () => {
      last = performance.now();
      if (frame) return;
      scroll.current.burstStart();
      frame = requestAnimationFrame(loop);
    };
    el?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearInterval(timer);
      cancelAnimationFrame(frame);
      el?.removeEventListener('scroll', onScroll);
    };
  }, [scroller]);

  const s = source.engine();
  const sc = scroll.current.snapshot();
  const renders = [...source.renderTimes()];
  const { count, bytes } = source.pages();
  const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
  const frames = (f: { fps: number; refreshHz: number; frames: number; dropped: number; frameP95: number }) =>
    f.frames ? `${f.fps} fps now of ${f.refreshHz}, ${f.dropped} dropped of ${f.frames + f.dropped}, 95% in ${f.frameP95.toFixed(1)} ms` : 'nothing measured yet';
  const rows: [string, string][] = [
    ['Page turn', s ? frames(s) : '–'],
    ['Touch to frame', s?.inputToFrameP95 ? `95% in ${s.inputToFrameP95.toFixed(1)} ms` : '–'],
    ...(sc.frames ? ([['Scrolling', frames(sc)]] as [string, string][]) : []),
    ['Draw a page', renders.length ? `${percentile(renders, 0.5).toFixed(0)} ms, slowest ${Math.max(...renders).toFixed(0)}` : '–'],
    ['Pages kept', `${count}, ${mb(bytes)}`],
    ['Memory (JS)', heap ? mb(heap) : 'not told by this browser'],
    ['Screen', `${innerWidth}×${innerHeight} at ${devicePixelRatio.toFixed(2)}, ${s ? `${s.renderer}, ${s.mode}` : ''}`],
  ];

  return (
    <section className="debug" aria-label="Performance numbers" data-testid="debug-overlay">
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        onClick={() => {
          source.resetEngine();
          scroll.current.reset();
        }}
      >
        Reset
      </button>
      <button
        type="button"
        onClick={() => {
          const text = [...rows, ['Browser', navigator.userAgent] as const].map(([k, v]) => `${k}: ${v}`).join('\n');
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </section>
  );
}
