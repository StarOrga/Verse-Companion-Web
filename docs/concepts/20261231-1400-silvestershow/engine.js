var Silvester = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../../../../../AppData/Local/Temp/claude/s/138974973048/scratchpad/entry.ts
  var entry_exports = {};
  __export(entry_exports, {
    FireworkRenderer: () => FireworkRenderer,
    FireworkShow: () => FireworkShow,
    writeShell: () => writeShell
  });

  // src/app/verse/pages/briefing/planet/planet-world.ts
  var DAY_MS = 30 * 60 * 1e3;
  var TILT = 0.21;
  var ROLL = 0.23;
  var SUN = normalize([0.85, -0.22, -0.45]);
  function normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  // src/app/shell/scene/fireworks/firework-physics.ts
  var glide = (k, t) => (1 - Math.exp(-k * t)) / k;
  function positionAt(b, t) {
    const e = glide(b.k, t), f = b.vt * (t - e);
    return [b.p[0] + b.v[0] * e - b.up[0] * f, b.p[1] + b.v[1] * e - b.up[1] * f, b.p[2] + b.v[2] * e - b.up[2] * f];
  }
  function velocityAt(b, t) {
    const d = Math.exp(-b.k * t), f = b.vt * (1 - d);
    return [b.v[0] * d - b.up[0] * f, b.v[1] * d - b.up[1] * f, b.v[2] * d - b.up[2] * f];
  }
  function ascent(h, t, k) {
    const e = glide(k, t), lift = Math.exp(k * t) - 1;
    const vt = h / (lift * e - (t - e));
    return { v0: vt * lift, vt };
  }
  var add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  var scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  var cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function sphereDirection(i, n, rnd) {
    const y = Math.max(-1, Math.min(1, 1 - 2 * (i + 0.5) / n + (rnd() - 0.5) * 0.14));
    const a = i * 2.399963 + (rnd() - 0.5) * 0.35;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }
  function anyDirection(rnd) {
    const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }
  function rotation(a, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
    const [x, y, z] = a;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  var turn = (m, v) => [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
  ];

  // src/app/shell/scene/fireworks/firework-gl.ts
  var FLOATS = 16;
  var STRIDE = FLOATS * 4;
  var REBASE_S = 900;
  var PINNED = 128;
  var SHUTTER = 0.05;
  var AXIS = [-Math.cos(TILT) * Math.sin(ROLL), Math.cos(TILT) * Math.cos(ROLL), -Math.sin(TILT)];
  var TURN = Math.PI * 2 * 1e3 / DAY_MS;
  var VS = `#version 300 es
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
  vec3 c = aC1.rgb;
  if (kind < 0.5 || kind > 4.5) {            // star, strobe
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
  vec2 s = vec2(uC.x + p.x * uR, uC.y - p.y * uR) + o;
  gl_Position = vec4(s.x / uRes.x * 2.0 - 1.0, 1.0 - s.y / uRes.y * 2.0, 0.0, 1.0);
}`;
  var FS = `#version 300 es
precision mediump float;
in vec3 vC; in float vA; flat in float vKind; in vec3 vN; in float vHot; in vec2 vQ; flat in float vL;
uniform float uGain;
out vec4 oC;
void main(){
  vec3 c;
  if (vKind < 1.5 || vKind > 4.5) {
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
  var FireworkRenderer = class {
    /** Throws when WebGL 2 is missing: then there is no show. */
    constructor(canvas, capacity) {
      this.canvas = canvas;
      this.capacity = capacity;
      this.u = {};
      this.head = 0;
      this.at = {};
      this.alive = [];
      this.dirty = [];
      this.clock = 0;
      /** The planet's turn since the show began (radians); it does not reset with the clock. */
      this.angle = 0;
      this.dpr = 1;
      this.lost = false;
      /** Writes a launch into the ring, over the oldest particles. */
      this.launch = (pinned, write) => {
        const back = rotation(AXIS, -this.angle);
        const first = this.head;
        let n = 0, end = 0;
        const put = (q) => {
          const o = this.head * FLOATS, f = this.data, b = this.bytes;
          f.set(pinned ? q.p : turn(back, q.p), o);
          f.set(pinned ? q.v : turn(back, q.v), o + 3);
          f.set(pinned ? q.up : turn(back, q.up), o + 6);
          f[o + 9] = this.clock + q.at;
          f[o + 10] = q.life;
          f[o + 11] = q.k;
          f[o + 12] = q.vt;
          f[o + 13] = q.size;
          const c = (o + 14) * 4;
          for (let i = 0; i < 3; i++) {
            b[c + i] = q.c1[i] * 255;
            b[c + 4 + i] = q.c2[i] * 255;
          }
          b[c + 3] = q.kind + (pinned ? PINNED : 0);
          b[c + 7] = this.head * 73 & 255;
          this.head = (this.head + 1) % this.capacity;
          end = Math.max(end, this.clock + q.at + q.life);
          n++;
        };
        write(put);
        this.alive.push({ from: first, n: Math.min(n, this.capacity), end });
        if (n >= this.capacity) this.dirty = [[0, this.capacity]];
        else if (first + n <= this.capacity) this.dirty.push([first, first + n]);
        else this.dirty.push([first, this.capacity], [0, this.head]);
      };
      this.onLost = (e) => {
        e.preventDefault();
        this.lost = true;
      };
      this.onRestored = () => {
        this.setup();
        this.lost = false;
      };
      const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false });
      if (!gl) throw new Error("webgl2 unavailable");
      this.gl = gl;
      this.data = new Float32Array(capacity * FLOATS);
      this.bytes = new Uint8Array(this.data.buffer);
      this.setup();
      canvas.addEventListener("webglcontextlost", this.onLost);
      canvas.addEventListener("webglcontextrestored", this.onRestored);
    }
    resize(cssWidth, cssHeight, dpr) {
      this.dpr = dpr;
      const w = Math.max(1, Math.round(cssWidth * dpr)), h = Math.max(1, Math.round(cssHeight * dpr));
      if (this.canvas.width === w && this.canvas.height === h) return;
      this.canvas.width = w;
      this.canvas.height = h;
    }
    /** Moves the clock on by `dt` seconds and draws. */
    draw(dt, v, gain) {
      this.clock += dt;
      this.angle = (this.angle + dt * TURN) % (Math.PI * 2);
      if (this.clock > REBASE_S) this.rebase();
      if (this.lost) return;
      const { gl, u, dpr } = this;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (gain <= 0) return;
      for (const [a, b] of this.dirty) gl.bufferSubData(gl.ARRAY_BUFFER, a * STRIDE, this.data.subarray(a * FLOATS, b * FLOATS));
      this.dirty = [];
      const m = rotation(AXIS, this.angle);
      gl.uniformMatrix3fv(u["uM"], false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
      gl.uniform2f(u["uRes"], this.canvas.width, this.canvas.height);
      gl.uniform2f(u["uC"], v.cx * dpr, v.cy * dpr);
      gl.uniform1f(u["uR"], v.r * dpr);
      gl.uniform1f(u["uPx"], Math.max(0.75, Math.min(1.7, Math.min(v.w, v.h) / 1e3)) * dpr);
      gl.uniform1f(u["uT"], this.clock);
      gl.uniform1f(u["uGain"], gain);
      while (this.alive.length && this.alive[0].end <= this.clock) this.alive.shift();
      if (!this.alive.length) return;
      const from = this.alive[0].from;
      const n = Math.min(this.capacity, this.alive.reduce((sum, a) => sum + a.n, 0));
      this.drawRange(from, Math.min(n, this.capacity - from));
      this.drawRange(0, n - (this.capacity - from));
    }
    drawRange(from, n) {
      if (n <= 0) return;
      this.point(from);
      this.gl.drawArraysInstanced(this.gl.TRIANGLE_STRIP, 0, 4, n);
    }
    dispose() {
      this.canvas.removeEventListener("webglcontextlost", this.onLost);
      this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
      this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    rebase() {
      for (let i = 9; i < this.data.length; i += FLOATS) this.data[i] -= this.clock;
      for (const a of this.alive) a.end -= this.clock;
      this.clock = 0;
      this.dirty = [[0, this.capacity]];
    }
    setup() {
      const { gl } = this;
      const prog = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(prog, s);
      }
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const log = gl.getAttachedShaders(prog)?.map((s) => gl.getShaderInfoLog(s)).join(" ");
        throw new Error(`${gl.getProgramInfoLog(prog) ?? "link failed"} ${log ?? ""}`);
      }
      gl.useProgram(prog);
      for (const n of ["uM", "uRes", "uC", "uR", "uPx", "uT", "uGain"]) this.u[n] = gl.getUniformLocation(prog, n);
      for (const n of ["aP", "aV", "aUp", "aT", "aS", "aC1", "aC2"]) this.at[n] = gl.getAttribLocation(prog, n);
      const quad = gl.getAttribLocation(prog, "aQ");
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(quad);
      gl.vertexAttribPointer(quad, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.dirty = [];
    }
    /** Lets the instances start at particle `from` (WebGL 2 has no base instance). */
    point(from) {
      const { gl } = this;
      const attr = (name, size, offset, type = gl.FLOAT, norm = false) => {
        const loc = this.at[name];
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, type, norm, STRIDE, from * STRIDE + offset * 4);
        gl.vertexAttribDivisor(loc, 1);
      };
      attr("aP", 3, 0);
      attr("aV", 3, 3);
      attr("aUp", 3, 6);
      attr("aT", 4, 9);
      attr("aS", 1, 13);
      attr("aC1", 4, 14, gl.UNSIGNED_BYTE, true);
      attr("aC2", 4, 15, gl.UNSIGNED_BYTE, true);
    }
  };

  // src/app/shell/scene/fireworks/firework-shells.ts
  var KIND = {
    /** A burning star: holds its colour, changes to the second one, then goes out. */
    star: 0,
    /** An ember: cools down through its life and flickers. */
    ember: 1,
    /** The burst's flash: a soft glow. */
    flash: 2,
    /** The burst's light on the ground below it, lying flat on the planet. */
    ground: 3,
    /** Smoke, lit by its own burst. */
    smoke: 4,
    /** A star that strobes. */
    strobe: 5
  };
  var RED = [1, 0.2, 0.16];
  var GREEN = [0.25, 1, 0.42];
  var BLUE = [0.3, 0.52, 1];
  var VIOLET = [0.74, 0.36, 1];
  var GOLD = [1, 0.7, 0.28];
  var SILVER = [0.86, 0.93, 1];
  var AMBER = [1, 0.5, 0.16];
  var TEAL = [0.24, 0.92, 0.95];
  var PINK = [1, 0.4, 0.66];
  var COLOURS = [RED, GREEN, BLUE, VIOLET, GOLD, SILVER, AMBER, TEAL, PINK];
  var ROCKET_DRAG = 0.3;
  var EMBER_DRAG = 3.4;
  var MOTOR = 0.72;
  var BURST = {
    peony: { drag: 1.9, fall: 0.2, spread: 0.1, burn: 1, tail: 0.45, emberSize: 0.5 },
    chrysanthemum: { drag: 1.7, fall: 0.22, spread: 0.07, burn: 1.1, tail: 0.9, emberSize: 0.55 },
    willow: { drag: 1.35, fall: 0.42, spread: 0.22, burn: 1.55, tail: 1.5, emberSize: 0.55 },
    palm: { drag: 1.3, fall: 0.36, spread: 0.12, burn: 1.25, tail: 1.15, emberSize: 0.75 },
    ring: { drag: 1.9, fall: 0.18, spread: 0.02, burn: 1, tail: 0.5, emberSize: 0.5 },
    crossette: { drag: 1.5, fall: 0.2, spread: 0.05, burn: 0.62, tail: 0.6, emberSize: 0.6 },
    crackle: { drag: 1.8, fall: 0.24, spread: 0.12, burn: 0.95, tail: 0.6, emberSize: 0.5 }
  };
  function writeShell(s, rnd, emit) {
    const { v0, vt } = ascent(s.height, s.climb, ROCKET_DRAG);
    const reach = glide(ROCKET_DRAG, s.climb);
    const rocket = { p: s.from, v: add(scale(s.up, v0), s.lean, 1 / reach), up: s.up, k: ROCKET_DRAG, vt };
    const fuse = s.climb * 0.95;
    writeRocket(s, rocket, fuse, rnd, emit);
    writeBurst(s, { ...rocket, p: positionAt(rocket, fuse), v: scale(velocityAt(rocket, fuse), 0.5) }, fuse, rnd, emit);
    return fuse;
  }
  function writeRocket(s, rocket, fuse, rnd, emit) {
    const motor = fuse * MOTOR;
    emit({ ...rocket, at: 0, life: motor, size: s.size * 1.15, c1: [1, 0.93, 0.78], c2: GOLD, kind: KIND.star });
    const side = cross(rocket.up, Math.abs(rocket.up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
    const e1 = scale(side, 1 / (Math.hypot(...side) || 1)), e2 = cross(rocket.up, e1);
    const spin = (13 + rnd() * 9) * (rnd() < 0.5 ? -1 : 1), phase = rnd() * 6.28;
    const puff = s.radius * 0.1;
    for (let i = 0; i < s.exhaust; i++) {
      const coasting = i > s.exhaust * 0.93;
      const t = coasting ? motor + rnd() * (fuse - motor) : motor * ((i + rnd()) / (s.exhaust * 0.93));
      const v = velocityAt(rocket, t);
      const a = phase + spin * t, out = puff * rnd() * 1.1, stray = anyDirection(rnd);
      let ev = scale(v, 0.04 + rnd() * 0.2);
      ev = add(add(ev, e1, Math.cos(a) * out), e2, Math.sin(a) * out);
      ev = add(ev, stray, puff * 1.5 * rnd() ** 2);
      const hot = rnd();
      emit({
        p: positionAt(rocket, t),
        v: ev,
        up: rocket.up,
        k: EMBER_DRAG * (0.7 + rnd() * 0.6),
        vt: s.radius * (0.06 + rnd() * 0.12),
        at: t,
        life: (0.35 + 1.5 * hot * hot) * (0.6 + s.climb * 0.3),
        size: s.size * (0.26 + 0.5 * rnd() ** 2),
        c1: GOLD,
        c2: AMBER,
        kind: KIND.ember
      });
    }
    const puffs = s.exhaust >= 400 ? Math.round(s.exhaust / 45) : 0;
    for (let i = 0; i < puffs; i++) {
      const t = motor * ((i + rnd()) / puffs);
      emit({ p: positionAt(rocket, t), v: scale(anyDirection(rnd), puff * 0.5), up: rocket.up, k: 1.5, vt: 0, at: t, life: 1 + rnd() * 0.8, size: s.radius * (0.12 + rnd() * 0.08), c1: GOLD, c2: [0.55, 0.42, 0.36], kind: KIND.smoke });
    }
  }
  function starField(s, rnd) {
    const { spread } = BURST[s.type];
    const out = [];
    const jitter = () => 1 - rnd() * spread;
    if (s.type === "ring") {
      const n = anyDirection(rnd), a = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
      const e1 = scale(a, 1 / Math.hypot(...a)), e2 = cross(n, e1), ring = Math.round(s.stars * 0.55);
      for (let i = 0; i < ring; i++) {
        const w = (i + rnd() * 0.25) / ring * Math.PI * 2;
        out.push({ d: add(scale(e1, Math.cos(w)), e2, Math.sin(w)), q: 1.12 * jitter(), inner: false });
      }
      for (let i = ring; i < s.stars; i++) out.push({ d: sphereDirection(i - ring, s.stars - ring, rnd), q: 0.55 * jitter(), inner: true });
      return out;
    }
    if (s.type === "palm") {
      const n = Math.max(9, Math.round(s.stars * 0.16));
      for (let i = 0; i < n; i++) {
        const w = (i + rnd() * 0.5) / n * Math.PI * 2, lift = 0.15 + rnd() * 0.75, flat = Math.sqrt(1 - lift * lift);
        const side = cross(s.up, Math.abs(s.up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
        const e1 = scale(side, 1 / (Math.hypot(...side) || 1)), e2 = cross(s.up, e1);
        out.push({ d: add(add(scale(s.up, lift), e1, Math.cos(w) * flat), e2, Math.sin(w) * flat), q: jitter(), inner: false });
      }
      return out;
    }
    const pistil = s.stars >= 60 && (s.type === "peony" || s.type === "chrysanthemum") ? Math.round(s.stars * 0.26) : 0;
    const outer = s.stars - pistil;
    for (let i = 0; i < outer; i++) out.push({ d: sphereDirection(i, outer, rnd), q: jitter(), inner: false });
    for (let i = 0; i < pistil; i++) out.push({ d: sphereDirection(i, pistil, rnd), q: 0.46 * jitter(), inner: true });
    return out;
  }
  function writeBurst(s, at, t0, rnd, emit) {
    const b = BURST[s.type];
    const field = starField(s, rnd);
    const speed = s.radius * b.drag, vt = s.radius * b.fall;
    const still = { v: [0, 0, 0], up: s.up, k: 1, vt: 0 };
    const glow = s.type === "willow" || s.type === "palm" ? GOLD : s.c1;
    emit({ ...still, p: at.p, at: t0, life: 0.34 + s.radius * 1.4, size: s.radius * 0.95, c1: [1, 0.95, 0.85], c2: glow, kind: KIND.flash });
    const ground = s.radius * 1.5 + s.height * 0.5;
    emit({ ...still, p: scale(s.up, 1), at: t0, life: s.burn * 0.9, size: ground, c1: glow, c2: glow, kind: KIND.ground });
    const puffs = s.stars >= 50 ? Math.round(5 + s.radius * 30) : 0;
    for (let i = 0; i < puffs; i++) {
      const d = anyDirection(rnd);
      emit({ p: at.p, v: scale(d, speed * (0.25 + rnd() * 0.45)), up: s.up, k: 2.4, vt: vt * 0.12, at: t0 + 0.04, life: s.burn * (0.9 + rnd() * 0.6), size: s.radius * (0.3 + rnd() * 0.25), c1: glow, c2: [0.5, 0.45, 0.5], kind: KIND.smoke });
    }
    for (const f of field) {
      const c1 = f.inner ? s.c2 : s.type === "willow" || s.type === "palm" ? GOLD : s.c1;
      const c2 = f.inner || s.type !== "peony" ? s.c2 : s.c1;
      const life = s.burn * b.burn * (0.82 + rnd() * 0.3) * (f.inner ? 0.8 : 1);
      const star = { p: at.p, v: add(at.v, f.d, speed * f.q), up: s.up, k: b.drag, vt };
      const strobe = s.type === "peony" && f.inner && s.radius > 0.06;
      emit({ ...star, at: t0, life, size: s.size * (f.inner ? 0.8 : 1), c1, c2, kind: strobe ? KIND.strobe : KIND.star });
      const own = s.type === "palm" ? s.sparks * 3 : f.inner ? s.sparks * 0.4 : s.sparks;
      writeTail(star, t0, life, Math.round(own), s, b.tail, b.emberSize, c1, rnd, emit);
      if (s.type === "crossette") writeSplit(star, t0, life, s, rnd, emit);
      if (s.type === "crackle" && !f.inner) writeCrackle(star, t0, life, s, rnd, emit);
    }
  }
  function writeTail(star, t0, life, n, s, tail, size, colour, rnd, emit) {
    const golden = s.type === "willow" || s.type === "palm" || s.type === "crossette";
    const shed = life * 0.92, path = glide(star.k, shed), slow = Math.hypot(...star.v) * 0.05;
    for (let i = 0; i < n; i++) {
      const u = (i + rnd()) / n;
      const t = u < 0.68 ? -Math.log(1 - star.k * path * 0.94 * (u / 0.68)) / star.k : shed * (0.45 + 0.55 * ((u - 0.68) / 0.32));
      const v = add(scale(velocityAt(star, t), 0.12 + rnd() * 0.16), anyDirection(rnd), slow * rnd());
      const r = rnd();
      emit({
        p: positionAt(star, t),
        v,
        up: star.up,
        k: EMBER_DRAG,
        vt: star.vt * (0.35 + rnd() * 0.5),
        at: t0 + t,
        life: tail * s.burn * (0.2 + 0.5 * r * r),
        size: s.size * size * (0.4 + 0.8 * rnd() ** 2),
        c1: golden ? GOLD : colour,
        c2: golden ? AMBER : colour,
        kind: KIND.ember
      });
    }
  }
  function writeSplit(star, t0, life, s, rnd, emit) {
    const p = positionAt(star, life), v = velocityAt(star, life), n = anyDirection(rnd);
    const a = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), e1 = scale(a, 1 / Math.hypot(...a)), e2 = cross(n, e1);
    for (let i = 0; i < 4; i++) {
      const d = i < 2 ? e1 : e2, piece = { p, v: add(v, d, s.radius * 0.95 * (i % 2 ? -1 : 1)), up: star.up, k: 2.6, vt: star.vt };
      const burn = s.burn * (0.5 + rnd() * 0.12);
      emit({ ...piece, at: t0 + life, life: burn, size: s.size * 0.85, c1: s.c2, c2: s.c2, kind: KIND.star });
      writeTail(piece, t0 + life, burn, Math.ceil(s.sparks * 0.35), s, 0.5, 0.5, s.c2, rnd, emit);
    }
  }
  function writeCrackle(star, t0, life, s, rnd, emit) {
    for (let i = 0; i < 5; i++) {
      const t = life * (0.82 + rnd() * 0.5), d = anyDirection(rnd);
      emit({ p: add(positionAt(star, t), d, s.radius * 0.05 * rnd()), v: scale(d, s.radius * 0.5), up: star.up, k: 5, vt: star.vt * 0.4, at: t0 + t, life: 0.09 + rnd() * 0.12, size: s.size * 0.95, c1: SILVER, c2: GOLD, kind: KIND.star });
    }
  }
  function writeTwinkle(from, up, radius, colour, rnd, emit) {
    const p = add(from, up, radius * (0.9 + rnd() * 0.8)), n = 9 + Math.floor(rnd() * 9), k = 2.6;
    const rise = 0.35 + rnd() * 0.25, climb = { p: from, v: scale(up, radius * 1.3 / glide(1, rise)), up, k: 1, vt: 0 };
    emit({ ...climb, at: 0, life: rise, size: 1, c1: GOLD, c2: GOLD, kind: KIND.ember });
    emit({ p, v: [0, 0, 0], up, k: 1, vt: 0, at: rise, life: 0.3, size: radius * 1.5, c1: colour, c2: colour, kind: KIND.flash });
    emit({ p: from, v: [0, 0, 0], up, k: 1, vt: 0, at: rise, life: 0.7, size: radius * 2.6, c1: colour, c2: colour, kind: KIND.ground });
    for (let i = 0; i < n; i++) {
      emit({ p, v: scale(sphereDirection(i, n, rnd), radius * k * (0.75 + rnd() * 0.3)), up, k, vt: radius * 0.4, at: rise, life: 0.6 + rnd() * 0.6, size: 0.85, c1: colour, c2: colour, kind: KIND.star });
    }
  }
  function writeFountain(from, up, height, seconds, n, colour, rnd, emit) {
    const { v0, vt } = ascent(height, 0.75, 1.1);
    for (let i = 0; i < n; i++) {
      const t = seconds * ((i + rnd()) / n), swell = Math.min(1, t / 0.5) * Math.min(1, (seconds - t) / 0.8);
      const v = add(scale(up, v0 * (0.55 + rnd() * 0.5) * (0.4 + 0.6 * swell)), anyDirection(rnd), v0 * 0.17 * Math.sqrt(rnd()));
      emit({ p: from, v, up, k: 1.1, vt, at: t, life: 0.7 + rnd() * 0.8, size: 1.3 + rnd() * 0.9, c1: colour, c2: AMBER, kind: KIND.ember });
    }
  }

  // src/app/shell/scene/fireworks/firework-show.ts
  var ACTS = ["twinkle", "rocket", "hq", "giant"];
  var PACE = {
    twinkle: [0.012, 0.045],
    rocket: [0.45, 1.25],
    hq: [4.5, 8.5],
    giant: [7, 13]
  };
  var OPENING = { twinkle: 0.2, rocket: 0.9, hq: 2.2, giant: 4.2 };
  var LANES = [[0.08, 0.3], [0.38, 0.62], [0.7, 0.9]];
  var VIVID = COLOURS.filter((c) => c !== GOLD && c !== SILVER);
  var FireworkShow = class {
    constructor(launch, rnd = Math.random) {
      this.launch = launch;
      this.rnd = rnd;
      /** Acts that may launch by themselves (the concept page switches them one by one). */
      this.on = { twinkle: true, rocket: true, hq: true, giant: true };
      /** 0..1: how many particles a shell gets. Lowered on small or slow devices. */
      this.density = 1;
      this.wait = { ...OPENING };
      this.lane = -1;
      this.hot = [];
    }
    step(dt, v) {
      for (const act of ACTS) {
        this.wait[act] -= dt;
        for (let i = 0; i < 5 && this.wait[act] <= 0; i++) {
          const [a, b] = PACE[act];
          this.wait[act] = Math.max(this.wait[act], -0.1) + a + this.rnd() * (b - a);
          if (this.on[act]) this.fire(act, v);
        }
      }
    }
    fire(act, v) {
      if (v.r <= 0 || v.w <= 0) return;
      if (act === "twinkle") this.twinkle(v);
      else if (act === "rocket") this.rocket(v);
      else if (act === "hq") this.salute(v);
      else this.giant(v);
    }
    /** Free sky above the planet's top, and the shorter side of the stage, both in planet radii. */
    room(v) {
      return { sky: (v.cy - v.r) / v.r, unit: Math.min(v.w, v.h) / v.r };
    }
    /**
     * The point of the visible surface at stage position `x` (0..1 of the width), `d` of the way from
     * the horizon (0) down to the stage's lower edge (1). Below 0 it lies behind the horizon.
     */
    site(v, x, d) {
      const nx = Math.max(-0.985, Math.min(0.985, (x * v.w - v.cx) / v.r));
      const top = Math.sqrt(1 - nx * nx);
      if (d <= 0) {
        const back = Math.min(0.6, -d);
        return [nx, top * Math.cos(back), -top * Math.sin(back)];
      }
      const bottom = Math.max(-top, Math.min(top - 0.02, (v.cy - v.h) / v.r));
      const ny = top - (top - bottom) * d;
      return [nx, ny, Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))];
    }
    pick(list) {
      return list[Math.min(list.length - 1, Math.floor(this.rnd() * list.length))];
    }
    pair() {
      const a = this.pick(this.rnd() < 0.75 ? VIVID : COLOURS), b = this.pick(COLOURS);
      return [a, a === b ? a === GOLD ? SILVER : GOLD : b];
    }
    /** All over the world at once; for a few seconds each, some regions celebrate harder than the rest. */
    twinkle(v) {
      const { rnd } = this;
      this.hot = this.hot.filter((h) => --h.left > 0);
      while (this.hot.length < 7) this.hot.push({ x: rnd(), d: rnd() ** 1.4, left: 20 + rnd() * 90 });
      let x = rnd(), d = rnd() ** 1.3;
      if (rnd() < 0.55) {
        const h = this.pick(this.hot), a = rnd() * 6.28, r = 0.05 * Math.sqrt(rnd());
        x = h.x + Math.cos(a) * r;
        d = h.d + Math.sin(a) * r * 1.6;
      }
      const at = this.site(v, x, Math.max(4e-3, Math.min(1, d)));
      const radius = (28e-4 + 85e-4 * rnd() ** 3) * this.room(v).unit;
      const colour = rnd() < 0.4 ? this.pick([GOLD, SILVER]) : this.pick(COLOURS);
      this.launch(false, (emit) => writeTwinkle(at, at, radius, colour, rnd, emit));
    }
    /** A rocket that clears the atmosphere: big enough to see how its shell is built. */
    rocket(v) {
      const { rnd } = this, { unit } = this.room(v);
      const big = rnd() < 0.3;
      const at = this.site(v, 0.03 + rnd() * 0.94, big ? rnd() * 0.3 - 0.1 : rnd() ** 1.5 * 0.8 - 0.04);
      const radius = unit * (big ? 0.07 + rnd() * 0.045 : 0.026 + rnd() * 0.03);
      const height = unit * (big ? 0.17 + rnd() * 0.13 : 0.06 + rnd() * 0.08);
      const type = this.pick(big ? ["peony", "chrysanthemum", "willow", "palm", "ring", "crossette", "crackle"] : ["peony", "peony", "chrysanthemum", "willow", "palm", "ring", "crackle"]);
      this.shell(at, { height, radius, type, climb: big ? 1.7 + rnd() * 0.5 : 1.05 + rnd() * 0.4, stars: big ? 110 : 56, sparks: big ? 26 : 13, exhaust: big ? 800 : 280, size: big ? 1.9 : 1.35, burn: big ? 2 + rnd() * 0.5 : 1.25 + rnd() * 0.4, lean: 0.12 }, false);
    }
    /** The outpost's own salute: a fan of rockets from its pads, now and then over two fountains. */
    salute(v) {
      const { rnd } = this, { unit, sky } = this.room(v);
      const n = 3 + Math.floor(rnd() * 5), fan = 0.35 + rnd() * 0.5, sweep = rnd() < 0.5 ? 1 : -1, gap = rnd() < 0.3 ? 0 : 0.13 + rnd() * 0.12;
      const type = this.pick(["peony", "chrysanthemum", "willow", "crackle", "palm", "ring"]), colours = this.pair();
      const pad = v.w <= 720 ? 0.075 : 0.04;
      for (let i = 0; i < n; i++) {
        const k = i / (n - 1) * 2 - 1;
        const x = k * pad * 0.8, at = [x, Math.sqrt(1 - x * x) + 4e-3, 0];
        const height = Math.min(unit * (0.17 + rnd() * 0.05 + 0.07 * (1 - k * k)), Math.max(0.05, sky * 0.72));
        const plan = { height, radius: unit * (0.036 + rnd() * 0.02), type, climb: 1.25 + rnd() * 0.2, stars: 72, sparks: 16, exhaust: 480, size: 1.45, burn: 1.5 + rnd() * 0.3, lean: 0 };
        this.shell(at, plan, true, { delay: gap * (sweep > 0 ? i : n - 1 - i), lean: [k * fan * height, 0, 0], colours: i % 2 ? [colours[1], colours[0]] : colours });
      }
      if (rnd() < 0.45) {
        const colour = this.pick([GOLD, SILVER]);
        for (const side of [-1, 1]) {
          const x = side * pad * 0.95;
          this.launch(true, (emit) => writeFountain([x, Math.sqrt(1 - x * x), 0], [0, 1, 0], unit * 0.05, 3.2, Math.round(520 * this.density), colour, rnd, emit));
        }
      }
    }
    /** One of the few giants: from behind the horizon up to the sun's height, left, right or in the middle. */
    giant(v) {
      const { rnd } = this, { unit, sky } = this.room(v);
      if (sky < unit * 0.3) return;
      this.lane = this.lane < 0 ? Math.floor(rnd() * LANES.length) : (this.lane + 1 + Math.floor(rnd() * (LANES.length - 1))) % LANES.length;
      const [a, b] = LANES[this.lane], x = a + rnd() * (b - a);
      const at = this.site(v, x, -0.02 - rnd() * 0.1);
      const top = 1 + sky * (0.6 + rnd() * 0.24);
      const height = Math.max(0.1, top - at[1]);
      const radius = Math.min(unit * (0.19 + rnd() * 0.1) * (v.h > v.w ? 1.35 : 1), sky * 0.5);
      const type = this.pick(["chrysanthemum", "chrysanthemum", "peony", "peony", "willow", "palm", "ring", "crossette"]);
      this.shell(at, { height, radius, type, climb: 2.7 + rnd() * 0.5, stars: 200, sparks: 54, exhaust: 2200, size: 2.5, burn: 3 + rnd() * 0.7, lean: 0.07 }, false, { upright: true });
    }
    shell(at, p, pinned, o = {}) {
      const { rnd, density } = this, [c1, c2] = o.colours ?? this.pair();
      const up = o.upright || pinned ? [0, 1, 0] : at;
      const lean = o.lean ?? scale([rnd() * 2 - 1, 0, 0], p.lean * p.height);
      const plan = {
        ...p,
        from: at,
        up,
        lean,
        c1,
        c2,
        stars: Math.max(12, Math.round(p.stars * (0.5 + 0.5 * density))),
        sparks: Math.max(3, Math.round(p.sparks * density)),
        exhaust: Math.max(30, Math.round(p.exhaust * density))
      };
      const delay = o.delay ?? 0;
      this.launch(pinned, (emit) => writeShell(plan, rnd, delay ? (q) => emit({ ...q, at: q.at + delay }) : emit));
    }
  };
  return __toCommonJS(entry_exports);
})();
