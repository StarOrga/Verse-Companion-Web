#!/usr/bin/env node
/**
 * Bakes the Verse bodies' posters (public/planet/bodies/posters/): every planet as
 * the body engine draws it, at each slot's engine clock (body-posters.ts).
 *
 * Why: a Verse subpage's big planet is the engine's living body, and until the
 * engine has its context, shaders and maps the scene showed a flat CSS gradient
 * instead, then jumped to the real planet (2026-12-13). The poster is the engine's
 * own first frame: the page starts the engine at the poster's clock, so the live
 * planet takes over without a visible change.
 *
 * The picture is the engine's, not a copy of it: the real BodyStage (body-gl.ts,
 * bundled with esbuild) draws into a canvas in headless Chromium, from the baked
 * maps the page loads (public/planet/bodies/*-1024.webp), at the slot's clock.
 *
 *     npm run gen:body-posters
 *     node scripts/bake-body-posters.mjs --check     (prebuild, needs no browser)
 *
 * `--check` hashes the engine sources, the maps' manifest and this script, and
 * fails when they changed since the last bake.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BODIES = resolve(ROOT, 'src/app/verse/pages/briefing/bodies');
const MAPS = resolve(ROOT, 'public/planet/bodies');
const OUT = resolve(MAPS, 'posters');
const MANIFEST = resolve(OUT, 'manifest.json');
const KINDS = ['crusader', 'arccorp', 'microtech'];
/** The maps a big subpage planet loads (bodyMapWidth() of a piece that large). */
const MAP_WIDTH = 1024;
const QUALITY = 0.9;

const posters = await import(pathToFileURL(resolve(BODIES, 'body-posters.ts')).href);
const { POSTER_SLOTS, POSTER_SIZE, posterClock, posterFile } = posters;

/** sha256 over everything that decides a poster's pixels, line endings normalised (Windows checkouts). */
export function sourceHash() {
  const h = createHash('sha256');
  const rels = [
    'src/app/verse/pages/briefing/bodies/body-gl.ts',
    'src/app/verse/pages/briefing/bodies/body-shaders.ts',
    'src/app/verse/pages/briefing/bodies/body-posters.ts',
    'public/planet/bodies/manifest.json',
    'scripts/bake-body-posters.mjs',
  ];
  for (const rel of rels) h.update(rel + '\0' + readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n') + '\0');
  return h.digest('hex');
}

const allFiles = () => KINDS.flatMap((k) => Array.from({ length: POSTER_SLOTS }, (_, s) => posterFile(k, s)));

function check() {
  const missing = allFiles().filter((f) => !existsSync(resolve(OUT, f)));
  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  } catch {
    /* reported below */
  }
  if (missing.length || !manifest || manifest.source !== sourceHash()) {
    console.error(
      '[bake-body-posters] public/planet/bodies/posters/ is out of date with the body engine ' +
        (missing.length ? `(missing: ${missing.join(', ')})` : '(source hash changed)') +
        '.\nRun `npm run gen:body-posters` and commit public/planet/bodies/posters/.',
    );
    process.exit(1);
  }
  console.log('[bake-body-posters] public/planet/bodies/posters/ matches the body engine.');
}

/** The in-page half: one BodyStage per slot, started at the slot's clock, drawing every planet once. */
const PAGE = `
globalThis.__renderer = () => {
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'none';
};
globalThis.__bake = async (kinds, clock, size, mapWidth, quality) => {
  const ready = new Map();
  const stage = new BodyBake.BodyStage(document.createElement('canvas'), {
    still: true,
    clock0: clock,
    map: async (name, w) => createImageBitmap(await (await fetch('/maps/' + name + '-' + w + '.webp')).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }),
    onReady: (id) => ready.get(id)(),
    onLost: () => { throw new Error('context lost'); },
  });
  const out = {};
  let id = 0;
  for (const kind of kinds) {
    const c = document.createElement('canvas');
    const n = ++id;
    const done = new Promise((r) => ready.set(n, r));
    stage.add(n, c, kind, size, 1, true, mapWidth);
    await done;
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    out[kind] = { webp: btoa(s), w: c.width, h: c.height };
  }
  stage.dispose();
  return out;
};
`;

async function bake() {
  const { build } = await import('esbuild');
  const { chromium } = await import('playwright');
  const bundle = await build({
    stdin: { contents: `export { BodyStage } from './body-gl';`, resolveDir: BODIES, loader: 'ts' },
    bundle: true,
    format: 'iife',
    globalName: 'BodyBake',
    write: false,
    target: 'es2022',
  });
  const js = bundle.outputFiles[0].text;
  const server = createServer((q, r) => {
    const m = /^\/maps\/([a-z]+-[a-z]+-\d+\.webp)$/.exec(q.url ?? '');
    if (m) return r.writeHead(200, { 'content-type': 'image/webp' }).end(readFileSync(resolve(MAPS, m[1])));
    if (q.url === '/bake.js') return r.writeHead(200, { 'content-type': 'text/javascript' }).end(js);
    r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><script src="/bake.js"></script>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const gpu = process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ headless: true, args: gpu });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(PAGE);
    const renderer = await page.evaluate('globalThis.__renderer()');
    console.log(`[bake-body-posters] drawn on ${renderer}`);
    mkdirSync(OUT, { recursive: true });
    const files = {};
    for (let slot = 0; slot < POSTER_SLOTS; slot++) {
      const clock = posterClock(slot);
      const got = await page.evaluate(([k, c, s, w, q]) => globalThis.__bake(k, c, s, w, q), [KINDS, clock, POSTER_SIZE, MAP_WIDTH, QUALITY]);
      for (const kind of KINDS) {
        const { webp, w, h } = got[kind];
        if (w !== POSTER_SIZE || h !== POSTER_SIZE) throw new Error(`${kind} slot ${slot}: drawn ${w}x${h}, expected ${POSTER_SIZE}`);
        const bytes = Buffer.from(webp, 'base64');
        const file = posterFile(kind, slot);
        writeFileSync(resolve(OUT, file), bytes);
        files[file] = { bytes: bytes.length, clock };
        console.log(`[bake-body-posters] ${file}  ${(bytes.length / 1024).toFixed(0)} kB  (clock ${clock} ms)`);
      }
    }
    writeFileSync(MANIFEST, JSON.stringify({ source: sourceHash(), renderer, size: POSTER_SIZE, mapWidth: MAP_WIDTH, quality: QUALITY, files }, null, 2) + '\n');
  } finally {
    await browser.close();
    server.close();
  }
}

if (process.argv.includes('--check')) check();
else await bake();
