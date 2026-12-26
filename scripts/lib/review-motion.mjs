/**
 * The animated mode of routine-review-capture (`--motion scroll|hover`, #1389): a behaviour change
 * (scroll, sticky, hover) shows nothing in a still, so the Abnahme image becomes a short animated
 * WebP the card's `<img>` plays. Frames are Playwright screenshots, Chromium encodes each as WebP
 * (no encoder dependency), webp-anim.mjs joins them.
 */
import { muxAnimatedWebp } from './webp-anim.mjs';

export const MOTION_MODES = ['scroll', 'hover'];
/** Reasons that are about the spot, not about the page having failed to render. */
export const MOTION_REASONS = ['no-motion', 'no-hover-target', 'motion-too-large'];
export const MAX_MOTION_BYTES = 1_500_000;

const SCROLL_FRAMES = 24;
/** Share of the viewport height the scroll travels, centred on where the author stood. */
const SCROLL_SPAN = 0.75;
const SCROLL_STEP_MS = 100;
const HOVER_FRAMES = 10;
const HOVER_STEP_MS = 80;
const HOLD_MS = 900;
const END_HOLD_MS = 1_500;
/** Width and quality, tried in this order until the file fits. */
export const ENCODE_LADDER = [
  { maxWidth: 960, quality: 0.72 },
  { maxWidth: 720, quality: 0.6 },
  { maxWidth: 560, quality: 0.5 },
  { maxWidth: 480, quality: 0.4 },
];

/**
 * The scroll offsets of the recording: evenly spaced, centred on `current`, kept inside 0..max.
 * Same input, same offsets, so "Vorher" and "Jetzt live" move alike. Null when there is (almost)
 * nothing to scroll.
 */
export function scrollSteps(current, max, span, frames = SCROLL_FRAMES) {
  const limit = Math.max(0, Math.floor(max));
  const travel = Math.min(Math.floor(span), limit);
  if (travel < 8 || frames < 2) return null;
  const start = Math.min(Math.max(Math.round(current - travel / 2), 0), limit - travel);
  return Array.from({ length: frames }, (_, i) => start + Math.round((travel * i) / (frames - 1)));
}

/** A frame identical to the one before only lengthens it. */
export function mergeStill(frames) {
  const out = [];
  for (const f of frames) {
    const last = out[out.length - 1];
    if (last && last.png.equals(f.png)) last.ms += f.ms;
    else out.push({ ...f });
  }
  return out;
}

/** Every second frame, its time added to the one before; first and last stay. */
export function thinFrames(frames) {
  const out = [];
  frames.forEach((f, i) => {
    if (i % 2 === 0 || i === frames.length - 1) out.push({ ...f });
    else out[out.length - 1].ms += f.ms;
  });
  return out;
}

/** Encode every PNG as a WebP of at most `maxWidth`, inside a blank page of the same browser. */
async function encodeFrames(page, frames, { maxWidth, quality }) {
  const encoded = [];
  let size = null;
  for (const f of frames) {
    const res = await page.evaluate(
      async ({ b64, maxWidth, quality }) => {
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
        const scale = Math.min(1, maxWidth / bitmap.width);
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = new OffscreenCanvas(width, height);
        const g = canvas.getContext('2d', { alpha: false });
        g.imageSmoothingQuality = 'high';
        g.drawImage(bitmap, 0, 0, width, height);
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
        if (blob.type !== 'image/webp') return null;
        const url = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        });
        return { b64: url.slice(url.indexOf(',') + 1), width, height };
      },
      { b64: f.png.toString('base64'), maxWidth, quality },
    );
    if (!res) throw new Error('this browser cannot encode WebP');
    size ??= { width: res.width, height: res.height };
    encoded.push({ webp: Buffer.from(res.b64, 'base64'), ms: f.ms });
  }
  return { encoded, size };
}

/** The animation under `limit` bytes: smaller and coarser first, then fewer frames. Null if neither helps. */
export async function encodeAnimation(browser, frames, limit = MAX_MOTION_BYTES) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    let kept = frames;
    let rung = 0;
    for (;;) {
      const { encoded, size } = await encodeFrames(page, kept, ENCODE_LADDER[rung]);
      const bytes = muxAnimatedWebp(encoded, size);
      if (bytes.length <= limit) return { bytes, frames: encoded.length, ...size };
      if (rung < ENCODE_LADDER.length - 1) rung++;
      else if (kept.length > 6) kept = thinFrames(kept);
      else return null;
    }
  } finally {
    await context.close().catch(() => {});
  }
}

/**
 * Mark the element that scrolls the spot (the selector's scroll container, else the document, else
 * the largest scrollable box) and report where it stands.
 */
function findScroller(page, selector) {
  return page.evaluate((selector) => {
    const scrolls = (n) => /^(auto|scroll|overlay)$/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1;
    const root = document.scrollingElement || document.documentElement;
    let found = null;
    for (let n = selector ? document.querySelector(selector)?.parentElement : null; n && n !== document.body && n !== root; n = n.parentElement) {
      if (scrolls(n)) {
        found = n;
        break;
      }
    }
    if (!found && root.scrollHeight > root.clientHeight + 1) found = root;
    if (!found) {
      const area = (n) => n.clientWidth * n.clientHeight;
      found = [...document.body.querySelectorAll('*')].filter(scrolls).sort((a, b) => area(b) - area(a))[0] ?? null;
    }
    if (!found) return null;
    found.setAttribute('data-sc-motion-scroller', '');
    return { top: found.scrollTop, max: found.scrollHeight - found.clientHeight };
  }, selector);
}

/** Two painted frames, so sticky and scroll-linked effects stand before the shot. */
function scrollTo(page, top) {
  return page.evaluate(async (top) => {
    document.querySelector('[data-sc-motion-scroller]').scrollTo({ top, behavior: 'instant' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, top);
}

const shot = (page, clip) => page.screenshot({ type: 'png', clip, timeout: 30_000 });

async function scrollFrames(page, { selector, viewport }) {
  const scroller = await findScroller(page, selector);
  const steps = scroller && scrollSteps(scroller.top, scroller.max, viewport.height * SCROLL_SPAN);
  if (!steps) return { ok: false, reason: 'no-motion' };
  const frames = [];
  for (const [i, top] of steps.entries()) {
    await scrollTo(page, top);
    await page.waitForTimeout(120);
    const ms = i === 0 ? HOLD_MS : i === steps.length - 1 ? END_HOLD_MS : SCROLL_STEP_MS;
    frames.push({ png: await shot(page), ms });
  }
  return { ok: true, frames };
}

async function hoverFrames(page, { selector, viewport, clip }) {
  const box = selector ? await page.locator(selector).first().boundingBox().catch(() => null) : null;
  if (!box) return { ok: false, reason: 'no-hover-target' };
  // The middle of the part of the element that is on screen.
  const left = Math.max(box.x, 0);
  const right = Math.min(box.x + box.width, viewport.width);
  const top = Math.max(box.y, 0);
  const bottom = Math.min(box.y + box.height, viewport.height);
  if (right <= left || bottom <= top) return { ok: false, reason: 'no-hover-target' };
  const frames = [{ png: await shot(page, clip), ms: HOLD_MS }];
  await page.mouse.move((left + right) / 2, (top + bottom) / 2);
  for (let i = 0; i < HOVER_FRAMES; i++) {
    frames.push({ png: await shot(page, clip), ms: i === HOVER_FRAMES - 1 ? END_HOLD_MS : HOVER_STEP_MS });
    await page.waitForTimeout(40);
  }
  return { ok: true, frames };
}

/**
 * Record the spot of a page that already stands where the author stood. `hideCss` hides the dock and
 * pins for the whole recording; unlike the still, CSS animations keep running. A recording in which
 * nothing changes is refused: it would be the still the routine must not attach (#458).
 */
export async function captureMotion(browser, page, { mode, selector, viewport, clip, hideCss }) {
  await page.addStyleTag({ content: hideCss });
  const taken = mode === 'hover' ? await hoverFrames(page, { selector, viewport, clip }) : await scrollFrames(page, { selector, viewport });
  if (!taken.ok) return taken;
  const frames = mergeStill(taken.frames);
  if (frames.length < 2) return { ok: false, reason: 'no-motion' };
  const anim = await encodeAnimation(browser, frames);
  return anim ? { ok: true, ...anim } : { ok: false, reason: 'motion-too-large' };
}
