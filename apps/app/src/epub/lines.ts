/**
 * Breaking text into lines, for EPUB pages we draw ourselves (docs/adr/0018).
 *
 * Lines of a paragraph are chosen together: of all ways to use the fewest
 * lines, take the one with the most even right edge (a small version of
 * Knuth and Plass). Greedy breaking leaves a very short line whenever the
 * next word happens to be long.
 */
import type { EpubImage } from '../core-bridge/generated/EpubImage';
import type { TextMark } from '../core-bridge/generated/TextMark';

/** Width of `text` in CSS pixels for a canvas `font` value. */
export type Measure = (font: string, text: string) => number;

/** A stretch of a line drawn in one go. Offsets are into the chapter's text. */
export interface Frag {
  x: number;
  w: number;
  text: string;
  font: string;
  /** Baseline, and the box around the letters, from the top of the line. */
  base: number;
  top: number;
  h: number;
  /** Where the text starts in the chapter; -1 for list markers and the like. */
  start: number;
  link?: boolean;
  soft?: boolean;
  image?: { href: string; alt: string };
}

export interface Line {
  h: number;
  w: number;
  frags: Frag[];
  /** First character, and the first of the next line. */
  start: number;
  end: number;
}

export interface TextStyle {
  family: string;
  mono: string;
  size: number;
  weight: number;
  lineHeight: number;
  soft?: boolean;
  /** Formulas may break after an operator. */
  math?: boolean;
}

export interface Inline {
  text: string;
  /** Offset of `text` in the chapter. */
  at: number;
  marks: readonly TextMark[];
  images: readonly EpubImage[];
}

/** Bold is this heavy (all our fonts are variable). */
const BOLD = 650;

interface Token {
  s: number;
  e: number;
  w: number;
  font: string;
  shift: number;
  link: boolean;
  image?: EpubImage & { w: number; h: number };
}

/** Tokens that must stay together, and the space before them. */
interface Unit {
  gap: number;
  w: number;
  tokens: Token[];
}

const isCjk = (c: string) => /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(c);
const CLOSING = '、。，．」』）】！？”’)]}.,;:!?';

/** May a line end between `a` and `b` (neither is a space)? */
function canBreak(a: string, b: string, math = false): boolean {
  if (math && ('+−×·=<>≤≥,'.includes(a) || (a === ')' && b === '('))) return true;
  if (CLOSING.includes(b)) return false;
  if (isCjk(a) || isCjk(b)) return true;
  // After a hyphen, dash or slash, but not inside "3-4" or "--flag".
  return '-–—/'.includes(a) && /[\p{L}“‘("]/u.test(b);
}

export function fontOf(st: TextStyle, m: Partial<TextMark>): string {
  const small = m.sup || m.sub ? 0.72 : 1;
  const size = st.size * small * (m.code ? 0.88 : 1);
  return `${m.italic ? 'italic ' : ''}${m.bold ? Math.max(BOLD, st.weight) : st.weight} ${Math.round(size * 100) / 100}px ${m.code ? st.mono : st.family}`;
}

/** The text cut where its style changes. */
function* runs(t: Inline): Generator<[number, number, Partial<TextMark>]> {
  let at = 0;
  for (const m of t.marks) {
    if (m.start > at) yield [at, m.start, {}];
    if (m.end > at) yield [Math.max(at, m.start), m.end, m];
    at = Math.max(at, m.end);
  }
  if (at < t.text.length) yield [at, t.text.length, {}];
}

/** Paragraphs (split at forced breaks) of unbreakable units. */
function units(t: Inline, st: TextStyle, width: number, maxImageH: number, measure: Measure): Unit[][] {
  const out: Unit[][] = [[]];
  let gap = 0;
  let glue = false; // the next token continues the current unit
  const add = (tok: Token) => {
    const para = out.at(-1)!;
    const last = para.at(-1);
    if (glue && last && gap === 0) {
      last.tokens.push(tok);
      last.w += tok.w;
    } else {
      para.push({ gap: para.length ? gap : 0, w: tok.w, tokens: [tok] });
    }
    gap = 0;
    glue = true;
  };
  for (const [from, to, m] of runs(t)) {
    const font = fontOf(st, m);
    const shift = m.sup ? -0.36 * st.size : m.sub ? 0.16 * st.size : 0;
    const space = measure(font, ' ');
    let i = from;
    while (i < to) {
      const c = t.text[i]!;
      if (c === '\n') {
        out.push([]);
        gap = 0;
        glue = false;
        i++;
      } else if (c === ' ' || c === '\t') {
        gap += space;
        i++;
      } else if (c === '\ufffc') {
        const img = t.images.find((x) => x.at === i);
        // Pictures are sized for 16px text; keep them in proportion.
        const natural = st.size / 16;
        const [iw, ih] = img?.width && img.height ? [img.width * natural, img.height * natural] : [st.size * 2, st.size];
        const k = Math.min(1, width / iw, maxImageH / ih);
        const image = { at: i, href: '', alt: '', width: 0, height: 0, ...img, w: iw * k, h: ih * k };
        add({ s: i, e: i + 1, w: image.w, font, shift: 0, link: !!m.link, image });
        i++;
      } else {
        let e = i + 1;
        while (e < to && !' \t\n\ufffc'.includes(t.text[e]!) && !canBreak(t.text[e - 1]!, t.text[e]!, st.math)) e++;
        if (i > 0 && glue && gap === 0 && canBreak(t.text[i - 1]!, c, st.math)) glue = false;
        add({ s: i, e, w: measure(font, t.text.slice(i, e)), font, shift, link: !!m.link });
        i = e;
      }
    }
  }
  // A word wider than the line is cut into pieces that fit.
  for (const para of out) {
    for (let k = 0; k < para.length; k++) {
      const u = para[k]!;
      if (u.w <= width) continue;
      const parts: Unit[] = [];
      let cur: Unit = { gap: u.gap, w: 0, tokens: [] };
      const close = () => {
        if (cur.tokens.length) parts.push(cur);
        cur = { gap: 0, w: 0, tokens: [] };
      };
      for (const tok of u.tokens) {
        let s = tok.s;
        while (s < tok.e) {
          let e = tok.e;
          let w = tok.w;
          if (cur.w + w > width || s > tok.s) {
            // The longest piece that still fits (at least one letter).
            let lo = s + 1;
            let hi = tok.e;
            const fits = (n: number) => cur.w + measure(tok.font, t.text.slice(s, n)) <= width;
            while (lo < hi) {
              const mid = (lo + hi + 1) >> 1;
              if (fits(mid)) lo = mid;
              else hi = mid - 1;
            }
            // Never between the halves of one character.
            if (/[\udc00-\udfff]/.test(t.text[lo] ?? '')) lo++;
            e = lo;
            w = tok.image ? tok.w : measure(tok.font, t.text.slice(s, e));
            if (cur.w + w > width && cur.tokens.length) {
              close();
              continue;
            }
          }
          cur.tokens.push({ ...tok, s, e, w });
          cur.w += w;
          s = e;
          if (s < tok.e) close();
        }
      }
      close();
      para.splice(k, 1, ...parts);
      k += parts.length - 1;
    }
  }
  return out;
}

/** Best line ends for units: fewest lines, then the most even right edge. */
function chooseBreaks(us: Unit[], width: number): number[] {
  const n = us.length;
  const cost = new Float64Array(n + 1).fill(Infinity);
  const prev = new Int32Array(n + 1);
  cost[0] = 0;
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (let j = i; j < n; j++) {
      w += (j > i ? us[j]!.gap : 0) + us[j]!.w;
      if (w > width + 0.01 && j > i) break;
      const slack = Math.max(0, width - w) / width;
      // The last line may be short, but one word alone looks stranded.
      const c = cost[i]! + 1000 + (j === n - 1 ? (slack > 0.85 ? 0.3 : 0) : slack * slack);
      if (c < cost[j + 1]!) {
        cost[j + 1] = c;
        prev[j + 1] = i;
      }
    }
  }
  const ends: number[] = [];
  for (let j = n; j > 0; j = prev[j]!) ends.push(j);
  return ends.reverse();
}

export function breakLines(t: Inline, st: TextStyle, width: number, maxImageH: number, measure: Measure): Line[] {
  const lines: Line[] = [];
  const lh = st.size * st.lineHeight;
  for (const para of units(t, st, width, maxImageH, measure)) {
    let from = 0;
    for (const to of para.length ? chooseBreaks(para, width) : [0]) {
      const tallest = Math.max(0, ...para.slice(from, to).flatMap((u) => u.tokens.map((k) => k.image?.h ?? 0)));
      // Room for a picture taller than the text around it.
      const h = Math.max(lh, tallest + lh * 0.35);
      const base = h - lh / 2 + st.size * 0.34;
      const box = { base, top: base - st.size * 0.95, h: st.size * 1.25 };
      const frags: Frag[] = [];
      let x = 0;
      let lastEnd = -1;
      for (const [k, u] of para.slice(from, to).entries()) {
        if (k > 0) x += u.gap;
        for (const tok of u.tokens) {
          const last = frags.at(-1);
          const joined = t.text.slice(lastEnd, tok.s);
          if (tok.image) {
            const { href, alt, h: ih, w } = tok.image;
            frags.push({ x, w, text: '\ufffc', font: tok.font, base, top: base - ih, h: ih, start: t.at + tok.s, link: tok.link, image: { href, alt } });
          } else if (last && !last.image && last.font === tok.font && !!last.link === tok.link && last.base === base + tok.shift && !joined.trim()) {
            last.text += joined + t.text.slice(tok.s, tok.e);
            last.w = x + tok.w - last.x;
          } else {
            frags.push({ ...box, base: base + tok.shift, x, w: tok.w, text: t.text.slice(tok.s, tok.e), font: tok.font, start: t.at + tok.s, link: tok.link, soft: !!st.soft });
          }
          x += tok.w;
          lastEnd = tok.e;
        }
      }
      const start = para[from]?.tokens[0]?.s;
      lines.push({ h, w: x, frags, start: start === undefined ? -1 : t.at + start, end: 0 });
      from = to;
    }
  }
  // Every character belongs to a line: a line runs to the start of the next.
  let next = t.at + t.text.length;
  for (const l of [...lines].reverse()) {
    l.end = next;
    if (l.start < 0) l.start = next;
    next = l.start;
  }
  if (lines[0]) lines[0].start = t.at;
  return lines;
}
