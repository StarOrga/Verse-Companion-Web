/** GLSL of the star chart around the planets (the planets themselves: ../world/hq-world.shaders.ts). */

/** Segments as quads: orbits (kind 0), the route (kind 1, its light runs along it) and the done part (kind 2). */
export const LINE_VERTEX = `#version 300 es
layout(location=0) in vec2 corner;   // x: along 0..1, y: across -1..1
layout(location=1) in vec4 ab;       // px, y down
layout(location=2) in vec4 look;     // run (px along the route), alpha at a, alpha at b, half width px
layout(location=3) in vec2 more;     // kind, length of the segment px
uniform vec2 res;                    // px
out vec2 q; out vec3 k; out float run;
void main(){
  vec2 d = ab.zw - ab.xy; float l = max(length(d), 1e-3); d /= l;
  float w = look.w + 5. * step(.5, more.x) + 1.;
  vec2 p = mix(ab.xy, ab.zw, corner.x) + vec2(-d.y, d.x) * corner.y * w;
  q = vec2(corner.y * w, look.w); k = vec3(mix(look.y, look.z, corner.x), more.x, 0.);
  run = look.x + corner.x * more.y;
  gl_Position = vec4(p.x / res.x * 2. - 1., 1. - p.y / res.y * 2., 0., 1.);
}`;

export const LINE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 q; in vec3 k; in float run; out vec4 o;
uniform vec3 accent; uniform float time, dpr;
void main(){
  float d = abs(q.x), core = 1. - smoothstep(q.y - .5, q.y + .5, d);
  if (k.y < .5) { o = vec4(mix(accent, vec3(.75, .85, .95), .35) * core * k.x, core * k.x); return; }
  float halo = exp(-d * d / (9. * dpr * dpr)) * .32;
  // A pulse of light every 150 px, travelling in the direction of the route.
  float t = fract(run / (150. * dpr) - time * .32);
  float pulse = k.y < 1.5 ? smoothstep(.55, 1., t) * smoothstep(1., .985, t) : 0.;
  float dim = k.y < 1.5 ? .5 + pulse * 1.1 : .35;
  vec3 c = mix(accent, vec3(1.), pulse * .75);
  float a = (core * dim + halo * (.45 + pulse)) * k.x;
  o = vec4(c * a, a * .85);
}`;

/** Stars (w = 0, directions) and the belt (w = 1, chart points) as points. */
export const DUST_VERTEX = `#version 300 es
layout(location=0) in vec4 at;       // xyz, brightness
uniform mat3 view; uniform vec3 target; uniform vec2 res, axis; uniform float f, dist, belt, dpr;
out float b;
void main(){
  vec3 v = view * (belt > .5 ? at.xyz - target : at.xyz);
  float depth = belt > .5 ? dist - v.z : -v.z;
  vec2 p = axis + vec2(v.x, -v.y) * f / max(depth, .001);
  b = at.w * (belt > .5 ? smoothstep(.4, 3., depth) : 1.);
  gl_PointSize = (belt > .5 ? clamp(26. / depth, .9, 3.2) : .8 + at.w * 1.5) * dpr;
  gl_Position = depth <= .02 ? vec4(2., 2., 0., 1.) : vec4(p.x / res.x * 2. - 1., 1. - p.y / res.y * 2., 0., 1.);
}`;

export const DUST_FRAGMENT = `#version 300 es
precision mediump float;
in float b; out vec4 o; uniform vec3 tint; uniform float fade;
void main(){ vec2 q = gl_PointCoord * 2. - 1.; float a = smoothstep(1., .1, dot(q, q)) * b * fade; o = vec4(tint * a, a * .7); }`;

/** The star of the system, and the light it throws on the orbital plane. */
export const STAR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 res; uniform vec4 star; // px (y up), radius px, squash of the plane
uniform vec3 tint; uniform float time, fade;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  vec2 q = (gl_FragCoord.xy - star.xy) / star.z;
  float r = length(q), a = atan(q.y, q.x);
  float core = smoothstep(1.06, .9, r);
  float grains = .82 + .3 * n(q * 7. + time * .12) * n(q * 13. - time * .1);
  float rays = .7 + .3 * n(vec2(a * 4. + time * .03, time * .05)) + .2 * n(vec2(a * 11., 3. - time * .04));
  float glow = exp(-max(r - .9, 0.) * 1.15) * .85 * rays + .32 / (1. + r * r * .55);
  vec2 e = vec2(q.x, q.y / max(star.w, .08));
  float plane = .09 / (1. + dot(e, e) * .012) * smoothstep(1., .55, length(e) / 26.);
  vec3 c = mix(tint, vec3(1.), core * .82) * core * grains * 1.25 + tint * (glow * (1. - core) + plane);
  c += (h(gl_FragCoord.xy + time) - .5) / 200.;
  o = vec4(max(c, 0.), clamp(core + glow * .35, 0., 1.)) * fade;
}`;
