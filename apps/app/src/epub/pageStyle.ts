/** From the reader's settings and the screen to the shape of a page. */
import type { Settings } from '../app/settings';
import type { PageStyle } from './typeset';

export const FONTS = {
  literata: { name: 'Literata', css: '"Literata Variable", Georgia, serif' },
  geist: { name: 'Geist', css: '"Geist Variable", system-ui, sans-serif' },
} as const;
const MONO = '"Geist Mono Variable", ui-monospace, monospace';

export const MIN_SIZE = 14;
export const MAX_SIZE = 32;
export const SPACING = { tight: 1.35, normal: 1.55, loose: 1.8 } as const;
const MARGIN = { narrow: 14, normal: 26, wide: 44 } as const;
/** Lines longer than about 70 letters are tiring to read. */
const MEASURE_EM = 34;

export function pageStyle(
  s: Pick<Settings, 'fontFamily' | 'fontSize' | 'lineSpacing' | 'textMargins'>,
  page: { width: number; height: number },
  scrolling: boolean,
): PageStyle {
  const margin = MARGIN[s.textMargins];
  const pageW = Math.max(120, page.width);
  const pageH = Math.max(160, page.height);
  const padX = Math.max(Math.min(margin, pageW * 0.14), (pageW - MEASURE_EM * s.fontSize) / 2);
  // While scrolling, pages follow each other: no deep white bands between.
  // Otherwise the first line clears the top bar (56px) when it shows.
  const pad = scrolling ? 12 : Math.min(44, pageH * 0.07);
  const padTop = scrolling ? pad : Math.min(60, pageH * 0.09);
  return {
    family: FONTS[s.fontFamily].css,
    mono: MONO,
    size: s.fontSize,
    lineHeight: SPACING[s.lineSpacing],
    pageW,
    pageH,
    padX,
    padTop,
    padBottom: pad,
  };
}
