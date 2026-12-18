/**
 * PDF.js page -> PageInput for the layout pipeline in reader-core.
 *
 * Shared by the app and the benchmark (bench/extract.ts runs it in Node), so
 * it uses only PDF.js APIs and erasable TypeScript (Node strips the types).
 *
 * What it collects:
 *   - text runs: string, position (baseline, y down), width, font size,
 *     font, whether the text is rotated, and optional glyph widths;
 *   - fonts: PostScript name (needs `fontExtraProperties: true` when the
 *     document is opened) and generic family;
 *   - graphics: bounding boxes of images and drawn paths, tracked through the
 *     operator list's transformation matrices (for figure detection).
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import type { FontInfo } from '../core-bridge/generated/FontInfo.ts';
import type { PageInput } from '../core-bridge/generated/PageInput.ts';
import type { Rect } from '../core-bridge/generated/Rect.ts';
import type { TextRun } from '../core-bridge/generated/TextRun.ts';

type Matrix = number[];

/** The parts of the PDF.js module this file needs (passed in, so it works with either build). */
export interface PdfjsApi {
  OPS: Record<string, number>;
  Util: { transform(m1: Matrix, m2: Matrix): Matrix };
}

/** Relative glyph widths for a string in a generic font family (UTF-16 units). */
export type Measure = (text: string, family: string) => number[] | undefined;

/** Pages with more drawing operations than this keep only the first ones (huge vector maps). */
const MAX_GRAPHICS = 3000;

function transformPoint(m: Matrix, x: number, y: number): [number, number] {
  return [m[0]! * x + m[2]! * y + m[4]!, m[1]! * x + m[3]! * y + m[5]!];
}

function boxOf(m: Matrix, x0: number, y0: number, x1: number, y1: number): Rect {
  const pts = [transformPoint(m, x0, y0), transformPoint(m, x1, y0), transformPoint(m, x0, y1), transformPoint(m, x1, y1)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

async function graphicsOf(page: PDFPageProxy, viewport: Matrix, pdfjs: PdfjsApi): Promise<Rect[]> {
  const { OPS, Util } = pdfjs;
  const ops = await page.getOperatorList();
  const out: Rect[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const images = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat,
    OPS.paintSolidColorImageMask,
    OPS.paintInlineImageXObjectGroup,
  ]);
  for (let i = 0; i < ops.fnArray.length && out.length < MAX_GRAPHICS; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = Util.transform(ctm, args as Matrix);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      const m = args?.[0] as Matrix | null;
      if (Array.isArray(m) || (m && typeof m === 'object' && 'length' in m)) ctm = Util.transform(ctm, Array.from(m as ArrayLike<number>));
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (images.has(fn)) {
      out.push(boxOf(Util.transform(viewport, ctm), 0, 0, 1, 1));
    } else if (fn === OPS.constructPath) {
      // [op, [path data], minMax]: minMax is the path's box in user space.
      const minMax = args?.[2] as ArrayLike<number> | undefined;
      if (minMax && minMax.length >= 4 && Number.isFinite(minMax[0])) {
        out.push(boxOf(Util.transform(viewport, ctm), minMax[0]!, minMax[1]!, minMax[2]!, minMax[3]!));
      }
    }
  }
  return out;
}

export async function extractPage(page: PDFPageProxy, index: number, pdfjs: PdfjsApi, measure?: Measure): Promise<PageInput> {
  const vp = page.getViewport({ scale: 1 });
  const viewport = Array.from(vp.transform);
  // The operator list loads the fonts, which gives their real names.
  const graphics = await graphicsOf(page, viewport, pdfjs).catch(() => [] as Rect[]);
  const content = await page.getTextContent();

  const fonts: FontInfo[] = [];
  const fontIndex = new Map<string, number>();
  const runs: TextRun[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue;
    let fi = fontIndex.get(item.fontName);
    if (fi === undefined) {
      let name = item.fontName;
      try {
        if (page.commonObjs.has(item.fontName)) {
          const f = page.commonObjs.get(item.fontName) as { name?: string } | undefined;
          if (f?.name) name = f.name;
        }
      } catch {
        // keep the internal name
      }
      const family = content.styles[item.fontName]?.fontFamily ?? 'sans-serif';
      fi = fonts.length;
      fonts.push({ name, family });
      fontIndex.set(item.fontName, fi);
    }
    const tx = pdfjs.Util.transform(viewport, item.transform as Matrix);
    const angle = Math.atan2(tx[1]!, tx[0]!);
    const rotated = Math.abs(angle) > 0.1 && Math.abs(Math.abs(angle) - Math.PI) > 0.1;
    const run: TextRun = {
      text: item.str,
      x: tx[4]!,
      baseline: tx[5]!,
      width: item.width,
      size: Math.hypot(tx[2]!, tx[3]!),
      font: fi,
      rotated,
    };
    const weights = measure?.(item.str, fonts[fi]!.family);
    if (weights) run.weights = weights;
    runs.push(run);
  }
  return { index, width: vp.width, height: vp.height, fonts, runs, graphics };
}
