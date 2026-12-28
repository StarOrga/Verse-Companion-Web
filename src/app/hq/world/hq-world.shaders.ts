/**
 * GLSL of the HQ planet (WebGL2), shared file with the desktop app. Two programs:
 *  - BAKE writes a body's surface once into two equirectangular maps: `surface` (rgb ground, a height) and `detail`
 *    (r night lights, g clouds, b gloss). All noise lives here.
 *  - VIEW draws the sphere from those maps every frame: texture reads only, so a phone GPU draws it for free.
 */
export const WORLD_VERTEX = `#version 300 es
in vec2 p; out vec2 v;
void main(){ v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

export const WORLD_BAKE = `#version 300 es
precision highp float;
in vec2 v;
layout(location=0) out vec4 surface;
layout(location=1) out vec4 detail;
uniform vec3 low, mid, high;
uniform float seed, clouds, glowAmount;
uniform int kind;
// Never set, so always 0: loops that start from it stay loops. Direct3D unrolled the fixed ones into one endless
// program and took 30 s for it (RTX 2080, 2026-12-28), with an empty chart until then; like this it takes about 1 s.
uniform int zero;
const float PI = 3.14159265;
float hash(vec3 q){ q = fract(q * .3183099 + .1); q *= 17.; return fract(q.x * q.y * q.z * (q.x + q.y + q.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
}
const mat3 R = mat3(0., .8, .6, -.8, .36, -.48, -.6, -.48, .64);
float fbm(vec3 q, int n){ float a = .5, s = 0., w = 0.; for (int i = zero; i < n; i++) { s += a * noise(q); w += a; a *= .52; q = R * q * 2.03; } return s / w; }
float ridge(vec3 q, int n){ float a = .5, s = 0., w = 0.; for (int i = zero; i < n; i++) { float r = 1. - abs(noise(q) * 2. - 1.); s += a * r * r; w += a; a *= .5; q = R * q * 2.07; } return s / w; }
// Craters: cells with a bowl and a raised rim.
float crater(vec3 q, float dens){
  vec3 c = floor(q); float h = 0.;
  for (int x = zero - 1; x <= 1; x++) for (int y = zero - 1; y <= 1; y++) for (int z = zero - 1; z <= 1; z++) {
    vec3 g = c + vec3(x, y, z); float r = hash(g + 7.7);
    if (r > dens) continue;
    vec3 o = g + .5 + (vec3(hash(g), hash(g + 3.1), hash(g + 5.9)) - .5) * .7;
    float d = length(q - o) / (.18 + .3 * r / dens);
    h += smoothstep(1.25, .95, d) * smoothstep(.7, 1.02, d) * .5 - smoothstep(.95, .25, d) * .6;
  }
  return h;
}
void main(){
  float lon = (v.x * 2. - 1.) * PI, lat = (v.y - .5) * PI;
  vec3 d = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  vec3 s = d * 2.1 + seed;
  vec3 warp, off = vec3(1.7, 9.2, 4.6);
  for (int i = zero; i < 3; i++) warp[i] = fbm(s + off[i], 5) - .5;
  float h = fbm(s + warp * 1.9, 9);
  float m = ridge(s * 1.6 + warp * 1.2, 8);
  vec3 col; float lights = 0., gloss = 0.;
  if (kind == 3) {
    // Gas giant: bands bent by turbulence, storms where the warp curls.
    float turb = fbm(vec3(d.x * 3., d.y * 9., d.z * 3.) + seed + warp * 2.4, 8) - .5;
    float y = d.y * 7. + turb * 1.5 + (h - .5) * .8;
    float band = .5 + .5 * sin(y * 2.3) * .7 + .3 * sin(y * 5.1 + 1.3) * .5;
    float fine = fbm(vec3(d.x * 5., d.y * 46., d.z * 5.) + warp * 5. + seed, 6);
    col = mix(low, mid, smoothstep(.12, .82, band));
    col = mix(col, high, smoothstep(.55, .95, band * .6 + fine * .55));
    col *= .86 + .28 * fine;
    h = .5 + (fine - .5) * .16;
  } else {
    float land = kind == 1 ? h * .75 + m * .25 : h * .62 + m * .38;
    if (kind == 0) land += crater(d * 5. + seed, .5) * .16 + crater(d * 13. + seed, .42) * .07;
    if (kind == 4) land = mix(land, .5 + .5 * sin((d.x * 9. + warp.x * 16. + d.y * 21.) * 1.6), .06);
    land = clamp(land, 0., 1.);
    float e = smoothstep(.3, .72, land);
    col = mix(low, mid, smoothstep(0., .55, e));
    col = mix(col, high, smoothstep(.5, 1., e + (m - .5) * .35));
    col *= .82 + .36 * fbm(d * 22. + seed, 5);
    if (kind == 2) {
      // Ice world: frozen sea below the shelf, white caps towards the poles.
      float shelf = smoothstep(.45, .47, land);
      float cap = smoothstep(.62, .8, abs(d.y) + (h - .5) * .5);
      col = mix(low * (.7 + .5 * m), col, shelf);
      col = mix(col, high, max(cap, smoothstep(.62, .75, land)) * .85);
      gloss = (1. - shelf) * .9;
      land = mix(.45, land, shelf);
    }
    if (kind == 5) {
      float crack = pow(ridge(d * 5. + warp * 2. + seed, 6), 5.) * smoothstep(.62, .4, land);
      lights = clamp(crack * 2.4, 0., 1.);
      col = mix(col, vec3(.05, .03, .03), crack * .6);
    }
    if (kind == 1) {
      // Planet city: districts, an arterial web and dark seas of rooftop haze between them.
      float dist = smoothstep(.36, .62, fbm(d * 4.2 + seed * 1.3 + warp, 6));
      float web = pow(ridge(d * 11. + warp * 1.5 + seed, 5), 7.);
      float block = pow(noise(d * 170. + seed), 3.) * .9 + pow(noise(d * 330. + seed), 5.);
      lights = clamp(dist * block * 1.35 + web * (.35 + dist) * 1.5, 0., 1.);
      col *= .72 + .5 * noise(d * 120. + seed);
      col = mix(col, high, web * .35);
      gloss = .25;
    } else if (kind != 5) {
      // Settlements: a few lit basins.
      float town = smoothstep(.66, .8, fbm(d * 7. + seed * 2.1, 5));
      lights = town * pow(noise(d * 150. + seed), 4.) * 1.6;
    }
    h = land;
  }
  float c = fbm(s * 1.35 + warp * 3.2 + 21., 8);
  float wisps = ridge(s * 2.2 + warp * 3. + 40., 6);
  float cover = smoothstep(.86 - clouds * .56, 1.14 - clouds * .5, c * .8 + wisps * .42);
  surface = vec4(clamp(col, 0., 1.), h);
  detail = vec4(lights * step(.001, glowAmount), cover, gloss, 1.);
}`;

export const WORLD_VIEW = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D surface, detail;
uniform vec2 res;      // px
uniform vec3 disc;     // centre x, y and radius, in canvas heights
uniform mat3 turn;     // view -> body
uniform vec3 sun;      // view space
uniform vec3 air, glow, accent;
uniform float airDepth, glowAmount, drift, grid, time, reveal, fade;
const float PI = 3.14159265;
vec2 uvOf(vec3 d){ return vec2(atan(d.x, d.z) / (2. * PI) + .5, asin(clamp(d.y, -1., 1.)) / PI + .5); }
// The map wraps at 180 degrees: read with the smaller of two gradients, or a seam of mip 9 runs down the planet.
vec4 read(sampler2D t, vec3 d){
  vec2 a = uvOf(d), b = vec2(fract(a.x + .5), a.y);
  vec2 dx = dFdx(a), dy = dFdy(a), ex = dFdx(b), ey = dFdy(b);
  if (abs(ex.x) + abs(ey.x) < abs(dx.x) + abs(dy.x)) { dx = ex; dy = ey; }
  return textureGrad(t, a, dx, dy);
}
float line(float x, float every){ float w = min(fwidth(x), fwidth(fract(x / 360. + .5) * 360.)); float k = abs(fract(x / every - .5) - .5) * every; return (1. - smoothstep(w * .35, w * 1.15, k)) * smoothstep(every * .3, every * .06, w); }
float grain(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 q = (gl_FragCoord.xy / res.y - disc.xy) / disc.z;
  float r2 = dot(q, q), r = sqrt(r2);
  float px = 1.5 / (res.y * disc.z);
  vec3 col = vec3(0.); float a = 0.;
  // Outside: the halo, brightest where the sun grazes the rim.
  float side = clamp(dot(normalize(vec3(q, .001)), sun) * .5 + .62, 0., 1.);
  float halo = exp(-max(r - 1., 0.) * mix(34., 11., airDepth)) * step(1. - px, r);
  col += air * halo * side * side * (.25 + .75 * airDepth) * .8;
  a = max(a, halo * side * side * airDepth * .55);
  if (r < 1. + px) {
    vec3 n = vec3(q, sqrt(max(1. - r2, 0.)));
    vec3 d = turn * n;
    vec4 s = read(surface, d), t = read(detail, d);
    // Relief: the height's slope along two tangents, in view space.
    vec3 tx = normalize(cross(vec3(0., 1., 0.), n) + vec3(1e-4, 0., 0.)), ty = cross(n, tx);
    float st = .004 + px * .7;
    float hx = read(surface, turn * normalize(n + tx * st)).a - s.a, hy = read(surface, turn * normalize(n + ty * st)).a - s.a;
    vec3 b = normalize(n - (tx * hx + ty * hy) * (.05 / st));
    float raw = dot(n, sun);
    float day = smoothstep(-.12, .32, raw);
    float lit = max(dot(b, sun), 0.) * 1.45 * day;
    // Clouds ride above the ground with their own drift and throw a shadow.
    float cs = cos(drift), sn = sin(drift);
    mat3 dr = mat3(cs, 0., -sn, 0., 1., 0., sn, 0., cs);
    float c = read(detail, dr * d).g;
    float shade = read(detail, dr * (turn * normalize(n + sun * .02))).g;
    vec3 ground = s.rgb * s.rgb * 1.5 + s.rgb * .42;
    vec3 h = normalize(sun + vec3(0., 0., 1.));
    float spec = pow(max(dot(b, h), 0.), 42.) * t.b * day;
    vec3 body = ground * lit * (1. - .55 * shade) + spec * vec3(.8, .92, 1.) * .55;
    body = mix(body, mix(vec3(.93, .96, 1.), air, .16) * (max(dot(b, sun), 0.) * 1.15 * day + .012), smoothstep(.05, .95, c) * .86);
    // Night: lights where the sun is gone, dimmed under clouds.
    float dark = 1. - smoothstep(-.16, .2, raw);
    float twinkle = .92 + .08 * sin(time * 1.3 + grain(floor(d.xy * 90.)) * 40.);
    body += glow * t.r * dark * glowAmount * (1. - .7 * c) * twinkle * 1.9;
    body += ground * .035;
    // Air: a thin blue-hour band at the terminator and the rim.
    float rim = pow(1. - n.z, 3.2);
    float dusk = smoothstep(-.35, .12, raw) * smoothstep(.55, .05, raw);
    body += air * (rim * (.08 + 1.25 * smoothstep(-.3, .5, raw)) + dusk * .09) * (.25 + .75 * airDepth);
    // The survey grid of the HQ: 15 degree lines, stronger on the night side.
    if (grid > 0.) {
      vec2 ll = uvOf(d) * vec2(360., 180.);
      float poles = smoothstep(80., 62., abs(ll.y - 90.));
      float g = max(line(ll.x, 15.) * poles, line(ll.y, 15.));
      body += accent * g * grid * (.3 + .7 * dark) * smoothstep(.12, .7, n.z);
    }
    float edge = 1. - smoothstep(1. - px, 1. + px, r);
    // Reveal: the planet comes out of the dark along the terminator once.
    body *= smoothstep(-1.2, .2, raw + reveal * 2.4 - 1.);
    col = mix(col, body, edge); a = mix(a, 1., edge);
  }
  col = col * (1. + col * .12) / (1. + col * .62) * 1.24;
  col += (grain(gl_FragCoord.xy + time) - .5) / 255.;
  o = vec4(max(col, 0.), clamp(a, 0., 1.)) * fade;
}`;
