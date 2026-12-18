/**
 * Draws a numbered test page: running header, coloured chapter band, page
 * number, justified-looking text lines, an occasional figure, and a footer.
 * Each page looks distinct, so a turn (and the mirrored back side) is easy to
 * judge by eye. Works on OffscreenCanvas (worker) and HTMLCanvasElement.
 */
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface TestPageSpec {
  index: number;
  count: number;
  width: number; // CSS px
  height: number; // CSS px
  pixelRatio: number;
  dark: boolean;
}

const WORDS = (
  'the reader keeps every highlight anchored to a block of text so that a new edition of the ' +
  'book can still find it recursive cuts split a page along its widest gaps and give the ' +
  'reading order of two columns a page curls around a cylinder whose radius grows and ' +
  'shrinks as it turns spaced repetition brings a passage back just before you would forget ' +
  'it search ranks blocks with a formula that rewards rare words and short passages'
).split(' ');

export function bandHue(index: number): number {
  return (index * 47) % 360;
}

export function drawTestPage(ctx: Ctx, s: TestPageSpec): void {
  const { width: W, height: H, pixelRatio: dpr, dark } = s;
  ctx.save();
  ctx.scale(dpr, dpr);

  const paper = dark ? '#24211d' : '#f7f1e5';
  const ink = dark ? '#ddd5c6' : '#2d2822';
  const soft = dark ? '#8e8577' : '#8a7f70';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  const m = Math.max(18, W * 0.08);
  const serif = 'Georgia, "Times New Roman", serif';

  // Running header
  ctx.fillStyle = soft;
  ctx.font = `${Math.max(9, W * 0.024)}px ${serif}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`Chapter ${Math.floor(s.index / 6) + 1} · Notes on reading`, m, m * 0.8);

  // Coloured band (hue identifies the page in tests)
  const hue = bandHue(s.index);
  ctx.fillStyle = `hsl(${hue} ${dark ? 35 : 55}% ${dark ? 40 : 62}%)`;
  const bandY = m * 1.15;
  const bandH = Math.max(28, H * 0.075);
  ctx.fillRect(m, bandY, W - 2 * m, bandH);
  ctx.fillStyle = dark ? '#111' : '#fff';
  ctx.font = `600 ${bandH * 0.55}px ${serif}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(`Page ${s.index + 1}`, m + bandH * 0.35, bandY + bandH / 2);

  // Body text as real words, wrapped
  ctx.fillStyle = ink;
  const fontSize = Math.max(10, W * 0.036);
  ctx.font = `${fontSize}px ${serif}`;
  ctx.textBaseline = 'alphabetic';
  const lineH = fontSize * 1.5;
  let y = bandY + bandH + lineH * 1.4;
  const hasFigure = s.index % 3 === 1;
  const figTop = H * 0.48;
  const figH = H * 0.2;
  let w = s.index * 7;
  while (y < H - m * 1.6) {
    if (hasFigure && y > figTop - lineH * 0.5 && y < figTop + figH + lineH) {
      y = figTop + figH + lineH * 1.6;
      continue;
    }
    let line = '';
    while (true) {
      const word = WORDS[w % WORDS.length]!;
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > W - 2 * m) break;
      line = next;
      w++;
    }
    ctx.fillText(line, m, y);
    y += lineH;
  }

  if (hasFigure) {
    ctx.strokeStyle = soft;
    ctx.lineWidth = 1;
    ctx.strokeRect(m, figTop, W - 2 * m, figH);
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const fx = m + ((W - 2 * m) * i) / 12;
      const fy = figTop + figH * (0.85 - 0.6 * Math.abs(Math.sin(i * 0.6 + s.index)));
      if (i === 0) ctx.moveTo(fx, fy);
      else ctx.lineTo(fx, fy);
    }
    ctx.strokeStyle = `hsl(${hue} 60% 45%)`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = soft;
    ctx.font = `italic ${fontSize * 0.85}px ${serif}`;
    ctx.fillText(`Figure ${s.index + 1}. A curve that changes with every page.`, m, figTop + figH + fontSize * 1.2);
  }

  // Footer
  ctx.fillStyle = soft;
  ctx.font = `${Math.max(9, W * 0.026)}px ${serif}`;
  ctx.textAlign = 'center';
  ctx.fillText(`— ${s.index + 1} of ${s.count} —`, W / 2, H - m * 0.6);
  ctx.restore();
}
