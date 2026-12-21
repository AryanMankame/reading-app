/**
 * WebGL2 page renderer.
 *
 * At rest: one flat quad per visible page. During a turn: the page across
 * the spine (spread only), the page revealed underneath, and the turning
 * sheet, a strip mesh bent by the vertex shader. Per frame the CPU only sets
 * a handful of uniforms; the mesh never changes.
 */
import type { TurnFrame } from '../controller';
import type { EngineOptions, PageSize } from '../types';
import { link, makeGrain, makeStrip, type Program } from './gl';
import { bitmapsOf, rolesFor, type PageViews, type Renderer, type RenderStats, type ViewLayout } from './types';
import commonGlsl from './shaders/common.glsl?raw';
import sheetVert from './shaders/sheet.vert.glsl?raw';
import sheetFrag from './shaders/sheet.frag.glsl?raw';
import flatVert from './shaders/flat.vert.glsl?raw';
import flatFrag from './shaders/flat.frag.glsl?raw';

const GRAIN_SIZE = 128;
const FILTERS = { none: 0, sepia: 1, dark: 2 } as const;
const withCommon = (src: string) => src.replace('// #include common', commonGlsl);

export class WebGLRenderer implements Renderer {
  readonly kind = 'webgl2' as const;
  private gl: WebGL2RenderingContext;
  private sheet!: Program;
  private flat!: Program;
  private meshVao!: WebGLVertexArrayObject;
  private quadVao!: WebGLVertexArrayObject;
  private meshIndexCount = 0;
  private meshSegments = 0;
  private grain!: WebGLTexture;
  private blank!: WebGLTexture;
  private textures = new Map<ImageBitmap, WebGLTexture>();
  private pixelRatio = 1;
  private lastUploadMs = 0;
  private lost = false;

  /** Throws if WebGL2 is unavailable; the engine then falls back to CSS. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    antialias: boolean,
    private readonly onRestored: () => void,
  ) {
    const gl = canvas.getContext('webgl2', {
      antialias,
      alpha: false,
      depth: true,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.handleLost);
    canvas.addEventListener('webglcontextrestored', this.handleRestored);
    this.init();
  }

  private handleLost = (e: Event) => {
    e.preventDefault(); // tells the browser we will restore
    this.lost = true;
  };

  private handleRestored = () => {
    this.lost = false;
    this.textures.clear(); // all GPU objects are gone
    this.meshSegments = 0;
    this.init();
    this.onRestored();
  };

  private init(): void {
    const gl = this.gl;
    this.sheet = link(gl, sheetVert, withCommon(sheetFrag));
    this.flat = link(gl, flatVert, withCommon(flatFrag));

    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // Paper grain (R8, tiling).
    this.grain = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.grain);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, GRAIN_SIZE, GRAIN_SIZE, 0, gl.RED, gl.UNSIGNED_BYTE, makeGrain(GRAIN_SIZE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    // 1x1 paper-white page, used while a page bitmap is not ready.
    this.blank = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([252, 250, 246, 255]));

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE); // both sides of the paper are visible
  }

  private ensureMesh(segments: number): void {
    if (this.meshSegments === segments) return;
    const gl = this.gl;
    const { grid, indices } = makeStrip(segments);
    if (this.meshVao) gl.deleteVertexArray(this.meshVao);
    this.meshVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.meshVao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.meshIndexCount = indices.length;
    this.meshSegments = segments;
  }

  resize(size: PageSize, pixelRatio: number): void {
    this.pixelRatio = pixelRatio;
    const w = Math.max(1, Math.round(size.width * pixelRatio));
    const h = Math.max(1, Math.round(size.height * pixelRatio));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  sync(views: PageViews): void {
    if (this.lost) return;
    const gl = this.gl;
    const wanted = bitmapsOf(views);
    for (const [bitmap, tex] of this.textures) {
      if (!wanted.has(bitmap)) {
        gl.deleteTexture(tex);
        this.textures.delete(bitmap);
      }
    }
    const t0 = performance.now();
    let uploaded = false;
    for (const bitmap of wanted) {
      if (this.textures.has(bitmap)) continue;
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures.set(bitmap, tex);
      uploaded = true;
    }
    if (uploaded) this.lastUploadMs = performance.now() - t0;
  }

  private tex(bitmap: ImageBitmap | null): WebGLTexture {
    return (bitmap && this.textures.get(bitmap)) || this.blank;
  }

  render(views: PageViews, frame: TurnFrame | null, layout: ViewLayout, o: EngineOptions): void {
    if (this.lost) return;
    const gl = this.gl;
    this.ensureMesh(o.curlSegments);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const [br, bg, bb] = o.look.background;
    gl.clearColor(br, bg, bb, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const { page, spineX, top } = layout;
    const rightRect = [spineX, top, page.width, page.height] as const;
    const leftRect = [spineX - page.width, top, page.width, page.height] as const;

    if (!frame) {
      if (layout.kind === 'single') {
        this.drawFlat(views.current[0] ?? null, rightRect, layout, o, null, 0, false);
      } else {
        this.drawFlat(views.current[0] ?? null, leftRect, layout, o, null, 0, false);
        this.drawFlat(views.current[1] ?? null, rightRect, layout, o, null, 0, false);
      }
      return;
    }

    const roles = rolesFor(views, frame, layout)!;
    const flip = frame.flip;
    // The turning side's rect and the side across the spine.
    const nearRect = layout.kind === 'single' ? rightRect : flip ? leftRect : rightRect;
    const farRect = flip ? rightRect : leftRect;

    if (layout.kind === 'spread') this.drawFlat(roles.opposite, farRect, layout, o, frame, 3, flip);
    this.drawFlat(roles.under, nearRect, layout, o, frame, frame.kind === 'curl' ? 1 : 2, flip);
    this.drawSheet(roles.sheet, roles.sheetBack, layout, o, frame);
  }

  private drawFlat(
    bitmap: ImageBitmap | null,
    rect: readonly [number, number, number, number],
    layout: ViewLayout,
    o: EngineOptions,
    frame: TurnFrame | null,
    shadowKind: number,
    flip: boolean,
  ): void {
    if (!bitmap && shadowKind !== 1) return; // no page here (e.g. past the last page)
    const gl = this.gl;
    const u = this.flat.u;
    gl.useProgram(this.flat.program);
    gl.uniform4f(u.uRect!, ...rect);
    gl.uniform2f(u.uView!, layout.view.width, layout.view.height);
    gl.uniform2f(u.uSpine!, layout.spineX, layout.top);
    gl.uniform1i(u.uFlip!, flip ? 1 : 0);
    gl.uniform2f(u.uPage!, layout.page.width, layout.page.height);
    gl.uniform1i(u.uFilter!, FILTERS[o.look.filter]);
    gl.uniform1f(u.uShadow!, o.look.shadow);
    gl.uniform1f(u.uGrainAmount!, o.look.grain);
    gl.uniform1i(u.uShadowKind!, frame ? shadowKind : 0);
    if (frame?.kind === 'curl') {
      const c = frame.curl;
      gl.uniform2f(u.uAxis!, c.axis.x, c.axis.y);
      gl.uniform2f(u.uN!, c.n.x, c.n.y);
      gl.uniform1f(u.uR!, c.r);
      // Lift rises quickly as the page leaves and fades as it lands.
      gl.uniform1f(u.uLift!, Math.sqrt(Math.sin(Math.PI * Math.min(1, c.progress))));
    } else if (frame?.kind === 'slide') {
      const vertical = o.axis === 'vertical' && layout.kind === 'single';
      gl.uniform1i(u.uVertical!, vertical ? 1 : 0);
      gl.uniform1f(u.uSlideEdge!, (vertical ? layout.page.height : layout.page.width) + frame.offset);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex(bitmap));
    gl.uniform1i(u.uTex!, 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.grain);
    gl.uniform1i(u.uGrain!, 2);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private drawSheet(
    front: ImageBitmap | null,
    back: ImageBitmap | null,
    layout: ViewLayout,
    o: EngineOptions,
    frame: TurnFrame,
  ): void {
    const gl = this.gl;
    const s = this.sheet.u;
    const page = layout.page;
    gl.useProgram(this.sheet.program);
    gl.uniform2f(s.uPage!, page.width, page.height);
    gl.uniform2f(s.uView!, layout.view.width, layout.view.height);
    gl.uniform2f(s.uSpine!, layout.spineX, layout.top);
    gl.uniform1i(s.uFlip!, frame.flip ? 1 : 0);
    gl.uniform1i(s.uFilter!, FILTERS[o.look.filter]);

    // Fold frame: for a slide, a vertical "axis" beyond the outer edge so the
    // whole page is flat.
    const axis = frame.kind === 'curl' ? frame.curl.axis : { x: page.width + 1, y: 0 };
    const n = frame.kind === 'curl' ? frame.curl.n : { x: 1, y: 0 };
    const r = frame.kind === 'curl' ? frame.curl.r : 0;
    gl.uniform1i(s.uMode!, frame.kind === 'curl' ? 1 : 2);
    gl.uniform2f(s.uAxis!, axis.x, axis.y);
    gl.uniform2f(s.uN!, n.x, n.y);
    gl.uniform1f(s.uR!, r);
    gl.uniform1f(s.uSlide!, frame.kind === 'slide' ? frame.offset : 0);
    gl.uniform1i(s.uVertical!, o.axis === 'vertical' && layout.kind === 'single' ? 1 : 0);
    gl.uniform1i(s.uSlideShowBack!, frame.kind === 'slide' && !!back && frame.progress > 0.5 ? 1 : 0);
    gl.uniform1f(s.uSegments!, o.curlSegments);
    // The page's extent in fold coordinates (s along n, t along the axis),
    // padded by a pixel so the soft edge is not cut off.
    let sMin = Infinity;
    let sMax = -Infinity;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (const [cx, cy] of [
      [0, 0],
      [page.width, 0],
      [0, page.height],
      [page.width, page.height],
    ] as const) {
      const sv = (cx - axis.x) * n.x + (cy - axis.y) * n.y;
      const tv = -(cx - axis.x) * n.y + (cy - axis.y) * n.x;
      sMin = Math.min(sMin, sv);
      sMax = Math.max(sMax, sv);
      tMin = Math.min(tMin, tv);
      tMax = Math.max(tMax, tv);
    }
    gl.uniform4f(s.uRange!, sMin - 1, sMax + 1, tMin - 1, tMax + 1);

    // Texture orientation. The sheet frame runs from the spine outwards, so
    // a left page (mirrored frame) is sampled mirrored. Its back is seen
    // from behind once turned over, which mirrors it again (curl), while a
    // slide shows it without turning it over.
    const flip = frame.flip;
    gl.uniform1i(s.uFrontFlipU!, flip ? 1 : 0);
    gl.uniform1i(s.uBackFlipU!, frame.kind === 'curl' ? (flip ? 0 : 1) : flip ? 1 : 0);
    gl.uniform1i(s.uHasBack!, back ? 1 : 0);

    gl.uniform3f(s.uBackTint!, ...o.look.backTint);
    gl.uniform1f(s.uShowThrough!, o.look.backShowThrough);
    gl.uniform1f(s.uGrainAmount!, o.look.grain);
    gl.uniform1f(s.uFoldShade!, o.look.foldShade);
    gl.uniform1f(s.uFlapShadow!, o.look.shadow * 0.6);
    gl.uniform1f(s.uSpecular!, o.look.specular);
    gl.uniform1i(s.uWire!, o.debug.wireframe ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex(front));
    gl.uniform1i(s.uFront!, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, back ? this.tex(back) : this.blank);
    gl.uniform1i(s.uBack!, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.grain);
    gl.uniform1i(s.uGrain!, 2);
    // Blend only the one-pixel soft page edge.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.meshVao);
    gl.drawElements(gl.TRIANGLES, this.meshIndexCount, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  readPixels(points: { x: number; y: number }[]): [number, number, number][] {
    const gl = this.gl;
    const px = new Uint8Array(4);
    return points.map(({ x, y }) => {
      const dx = Math.round(x * this.pixelRatio);
      const dy = this.canvas.height - 1 - Math.round(y * this.pixelRatio);
      gl.readPixels(dx, dy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return [px[0]!, px[1]!, px[2]!];
    });
  }

  stats(): RenderStats {
    return { lastUploadMs: this.lastUploadMs, textures: this.textures.size };
  }

  destroy(): void {
    const gl = this.gl;
    for (const tex of this.textures.values()) gl.deleteTexture(tex);
    this.textures.clear();
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
