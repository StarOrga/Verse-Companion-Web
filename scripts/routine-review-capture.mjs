#!/usr/bin/env node
/**
 * routine-review-capture - the Vorher/Nachher images of an Abnahme (Feedback am Ort, R3).
 *
 *   node scripts/routine-review-capture.mjs before --id <topic uuid> [--route /path?q=1] [--origin <url>]
 *   node scripts/routine-review-capture.mjs after  --id <topic uuid> [--route /path?q=1] [--origin <url>]
 *
 * WHEN (the choice, because the old state is gone once the deploy is live):
 *  - `before` runs in the routine's STEP 4, right BEFORE the squash-merge. Production still serves the
 *    old build then, so the shot is the state the author complained about. Vercel only deploys after the
 *    merge; a `--origin` of the PR's preview deployment is allowed for a change that must be judged there.
 *  - `after` runs once `verify:ship-live` reports the deploy live, just before the review reply is posted.
 *
 * WHAT: the topic's own `route` and `spot` (columns of the new panel) are loaded with the service key;
 * the page is opened in headless Chromium as the TEST ACCOUNT (scripts/playwright/test-session.cjs,
 * .claude/deep-knowledge/test-account.md: the model never sees a password or a token). When the spot's
 * selector still resolves the shot is a padded crop around it, otherwise the viewport. The PNG goes to the
 * `feedback-images` bucket under `routine/` (service key, kept in memory, never printed) and its public
 * object URL - the stable reference the app stores and signs at render time - is written to
 * `admin_feedback.review_before_url` / `review_after_url`.
 *
 * NEVER BLOCKING: a topic without a route (old panel), an unreachable page or a failed upload prints
 * `{ok:false, reason}` and exits 0; the review reply goes out without images and the Abnahme card shows
 * "Kein Bild aufgenommen". Exit 2 is for a malformed call only.
 */
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serviceKey } from './routine-gate.mjs';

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
export function reviewImagePath(topicId, kind, now = Date.now(), ext = 'png') {
  if (!UUID_RE.test(topicId)) throw new Error('topic id must be a uuid');
  if (!(kind in COLUMN)) throw new Error('kind must be before or after');
  return `routine/${topicId}-${kind}-${now}.${ext}`;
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

const argv = process.argv.slice(2);
const flag = (n, d = null) => {
  const i = argv.indexOf(`--${n}`);
  return i === -1 ? d : argv[i + 1];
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

async function screenshot({ url, spot }) {
  const { chromium } = await import('playwright');
  process.chdir(REPO); // the init page resolves the Supabase config from the cwd
  const testSession = createRequire(import.meta.url)('./playwright/test-session.cjs');
  const viewport = {
    width: Math.min(Math.max(Number(spot?.viewport?.w) || 1280, 320), 1920),
    height: Math.min(Math.max(Number(spot?.viewport?.h) || 800, 480), 1200),
  };
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await testSession({ page });
    await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 });
    await page.waitForTimeout(1500);
    let clip;
    if (spot?.selector && isSafeSelector(spot.selector)) {
      const target = page.locator(spot.selector).first();
      if ((await target.count()) > 0 && (await target.isVisible())) {
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        if (box) clip = clipAround(box, viewport) ?? undefined;
      }
    }
    let bytes = await page.screenshot({ type: 'png', clip });
    let ext = 'png';
    if (bytes.length > MAX_IMAGE_BYTES) {
      bytes = await page.screenshot({ type: 'jpeg', quality: 80, clip });
      ext = 'jpg';
    }
    return { bytes, ext, cropped: !!clip };
  } finally {
    await browser.close();
  }
}

async function main() {
  const kind = argv[0];
  const id = flag('id');
  if (!(kind in COLUMN) || !id || !UUID_RE.test(id)) {
    emit({ ok: false, error: 'usage: routine-review-capture.mjs before|after --id <uuid> [--route <path>] [--origin <url>]' });
    process.exitCode = 2;
    return;
  }
  try {
    const key = await serviceKey();
    const rows = await rest(key, `admin_feedback?id=eq.${id}&select=id,seq,route,spot`);
    const row = rows?.[0];
    if (!row) return emit({ ok: false, reason: 'topic-not-found' });
    const url = targetUrl(flag('route') ?? row.route, flag('origin') ?? DEFAULT_ORIGIN);
    if (!url) return emit({ ok: false, reason: 'no-route' });
    if (argv.includes('--dry-run')) return emit({ ok: true, dryRun: true, kind, url, column: COLUMN[kind] });

    const { bytes, ext, cropped } = await screenshot({ url, spot: row.spot });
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
    log(`${kind}: ${row.seq ?? id} -> ${path} (${bytes.length} bytes, ${cropped ? 'cropped' : 'viewport'})`);
    emit({ ok: true, kind, path, ref, bytes: bytes.length, cropped });
  } catch (err) {
    log(`${kind} failed: ${err.message}`);
    emit({ ok: false, reason: 'error', error: String(err.message).slice(0, 200) });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
