/**
 * PageTurnEngine: the public face of the page-turn feature.
 *
 *   const engine = new PageTurnEngine(hostElement, { mode: 'curl' });
 *   engine.setPages({ current, next, previous });   // ImageBitmaps
 *   engine.on('turned', (dir) => { ...load the new neighbours, setPages() });
 *
 * It owns the canvas, listens to Pointer Events (touch, mouse and pen alike),
 * runs the frame loop only while something moves, and hands drawing to a
 * renderer: WebGL2 when available, a CSS 3D fold otherwise.
 *
 * It knows nothing about PDF or EPUB: pages are just bitmaps.
 */
import { TurnController, type Side, type TapZone, type TurnFrame } from './controller';
import { FrameStats, type FrameStatsSnapshot } from './FrameStats';
import { CssRenderer } from './renderers/CssRenderer';
import type { PageViews, Renderer, ViewLayout } from './renderers/types';
import { WebGLRenderer } from './renderers/WebGLRenderer';
import { DEFAULT_OPTIONS, type Direction, type EngineOptions, type TurnMode } from './types';

export type { PageViews, View, ViewLayout } from './renderers/types';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

interface EngineEvents {
  turned: (dir: Direction) => void;
  cancelled: (dir: Direction) => void;
  /** A tap that did not turn a page; `point` is in host CSS pixels. */
  tap: (zone: TapZone, point: { x: number; y: number }) => void;
}

export interface EngineStats extends FrameStatsSnapshot {
  renderer: 'webgl2' | 'css';
  mode: TurnMode;
  pixelRatio: number;
  uploadMs: number;
  textures: number;
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export class PageTurnEngine {
  private options: EngineOptions;
  private readonly canvas: HTMLCanvasElement | null;
  private renderer: Renderer;
  private readonly controller: TurnController;
  private readonly frameStats = new FrameStats();
  private views: PageViews = { current: [], next: null, previous: null };
  private layout: ViewLayout = {
    kind: 'single',
    view: { width: 1, height: 1 },
    page: { width: 1, height: 1 },
    spineX: 0,
    top: 0,
  };
  private interactive = true;
  private downPoint = { x: 0, y: 0 };
  /** Which side the current gesture started on (decides the coordinate frame). */
  private gestureSide: Side = 'right';
  private listeners: { [K in keyof EngineEvents]: Set<EngineEvents[K]> } = {
    turned: new Set(),
    cancelled: new Set(),
    tap: new Set(),
  };
  private rafId = 0;
  private wasBusy = false;
  private pointerId: number | null = null;
  private rect: DOMRect;
  private lastInputTime: number | undefined;
  private lastConsumedInput: number | undefined;
  private readonly resizeObserver: ResizeObserver;
  private readonly motionQuery: MediaQueryList | null;
  private pixelRatio = 1;
  private lastFrame: TurnFrame | null = null;
  /** Why WebGL2 could not be used, when the CSS fallback is active. */
  fallbackReason: string | null = null;

  constructor(
    private readonly host: HTMLElement,
    options: DeepPartial<EngineOptions> = {},
  ) {
    this.options = merge(DEFAULT_OPTIONS, options);
    const style = host.style;
    if (getComputedStyle(host).position === 'static') style.position = 'relative';
    style.touchAction = 'none'; // we handle every touch ourselves
    style.userSelect = 'none';
    style.setProperty('-webkit-user-select', 'none');
    style.setProperty('-webkit-touch-callout', 'none');
    style.overflow = 'hidden';

    let renderer: Renderer;
    let canvas: HTMLCanvasElement | null = document.createElement('canvas');
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });
    host.append(canvas);
    try {
      renderer = new WebGLRenderer(canvas, this.options.antialias, () => this.handleContextRestored());
    } catch (err) {
      this.fallbackReason = err instanceof Error ? err.message : String(err);
      console.warn(`page-turn: using the CSS fallback (${this.fallbackReason})`);
      canvas.remove();
      canvas = null;
      renderer = new CssRenderer(host);
    }
    this.canvas = canvas;
    this.renderer = renderer;

    this.rect = host.getBoundingClientRect();
    this.motionQuery = typeof matchMedia === 'function' ? matchMedia(REDUCED_MOTION) : null;
    this.motionQuery?.addEventListener('change', this.handleMotionChange);

    this.controller = new TurnController(
      { width: this.rect.width || 1, height: this.rect.height || 1 },
      this.effectiveMode(),
      this.options.physics,
      {
        canTurn: (dir) => (dir === 'forward' ? !!this.views.next : !!this.views.previous),
        onTurned: (dir) => this.handleTurned(dir),
        onCancelled: (dir) => this.emit('cancelled', dir),
        onTap: (zone) => this.emit('tap', zone, this.downPoint),
      },
      this.options.predictionMs,
    );

    host.addEventListener('pointerdown', this.onPointerDown);
    host.addEventListener('pointermove', this.onPointerMove);
    host.addEventListener('pointerup', this.onPointerUp);
    host.addEventListener('pointercancel', this.onPointerCancel);
    host.addEventListener('lostpointercapture', this.onPointerCancel);
    host.addEventListener('contextmenu', preventDefault);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  // ------------------------------------------------------------ public API

  get rendererKind(): 'webgl2' | 'css' {
    return this.renderer.kind;
  }

  /**
   * The view on screen and its neighbours. A view is [page] in single
   * layout and [left, right] in a spread; null where there is no view.
   */
  setPages(views: PageViews): void {
    this.views = { current: views.current, next: views.next, previous: views.previous };
    // Upload now, while nothing moves, so a turn never waits for the GPU.
    this.renderer.sync(this.views);
    this.requestFrame();
  }

  /** Where the pages are drawn inside the host (CSS pixels). */
  getLayout(): ViewLayout {
    return this.layout;
  }

  /** Asked first about every tap; true means it was handled (a link), so no page turns. */
  tapFilter: ((at: { x: number; y: number }) => boolean) | null = null;

  /** Ignore touches (e.g. while the page is zoomed and panning instead). */
  setInteractive(on: boolean): void {
    this.interactive = on;
    if (!on) this.cancelGesture();
  }

  /** Abandon the current drag; the page falls back. */
  cancelGesture(): void {
    if (this.pointerId !== null) {
      if (this.host.hasPointerCapture(this.pointerId)) this.host.releasePointerCapture(this.pointerId);
      this.pointerId = null;
    }
    this.controller.cancelGesture();
    this.requestFrame();
  }

  /** Turn the page automatically (as a tap on the edge does). */
  turn(dir: Direction): boolean {
    const started = this.controller.autoTurn(dir);
    if (started) this.requestFrame();
    return started;
  }

  setOptions(options: DeepPartial<EngineOptions>): void {
    const antialiasBefore = this.options.antialias;
    this.options = merge(this.options, options);
    this.controller.setLayout(this.options.layout);
    this.controller.setMode(this.effectiveMode());
    this.controller.setDirectionByMotion(this.vertical);
    this.controller.setPhysics(this.options.physics, this.options.predictionMs);
    if (antialiasBefore !== this.options.antialias) {
      console.info('antialias changes apply when the engine is recreated');
    }
    this.resize();
  }

  getOptions(): EngineOptions {
    return this.options;
  }

  /** The mode actually used: Curl becomes Slide when the user prefers reduced motion. */
  effectiveMode(): TurnMode {
    if (this.options.mode === 'curl' && (this.motionQuery?.matches || this.options.axis === 'vertical')) return 'slide';
    return this.options.mode;
  }

  on<K extends keyof EngineEvents>(event: K, listener: EngineEvents[K]): () => void {
    this.listeners[event].add(listener);
    return () => this.listeners[event].delete(listener);
  }

  stats(): EngineStats {
    const r = this.renderer.stats();
    return {
      ...this.frameStats.snapshot(),
      renderer: this.renderer.kind,
      mode: this.effectiveMode(),
      pixelRatio: this.pixelRatio,
      uploadMs: r.lastUploadMs,
      textures: r.textures,
    };
  }

  resetStats(): void {
    this.frameStats.reset();
  }

  get busy(): boolean {
    return this.controller.busy;
  }

  /** The views currently set (read-only, for the app and tests). */
  get currentPages(): Readonly<PageViews> {
    return this.views;
  }

  /** Test hook: draw the current state and read back pixel colours (CSS coordinates). */
  debugReadPixels(points: { x: number; y: number }[]): [number, number, number][] | null {
    if (!this.renderer.readPixels) return null;
    this.renderer.render(this.views, this.lastFrame, this.layout, this.options);
    return this.renderer.readPixels(points);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.motionQuery?.removeEventListener('change', this.handleMotionChange);
    this.host.removeEventListener('pointerdown', this.onPointerDown);
    this.host.removeEventListener('pointermove', this.onPointerMove);
    this.host.removeEventListener('pointerup', this.onPointerUp);
    this.host.removeEventListener('pointercancel', this.onPointerCancel);
    this.host.removeEventListener('lostpointercapture', this.onPointerCancel);
    this.host.removeEventListener('contextmenu', preventDefault);
    this.renderer.destroy();
    this.canvas?.remove();
    for (const set of Object.values(this.listeners)) set.clear();
  }

  // ------------------------------------------------------------ internals

  private emit<K extends keyof EngineEvents>(event: K, ...args: Parameters<EngineEvents[K]>): void {
    for (const l of this.listeners[event]) (l as (...a: Parameters<EngineEvents[K]>) => void)(...args);
  }

  private handleTurned(dir: Direction): void {
    // Shift the views ourselves so the very next frame already shows the new
    // page; the app then supplies the new neighbour through setPages().
    const v = this.views;
    this.views =
      dir === 'forward'
        ? { previous: v.current, current: v.next ?? [], next: null }
        : { next: v.current, current: v.previous ?? [], previous: null };
    this.emit('turned', dir);
  }

  private handleMotionChange = () => {
    this.controller.setMode(this.effectiveMode());
  };

  private handleContextRestored(): void {
    this.renderer.sync(this.views);
    this.requestFrame();
  }

  private resize(): void {
    this.rect = this.host.getBoundingClientRect();
    const size = { width: Math.max(1, this.rect.width), height: Math.max(1, this.rect.height) };
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.options.maxPixelRatio);
    this.renderer.resize(size, this.pixelRatio);
    this.layout = computeLayout(size, this.options.layout, this.options.pageAspect);
    this.controller.setLayout(this.options.layout);
    this.controller.setDirectionByMotion(this.vertical);
    // Vertically the controller works in a frame turned a quarter: its x runs
    // down the page (so a swipe up moves "towards the spine") and y across.
    const pg = this.layout.page;
    this.controller.setPage(this.vertical ? { width: pg.height, height: pg.width } : pg);
    this.requestFrame();
  }

  /** Host coordinates of a pointer event. */
  private toHost(e: PointerEvent): { x: number; y: number } {
    return { x: e.clientX - this.rect.left, y: e.clientY - this.rect.top };
  }

  /** Host coordinates -> the turning sheet's frame (see TurnFrame). */
  private toSheet(p: { x: number; y: number }): { x: number; y: number } {
    const { spineX, top } = this.layout;
    if (this.vertical) return { x: p.y - top, y: p.x - spineX };
    const mirrored = this.layout.kind === 'spread' && this.gestureSide === 'left';
    return { x: mirrored ? spineX - p.x : p.x - spineX, y: p.y - top };
  }

  private get vertical(): boolean {
    return this.options.axis === 'vertical' && this.options.layout === 'single';
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!this.interactive) return;
    if (this.pointerId !== null || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.pointerId = e.pointerId;
    this.rect = this.host.getBoundingClientRect();
    this.host.setPointerCapture(e.pointerId);
    const h = this.toHost(e);
    this.downPoint = h;
    const { spineX, page } = this.layout;
    this.gestureSide =
      this.layout.kind === 'spread' ? (h.x >= spineX ? 'right' : 'left') : h.x - spineX >= page.width / 2 ? 'right' : 'left';
    const p = this.toSheet(h);
    this.lastInputTime = e.timeStamp;
    this.controller.pointerDown(e.timeStamp, p.x, p.y, this.gestureSide);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    // Coalesced events carry every touch sample since the last event (touch
    // screens often sample at 120-240 Hz); they make the velocity estimate
    // and the prediction much better.
    const samples = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const s of samples.length ? samples : [e]) {
      const p = this.toSheet(this.toHost(s));
      this.controller.pointerMove(s.timeStamp, p.x, p.y);
    }
    this.lastInputTime = e.timeStamp;
    if (this.controller.busy) this.requestFrame();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    const at = this.toHost(e);
    if (this.controller.phaseName === 'pressing' && this.tapFilter?.(at)) {
      this.controller.cancelGesture();
      return;
    }
    const p = this.toSheet(this.toHost(e));
    this.controller.pointerUp(e.timeStamp, p.x, p.y);
    this.requestFrame();
  };

  private onPointerCancel = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.controller.pointerCancel();
    this.requestFrame();
  };

  private requestFrame(): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  private onFrame = (now: number) => {
    this.rafId = 0;
    const busy = this.controller.busy;
    if (busy && !this.wasBusy) this.frameStats.burstStart();
    const t0 = performance.now();
    const frame = this.controller.frame(now);
    this.lastFrame = frame;
    this.renderer.render(this.views, frame, this.layout, this.options);
    if (busy) {
      // Only frames that use a new input event say something about latency.
      const fresh =
        this.pointerId !== null && this.lastInputTime !== undefined && this.lastInputTime !== this.lastConsumedInput;
      const inputAge = fresh ? now - this.lastInputTime! : undefined;
      this.lastConsumedInput = this.lastInputTime;
      this.frameStats.record(now, performance.now() - t0, inputAge);
    }
    this.wasBusy = this.controller.busy;
    if (this.controller.busy) this.requestFrame();
  };
}

/**
 * Fit the page(s) into the host. With no aspect ratio a single page fills
 * the host (the demo); otherwise pages keep their shape, centred, with a
 * small margin.
 */
export function computeLayout(
  view: { width: number; height: number },
  kind: 'single' | 'spread',
  aspect: number | null,
): ViewLayout {
  if (aspect === null || aspect <= 0) {
    if (kind === 'single') return { kind, view, page: { ...view }, spineX: 0, top: 0 };
    const w = view.width / 2;
    return { kind, view, page: { width: w, height: view.height }, spineX: w, top: 0 };
  }
  const margin = Math.min(16, view.width * 0.02, view.height * 0.02);
  const availW = Math.max(1, view.width - 2 * margin);
  const availH = Math.max(1, view.height - 2 * margin);
  const across = kind === 'spread' ? 2 : 1;
  let h = availH;
  let w = h * aspect;
  if (w * across > availW) {
    w = availW / across;
    h = w / aspect;
  }
  const top = (view.height - h) / 2;
  const spineX = kind === 'spread' ? view.width / 2 : (view.width - w) / 2;
  return { kind, view, page: { width: w, height: h }, spineX, top };
}

function preventDefault(e: Event): void {
  e.preventDefault();
}

function merge<T>(base: T, patch: DeepPartial<T>): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === undefined) continue;
    const b = out[k];
    out[k] =
      v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object'
        ? merge(b, v as DeepPartial<typeof b>)
        : v;
  }
  return out as T;
}
