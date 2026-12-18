import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DARK_LOOK,
  DEFAULT_OPTIONS,
  LIGHT_LOOK,
  PageTurnEngine,
  type EngineOptions,
  type EngineStats,
  type TurnMode,
} from '../pageturn';
import { TestPageProvider } from './TestPageProvider';
import './demo.css';

const PAGE_COUNT = 50;
const KEEP_RADIUS = 2;

declare global {
  interface Window {
    __pageturn?: { engine: PageTurnEngine; index: () => number; events: string[] };
  }
}

const prefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

/**
 * Standalone demo of the page-turn engine with generated test pages, an FPS
 * overlay and live tuning controls. Route: #/pageturn
 */
export function PageTurnDemo() {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PageTurnEngine | null>(null);
  const providerRef = useRef<TestPageProvider | null>(null);
  const indexRef = useRef(0);
  const [index, setIndex] = useState(0);
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [dark, setDark] = useState(prefersDark);
  const [options, setOptions] = useState<EngineOptions>(() => ({
    ...DEFAULT_OPTIONS,
    look: prefersDark() ? DARK_LOOK : LIGHT_LOOK,
  }));
  const [bench, setBench] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const engine = engineRef.current;
    const provider = providerRef.current;
    if (!engine || !provider) return;
    const i = indexRef.current;
    provider.keepAround(i, KEEP_RADIUS);
    const view = (j: number) => {
      const b = provider.peek(j);
      return b ? [b] : null;
    };
    engine.setPages({
      current: [provider.peek(i) ?? null],
      next: i + 1 < PAGE_COUNT ? view(i + 1) : null,
      previous: i > 0 ? view(i - 1) : null,
    });
  }, []);

  // Create the engine and the page provider once.
  useEffect(() => {
    const host = hostRef.current!;
    const provider = new TestPageProvider(PAGE_COUNT, dark);
    const engine = new PageTurnEngine(host, options);
    providerRef.current = provider;
    engineRef.current = engine;
    const events: string[] = [];
    window.__pageturn = { engine, index: () => indexRef.current, events };

    provider.onReady = (i) => {
      if (Math.abs(i - indexRef.current) <= 1) refresh();
    };
    const offTurned = engine.on('turned', (dir) => {
      events.push(`turned:${dir}`);
      indexRef.current += dir === 'forward' ? 1 : -1;
      setIndex(indexRef.current);
      refresh();
    });
    const offCancelled = engine.on('cancelled', (dir) => events.push(`cancelled:${dir}`));
    const offTap = engine.on('tap', (zone) => {
      events.push(`tap:${zone}`);
      if (zone === 'center') setPanelOpen((v) => !v);
    });

    let resizeTimer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        const r = host.getBoundingClientRect();
        const pr = Math.min(window.devicePixelRatio || 1, engine.getOptions().maxPixelRatio);
        provider.setSize(Math.round(r.width), Math.round(r.height), pr);
        refresh();
      }, 120);
    });
    ro.observe(host);
    const r = host.getBoundingClientRect();
    provider.setSize(Math.round(r.width), Math.round(r.height), Math.min(window.devicePixelRatio || 1, options.maxPixelRatio));
    refresh();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') engine.turn('forward');
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') engine.turn('back');
    };
    window.addEventListener('keydown', onKey);
    const statsTimer = window.setInterval(() => setStats(engine.stats()), 250);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearInterval(statsTimer);
      window.clearTimeout(resizeTimer);
      ro.disconnect();
      offTurned();
      offCancelled();
      offTap();
      engine.destroy();
      provider.dispose();
      engineRef.current = null;
      providerRef.current = null;
      delete window.__pageturn;
    };
    // Created once; later option changes go through setOptions below.
  }, []);

  useEffect(() => {
    engineRef.current?.setOptions(options);
  }, [options]);

  useEffect(() => {
    setOptions((o) => ({ ...o, look: dark ? DARK_LOOK : LIGHT_LOOK }));
    providerRef.current?.setDark(dark);
    refresh();
  }, [dark, refresh]);

  const set = <K extends keyof EngineOptions>(key: K, value: EngineOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));
  const setPhysics = (key: keyof EngineOptions['physics'], value: number) =>
    setOptions((o) => ({ ...o, physics: { ...o.physics, [key]: value } }));

  const runBenchmark = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setBench('running…');
    engine.resetStats();
    const turns = 10;
    for (let i = 0; i < turns; i++) {
      const dir = i < turns / 2 ? 'forward' : 'back';
      await new Promise<void>((resolve) => {
        const off = engine.on('turned', () => {
          off();
          resolve();
        });
        if (!engine.turn(dir)) {
          off();
          resolve();
        }
      });
      await new Promise((r) => setTimeout(r, 120)); // let the next page upload
    }
    const s = engine.stats();
    setBench(
      `${s.frames} frames · ${s.refreshHz} Hz · p95 ${s.frameP95.toFixed(1)} ms · p99 ${s.frameP99.toFixed(1)} ms · dropped ${s.dropped}`,
    );
  };

  return (
    <div className={`pt-demo ${dark ? 'pt-dark' : ''}`}>
      <header className="pt-bar">
        <a href="#/" className="pt-link">
          ← System check
        </a>
        <span className="pt-title">Page-turn engine</span>
        <button type="button" className="pt-btn" onClick={() => setPanelOpen((v) => !v)} aria-expanded={panelOpen}>
          {panelOpen ? 'Close' : 'Settings'}
        </button>
      </header>

      <div className="pt-stage">
        <div
          ref={hostRef}
          className="pt-host"
          role="img"
          aria-label={`Page ${index + 1} of ${PAGE_COUNT}. Swipe or use the arrow keys to turn pages.`}
          data-testid="pageturn-host"
        />
        <div className="pt-hud" data-testid="hud" aria-live="off">
          {stats && (
            <>
              <b data-testid="fps">{stats.fps}</b> fps · {stats.refreshHz} Hz · p95 {stats.frameP95.toFixed(1)} ms ·
              dropped {stats.dropped}
              <br />
              input→frame p95 {stats.inputToFrameP95.toFixed(1)} ms · work p95 {stats.workP95.toFixed(2)} ms
              <br />
              <span data-testid="renderer">{stats.renderer}</span> · <span data-testid="mode">{stats.mode}</span> · dpr{' '}
              {stats.pixelRatio} · page <span data-testid="page-index">{index + 1}</span>/{PAGE_COUNT}
            </>
          )}
        </div>
      </div>

      {panelOpen && (
        <aside className="pt-panel" aria-label="Page-turn settings">
          <fieldset>
            <legend>Turn style</legend>
            {(['curl', 'slide', 'none'] as TurnMode[]).map((m) => (
              <label key={m}>
                <input type="radio" name="mode" checked={options.mode === m} onChange={() => set('mode', m)} /> {m}
              </label>
            ))}
          </fieldset>
          <label>
            <input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> Dark paper
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.debug.wireframe}
              onChange={(e) => set('debug', { wireframe: e.target.checked })}
            />{' '}
            Show mesh
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.predictionMs > 0}
              onChange={(e) => set('predictionMs', e.target.checked ? 16 : 0)}
            />{' '}
            Predict finger 1 frame ahead
          </label>
          <label>
            Curl segments{' '}
            <select value={options.curlSegments} onChange={(e) => set('curlSegments', Number(e.target.value))}>
              {[12, 24, 48, 96].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pixel ratio cap{' '}
            <select value={options.maxPixelRatio} onChange={(e) => set('maxPixelRatio', Number(e.target.value))}>
              {[1, 1.5, 2, 3].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <Slider label="Curl radius (start/end)" min={0.005} max={0.1} step={0.005} value={options.physics.radiusMin} onChange={(v) => setPhysics('radiusMin', v)} />
          <Slider label="Curl radius (middle)" min={0.03} max={0.3} step={0.01} value={options.physics.radiusMax} onChange={(v) => setPhysics('radiusMax', v)} />
          <Slider label="Complete after" min={0.2} max={0.7} step={0.05} value={options.physics.completeFraction} onChange={(v) => setPhysics('completeFraction', v)} format={(v) => `${Math.round(v * 100)}%`} />
          <Slider label="Flick speed (px/ms)" min={0.2} max={1.5} step={0.05} value={options.physics.flickVelocity} onChange={(v) => setPhysics('flickVelocity', v)} />
          <Slider label="Spring stiffness ω" min={6} max={30} step={0.5} value={options.physics.springOmega} onChange={(v) => setPhysics('springOmega', v)} />
          <Slider label="Spring damping ζ" min={0.4} max={1.2} step={0.02} value={options.physics.springZeta} onChange={(v) => setPhysics('springZeta', v)} />
          <div className="pt-row">
            <button type="button" className="pt-btn" onClick={() => engineRef.current?.resetStats()}>
              Reset stats
            </button>
            <button type="button" className="pt-btn" onClick={runBenchmark} data-testid="bench">
              Auto-turn ×10
            </button>
          </div>
          {bench && <p className="pt-bench">{bench}</p>}
          <p className="pt-hint">
            Drag from the right half to turn forward, from the left half to go back. Tap the outer edges to turn,
            the middle to open this panel. Arrow keys work too.
          </p>
        </aside>
      )}
    </div>
  );
}

function Slider(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <label className="pt-slider">
      <span>
        {props.label} <output>{props.format ? props.format(props.value) : props.value}</output>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}
