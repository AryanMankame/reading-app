/**
 * WebGL2 page renderer: the page underneath as a flat quad, the turning page
 * as a mesh bent by the vertex shader.
 *
 * Per frame the CPU only sets a handful of uniforms (axis, n, radius); the
 * mesh itself never changes, so a frame is two draw calls.
 */
import type { TurnFrame } from '../controller';
import type { EngineOptions, PageSize } from '../types';
import { link, makeGrain, makeStrip, type Program } from './gl';
import type { PageBitmaps, Renderer, RenderStats } from './types';
import sheetVert from './shaders/sheet.vert.glsl?raw';
import sheetFrag from './shaders/sheet.frag.glsl?raw';
import underVert from './shaders/under.vert.glsl?raw';
import underFrag from './shaders/under.frag.glsl?raw';

const GRAIN_SIZE = 128;

export class WebGLRenderer implements Renderer {
  readonly kind = 'webgl2' as const;
  private gl: WebGL2RenderingContext;
  private sheet!: Program;
  private under!: Program;
  private meshVao!: WebGLVertexArrayObject;
  private quadVao!: WebGLVertexArrayObject;
  private meshIndexCount = 0;
  private meshSegments = 0;
  private grain!: WebGLTexture;
  private blank!: WebGLTexture;
  private textures = new Map<ImageBitmap, WebGLTexture>();
  private size: PageSize = { width: 1, height: 1 };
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
    this.sheet = link(gl, sheetVert, sheetFrag);
    this.under = link(gl, underVert, underFrag);

    // Full-page quad for the page underneath.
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

    // 1x1 white page, used while a page bitmap is not ready.
    this.blank = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([250, 246, 238, 255]));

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
    this.size = size;
    this.pixelRatio = pixelRatio;
    const w = Math.max(1, Math.round(size.width * pixelRatio));
    const h = Math.max(1, Math.round(size.height * pixelRatio));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  sync(pages: PageBitmaps): void {
    if (this.lost) return;
    const gl = this.gl;
    const wanted = new Set([pages.current, pages.next, pages.previous].filter((b): b is ImageBitmap => !!b));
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

  render(pages: PageBitmaps, frame: TurnFrame | null, o: EngineOptions): void {
    if (this.lost) return;
    const gl = this.gl;
    this.ensureMesh(o.curlSegments);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const [br, bg, bb] = o.look.background;
    gl.clearColor(br, bg, bb, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const view = [this.size.width, this.size.height] as const;
    const page = view; // M1: the page fills the canvas

    // Which page is underneath and which one turns.
    const forward = frame?.dir === 'forward';
    const underBitmap = !frame ? pages.current : forward ? pages.next : pages.current;
    const sheetBitmap = !frame ? null : forward ? pages.current : pages.previous;

    // --- page underneath
    const u = this.under.u;
    gl.useProgram(this.under.program);
    gl.uniform2f(u.uPage!, page[0], page[1]);
    gl.uniform2f(u.uView!, view[0], view[1]);
    gl.uniform2f(u.uOrigin!, 0, 0);
    gl.uniform1f(u.uShadow!, o.look.shadow);
    gl.uniform1f(u.uGrainAmount!, o.look.grain);
    if (frame?.kind === 'curl') {
      const c = frame.curl;
      gl.uniform1i(u.uMode!, 1);
      gl.uniform2f(u.uAxis!, c.axis.x, c.axis.y);
      gl.uniform2f(u.uN!, c.n.x, c.n.y);
      gl.uniform1f(u.uR!, c.r);
      // Lift rises quickly as the page leaves and fades as it lands.
      gl.uniform1f(u.uLift!, Math.sqrt(Math.sin(Math.PI * Math.min(1, c.progress))));
    } else if (frame?.kind === 'slide') {
      gl.uniform1i(u.uMode!, 2);
      gl.uniform1f(u.uSlideEdge!, page[0] + frame.offset);
    } else {
      gl.uniform1i(u.uMode!, 0);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex(underBitmap));
    gl.uniform1i(u.uTex!, 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.grain);
    gl.uniform1i(u.uGrain!, 2);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!frame) return;

    // --- the turning page
    const s = this.sheet.u;
    gl.useProgram(this.sheet.program);
    gl.uniform2f(s.uPage!, page[0], page[1]);
    gl.uniform2f(s.uView!, view[0], view[1]);
    gl.uniform2f(s.uOrigin!, 0, 0);
    // Fold frame: for a slide, a vertical "axis" beyond the right edge so the
    // whole page is flat.
    const axis = frame.kind === 'curl' ? frame.curl.axis : { x: page[0] + 1, y: 0 };
    const n = frame.kind === 'curl' ? frame.curl.n : { x: 1, y: 0 };
    const r = frame.kind === 'curl' ? frame.curl.r : 0;
    gl.uniform1i(s.uMode!, frame.kind === 'curl' ? 1 : 2);
    gl.uniform2f(s.uAxis!, axis.x, axis.y);
    gl.uniform2f(s.uN!, n.x, n.y);
    gl.uniform1f(s.uR!, r);
    gl.uniform1f(s.uSlide!, frame.kind === 'slide' ? frame.offset : 0);
    gl.uniform1f(s.uSegments!, o.curlSegments);
    // The page's extent in fold coordinates (s along n, t along the axis),
    // padded by a pixel so the soft edge is not cut off.
    let sMin = Infinity;
    let sMax = -Infinity;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (const [cx, cy] of [
      [0, 0],
      [page[0], 0],
      [0, page[1]],
      [page[0], page[1]],
    ] as const) {
      const sv = (cx - axis.x) * n.x + (cy - axis.y) * n.y;
      const tv = -(cx - axis.x) * n.y + (cy - axis.y) * n.x;
      sMin = Math.min(sMin, sv);
      sMax = Math.max(sMax, sv);
      tMin = Math.min(tMin, tv);
      tMax = Math.max(tMax, tv);
    }
    gl.uniform4f(s.uRange!, sMin - 1, sMax + 1, tMin - 1, tMax + 1);
    gl.uniform3f(s.uBackTint!, ...o.look.backTint);
    gl.uniform1f(s.uShowThrough!, o.look.backShowThrough);
    gl.uniform1f(s.uGrainAmount!, o.look.grain);
    gl.uniform1f(s.uFoldShade!, o.look.foldShade);
    gl.uniform1f(s.uFlapShadow!, o.look.shadow * 0.6);
    gl.uniform1f(s.uSpecular!, o.look.specular);
    gl.uniform1i(s.uWire!, o.debug.wireframe ? 1 : 0);
    gl.uniform1i(s.uHasBack!, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex(sheetBitmap));
    gl.uniform1i(s.uFront!, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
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
