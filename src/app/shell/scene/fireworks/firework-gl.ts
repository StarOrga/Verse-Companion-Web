import { DAY_MS, ROLL, TILT, Vec3 } from '../../../verse/pages/briefing/planet/planet-world';
import { rotation, turn } from './firework-physics';
import type { Air, Launch, ShowView } from './firework-show';
import { FLOATS, ParticleRing } from './particle-ring';

const STRIDE = FLOATS * 4;
/** The clock is set back to 0 once it passes this (s): 32-bit times stay exact on a page left open for hours. */
const REBASE_S = 900;
/** How long the eye (and any camera) smears a moving light, in seconds: a fast spark reads as a short streak. */
const SHUTTER = 0.05;

/** Room for what drifts to start with; it grows like the rest. */
const DRIFT_BASE = 4_000;

interface Store {
  readonly ring: ParticleRing;
  buffer: WebGLBuffer | null;
}

/** The planet's spin axis as the viewer sees it (planet-world's project(), applied to the pole). */
const AXIS: Vec3 = [-Math.cos(TILT) * Math.sin(ROLL), Math.cos(TILT) * Math.cos(ROLL), -Math.sin(TILT)];
const TURN = (Math.PI * 2 * 1000) / DAY_MS;

/**
 * The flight is computed here, from the closed form in firework-physics.ts. Everything is placed in
 * the planet's own space (radius 1, the viewer looks along −z), so a rocket behind the horizon
 * appears only once it rises above it, and one over the near side foreshortens like the ground.
 */
const VS = `#version 300 es
precision highp float;
in vec2 aQ; in vec3 aP; in vec3 aV; in vec3 aUp; in vec4 aT; in float aS; in vec4 aC1; in vec4 aC2;
uniform vec2 uRes; uniform vec2 uC; uniform float uR; uniform float uPx; uniform float uT; uniform mat3 uM;
out vec3 vC; out float vA; flat out float vKind; out vec3 vN; out float vHot; out vec2 vQ; flat out float vL;
float h(float x){ return fract(sin(x * 91.17) * 43758.5453); }
void main(){
  float t = uT - aT.x, life = aT.y;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vC = vec3(0.0); vA = 0.0; vKind = 0.0; vN = vec3(0.0, 0.0, 1.0); vHot = 0.0; vQ = aQ; vL = 0.0;
  if (t < 0.0 || t >= life) return;
  float k = aT.z, fade = exp(-k * t), e = (1.0 - fade) / k;
  vec3 p = aP + aV * e - aUp * aT.w * (t - e);
  vec3 v = aV * fade - aUp * aT.w * (1.0 - fade);
  float raw = floor(aC1.a * 255.0 + 0.5), pinned = step(127.5, raw), kind = raw - pinned * 128.0;
  if (pinned < 0.5) { p = uM * p; v = uM * v; }
  // Behind the planet's disc it is out of sight; it rises over the limb within a pixel or two.
  float d = length(p.xy);
  float seen = p.z < 0.0 ? smoothstep(-1.0, 1.5, (d - 1.0) * uR) : 1.0;
  if (seen <= 0.0) return;
  float u = t / life, seed = aC2.a * 255.0, a, size;
  bool spark = false;
  vec2 drift = vec2(0.0);
  vec3 c = aC1.rgb;
  if (kind > 7.5) {                          // what drifts: lantern, flake, ghost light
    float w = h(seed), slow = 0.5 + 0.5 * w;
    c = aC1.rgb; vN = aC2.rgb; vHot = seed;
    if (kind < 8.5) {
      size = aS * uR;
      a = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.75, 1.0, u)) * (0.86 + 0.14 * sin(t * (3.0 + 4.0 * w) + seed));
      drift = vec2(sin(t * slow + seed) * 1.3, 0.0) * size;
    } else if (kind < 9.5) {
      size = aS * uPx * 2.6;
      a = smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.85, 1.0, u));
      drift = vec2(sin(t * slow * 1.5 + seed) + 0.4 * sin(t * 2.3 + seed * 2.0), 0.0) * (5.0 + 9.0 * w) * uPx;
    } else {
      size = aS * uR;
      a = smoothstep(0.0, 0.15, u) * (1.0 - smoothstep(0.6, 1.0, u)) * (0.7 + 0.3 * sin(t * 5.0 * slow + seed) * sin(t * 3.1 + seed));
      drift = vec2(sin(t * slow * 1.7 + seed), 0.7 * sin(t * slow * 2.9 + seed * 3.0)) * size * 1.6;
    }
  } else if (kind > 5.5) {                   // steady light, glow
    a = kind < 6.5 ? 1.0 : smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.7, 1.0, u)) * (0.75 + 0.25 * sin(t * 6.0 + seed));
    if (kind > 6.5) c = mix(aC1.rgb, aC2.rgb, smoothstep(0.3, 0.9, u));
    // Coloured to the core: a picture has to keep its colours. What moves in pieces is never smeared.
    vHot = -0.25;
    size = aS * uPx * 3.2;
    spark = kind > 6.5;
  } else if (kind < 0.5 || kind > 4.5) {     // star, strobe
    c = mix(aC1.rgb, aC2.rgb, smoothstep(0.4, 0.62, u));
    a = 1.0 - smoothstep(0.6, 1.0, u);
    if (kind > 4.5) a *= u < 0.3 ? 1.0 : step(0.55, h(seed + floor(t * 13.0)));
    vHot = 1.0 - smoothstep(0.0, 0.4, u);
    size = aS * uPx * (0.75 + 0.45 * a) * 3.2;
    spark = true;
  } else if (kind < 1.5) {                   // ember: white-hot, its colour, a dull glow, out
    vHot = 1.0 - smoothstep(0.0, 0.2, u);
    c = mix(aC1.rgb, aC2.rgb, smoothstep(0.2, 0.6, u));
    c = mix(c, aC2.rgb * 0.45 + vec3(0.2, 0.03, 0.0), smoothstep(0.5, 1.0, u));
    a = pow(1.0 - u, 1.35) * (0.5 + 0.7 * h(seed + floor(t * 22.0)));
    size = aS * uPx * (1.0 - 0.4 * u) * 2.9;
    spark = true;
  } else if (kind < 2.5) {                   // flash
    c = mix(aC1.rgb, aC2.rgb, smoothstep(0.0, 0.5, u));
    a = pow(1.0 - u, 2.2) * 0.6; size = aS * uR;
  } else if (kind < 3.5) {                   // light on the ground
    a = min(1.0, u * 14.0) * pow(1.0 - u, 2.0) * 0.32; size = aS * uR;
    vN = p / max(length(p), 1e-4);
    if (p.z < 0.02) return;
  } else {                                   // smoke, lit while its burst burns
    c = mix(aC1.rgb, aC2.rgb, smoothstep(0.1, 0.7, u));
    a = smoothstep(0.0, 0.08, u) * pow(1.0 - u, 2.0) * 0.085; size = aS * uR * (0.6 + 0.9 * u);
  }
  // A dot below the raster's size keeps its light, not its size.
  float px = max(size, 1.5);
  a *= seen * (size < px ? (size * size) / (px * px) : 1.0);
  vec2 dir = vec2(1.0, 0.0), sv = vec2(v.x, -v.y) * uR;
  float len = length(sv);
  if (spark && len > 1.0) {
    dir = sv / len;
    vL = min(len * ${SHUTTER.toFixed(3)} / px, 14.0);
    // Smeared light is spread light, but the eye forgives some of it.
    a /= 1.0 + vL * 0.16;
  }
  vA = a; vC = c; vKind = kind;
  // The quad reaches from one radius ahead of the head to one radius behind the end of its streak.
  vec2 q = vec2(aQ.x > 0.0 ? 1.0 : -1.0 - vL, aQ.y);
  vQ = q;
  vec2 o = (spark ? dir * q.x + vec2(-dir.y, dir.x) * q.y : vec2(q.x, -q.y)) * px;
  vec2 s = vec2(uC.x + p.x * uR, uC.y - p.y * uR) + o + drift;
  gl_Position = vec4(s.x / uRes.x * 2.0 - 1.0, 1.0 - s.y / uRes.y * 2.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision mediump float;
in vec3 vC; in float vA; flat in float vKind; in vec3 vN; in float vHot; in vec2 vQ; flat in float vL;
uniform float uGain;
out vec4 oC;
void main(){
  vec3 c;
  if (vKind > 7.5) {
    float r2 = dot(vQ, vQ);
    if (r2 > 1.0) discard;
    if (vKind < 8.5) {
      // Lit paper around a flame near its open bottom, a soft shine about it.
      vec2 q = vQ / vec2(0.46, 0.62);
      q.x *= 1.0 + 0.22 * q.y;
      float body = 1.0 - smoothstep(0.72, 1.0, length(q)), low = 1.0 - smoothstep(-0.7, 0.9, q.y);
      vec2 f = (vQ + vec2(0.0, 0.3)) * vec2(3.4, 2.6);
      c = vN * body * (0.35 + 0.65 * low) + vC * exp(-dot(f, f) * 1.6) * body + vN * exp(-r2 * 4.0) * (1.0 - r2) * 0.28;
    } else if (vKind < 9.5) {
      c = vC * exp(-r2 * 3.0) * (1.0 - r2);
    } else {
      c = vC * exp(-r2 * 16.0) + vN * exp(-r2 * 3.2) * (1.0 - r2) * 0.45;
    }
  } else if (vKind < 1.5 || vKind > 4.5) {
    // A small core that burns towards white in a soft halo of its colour; behind it the streak, thinning out.
    float back = clamp(-vQ.x, 0.0, vL), w = vL > 0.0 ? 1.0 - back / (vL + 1.0) : 1.0;
    vec2 q = vec2(vQ.x + back, vQ.y);
    float r2 = dot(q, q) / (0.3 + 0.7 * w * w);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 20.0), halo = exp(-r2 * 4.5) * (1.0 - r2) * 0.3;
    c = mix(vC, vec3(1.0, 0.97, 0.9), clamp(core * (0.3 + 0.7 * vHot), 0.0, 1.0)) * (core * 1.35 + halo) * w * w;
  } else {
    float r2 = dot(vQ, vQ);
    if (r2 > 1.0) discard;
    if (vKind > 2.5 && vKind < 3.5) {
      // Lying on the ground: foreshortened towards the horizon.
      float l = length(vN.xy), along = l > 1e-3 ? dot(vQ, vN.xy / l) : 0.0;
      float w = along / max(vN.z, 0.1), g = r2 - along * along + w * w;
      c = vC * exp(-g * 4.5) * max(0.0, 1.0 - g);
    } else {
      c = vC * exp(-r2 * 3.4) * (1.0 - r2);
    }
  }
  c *= vA * uGain;
  // Light adds up: premultiplied, with only as much cover as it is bright.
  oC = vec4(c, max(c.r, max(c.g, c.b)));
}`;

/**
 * Draws the fireworks: every particle in the air (particle-ring.ts) as an instance of one quad. A particle is
 * uploaded once, when its rocket is launched; per frame only the clock and the planet's place change.
 */
export class FireworkRenderer {
  private readonly gl: WebGL2RenderingContext;
  /**
   * Two stores, each with its buffer. One frees its particles in the order they were launched, so what
   * drifts for a quarter of a minute (snow, lanterns) would keep every spark behind it: it has its own.
   */
  private readonly sparks: Store;
  private readonly drifting: Store;
  /** What is in the air, and how much more fits. */
  readonly air: Air;
  private readonly u: Record<string, WebGLUniformLocation | null> = {};
  private readonly at: Record<string, number> = {};
  private clock = 0;
  /** The planet's turn since the show began (radians); it does not reset with the clock. */
  private angle = 0;
  private dpr = 1;
  private lost = false;

  /** Throws when WebGL 2 is missing: then there is no show. */
  constructor(private readonly canvas: HTMLCanvasElement, capacity: number, max = capacity) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error('webgl2 unavailable');
    this.gl = gl;
    const sparks = (this.sparks = { ring: new ParticleRing(capacity, max), buffer: null });
    const drifting = (this.drifting = { ring: new ParticleRing(DRIFT_BASE, max >> 2), buffer: null });
    this.air = {
      get used() { return sparks.ring.used + drifting.ring.used; },
      get room() { return sparks.ring.room; },
      get drift() { return drifting.ring.room; },
    };
    this.setup();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.dpr = dpr;
    const w = Math.max(1, Math.round(cssWidth * dpr)), h = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  readonly launch: Launch = (pinned, write, lasting) => {
    // Kept in the planet's frame, so that what hangs in the air turns with the ground below it.
    const back = rotation(AXIS, -this.angle);
    (lasting ? this.drifting : this.sparks).ring.write(this.clock, pinned, pinned ? (v) => v : (v) => turn(back, v), write);
  };

  /** Moves the show's clock on by `dt` seconds and the planet by `turnDt` (it keeps its pace in slow motion), and draws. */
  draw(dt: number, v: ShowView, gain: number, turnDt = dt): void {
    this.clock += dt;
    this.angle = (this.angle + turnDt * TURN) % (Math.PI * 2);
    if (this.clock > REBASE_S) {
      for (const s of [this.sparks, this.drifting]) s.ring.rebase(this.clock);
      this.clock = 0;
    }
    for (const s of [this.sparks, this.drifting]) s.ring.settle(this.clock);
    if (this.lost) return;
    const { gl, u, dpr } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (gain <= 0) return;
    const m = rotation(AXIS, this.angle);
    // Row-major here, column-major in GL.
    gl.uniformMatrix3fv(u['uM'], false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
    gl.uniform2f(u['uRes'], this.canvas.width, this.canvas.height);
    gl.uniform2f(u['uC'], v.cx * dpr, v.cy * dpr);
    gl.uniform1f(u['uR'], v.r * dpr);
    gl.uniform1f(u['uPx'], Math.max(0.75, Math.min(1.7, Math.min(v.w, v.h) / 1000)) * dpr);
    gl.uniform1f(u['uT'], this.clock);
    gl.uniform1f(u['uGain'], gain);
    for (const s of [this.sparks, this.drifting]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, s.buffer);
      this.upload(s.ring);
      for (const [a, b] of s.ring.living()) {
        this.point(a);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b - a);
      }
    }
  }

  /** Brings a store's news into its buffer, the bound one. */
  private upload(air: ParticleRing): void {
    const { gl } = this;
    if (air.replaced) {
      while (gl.getError() !== gl.NO_ERROR); // only what comes from here counts
      gl.bufferData(gl.ARRAY_BUFFER, air.data, gl.DYNAMIC_DRAW);
      if (gl.getError() === gl.OUT_OF_MEMORY) {
        air.retreat();
        gl.bufferData(gl.ARRAY_BUFFER, air.data, gl.DYNAMIC_DRAW);
      }
    } else {
      for (const [a, b] of air.dirty) gl.bufferSubData(gl.ARRAY_BUFFER, a * STRIDE, air.data.subarray(a * FLOATS, b * FLOATS));
    }
    air.replaced = false;
    air.dirty = [];
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private setup(): void {
    const { gl } = this;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getAttachedShaders(prog)?.map((s) => gl.getShaderInfoLog(s)).join(' ');
      throw new Error(`${gl.getProgramInfoLog(prog) ?? 'link failed'} ${log ?? ''}`);
    }
    gl.useProgram(prog);
    for (const n of ['uM', 'uRes', 'uC', 'uR', 'uPx', 'uT', 'uGain']) this.u[n] = gl.getUniformLocation(prog, n);
    for (const n of ['aP', 'aV', 'aUp', 'aT', 'aS', 'aC1', 'aC2']) this.at[n] = gl.getAttribLocation(prog, n);
    const quad = gl.getAttribLocation(prog, 'aQ');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(quad);
    gl.vertexAttribPointer(quad, 2, gl.FLOAT, false, 0, 0);
    for (const s of [this.sparks, this.drifting]) {
      s.buffer = gl.createBuffer();
      s.ring.replaced = true;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  /** Lets the instances start at particle `from` (WebGL 2 has no base instance). */
  private point(from: number): void {
    const { gl } = this;
    const attr = (name: string, size: number, offset: number, type: number = gl.FLOAT, norm = false): void => {
      const loc = this.at[name];
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, norm, STRIDE, from * STRIDE + offset * 4);
      gl.vertexAttribDivisor(loc, 1);
    };
    attr('aP', 3, 0);
    attr('aV', 3, 3);
    attr('aUp', 3, 6);
    attr('aT', 4, 9);
    attr('aS', 1, 13);
    attr('aC1', 4, 14, gl.UNSIGNED_BYTE, true);
    attr('aC2', 4, 15, gl.UNSIGNED_BYTE, true);
  }

  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
  };

  private readonly onRestored = (): void => {
    this.setup();
    this.lost = false;
  };
}
