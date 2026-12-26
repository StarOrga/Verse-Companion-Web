/**
 * Step 5 — Done. Big confirmation, a one-line summary (game version ·
 * completeness · per-category counts · skins · duration), an optional
 * shutdown/quit countdown when the run was armed (Esc cancels), and two
 * actions: open the web app, or start a new run (resets back to Install).
 */

import { t } from '../../lib/i18n.js';
import { donePartTiles, skippedRecordsText } from '../../lib/done-parts.js';
import { $, escapeHtml } from '../dom.js';
import { orderedCounts, state, resetForNewRun, SHUTDOWN_DELAY_SECS } from '../main.js';

export function renderDone(): string {
  const result = state.lastResult;
  const wd = state.runPlan?.whenDone ?? 'nothing';
  // Only a shutdown has a countdown to show (and to cancel); "quit" closes the
  // app right away, so a "shutting down in 60 s — Esc" line would be a lie.
  const countdown =
    wd === 'shutdown' ? `<div class="done-countdown" id="done-shutdown-notice"></div>` : '';
  const label = (k: string): string => (t('run.counter.' + k) === 'run.counter.' + k ? k : t('run.counter.' + k));
  const chips = result
    ? orderedCounts(result.entity_counts)
        .filter(([k]) => k !== 'records_total')
        .map(([k, v]) => `<li><strong>${escapeHtml(label(k))}</strong> ${v.toLocaleString()}</li>`)
        .join('')
    : '';
  // Silhouettes and 3D models: counted in the upload step, never a bare zero —
  // a part that did not land shows "missing" and the run's warning below.
  const parts = result ? donePartTiles(state.doneParts, t) : [];
  const partChips = parts
    .map((p) => {
      const mark = p.tone === 'warn' ? '<span class="done-part-mark" aria-hidden="true">!</span>' : '';
      const tip = p.warn ? ` tabindex="0" data-tip="${escapeHtml(p.warn)}"` : '';
      return `<li class="done-part done-part--${p.tone}"${tip}><strong>${escapeHtml(p.label)}</strong> ${escapeHtml(p.value)}${mark}</li>`;
    })
    .join('');
  const partWarns = parts
    .filter((p) => p.tone === 'warn' && p.warn)
    .map((p) => `<li><strong>${escapeHtml(p.label)}:</strong> ${escapeHtml(p.warn)}</li>`)
    .join('');
  const skipped = skippedRecordsText(result?.skipped_records);
  const warns = partWarns + (skipped ? `<li>${escapeHtml(skipped)}</li>` : '');
  // What was read from the game, at a glance: channel · patch · build · completeness.
  const meta = result
    ? [
        result.channel,
        `v${result.patch_version}`,
        result.build_number ? `${t('upload.meta.build')} ${result.build_number}` : '',
        t('upload.completeness', { pct: result.quality_score.toFixed(0) }),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return `
    <div class="view step-done">
      <div class="done-hero">
        <span class="done-check">✓</span>
        <h1>${t('done.title')}</h1>
      </div>
      <p class="done-summary">${escapeHtml(meta)}</p>
      ${chips || partChips ? `<ul class="entity-strip done-counts">${chips}${partChips}</ul>` : ''}
      ${warns ? `<ul class="done-part-warns">${warns}</ul>` : ''}
      ${countdown}
      <div class="btn-row view-footer">
        <button type="button" id="done-open-web" class="btn">${t('done.openWeb')} ↗</button>
        <button type="button" id="done-new-run" class="btn btn-primary" data-tip="${t('done.newRun')}" data-tip-key="Enter">${t('done.newRun')}</button>
      </div>
    </div>
  `;
}

export function wireDone(): void {
  $('#done-open-web')?.addEventListener('click', () => {
    void window.sc.env().then((env) => window.open(env.webBase));
  });
  $('#done-new-run')?.addEventListener('click', () => primaryAction());
  paintCountdownPlaceholder();
}

export function primaryAction(): void {
  resetForNewRun();
}

/** Esc while on Done cancels an active shutdown/quit countdown. */
export function cancelCountdown(): boolean {
  const notice = $('#done-shutdown-notice');
  if (!notice || !notice.textContent) return false;
  // Nothing scheduled any more — keep the failure / cancel message readable.
  if (notice.dataset.state === 'failed' || notice.dataset.state === 'cancelled') return false;
  notice.dataset.state = 'cancelled';
  void window.sc.system.abortShutdown();
  notice.textContent = t('upload.shutdownCancelled');
  return true;
}

function paintCountdownPlaceholder(): void {
  const notice = $('#done-shutdown-notice');
  if (!notice) return;
  notice.textContent = t('done.countingDown', { secs: String(SHUTDOWN_DELAY_SECS) });
}
