import type { TurnFrame } from '../controller';
import type { EngineOptions, PageSize } from '../types';

/** The pages of one view: one page (single layout) or [left, right] (spread). */
export type View = readonly (ImageBitmap | null)[];

/** The view on screen and its neighbours (null where there is none). */
export interface PageViews {
  current: View;
  next: View | null;
  previous: View | null;
}

/** Where the pages sit in the canvas (CSS pixels). */
export interface ViewLayout {
  kind: 'single' | 'spread';
  view: PageSize;
  /** Size of one page. */
  page: PageSize;
  /** The spine: the page's left edge in single layout, the middle of a spread. */
  spineX: number;
  top: number;
}

export interface RenderStats {
  /** Time spent uploading page bitmaps to the GPU in the last `sync` (ms). */
  lastUploadMs: number;
  textures: number;
}

/** Draws pages. Knows nothing about input or animation. */
export interface Renderer {
  readonly kind: 'webgl2' | 'css';
  /** Resize to the host's CSS size at the given device pixel ratio. */
  resize(size: PageSize, pixelRatio: number): void;
  /** Upload/keep exactly these bitmaps (so a turn never waits for an upload). */
  sync(views: PageViews): void;
  render(views: PageViews, frame: TurnFrame | null, layout: ViewLayout, options: EngineOptions): void;
  stats(): RenderStats;
  /** Test hook: read back pixels at CSS coordinates of the last render. */
  readPixels?(points: { x: number; y: number }[]): [number, number, number][];
  destroy(): void;
}

/** All bitmaps referenced by a set of views. */
export function bitmapsOf(views: PageViews): Set<ImageBitmap> {
  const out = new Set<ImageBitmap>();
  for (const v of [views.current, views.next, views.previous]) {
    for (const b of v ?? []) if (b) out.add(b);
  }
  return out;
}

/**
 * Which bitmap plays which role in a frame.
 *   sheet / sheetBack  the turning page and what is printed on its back
 *   under              the page revealed underneath it
 *   opposite           the page across the spine (spread only), where the sheet lands
 */
export function rolesFor(views: PageViews, frame: TurnFrame | null, layout: ViewLayout) {
  const cur = views.current;
  if (!frame) return null;
  const fwd = frame.dir === 'forward';
  const next = views.next ?? [];
  const prev = views.previous ?? [];
  if (layout.kind === 'single') {
    return {
      sheet: (fwd ? cur[0] : prev[0]) ?? null,
      sheetBack: null,
      under: (fwd ? next[0] : cur[0]) ?? null,
      opposite: null,
    };
  }
  return fwd
    ? { sheet: cur[1] ?? null, sheetBack: next[0] ?? null, under: next[1] ?? null, opposite: cur[0] ?? null }
    : { sheet: cur[0] ?? null, sheetBack: prev[1] ?? null, under: prev[0] ?? null, opposite: cur[1] ?? null };
}
