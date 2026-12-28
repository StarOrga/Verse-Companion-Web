import { DEEP_SPACE, type Rgb, type SurfaceSpot, WORLD_KINDS, WORLD_LOOKS, type WorldId } from '../world/hq-world.model';
import { WORLD_BAKE, WORLD_VERTEX, WORLD_VIEW } from '../world/hq-world.shaders';
import { type ChartDisc, ChartLens, type ChartSystem, legPoints } from './hq-chart.scene';
import type { ChartBody, ChartSpot, ChartWindow } from './hq-chart.scene';
import { DUST_FRAGMENT, DUST_VERTEX, LINE_FRAGMENT, LINE_VERTEX, STAR_FRAGMENT } from './hq-chart.shaders';

/** One picture of the chart, all lengths in CSS px of the canvas. */
export interface ChartFrame {
  /** Still pictures: no frame follows, so a new surface shows in full at once. */
  readonly still?: boolean;
  readonly now: number;
  readonly system: ChartSystem;
  readonly lens: ChartLens;
  readonly win: ChartWindow;
  readonly discs: readonly ChartDisc[];
  /** Legs of the route in order. */
  readonly route: readonly (readonly [ChartSpot, ChartSpot])[];
  /** The body the page is about: gets the fine map. */
  readonly focus: string | null;
  /** Which surface point of a body looks at the reader. */
  readonly facing: (body: ChartBody, now: number) => SurfaceSpot;
}

export interface EngineOptions {
  readonly accent: Rgb;
  readonly maxDpr: number;
  readonly onLost: () => void;
  /** A surface got ready: a chart that stands still has to draw again. */
  readonly onReady: () => void;
}

interface Maps {
  readonly surface: WebGLTexture;
  readonly detail: WebGLTexture;
  readonly fine: boolean;
  /** When it was baked: the planet comes out of the dark from here. */
  readonly at: number;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Prog {
  readonly p: WebGLProgram;
  u: Uniforms;
}

const RAD = Math.PI / 180;
const REVEAL_MS = 1100;
/** Largest edge of the backing store. */
const MAX_EDGE = 2560;
/** Renderers that draw on the processor: every frame would take time from the page, so they get still pictures. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
export const isSoftwareRenderer = (name: unknown): boolean => typeof name === 'string' && SOFTWARE.test(name);
const STARS = 420;
const BELT = 900;
const FLOATS = 10;
const MAX_SEGMENTS = 1400;

/**
 * Draws the star chart: star, orbits, belt, route and every planet, into one canvas with one WebGL2 context for all HQ
 * pages. Stateless between frames except for the baked surfaces. Framework-free; the stage owns the clock and the camera.
 */
export class HqChartEngine {
  readonly software: boolean;
  private readonly progs: Record<'world' | 'bake' | 'line' | 'dust' | 'star', Prog>;
  private readonly vaos: { full: WebGLVertexArrayObject; line: WebGLVertexArrayObject; stars: WebGLVertexArrayObject; belt: WebGLVertexArrayObject };
  private readonly segs = new Float32Array(MAX_SEGMENTS * FLOATS);
  private readonly segBuf: WebGLBuffer;
  private segN = 0;
  private readonly maps = new Map<WorldId, Maps>();
  private linked = false;
  private wait: ReturnType<typeof setTimeout> | undefined;
  private lost = false;
  private dpr = 1;
  private css = { w: 0, h: 0 };
  /** Share of the full resolution (a slow device gets less). */
  private quality = 1;
  private readonly lostListener = (e: Event): void => {
    e.preventDefault();
    this.fail();
  };

  /** Null without WebGL2 (the page keeps its CSS planets). */
  static create(canvas: HTMLCanvasElement, opts: EngineOptions): HqChartEngine | null {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) return null;
    try {
      return new HqChartEngine(canvas, gl, opts);
    } catch {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
  }

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly gl: WebGL2RenderingContext, private readonly opts: EngineOptions) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.software = isSoftwareRenderer(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.progs = {
      world: this.program(WORLD_VERTEX, WORLD_VIEW), bake: this.program(WORLD_VERTEX, WORLD_BAKE), line: this.program(LINE_VERTEX, LINE_FRAGMENT),
      dust: this.program(DUST_VERTEX, DUST_FRAGMENT), star: this.program(WORLD_VERTEX, STAR_FRAGMENT),
    };
    gl.flush();
    const full = this.vao(new Float32Array([-1, -1, 3, -1, -1, 3]), 2);
    const line = this.vao(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), 2);
    this.segBuf = gl.createBuffer();
    gl.bindVertexArray(line);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.segBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.segs.byteLength, gl.DYNAMIC_DRAW);
    for (const [loc, size, off] of [[1, 4, 0], [2, 4, 16], [3, 2, 32]] as const) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    this.vaos = { full, line, stars: this.vao(starField(), 4), belt: this.vao(beltField(), 4) };
    gl.bindVertexArray(null);
    canvas.addEventListener('webglcontextlost', this.lostListener);
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const all = Object.values(this.progs);
    // The driver compiles on its own threads; look in now and then instead of waiting for it.
    const look = (): void => {
      if (this.lost) return;
      if (parallel && !all.every((x) => gl.getProgramParameter(x.p, parallel.COMPLETION_STATUS_KHR))) {
        this.wait = setTimeout(look, 40);
        return;
      }
      if (!all.every((x) => gl.getProgramParameter(x.p, gl.LINK_STATUS))) return this.fail();
      for (const x of all) x.u = this.uniforms(x.p);
      this.linked = true;
      this.opts.onReady();
    };
    this.wait = setTimeout(look, 0);
  }

  get ready(): boolean {
    return this.linked && !this.lost;
  }

  /** Fits the backing store to the box. */
  resize(cssW: number, cssH: number, quality = this.quality): void {
    this.css = { w: cssW, h: cssH };
    this.quality = quality;
    const want = Math.min(this.opts.maxDpr, globalThis.devicePixelRatio || 1) * quality;
    this.dpr = Math.min(want, MAX_EDGE / Math.max(1, cssW, cssH));
    const w = Math.max(1, Math.round(cssW * this.dpr));
    const h = Math.max(1, Math.round(cssH * this.dpr));
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** True while a surface is still missing (one is baked per frame, so no frame stalls). */
  draw(fr: ChartFrame): boolean {
    // A lost context never comes back in this engine: nothing to wait for.
    if (this.lost) return false;
    if (!this.ready || !this.css.w) return true;
    const { gl, dpr } = this;
    const [w, h] = [this.canvas.width, this.canvas.height];
    const open = this.bakeNext(fr);
    const t = (fr.now / 1000) % 3600;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const around = fr.lens.pose.around;
    this.dust(fr, w, h, 1, 0);
    if (around > 0.01) {
      this.star(fr, w, h, t, around);
      this.dust(fr, w, h, around, 1);
      this.lines(fr, w, h, t, around);
    }
    gl.enable(gl.SCISSOR_TEST);
    gl.bindVertexArray(this.vaos.full);
    const { p, u } = this.progs.world;
    gl.useProgram(p);
    gl.uniform1i(u['surface'], 0);
    gl.uniform1i(u['detail'], 1);
    gl.uniform2f(u['res'], w, h);
    gl.uniform3fv(u['accent'], this.opts.accent as unknown as number[]);
    gl.uniform1f(u['drift'], (t / 900) % (Math.PI * 2));
    gl.uniform1f(u['time'], t);
    for (const d of fr.discs) this.planet(fr, d, u, w, h, dpr);
    gl.disable(gl.SCISSOR_TEST);
    return open;
  }

  destroy(): void {
    clearTimeout(this.wait);
    this.canvas.removeEventListener('webglcontextlost', this.lostListener);
    this.lost = true;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private fail(): void {
    if (this.lost) return;
    this.lost = true;
    this.opts.onLost();
  }

  private planet(fr: ChartFrame, d: ChartDisc, u: Uniforms, w: number, h: number, dpr: number): void {
    const maps = this.maps.get(d.body.look);
    if (!maps) return;
    const { gl } = this;
    const look = WORLD_LOOKS[d.body.look] ?? WORLD_LOOKS[DEEP_SPACE];
    const pad = d.r * (1.12 + look.airDepth * 0.3) * dpr + 3;
    const cx = d.x * dpr, cy = h - d.y * dpr;
    const x0 = Math.max(0, Math.floor(cx - pad)), y0 = Math.max(0, Math.floor(cy - pad));
    const x1 = Math.min(w, Math.ceil(cx + pad)), y1 = Math.min(h, Math.ceil(cy + pad));
    if (x1 <= x0 || y1 <= y0) return;
    gl.scissor(x0, y0, x1 - x0, y1 - y0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, maps.surface);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, maps.detail);
    const spot = fr.facing(d.body, fr.now);
    gl.uniform3f(u['disc'], cx / h, cy / h, (d.r * dpr) / h);
    gl.uniformMatrix3fv(u['turn'], false, viewToBody(spot.lon * RAD, spot.lat * RAD));
    // The star's own light, bent towards the reader: a planet in front of the star would otherwise show its night only.
    const [lx, ly, lz] = fr.lens.turn(-d.body.x, -d.body.y, -d.body.z);
    const l = Math.max(0.001, Math.hypot(lx, ly, lz));
    const m = 0.62 * (1 - fr.lens.pose.slots) * fr.lens.pose.around;
    const s = [(lx / l) * m - 0.52, (ly / l) * m + 0.42, (lz / l) * m * 0.45 + 0.5];
    const sl = Math.hypot(s[0], s[1], s[2]);
    gl.uniform3f(u['sun'], s[0] / sl, s[1] / sl, s[2] / sl);
    gl.uniform3fv(u['air'], look.air as unknown as number[]);
    gl.uniform3fv(u['glow'], look.glow as unknown as number[]);
    gl.uniform1f(u['airDepth'], look.airDepth);
    gl.uniform1f(u['glowAmount'], look.glowAmount);
    gl.uniform1f(u['grid'], 0);
    const k = this.software || fr.still ? 1 : Math.min(1, (fr.now - maps.at) / REVEAL_MS);
    gl.uniform1f(u['reveal'], 1 - Math.pow(1 - k, 3));
    gl.uniform1f(u['fade'], d.alpha);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private star(fr: ChartFrame, w: number, h: number, t: number, fade: number): void {
    const { gl, dpr } = this;
    const c = fr.lens.at(0, 0, 0);
    if (c.depth < 0.4) return;
    const { p, u } = this.progs.star;
    gl.useProgram(p);
    gl.bindVertexArray(this.vaos.full);
    gl.uniform4f(u['star'], c.x * dpr, h - c.y * dpr, Math.max(7, (0.62 * fr.lens.f) / c.depth) * dpr, Math.sin(fr.lens.pose.pitch));
    gl.uniform3fv(u['tint'], fr.system.star as unknown as number[]);
    gl.uniform1f(u['time'], t);
    gl.uniform1f(u['fade'], fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private dust(fr: ChartFrame, w: number, h: number, fade: number, belt: 0 | 1): void {
    const { gl, dpr } = this;
    if (belt && fr.system.id !== 'Stanton') return;
    const { p, u } = this.progs.dust;
    gl.useProgram(p);
    gl.bindVertexArray(belt ? this.vaos.belt : this.vaos.stars);
    gl.uniformMatrix3fv(u['view'], false, fr.lens.matrix());
    gl.uniform3f(u['target'], fr.lens.pose.tx, fr.lens.pose.ty, fr.lens.pose.tz);
    gl.uniform2f(u['res'], w, h);
    gl.uniform2f(u['axis'], fr.lens.ox * dpr, fr.lens.oy * dpr);
    gl.uniform1f(u['f'], (belt ? fr.lens.f : Math.max(this.css.w, this.css.h) * 0.8) * dpr);
    gl.uniform1f(u['dist'], fr.lens.pose.dist);
    gl.uniform1f(u['belt'], belt);
    gl.uniform1f(u['dpr'], dpr);
    gl.uniform1f(u['fade'], fade * (belt ? 0.55 : 0.75));
    gl.uniform3fv(u['tint'], belt ? [0.82, 0.74, 0.64] : [0.8, 0.9, 1]);
    gl.drawArrays(gl.POINTS, 0, belt ? BELT : STARS);
  }

  private lines(fr: ChartFrame, w: number, h: number, t: number, fade: number): void {
    const { gl, dpr } = this;
    this.segN = 0;
    for (const b of fr.system.bodies) {
      if (b.parent) continue;
      const ring: [number, number, number][] = Array.from({ length: 121 }, (_, i) => {
        const a = (i / 120) * Math.PI * 2;
        return [Math.sin(a) * b.orbit, 0, Math.cos(a) * b.orbit];
      });
      this.strip(fr.lens, ring, 0, 0.5, 0.42, 0);
    }
    let run = 0;
    for (const [a, b] of fr.route) run = this.strip(fr.lens, legPoints(a, b), 1, 1, 1, run);
    if (!this.segN) return;
    const { p, u } = this.progs.line;
    gl.useProgram(p);
    gl.bindVertexArray(this.vaos.line);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.segBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.segs, 0, this.segN * FLOATS);
    gl.uniform2f(u['res'], w, h);
    gl.uniform3f(u['accent'], this.opts.accent[0] * fade, this.opts.accent[1] * fade, this.opts.accent[2] * fade);
    gl.uniform1f(u['time'], t);
    gl.uniform1f(u['dpr'], dpr);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.segN);
  }

  /** Projects a polyline into the segment buffer; returns the length run so far (backing px). */
  private strip(lens: ChartLens, pts: readonly (readonly [number, number, number])[], kind: number, half: number, alpha: number, run: number): number {
    const { dpr } = this;
    let prev = lens.at(...pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const p = lens.at(...pts[i]);
      if (prev.depth > 0.3 && p.depth > 0.3 && this.segN < MAX_SEGMENTS) {
        const [x0, y0, x1, y1] = [prev.x * dpr, prev.y * dpr, p.x * dpr, p.y * dpr];
        const len = Math.hypot(x1 - x0, y1 - y0);
        // The far side of an orbit recedes.
        const haze = (d: number): number => (kind ? 1 : Math.min(1, Math.max(0.16, 1.35 - d / lens.pose.dist)));
        this.segs.set([x0, y0, x1, y1, run, alpha * haze(prev.depth), alpha * haze(p.depth), half * dpr * (kind ? 0.9 : 1), kind, len], this.segN * FLOATS);
        this.segN++;
        run += len;
      }
      prev = p;
    }
    return run;
  }

  /** Bakes the next missing surface: the page's body first (fine), then what is on screen, big ones first. */
  private bakeNext(fr: ChartFrame): boolean {
    const want = [...fr.discs].sort((a, b) => Number(b.body.id === fr.focus) - Number(a.body.id === fr.focus) || b.r - a.r);
    const next = want.find((d) => {
      const m = this.maps.get(d.body.look);
      return !m || (!m.fine && d.r > 150);
    });
    if (!next) return false;
    const old = this.maps.get(next.body.look);
    const fine = next.r > 150;
    this.maps.set(next.body.look, this.bake(next.body.look, fine, old?.at ?? fr.now));
    if (old) {
      this.gl.deleteTexture(old.surface);
      this.gl.deleteTexture(old.detail);
    }
    return true;
  }

  private bake(id: WorldId, fine: boolean, at: number): Maps {
    const { gl } = this;
    const look = WORLD_LOOKS[id] ?? WORLD_LOOKS[DEEP_SPACE];
    const [w, h] = fine ? [1024, 512] : [512, 256];
    const surface = this.texture(w, h);
    const detail = this.texture(w, h);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, surface, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, detail, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const { p, u } = this.progs.bake;
    gl.useProgram(p);
    gl.bindVertexArray(this.vaos.full);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, w, h);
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
    for (const t of [surface, detail]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    return { surface, detail, fine, at };
  }

  private texture(w: number, h: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, Math.log2(w) + 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }

  private vao(data: Float32Array, size: number): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
    return vao;
  }

  /** Hands the sources over; whether they linked is asked later (constructor). */
  private program(vertex: string, fragment: string): Prog {
    const { gl } = this;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type);
      if (!s) throw new Error('hq-chart: no shader');
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    if (vertex === WORLD_VERTEX) gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    return { p, u: {} };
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

/** Where a surface point stands on a disc of radius 1 around (0, 0), y down; `front` false behind the limb. */
export function projectSpot(spot: SurfaceSpot, facing: SurfaceSpot): { x: number; y: number; front: boolean } {
  const m = viewToBody(facing.lon * RAD, facing.lat * RAD);
  const lon = spot.lon * RAD, lat = spot.lat * RAD;
  const d = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  // The matrix is a rotation: its transpose leads back to view space.
  const dot = (c: number): number => m[c] * d[0] + m[c + 1] * d[1] + m[c + 2] * d[2];
  return { x: dot(0), y: -dot(3), front: dot(6) > 0.05 };
}

/** Repeatable noise: the sky is the same on every visit. */
function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function starField(): Float32Array {
  const r = rng(7);
  const out = new Float32Array(STARS * 4);
  for (let i = 0; i < STARS; i++) {
    const z = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - z * z);
    out.set([q * Math.cos(a), z, q * Math.sin(a), 0.15 + Math.pow(r(), 5) * 0.85], i * 4);
  }
  return out;
}

/** The Aaron Halo: the asteroid belt of Stanton, between Crusader and ArcCorp. */
function beltField(): Float32Array {
  const r = rng(19);
  const out = new Float32Array(BELT * 4);
  for (let i = 0; i < BELT; i++) {
    const a = r() * Math.PI * 2, d = 7.15 + (r() + r() + r() - 1.5) * 0.42;
    out.set([Math.sin(a) * d, (r() + r() - 1) * 0.12, Math.cos(a) * d, 0.2 + r() * 0.6], i * 4);
  }
  return out;
}
