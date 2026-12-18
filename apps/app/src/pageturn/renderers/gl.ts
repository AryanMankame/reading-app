/** Small WebGL2 helpers. */

export function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('createShader failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader compile failed: ${log}`);
  }
  return shader;
}

export interface Program {
  program: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

export function link(gl: WebGL2RenderingContext, vsSource: string, fsSource: string): Program {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  if (!program) throw new Error('createProgram failed');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`program link failed: ${gl.getProgramInfoLog(program)}`);
  }
  const u: Program['u'] = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) u[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, u };
}

/**
 * The fold-aligned strip mesh: columns 0..segments+2, two rows. Column i
 * becomes a distance from the fold axis in the vertex shader, so the curl's
 * outline always falls on mesh lines (no stair-steps on diagonal folds).
 */
export function makeStrip(segments: number): { grid: Float32Array; indices: Uint16Array } {
  const columns = segments + 2;
  const grid = new Float32Array((columns + 1) * 2 * 2);
  let k = 0;
  for (let i = 0; i <= columns; i++) {
    grid[k++] = i;
    grid[k++] = 0;
    grid[k++] = i;
    grid[k++] = 1;
  }
  const indices = new Uint16Array(columns * 6);
  k = 0;
  for (let i = 0; i < columns; i++) {
    const a = i * 2;
    indices[k++] = a;
    indices[k++] = a + 1;
    indices[k++] = a + 2;
    indices[k++] = a + 2;
    indices[k++] = a + 1;
    indices[k++] = a + 3;
  }
  return { grid, indices };
}

/**
 * Paper grain: tiling value noise with two octaves, made once on the CPU.
 * A texture lookup per pixel is much cheaper on phones than computing noise
 * in the shader.
 */
export function makeGrain(size = 128): Uint8Array {
  const rand = mulberry32(0x5eed);
  const octave = (cells: number) => {
    const lattice = Array.from({ length: cells * cells }, () => rand());
    const at = (x: number, y: number) => lattice[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)]!;
    return (x: number, y: number) => {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = smooth(fx - x0);
      const ty = smooth(fy - y0);
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      return top * (1 - ty) + bottom * ty;
    };
  };
  const coarse = octave(16);
  const fine = octave(64);
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = 0.45 * coarse(x, y) + 0.35 * fine(x, y) + 0.2 * rand();
      out[y * size + x] = Math.round(v * 255);
    }
  }
  return out;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
