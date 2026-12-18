import type { TurnFrame } from '../controller';
import type { EngineOptions, PageSize } from '../types';

export interface PageBitmaps {
  current: ImageBitmap | null;
  next: ImageBitmap | null;
  previous: ImageBitmap | null;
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
  sync(pages: PageBitmaps): void;
  render(pages: PageBitmaps, frame: TurnFrame | null, options: EngineOptions): void;
  stats(): RenderStats;
  /** Test hook: render now and read back pixels at CSS coordinates. */
  readPixels?(points: { x: number; y: number }[]): [number, number, number][];
  destroy(): void;
}
