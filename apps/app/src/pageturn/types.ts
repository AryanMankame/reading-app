/** Shared types and tunable options of the page-turn engine. */

export interface Vec2 {
  x: number;
  y: number;
}

export interface PageSize {
  width: number;
  height: number;
}

/** forward = to the next page (drag right-to-left); back = to the previous page. */
export type Direction = 'forward' | 'back';

/** How a turn looks. `none` switches pages instantly. */
export type TurnMode = 'curl' | 'slide' | 'none';

export interface PhysicsOptions {
  /** Curl radius at the start and end of a turn, as a fraction of page width. */
  radiusMin: number;
  /** Curl radius in the middle of a turn, as a fraction of page width. */
  radiusMax: number;
  /** A drag that travels this fraction of the width completes the turn. */
  completeFraction: number;
  /** A release faster than this (px/ms, in the turn direction) completes the turn. */
  flickVelocity: number;
  /** Spring stiffness for release animations (natural frequency, rad/s). */
  springOmega: number;
  /** Spring damping ratio. Below 1 overshoots a little, which reads as weight. */
  springZeta: number;
  /** Spring natural frequency for tap-triggered automatic turns (rad/s). */
  autoTurnOmega: number;
}

export interface LookOptions {
  /** Colour shown on the back of the page, mixed with the show-through. */
  backTint: [number, number, number];
  /** How much of the front content shows through on the back (0..1). */
  backShowThrough: number;
  /** Strength of the paper grain (0 = none). */
  grain: number;
  /** Darkness of the shadow cast on the page underneath (0..1). */
  shadow: number;
  /** Darkening in the crease next to the fold (0..1). */
  foldShade: number;
  /** Strength of the highlight along the curve (0..1). */
  specular: number;
  /** Background behind the pages. */
  background: [number, number, number];
  /** Colour treatment of the page images: as printed, sepia, or dark. */
  filter: 'none' | 'sepia' | 'dark';
}

export interface EngineOptions {
  mode: TurnMode;
  /** One page, or two side by side turning over the spine. */
  layout: 'single' | 'spread';
  /**
   * Which way pages move: sideways (turn left), or vertically (swipe up for
   * the next page). Vertical is single-page and slides (no curl).
   */
  axis: 'horizontal' | 'vertical';
  /**
   * Page width / height. Pages are fitted into the host with margins.
   * null: a single page fills the host exactly.
   */
  pageAspect: number | null;
  /** Device-pixel-ratio cap for the canvas; the main lever for GPU fill rate. */
  maxPixelRatio: number;
  /** Mesh columns around the cylinder (the flat parts need none). */
  curlSegments: number;
  /** Predict the finger this many ms ahead (0 disables prediction). */
  predictionMs: number;
  /** Use MSAA for smooth page edges. */
  antialias: boolean;
  physics: PhysicsOptions;
  look: LookOptions;
  debug: { wireframe: boolean };
}

export const LIGHT_LOOK: LookOptions = {
  backTint: [0.96, 0.93, 0.87],
  backShowThrough: 0.16,
  grain: 0.05,
  shadow: 0.45,
  foldShade: 0.22,
  specular: 0.12,
  background: [0.86, 0.82, 0.75],
  filter: 'none',
};

export const SEPIA_LOOK: LookOptions = {
  backTint: [0.93, 0.89, 0.8],
  backShowThrough: 0.16,
  grain: 0.05,
  shadow: 0.45,
  foldShade: 0.22,
  specular: 0.1,
  background: [0.8, 0.74, 0.63],
  filter: 'sepia',
};

export const DARK_LOOK: LookOptions = {
  backTint: [0.17, 0.16, 0.14],
  backShowThrough: 0.2,
  grain: 0.06,
  shadow: 0.6,
  foldShade: 0.3,
  specular: 0.05,
  background: [0.08, 0.075, 0.07],
  filter: 'none',
};

export const DEFAULT_OPTIONS: EngineOptions = {
  mode: 'curl',
  layout: 'single',
  axis: 'horizontal',
  pageAspect: null,
  maxPixelRatio: 2,
  curlSegments: 48,
  predictionMs: 16,
  antialias: true,
  physics: {
    radiusMin: 0.03,
    radiusMax: 0.13,
    completeFraction: 0.4,
    flickVelocity: 0.45,
    springOmega: 15,
    springZeta: 0.72,
    autoTurnOmega: 9.5,
  },
  look: LIGHT_LOOK,
  debug: { wireframe: false },
};
