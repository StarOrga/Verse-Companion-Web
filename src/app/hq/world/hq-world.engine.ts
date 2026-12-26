import { WORLD_BAKE, WORLD_VERTEX, WORLD_VIEW } from './hq-world.shaders';
import { DEEP_SPACE, Rgb, SurfaceSpot, WORLD_KINDS, WORLD_LOOKS, WorldId } from './hq-world.model';

/** Where the disc stands: centre and radius as shares of the canvas height, x from the left, y from the top. */
export interface WorldDisc {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** The marked place in canvas px, `front` false while it is behind the limb. */
export interface WorldMark {
  readonly x: number;
  readonly y: number;
  readonly front: boolean;
}

export interface WorldOptions {
  readonly accent: Rgb;
  /** One frame and no motion (prefers-reduced-motion). */
  readonly still: boolean;
  /** Upper bound of the backing store scale. */
  readonly maxDpr: number;
  readonly onFrame?: (m: WorldMark) => void;
  readonly onReady?: () => void;
  readonly onLost?: () => void;
}

const MAP_W = 1024;
const MAP_H = 512;
/** The motion is a slow sway and drifting clouds: 30 frames a second look the same as 60 and cost half. */
const FRAME_MS = 1000 / 30 - 2;
const REVEAL_MS = 1400;
/** Largest edge of the backing store. */
const MAX_EDGE = 1600;
/** Where the marked place stands on the disc: a little towards the lit side, so it never sits dead centre. */
const VIEW_LON = -14;
const VIEW_LAT = 12;
const RAD = Math.PI / 180;

type Uniforms = Record<string, WebGLUniformLocation | null>;

/**
 * Draws one procedural planet into one canvas. Framework-free. The caller owns visibility: {@link setRunning} pauses
 * every frame; {@link destroy} gives the context back at once, so switching between HQ pages never piles contexts up.
 */
export class HqWorldEngine {
  private readonly gl: WebGL2RenderingContext;
  private readonly view: WebGLProgram;
  private readonly viewU: Uniforms;
  private maps: { surface: WebGLTexture; detail: WebGLTexture } | null = null;
  private raf = 0;
  private last = 0;
  private revealAt = 0;
  private running = false;
  private lost = false;
  private body: WorldId = DEEP_SPACE;
  private spot: SurfaceSpot = { lon: 0, lat: 0 };
  private disc: WorldDisc = { x: 0.5, y: 0.5, r: 0.42 };
  private grid = 0.16;
  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
    this.setRunning(false);
    this.opts.onLost?.();
  };

  /** Null without WebGL2 (the caller keeps its CSS disc). */
  static create(canvas: HTMLCanvasElement, opts: WorldOptions): HqWorldEngine | null {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) return null;
    try {
      return new HqWorldEngine(canvas, gl, opts);
    } catch {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
  }

  private constructor(private readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, private readonly opts: WorldOptions) {
    this.gl = gl;
    this.view = this.program(WORLD_VIEW);
    this.viewU = this.uniforms(this.view);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    canvas.addEventListener('webglcontextlost', this.onLost);
  }

  /** Shows another body or place. A new body is baked once (one draw) and comes out of the dark. */
  show(body: WorldId, spot: SurfaceSpot): void {
    const known = body in WORLD_LOOKS ? body : DEEP_SPACE;
    this.spot = spot;
    if (known !== this.body || !this.maps) {
      this.body = known;
      if (this.lost) return;
      this.bake();
      this.revealAt = performance.now();
    }
    this.paintOnce();
  }

  setLayout(disc: WorldDisc, grid: number): void {
    this.disc = disc;
    this.grid = grid;
    this.paintOnce();
  }

  setRunning(on: boolean): void {
    const go = on && !this.lost;
    if (go === this.running) return;
    this.running = go;
    if (go) this.raf = requestAnimationFrame(this.tick);
    else cancelAnimationFrame(this.raf);
  }

  /** Fits the backing store to the box; true when it changed. */
  resize(cssW: number, cssH: number): boolean {
    const dpr = Math.min(this.opts.maxDpr, globalThis.devicePixelRatio || 1);
    const k = Math.min(1, MAX_EDGE / Math.max(1, cssW * dpr, cssH * dpr));
    const w = Math.max(1, Math.round(cssW * dpr * k));
    const h = Math.max(1, Math.round(cssH * dpr * k));
    if (w === this.canvas.width && h === this.canvas.height) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    this.paintOnce();
    return true;
  }

  destroy(): void {
    this.setRunning(false);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.lost = true;
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (now - this.last < FRAME_MS) return;
    this.last = now;
    this.paint(now);
    // Without motion the reveal still runs once, then the picture stands.
    if (this.opts.still) this.setRunning(false);
  };

  private paintOnce(): void {
    if (this.maps && !this.lost && !this.running) this.paint(performance.now());
  }

  private paint(now: number): void {
    const { gl, viewU: u } = this;
    const maps = this.maps;
    if (!maps) return;
    const look = WORLD_LOOKS[this.body];
    const w = this.canvas.width;
    const h = this.canvas.height;
    const t = this.opts.still ? 0 : now / 1000;
    const lon = this.spot.lon - VIEW_LON + Math.sin(t / 19) * 5;
    const lat = this.spot.lat - VIEW_LAT + Math.sin(t / 27) * 1.6;
    const turn = viewToBody(lon * RAD, lat * RAD);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.view);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, maps.surface);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, maps.detail);
    gl.uniform1i(u['surface'], 0);
    gl.uniform1i(u['detail'], 1);
    gl.uniform2f(u['res'], w, h);
    gl.uniform3f(u['disc'], this.disc.x, 1 - this.disc.y, this.disc.r);
    gl.uniformMatrix3fv(u['turn'], false, turn);
    const sun = Math.sin(t / 41) * 0.1;
    const sx = -0.62 + sun, sy = 0.5, sz = 0.42, sl = Math.hypot(sx, sy, sz);
    gl.uniform3f(u['sun'], sx / sl, sy / sl, sz / sl);
    gl.uniform3fv(u['air'], look.air as unknown as number[]);
    gl.uniform3fv(u['glow'], look.glow as unknown as number[]);
    gl.uniform3fv(u['accent'], this.opts.accent as unknown as number[]);
    gl.uniform1f(u['airDepth'], look.airDepth);
    gl.uniform1f(u['glowAmount'], look.glowAmount);
    gl.uniform1f(u['drift'], (t / 900) % (Math.PI * 2));
    gl.uniform1f(u['grid'], this.grid);
    gl.uniform1f(u['time'], t % 1000);
    const k = Math.min(1, (now - this.revealAt) / REVEAL_MS);
    gl.uniform1f(u['reveal'], this.opts.still ? 1 : 1 - Math.pow(1 - k, 3));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.opts.onFrame?.(projectSpot(this.spot, turn, this.disc, h));
  }

  private bake(): void {
    const { gl } = this;
    const look = WORLD_LOOKS[this.body];
    this.dropMaps();
    const surface = this.texture();
    const detail = this.texture();
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, surface, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, detail, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    // The bake program runs once per body: made here, dropped right after.
    const prog = this.program(WORLD_BAKE);
    const u = this.uniforms(prog);
    gl.useProgram(prog);
    gl.viewport(0, 0, MAP_W, MAP_H);
    gl.uniform3fv(u['low'], look.low as unknown as number[]);
    gl.uniform3fv(u['mid'], look.mid as unknown as number[]);
    gl.uniform3fv(u['high'], look.high as unknown as number[]);
    gl.uniform1f(u['seed'], look.seed);
    gl.uniform1f(u['clouds'], look.clouds);
    gl.uniform1f(u['glowAmount'], look.glowAmount);
    gl.uniform1i(u['kind'], WORLD_KINDS.indexOf(look.kind));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteProgram(prog);
    for (const t of [surface, detail]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    this.maps = { surface, detail };
    this.opts.onReady?.();
  }

  private texture(): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 11, gl.RGBA8, MAP_W, MAP_H);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }

  private dropMaps(): void {
    if (!this.maps) return;
    this.gl.deleteTexture(this.maps.surface);
    this.gl.deleteTexture(this.maps.detail);
    this.maps = null;
  }

  private program(fragment: string): WebGLProgram {
    const { gl } = this;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, WORLD_VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type);
      if (!s) throw new Error('hq-world: no shader');
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
      gl.deleteShader(s);
    }
    gl.bindAttribLocation(prog, 0, 'p');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`hq-world: ${gl.getProgramInfoLog(prog)}`);
    return prog;
  }

  private uniforms(prog: WebGLProgram): Uniforms {
    const { gl } = this;
    const out: Uniforms = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(prog, i)?.name;
      if (name) out[name] = gl.getUniformLocation(prog, name);
    }
    return out;
  }
}

/** Column-major matrix from view space (x right, y up, z to the reader) to body space, with (lon, lat) facing the reader. */
export function viewToBody(lon: number, lat: number): Float32Array {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  return new Float32Array([cl, 0, -sl, -sp * sl, cp, -sp * cl, cp * sl, sp, cp * cl]);
}

/** A surface spot on screen, in canvas px (y down), for the disc `disc` of a canvas `h` px tall. */
export function projectSpot(spot: SurfaceSpot, turn: Float32Array, disc: WorldDisc, h: number): WorldMark {
  const lon = spot.lon * RAD, lat = spot.lat * RAD;
  const d = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  // The matrix is a rotation: its transpose leads back to view space.
  const x = turn[0] * d[0] + turn[1] * d[1] + turn[2] * d[2];
  const y = turn[3] * d[0] + turn[4] * d[1] + turn[5] * d[2];
  const z = turn[6] * d[0] + turn[7] * d[1] + turn[8] * d[2];
  return { x: (disc.x + x * disc.r) * h, y: (disc.y - y * disc.r) * h, front: z > 0.05 };
}
