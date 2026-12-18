/**
 * Zoom and pan maths for a page shown inside a viewport.
 *
 * The page (width × height CSS px at zoom 1) is drawn with its top-left
 * corner at `origin` in viewport coordinates and scaled by `scale`. A point
 * q on the page appears at origin + scale · q.
 */
export interface ZoomState {
  scale: number;
  origin: { x: number; y: number };
}

export interface Box {
  width: number;
  height: number;
}

export const MIN_SCALE = 1;
export const MAX_SCALE = 6;

/**
 * Scale by `factor` keeping the page point under `focus` (viewport coords)
 * under it, as a pinch or a double-tap feels like it should.
 */
export function zoomAbout(z: ZoomState, factor: number, focus: { x: number; y: number }): ZoomState {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE * 0.8, z.scale * factor));
  const k = scale / z.scale;
  return {
    scale,
    origin: { x: focus.x - (focus.x - z.origin.x) * k, y: focus.y - (focus.y - z.origin.y) * k },
  };
}

export function panBy(z: ZoomState, dx: number, dy: number): ZoomState {
  return { scale: z.scale, origin: { x: z.origin.x + dx, y: z.origin.y + dy } };
}

/**
 * Keep the page covering the viewport where it is larger than it, and
 * centred where it is smaller (no panning into empty space).
 */
export function clampZoom(z: ZoomState, page: Box, viewport: Box): ZoomState {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, z.scale));
  const w = page.width * scale;
  const h = page.height * scale;
  const fit = (pos: number, size: number, view: number) =>
    size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, pos));
  return { scale, origin: { x: fit(z.origin.x, w, viewport.width), y: fit(z.origin.y, h, viewport.height) } };
}

/** The part of the page (in page CSS px) visible in the viewport. */
export function visibleRegion(z: ZoomState, page: Box, viewport: Box): { x: number; y: number; width: number; height: number } {
  const x0 = Math.max(0, -z.origin.x / z.scale);
  const y0 = Math.max(0, -z.origin.y / z.scale);
  const x1 = Math.min(page.width, (viewport.width - z.origin.x) / z.scale);
  const y1 = Math.min(page.height, (viewport.height - z.origin.y) / z.scale);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}
