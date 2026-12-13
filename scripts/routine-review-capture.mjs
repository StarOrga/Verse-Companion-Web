#!/usr/bin/env node
/**
 * routine-review-capture - the Vorher/Nachher images of an Abnahme (Feedback am Ort, R3).
 *
 *   node scripts/routine-review-capture.mjs before --id <topic uuid> [--route /path?q=1] [--origin <url>[,<url>]]
 *   node scripts/routine-review-capture.mjs after  --id <topic uuid> [--route /path?q=1] [--origin <url>] [--serve]
 *     [--out <file.png>]  capture only: write the image to a local file, no upload, no column written
 *     [--dry-run]         print the URL(s) that would be opened, open nothing
 *
 * WHEN (the choice, because the old state is gone once the deploy is live):
 *  - `before` runs in the routine's STEP 4, right BEFORE the squash-merge. Production still serves the
 *    old build then, so the shot is the state the author complained about.
 *  - `after` is taken by the WORKER from its own dev server (`--serve`) as soon as its PR is green: the
 *    admin asked for "Jetzt live" to come from the test server during development, so the card has its
 *    image the moment the PR exists, whatever the deploy does later. When `verify:ship-live` reports the
 *    deploy live the routine takes `after` once more from production, which replaces it.
 *
 * WHERE (the origin chain): `--serve` starts `ng serve` from THIS checkout on a free port 4300-4399
 * (needs its node_modules) and goes first; then every `--origin` in the order given (repeatable or
 * comma-separated: a PR preview, a local server already running, production). Without either the chain is
 * production alone. Production is never appended on its own behind `--serve`/`--origin`: for `after` it
 * would still show the old build before the merge.
 *
 * WHAT: the topic's own `route` and `spot` (columns of the new panel) are loaded with the service key;
 * the page is opened in headless Chromium as the TEST ACCOUNT (scripts/playwright/test-session.cjs,
 * .claude/deep-knowledge/test-account.md: the model never sees a password or a token). The shot waits
 * for the page itself, not the document: the boot splash (`.scb`) gone, the routed page inside `#sc-main`
 * holding content, the network quiet, fonts and visible images loaded, no `aria-busy` left, then a settle
 * delay; the dock and every other `data-sc-capture-hide` element is hidden, animations are stopped.
 * A page that never gets there is retried once on a fresh browser context, then the next origin is tried;
 * nothing that is still the splash (or a sign-in page) is ever stored. When the spot's selector still
 * resolves, the page is first scrolled so the element stands where it stood for the author (`spot.rect`
 * is viewport-relative at report time), lazy content is awaited, and then: an element larger than the
 * author's viewport (or the routed page itself) gives the author's viewport as seen (#464), a smaller
 * one a padded crop around it. A selector that no longer resolves (the change removed or moved the
 * element) never gives an unaligned viewport (#466): the nearest still-existing ancestor of the selector
 * path, when it is of crop size, is cropped like a spot; else the same region as the author's rect, scrolled
 * by the nearest ancestor that exists at all (`fallback`: 'ancestor' | 'region'). The image goes to the
 * `feedback-images` bucket under `routine/` (service key, kept in memory, never printed) and its public
 * object URL - the stable reference the app stores and signs at render time - is written to
 * `admin_feedback.review_before_url` / `review_after_url`.
 *
 * NEVER BLOCKING: a topic without a route (old panel), an unreachable or never-rendered page or a failed
 * upload prints `{ok:false, reason}` and exits 0; an image stored earlier stays. Exit 2 is for a
 * malformed call only. A topic without a route whose change lives on a page gets its images through
 * `--route` (the route given to verify:ship-live, leading slash).
 */
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serviceKey } from './routine-gate.mjs';
import { findPlaywrightChromium } from './lib/playwright-chromium.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_REF = 'hcnqhvzlavdycidqyaai';
const BUCKET = 'feedback-images';
const DEFAULT_ORIGIN = 'https://versecompanion-alpha.vercel.app';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The bucket's object ceiling is 5 MB; stay below it. */
export const MAX_IMAGE_BYTES = 4_500_000;
const PAD = 48;

/** Which review column an image kind fills. */
export const COLUMN = { before: 'review_before_url', after: 'review_after_url' };

/** Object path inside the bucket. `routine/` keeps it out of every user's uid folder. */
export function reviewImagePath(topicId, kind, now = Date.now(), ext = 'png', rand = randomBytes(8).toString('hex')) {
  if (!UUID_RE.test(topicId)) throw new Error('topic id must be a uuid');
  if (!(kind in COLUMN)) throw new Error('kind must be before or after');
  if (!/^[0-9a-f]{8,32}$/.test(rand)) throw new Error('random suffix must be hex');
  // The suffix makes the name unguessable: the bucket is private, but an object name is the capability
  // an admin message vouches for, so it must not be derivable from the topic id and a timestamp.
  return `routine/${topicId}-${kind}-${now}-${rand}.${ext}`;
}

/**
 * Routes a review capture must never open, whatever a topic's `route` says. The capture runs as the
 * test account: these pages hand out tokens (connect/auth/handoff), are shared by link (shared, invite),
 * set credentials (set-password), are not app pages (concept) or are admin surfaces. Mirrored by
 * REFUSED_ROUTES in src/app/admin/feedback/am-ort/admin-turn.logic.ts (parity is tested).
 * Matching is per path SEGMENT, so `/administrator` is not `/admin`.
 */
export const REFUSED_FIRST_SEGMENTS = ['admin', 'desktop', 'handoff', 'concept', 'set-password', 'invite', 'shared'];

export function isRefusedRoute(route) {
  let path = String(route ?? '').split(/[?#]/, 1)[0];
  // Matrix params (;) and auxiliary outlets (() reach a route the segment check would not see.
  if (/[;()]/.test(path)) return true;
  try {
    path = decodeURIComponent(path);
  } catch {
    return true;
  }
  const seg = path.toLowerCase().split('/').filter(Boolean);
  if (seg.includes('..') || seg.includes('.')) return true;
  if (REFUSED_FIRST_SEGMENTS.includes(seg[0])) return true;
  if (seg[0] === 'hangar' && seg[1] === 'shared') return true;
  if (seg[0] === 'apps' && (seg[2] === 'connect' || (seg[1] === 'uploader' && seg[2] === 'auth'))) return true;
  return false;
}

/** The β switches a topic may carry (src/app/core/beta.service.ts, BETA_AREAS). */
export const BETA_AREAS = ['verse', 'codex', 'shell', 'feedback'];

/**
 * The beta switches (`sc.beta`) the topic was filed under. A topic filed since #464 carries the
 * author's own switches in `spot.beta`; those win. For an older one they are derived from what the
 * topic carries: the pin only exists with the `feedback` area on, a route under /verse or /codex is that
 * nav item's new view, and the people who file through the beta panel run the beta `shell` (#464,
 * 2026-12-12: without it /verse lacks the whole hub below the stage the author was looking at).
 * Without a seed the headless browser (no choices stored) would show the OFF view of an area.
 */
export function betaSeedFor(route, stored = null) {
  const seed = { feedback: true, shell: true };
  const first = String(route ?? '').split(/[?#]/, 1)[0].split('/').filter(Boolean)[0];
  if (first === 'verse' || first === 'codex') seed[first] = true;
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const own = {};
    for (const area of BETA_AREAS) if (typeof stored[area] === 'boolean') own[area] = stored[area];
    if (Object.keys(own).length > 0) return { ...own, feedback: true };
  }
  return seed;
}

/** The public object URL the app stores as an attachment reference. */
export function publicObjectUrl(path, ref = PROJECT_REF) {
  return `https://${ref}.supabase.co/storage/v1/object/public/${BUCKET}/${path}`;
}

/**
 * The URL to open: only an in-app path, joined to the chosen origin. Anything else (foreign origin,
 * protocol-relative, control characters) is refused so a stored route can never steer the browser away.
 */
export function targetUrl(route, origin = DEFAULT_ORIGIN) {
  const r = String(route ?? '').trim();
  if (!r.startsWith('/') || r.startsWith('//') || /[\u0000-\u001f\\]/.test(r) || r.length > 2000) return null;
  let base;
  try {
    base = new URL(origin);
  } catch {
    return null;
  }
  const url = new URL(r, base);
  if (isRefusedRoute(url.pathname)) return null;
  return url.origin === base.origin ? url.href : null;
}

/** A selector from a topic is data written by an outsider: only plain CSS the panel itself produces. */
export function isSafeSelector(selector) {
  const s = String(selector ?? '');
  return s.length > 0 && s.length <= 300 && /^[\w\s#.\-:>+~[\]="'()*,_]+$/.test(s) && !/(^|\s)(xpath|text|js|internal)[=:]/i.test(s);
}

/** Crop rectangle around a bounding box, padded and clamped into the viewport. */
export function clipAround(box, viewport, pad = PAD) {
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const right = Math.min(viewport.width, Math.ceil(box.x + box.width + pad));
  const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + pad));
  const width = right - x;
  const height = bottom - y;
  // A crop smaller than a thumbnail says nothing: fall back to the whole viewport.
  return width >= 160 && height >= 90 ? { x, y, width, height } : null;
}

/**
 * How to frame a spot. `rect` is the element's box in the AUTHOR's viewport at report time
 * (getBoundingClientRect, so `rect.y < 0` means the author had scrolled past the element's top).
 *  - 'view': the element is larger than the author's viewport or is the routed page itself
 *    (`#sc-main > <page>`). A padded crop of it would be its top, not what the author looked at
 *    (#464, 2026-12-12: the news part of /verse came out as the hero). Shoot the viewport, aligned
 *    to where the author stood.
 *  - 'crop': a smaller element; aligned the same way, then cropped around it.
 */
export function framingFor(spot) {
  const r = spot?.rect;
  const v = spot?.viewport;
  if (/^#sc-main\s*>\s*[^\s>]+$/.test(String(spot?.selector ?? '').trim())) return 'view';
  if (r && v && Number(v.w) > 0 && Number(v.h) > 0 && (Number(r.h) > Number(v.h) || Number(r.w) > Number(v.w))) return 'view';
  return 'crop';
}

/**
 * The ancestors of a selector path, nearest first: the `>` chain cut back one step at a time
 * (`a > b > c` gives `a > b`, `a`). Only a top-level `>` splits; one inside `[...]`, `(...)` or quotes
 * does not. A path without `>` has no ancestor to offer.
 */
export function selectorAncestors(selector) {
  const s = String(selector ?? '');
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth = Math.max(0, depth - 1);
    else if (c === '>' && depth === 0) {
      parts.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(s.slice(start).trim());
  if (parts.some((p) => !p)) return [];
  const out = [];
  for (let n = parts.length - 1; n >= 1; n--) out.push(parts.slice(0, n).join(' > '));
  return out;
}

/** Smallest box worth cropping: below it a crop says nothing (same floor as clipAround). */
const MIN_CROP = { w: 160, h: 90 };

/**
 * The fallback for a spot whose selector no longer resolves (#466). `found` is the ancestor list of
 * selectorAncestors(), nearest first, each with its box in the capture's viewport or null when it does
 * not exist / is not visible. The first existing ancestor of crop size that fits the viewport is cropped
 * like a spot ('ancestor'); a tiny one is skipped upwards; the first one larger than the viewport ends the
 * walk (a crop of it would be its top) and becomes the scroll anchor of the 'region' fallback: the author's
 * own rect at the same page position. Without any existing ancestor the region has no anchor.
 */
export function pickFallback(found, viewport) {
  let anchor = null;
  for (const { selector, box } of found ?? []) {
    if (!box || !(box.width > 0) || !(box.height > 0)) continue;
    anchor ??= selector;
    if (box.width < MIN_CROP.w || box.height < MIN_CROP.h) continue;
    if (box.width <= viewport.width && box.height <= viewport.height) return { mode: 'ancestor', selector };
    return { mode: 'region', anchor: selector };
  }
  return { mode: 'region', anchor };
}

/** The author's rect as a crop of the capture's viewport (the "before" crop's region), or null. */
export function regionClip(spot, viewport) {
  const r = spot?.rect;
  const box = { x: Number(r?.x), y: Number(r?.y), width: Number(r?.w), height: Number(r?.h) };
  if (!Object.values(box).every(Number.isFinite) || box.width <= 0 || box.height <= 0) return null;
  if (framingFor(spot) === 'view') return null; // the before shot was the author's viewport too
  return clipAround(box, viewport);
}

/** The author's offset of the element's top inside the viewport, or null when the spot has no usable rect. */
export function authorTop(spot) {
  const y = Number(spot?.rect?.y);
  return Number.isFinite(y) ? y : null;
}

/**
 * Scroll the element's scroll container so the element's top stands where it stood for the author
 * (`top`, viewport px). Works for the window and for an inner scroller alike; returns the offset left over.
 */
async function alignToAuthor(page, selector, top) {
  return page
    .evaluate(
      ({ selector, top }) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        let scroller = el.parentElement;
        while (scroller && scroller !== document.body && scroller !== document.documentElement) {
          const oy = getComputedStyle(scroller).overflowY;
          if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && scroller.scrollHeight > scroller.clientHeight + 1) break;
          scroller = scroller.parentElement;
        }
        const delta = el.getBoundingClientRect().top - top;
        if (!scroller || scroller === document.body || scroller === document.documentElement) {
          const se = document.scrollingElement || document.documentElement;
          se.scrollTo({ top: se.scrollTop + delta, behavior: 'instant' });
        } else {
          scroller.scrollTo({ top: scroller.scrollTop + delta, behavior: 'instant' });
        }
        return Math.round(el.getBoundingClientRect().top - top);
      },
      { selector, top },
    )
    .catch(() => null);
}

const GROW_WAIT_MS = 20_000;

/**
 * A page that builds its lower part late (the /verse hub columns appear only once the scene stands)
 * is shorter than the author saw it until then, and the author's scroll offset cannot be reached.
 * Wait, capped, until the element is about as tall as it was for the author.
 */
async function waitForAuthorHeight(page, spot) {
  const want = Number(spot?.rect?.h);
  if (!(want > 0)) return true;
  return page
    .waitForFunction(
      ({ selector, want }) => {
        const el = document.querySelector(selector);
        return !!el && el.getBoundingClientRect().height >= want * 0.9;
      },
      { selector: spot.selector, want },
      { timeout: GROW_WAIT_MS, polling: 250 },
    )
    .then(() => true)
    .catch(() => false);
}

/**
 * The origins to try, in order. `served` (the dev server `--serve` started) goes first, then every
 * `--origin` value (repeatable, comma-separated). Only http(s) origins, path dropped, duplicates removed.
 * Production is the chain only when nothing else was asked for.
 */
export function originChain(values = [], served = null, fallback = DEFAULT_ORIGIN) {
  const out = [];
  const add = (v) => {
    try {
      const u = new URL(String(v).trim());
      if ((u.protocol === 'https:' || u.protocol === 'http:') && !out.includes(u.origin)) out.push(u.origin);
    } catch {
      /* not a URL: skipped */
    }
  };
  if (served) add(served);
  for (const v of values) for (const part of String(v ?? '').split(',')) if (part.trim()) add(part);
  if (out.length === 0) add(fallback);
  return out;
}

/**
 * Git Bash on Windows rewrites an argument that looks like a POSIX path before node sees it:
 * `--route /news` arrives as `C:/Program Files/Git/news`, and the URL check then refused it as
 * `no-route` - one reason the images went missing. Undo that rewrite; anything else stays as it is.
 */
export function undoMsysPath(route) {
  if (route == null) return route;
  const r = String(route);
  const m = /^[a-z]:[\\/](?:[^?#]*?[\\/])?git[\\/](?:usr[\\/])?(.*)$/i.exec(r);
  return m ? `/${m[1].replace(/\\/g, '/')}` : r;
}

/** Every value of a repeatable flag. */
export function flagValues(args, name) {
  const out = [];
  for (let i = 0; i < args.length; i++) if (args[i] === `--${name}` && args[i + 1] != null && !args[i + 1].startsWith('--')) out.push(args[i + 1]);
  return out;
}

/**
 * Whether a rendered page is worth storing: the splash gone, the routed page holding something, and not
 * bounced to the sign-in page (the test account is missing or its session failed).
 */
export function judgeRender({ splash, content, finalPath, requestedPath }) {
  const first = (p) => String(p ?? '').split('/').filter(Boolean)[0] ?? '';
  if (first(finalPath) === 'login' && first(requestedPath) !== 'login') return { ready: false, reason: 'signed-out' };
  if (splash) return { ready: false, reason: 'splash' };
  if (!content) return { ready: false, reason: 'empty-page' };
  return { ready: true, reason: null };
}

const argv = process.argv.slice(2);
const flag = (n, d = null) => {
  const v = flagValues(argv, n);
  return v.length ? v[v.length - 1] : d;
};
const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const log = (...m) => console.error('[routine-review-capture]', ...m);

async function rest(key, path, init = {}) {
  const res = await fetch(`https://${PROJECT_REF}.supabase.co/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`REST ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json();
}

const SELECTOR_WAIT_MS = 8_000;
/** The app's own failsafe drops the splash after 10 s; a cold dev server compiles lazily, so allow more. */
const SPLASH_WAIT_MS = 30_000;
const CONTENT_WAIT_MS = 20_000;
const QUIET_MS = 800;
const QUIET_CAP_MS = 12_000;
const SETTLE_MS = 1_200;
/** `ng serve` answers once its first build is done; on a busy PC that takes a few minutes. */
const SERVE_WAIT_MS = 6 * 60_000;
/** Hidden in every shot: the dock, pins, bubbles (the app's own screenshot convention). */
const HIDE_CSS = '[data-sc-capture-hide], .scb { visibility: hidden !important; }';

/** In-flight requests of a page, for a "network quiet" wait that a live subscription cannot wedge. */
function trackRequests(page) {
  let inflight = 0;
  let last = Date.now();
  const skip = (r) => ['websocket', 'eventsource'].includes(r.resourceType());
  page.on('request', (r) => {
    if (skip(r)) return;
    inflight++;
    last = Date.now();
  });
  const done = (r) => {
    if (skip(r)) return;
    inflight = Math.max(0, inflight - 1);
    last = Date.now();
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return async function quiet() {
    const end = Date.now() + QUIET_CAP_MS;
    while (Date.now() < end) {
      if (inflight === 0 && Date.now() - last >= QUIET_MS) return true;
      await page.waitForTimeout(150);
    }
    return false;
  };
}

/** Wait until the routed page stands (see the header), never longer than the caps. */
async function waitForRendered(page, quiet) {
  await page.waitForSelector('.scb', { state: 'detached', timeout: SPLASH_WAIT_MS }).catch(() => {});
  const content = await page
    .waitForFunction(
      () => {
        const main = document.querySelector('#sc-main, main');
        if (!main) return false;
        const text = (main.innerText || '').trim().length;
        const media = [...main.querySelectorAll('img, canvas, svg, video')].some((el) => {
          const r = el.getBoundingClientRect();
          return r.width >= 48 && r.height >= 48;
        });
        return text >= 20 || media;
      },
      null,
      { timeout: CONTENT_WAIT_MS, polling: 250 },
    )
    .then(() => true)
    .catch(() => false);
  await settleVisible(page, quiet);
  const splash = (await page.locator('.scb').count().catch(() => 0)) > 0;
  return { splash, content, finalPath: new URL(page.url()).pathname };
}

/** Network quiet, no `aria-busy`, fonts and the images in view loaded, then the settle delay. */
async function settleVisible(page, quiet, settle = SETTLE_MS) {
  await quiet();
  await page
    .waitForFunction(() => !document.querySelector('#sc-main [aria-busy="true"], main [aria-busy="true"]'), null, { timeout: 8_000 })
    .catch(() => {});
  await page
    .evaluate(async () => {
      const cap = (ms) => new Promise((r) => setTimeout(r, ms));
      await Promise.race([document.fonts?.ready, cap(5_000)]);
      const vh = window.innerHeight;
      const pending = [...document.images].filter((img) => {
        const r = img.getBoundingClientRect();
        return !img.complete && r.bottom > 0 && r.top < vh && r.width > 0;
      });
      await Promise.race([
        Promise.all(pending.map((img) => new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }))),
        cap(6_000),
      ]);
    })
    .catch(() => {});
  await page.waitForTimeout(settle);
}

/** Boxes of the selector's ancestors in the current viewport, nearest first (null = absent or hidden). */
async function ancestorBoxes(page, selector) {
  const list = selectorAncestors(selector).filter(isSafeSelector);
  return page
    .evaluate((list) =>
      list.map((selector) => {
        let el = null;
        try {
          el = document.querySelector(selector);
        } catch {
          /* invalid prefix: absent */
        }
        const r = el?.getBoundingClientRect();
        return { selector, box: r && r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null };
      }),
    list)
    .catch(() => list.map((selector) => ({ selector, box: null })));
}

/**
 * The spot's element is gone (the change removed or moved it, #466): frame the comparable place,
 * never an unaligned viewport. See pickFallback() for the order.
 */
async function missFallback(page, quiet, spot, viewport) {
  const pick = pickFallback(await ancestorBoxes(page, spot.selector), viewport);
  if (pick.mode === 'ancestor') {
    const target = page.locator(pick.selector).first();
    await target.scrollIntoViewIfNeeded().catch(() => {});
    await settleVisible(page, quiet, 400);
    const box = await target.boundingBox().catch(() => null);
    const clip = box ? clipAround(box, viewport) : null;
    if (clip) return { clip, fallback: 'ancestor' };
  }
  // Same region as the before crop. The element's own page position is gone with it; the anchor (the
  // nearest ancestor that still exists, which held the element) is aligned to where the element's top
  // stood for the author, so the region shows what now sits in its place.
  const anchor = pick.mode === 'region' ? pick.anchor : pick.selector;
  const top = authorTop(spot);
  if (anchor && top !== null) {
    await alignToAuthor(page, anchor, top);
    await settleVisible(page, quiet, 600);
    await alignToAuthor(page, anchor, top);
    await settleVisible(page, quiet, 400);
  }
  return { clip: regionClip(spot, viewport) ?? undefined, fallback: anchor ? 'region' : 'region-top' };
}

/** One attempt on one origin, in a fresh browser context. */
async function shootOnce(browser, { url, spot, route }) {
  const viewport = {
    width: Math.min(Math.max(Number(spot?.viewport?.w) || 1280, 320), 1920),
    height: Math.min(Math.max(Number(spot?.viewport?.h) || 800, 480), 1200),
  };
  const testSession = createRequire(import.meta.url)('./playwright/test-session.cjs');
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  try {
    // Before any page script: the choices the topic was filed under, never overwriting a stored one.
    await context.addInitScript((seed) => {
      try {
        if (!localStorage.getItem('sc.beta')) localStorage.setItem('sc.beta', JSON.stringify(seed));
      } catch {
        /* storage blocked: the capture shows the default view */
      }
    }, betaSeedFor(route, spot?.beta));
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await testSession({ page });
    const quiet = trackRequests(page);
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
    const state = await waitForRendered(page, quiet);
    const verdict = judgeRender({ ...state, requestedPath: new URL(url).pathname });
    if (!verdict.ready) return { ok: false, reason: verdict.reason };
    let clip;
    let framing = null;
    let selectorMiss = false;
    let fallback = null;
    if (spot?.selector && isSafeSelector(spot.selector)) {
      const target = page.locator(spot.selector).first();
      try {
        await target.waitFor({ state: 'visible', timeout: SELECTOR_WAIT_MS });
        framing = framingFor(spot);
        const top = authorTop(spot);
        if (top === null) {
          await target.scrollIntoViewIfNeeded();
          await page.waitForTimeout(400); // let the layout settle after the scroll
        } else {
          // Stand where the author stood. Content further down often loads only once it is in view
          // (news list, images), and it moves the layout: wait for it, then align once more.
          await waitForAuthorHeight(page, spot);
          await alignToAuthor(page, spot.selector, top);
          await settleVisible(page, quiet, 600);
          await alignToAuthor(page, spot.selector, top);
          await settleVisible(page, quiet, 400);
        }
        if (framing === 'crop') {
          const box = await target.boundingBox();
          if (box) clip = clipAround(box, viewport) ?? undefined;
        }
      } catch {
        selectorMiss = true;
      }
      if (selectorMiss) ({ clip, fallback } = await missFallback(page, quiet, spot, viewport));
    }
    const shot = (type) => page.screenshot({ type, ...(type === 'jpeg' ? { quality: 80 } : {}), clip, animations: 'disabled', style: HIDE_CSS, timeout: 30_000 });
    let bytes = await shot('png');
    let ext = 'png';
    if (bytes.length > MAX_IMAGE_BYTES) {
      bytes = await shot('jpeg');
      ext = 'jpg';
    }
    return { ok: true, bytes, ext, cropped: !!clip, framing, selectorMiss, fallback };
  } finally {
    await context.close().catch(() => {});
  }
}

/** Cached headless shells, newest first (a revision older than Playwright's own still drives fine). */
function cachedHeadlessShells() {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, process.env.LOCALAPPDATA && resolve(process.env.LOCALAPPDATA, 'ms-playwright'), resolve(homedir(), '.cache', 'ms-playwright')].filter(Boolean);
  const out = [];
  for (const root of roots) {
    let entries = [];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    for (const name of entries.filter((n) => /^chromium_headless_shell-\d+$/.test(n)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))) {
      for (const exe of ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
        const p = resolve(root, name, exe);
        if (existsSync(p)) out.push(p);
      }
    }
  }
  return out;
}

/**
 * Playwright's own browser first; when that revision is not downloaded on this machine (it was not on
 * the routine PC, 2026-12-12: every capture failed at launch) a system Chrome or Edge, then any cached one.
 */
async function launchBrowser(chromium) {
  const tries = [
    {},
    ...(process.env.CHROME_BIN ? [{ executablePath: process.env.CHROME_BIN }] : []),
    { channel: 'chrome' },
    { channel: 'msedge' },
    ...[findPlaywrightChromium(), ...cachedHeadlessShells()].filter(Boolean).map((executablePath) => ({ executablePath })),
  ];
  let first;
  for (const opt of tries) {
    try {
      return await chromium.launch({ headless: true, ...opt });
    } catch (err) {
      first ??= err;
    }
  }
  throw first;
}

/** Every origin of the chain, each with one retry, until one renders. */
async function screenshot({ urls, spot, route }) {
  const { chromium } = await import('playwright');
  process.chdir(REPO); // the init page resolves the Supabase config from the cwd
  const browser = await launchBrowser(chromium);
  const tried = [];
  try {
    for (const url of urls) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        let res;
        try {
          res = await shootOnce(browser, { url, spot, route });
        } catch (err) {
          res = { ok: false, reason: 'error', error: String(err.message).slice(0, 160) };
        }
        if (res.ok) return { ...res, origin: new URL(url).origin, tried };
        tried.push({ origin: new URL(url).origin, attempt, reason: res.reason, ...(res.error ? { error: res.error } : {}) });
        log(`${new URL(url).origin} attempt ${attempt}: ${res.reason}${res.error ? ` (${res.error})` : ''}`);
        if (res.reason === 'signed-out') break; // a retry signs in no better
      }
    }
    return { ok: false, tried };
  } finally {
    await browser.close();
  }
}

/** A free TCP port in the app-origin range the test session accepts (4200-4399). */
async function freePort(from = 4300, to = 4399) {
  for (let p = from; p <= to; p++) {
    const free = await new Promise((r) => {
      const s = createServer();
      s.once('error', () => r(false));
      s.listen(p, '127.0.0.1', () => s.close(() => r(true)));
    });
    if (free) return p;
  }
  throw new Error('no free port 4300-4399');
}

/** `ng serve` from this checkout, on a free port; resolves once it answers. */
async function startDevServer() {
  const ng = resolve(REPO, 'node_modules/@angular/cli/bin/ng.js');
  if (!existsSync(ng)) throw new Error('no node_modules in this checkout (npm ci first)');
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [ng, 'serve', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: REPO,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    env: { ...process.env, NG_CLI_ANALYTICS: 'false', CI: '1' },
    windowsHide: true,
  });
  let tail = '';
  const keep = (b) => (tail = (tail + b.toString()).slice(-1500));
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  let exited = null;
  child.once('exit', (code) => (exited = code ?? -1));
  const stop = () => {
    if (exited !== null) return;
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  };
  const end = Date.now() + SERVE_WAIT_MS;
  while (Date.now() < end) {
    if (exited !== null) throw new Error(`ng serve exited (${exited}): ${tail.replace(/\s+/g, ' ').slice(-300)}`);
    try {
      const res = await fetch(`${origin}/`, { signal: AbortSignal.timeout(5_000) });
      if (res.ok) {
        log(`dev server ready on ${origin}`);
        return { origin, stop };
      }
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
  stop();
  throw new Error('ng serve did not answer within 6 minutes');
}

async function main() {
  const kind = argv[0];
  const id = flag('id');
  if (!(kind in COLUMN) || !id || !UUID_RE.test(id)) {
    emit({ ok: false, error: 'usage: routine-review-capture.mjs before|after --id <uuid> [--route <path>] [--origin <url>[,<url>]] [--serve] [--out <file>] [--dry-run]' });
    process.exitCode = 2;
    return;
  }
  const serve = argv.includes('--serve');
  const dryRun = argv.includes('--dry-run');
  const out = flag('out');
  let server = null;
  try {
    const key = await serviceKey();
    const rows = await rest(key, `admin_feedback?id=eq.${id}&select=id,seq,route,spot`);
    const row = rows?.[0];
    if (!row) return emit({ ok: false, reason: 'topic-not-found' });
    const route = undoMsysPath(flag('route')) ?? row.route;
    const origins = originChain(flagValues(argv, 'origin'), serve ? 'http://127.0.0.1:4300' : null);
    const preview = origins.map((o) => targetUrl(route, o));
    if (preview.some((u) => !u)) return emit({ ok: false, reason: 'no-route', hint: 'pass --route /<the page the change lives on>' });
    if (dryRun) return emit({ ok: true, dryRun: true, kind, urls: preview, serve, column: out ? null : COLUMN[kind] });

    if (serve) {
      try {
        server = await startDevServer();
      } catch (err) {
        log(`dev server failed: ${err.message}`);
        if (flagValues(argv, 'origin').length === 0) return emit({ ok: false, reason: 'serve-failed', error: String(err.message).slice(0, 200) });
      }
    }
    const chain = originChain(flagValues(argv, 'origin'), server?.origin ?? null);
    const urls = chain.map((o) => targetUrl(route, o));
    const shot = await screenshot({ urls, spot: row.spot, route });
    if (!shot.ok) return emit({ ok: false, reason: 'not-rendered', tried: shot.tried });
    const { bytes, ext, cropped, framing, selectorMiss, fallback, origin, tried } = shot;
    const note = selectorMiss ? `selector-miss-${fallback ?? 'viewport'}` : cropped ? 'cropped' : framing === 'view' ? 'author-view' : 'viewport';
    if (out) {
      writeFileSync(resolve(out), bytes);
      log(`${kind}: ${row.seq ?? id} -> ${out} (${bytes.length} bytes, ${note}, ${origin})`);
      return emit({ ok: true, kind, out: resolve(out), origin, bytes: bytes.length, cropped, selectorMiss, fallback, note, tried });
    }
    const path = reviewImagePath(id, kind, Date.now(), ext);
    const up = await fetch(`https://${PROJECT_REF}.supabase.co/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': ext === 'png' ? 'image/png' : 'image/jpeg', 'x-upsert': 'true' },
      body: bytes,
      signal: AbortSignal.timeout(60_000),
    });
    if (!up.ok) throw new Error(`upload HTTP ${up.status}`);
    const ref = publicObjectUrl(path);
    await rest(key, `admin_feedback?id=eq.${id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ [COLUMN[kind]]: ref }),
    });
    log(`${kind}: ${row.seq ?? id} -> ${path} (${bytes.length} bytes, ${note}, ${origin})`);
    emit({ ok: true, kind, path, ref, origin, bytes: bytes.length, cropped, selectorMiss, fallback, note, tried });
  } catch (err) {
    log(`${kind} failed: ${err.message}`);
    emit({ ok: false, reason: 'error', error: String(err.message).slice(0, 200) });
  } finally {
    server?.stop();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
