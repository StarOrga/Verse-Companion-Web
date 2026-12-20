/**
 * Countdown banner (`#patch-banner`) — paints the one launch countdown that
 * `lib/launch-countdown.ts` decided on:
 *
 * - `update`: a new UPLOADER version is staged and installs itself when the
 *   clock runs out ("Jetzt installieren" / "Abbrechen");
 * - `patch`: a new STAR CITIZEN PATCH the server lacks uploads when the clock
 *   runs out ("Jetzt hochladen" / "Abbrechen").
 *
 * Same element, same look for both: the version as a pill, the clock, two
 * buttons and a thin line draining towards the start. Never both at once — the
 * update goes first. While the update countdown shows, the plain
 * `#update-banner` stays hidden (main.ts) so the version is not named twice.
 *
 * This module only paints; the clock, the order and every start live in the
 * controller.
 */

import { t } from '../lib/i18n.js';
import { formatCountdown } from '../lib/auto-run.js';
import type { CountdownKind } from '../lib/launch-countdown.js';
import { escapeHtml } from './dom.js';

export interface CountdownBannerInfo {
  kind: CountdownKind;
  /** Patch: the channel (`LIVE`). Update: empty. */
  channel: string;
  /** Patch: "5.0.0 · Build 13468618". Update: the staged version. */
  version: string;
  /** Patch with the same build, only parts open: names them instead of "new game patch". */
  parts?: string | null;
  onNow: () => void;
  onCancel: () => void;
}

let shown: CountdownBannerInfo | null = null;
let lastLeft = 0;
let lastFraction = 1;

function banner(): HTMLElement | null {
  return document.getElementById('patch-banner');
}

/** Show the banner for `info`, or hide it (`null`). */
export function showCountdownBanner(info: CountdownBannerInfo | null): void {
  shown = info;
  const el = banner();
  if (!el) return;
  if (!info) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  repaintCountdownBanner();
}

/** Clock repaint: seconds left and the share of the line still to drain. */
export function tickCountdownBanner(secondsLeft: number, fraction: number): void {
  lastLeft = secondsLeft;
  lastFraction = fraction;
  const el = banner();
  if (!el || !shown) return;
  const count = el.querySelector('#patch-banner-count');
  const fill = el.querySelector<HTMLElement>('#patch-banner-fill');
  if (count) count.textContent = formatCountdown(secondsLeft);
  if (fill) fill.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction)).toFixed(4)})`;
}

function textHtml(info: CountdownBannerInfo): string {
  if (info.kind === 'update') {
    return t('update.countdownText', {
      version: `<span class="patch-banner-pill">v${escapeHtml(info.version)}</span>`,
    });
  }
  return t(info.parts ? 'autorun.banner.partsText' : 'autorun.banner.text', {
    parts: escapeHtml(info.parts ?? ''),
    patch: `<span class="patch-banner-pill">${escapeHtml(info.channel)} ${escapeHtml(info.version)}</span>`,
  });
}

/** Full paint — also the language-change repaint. */
export function repaintCountdownBanner(): void {
  const el = banner();
  const info = shown;
  if (!el || !info) return;
  const update = info.kind === 'update';
  el.setAttribute('aria-label', t(update ? 'update.countdownAria' : 'autorun.banner.aria'));
  el.innerHTML = `
    <span class="patch-banner-text" aria-live="polite">${textHtml(info)}</span>
    <span class="patch-banner-count" id="patch-banner-count"></span>
    <span class="patch-banner-grow"></span>
    <button type="button" class="btn btn-primary" id="patch-banner-now">${t(update ? 'update.countdownNow' : 'autorun.banner.now')}</button>
    <button type="button" class="btn" id="patch-banner-cancel">${t(update ? 'update.countdownCancel' : 'autorun.banner.cancel')}</button>
    <span class="patch-banner-line" aria-hidden="true"><i id="patch-banner-fill"></i></span>`;
  el.querySelector('#patch-banner-now')?.addEventListener('click', () => info.onNow());
  el.querySelector('#patch-banner-cancel')?.addEventListener('click', () => info.onCancel());
  tickCountdownBanner(lastLeft, lastFraction);
}
