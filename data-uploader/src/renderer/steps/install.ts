/**
 * Step 1 — Install (the "launch pad"). Auto-scans on first mount; installs
 * render as single-select (radio) cards showing local version/path/size plus
 * the local↔server comparison from the last catalog snapshot and "zuletzt
 * hochgeladen" freshness. A resumable durable-upload job surfaces here as a
 * banner with a "Fortsetzen" action that jumps straight into the Upload step.
 * Not signed in: primary = connect, secondary = continue extract-only.
 */

import { noteInstallPath } from '../resource-dock.js';
import { t } from '../../lib/i18n.js';
import { $, escapeHtml } from '../dom.js';
import { showSnackbar } from '../shell/bottom-strip.js';
import {
  state,
  setStatus,
  renderDiscoverUpdateBanner,
  wireDiscoverUpdateBanner,
  connectNow,
  isConnected,
  connSnapshotFor,
  startRunFromInstall,
  jumpToResumeUpload,
  refreshInstalls,
} from '../main.js';

async function autoScan(): Promise<void> {
  state.scanning = true;
  paintChannels();
  setStatus(t('discover.scanning'));
  try {
    const found = await window.sc.discover();
    // Single-select: with exactly one install found it is preselected (the
    // run uses it); with more than one the operator must pick — unless one of
    // them is the install they chose before (discovery lists it first).
    const preselect = found.length === 1 || found[0]?.source === 'saved';
    state.channels = found.map((c, i) => ({ ...c, selected: preselect && i === 0 }));
  } catch {
    /* leave channels empty — the empty state below explains next steps */
  } finally {
    // The bottom strip only renders while it has content — clear the
    // "scanning…" status the moment the scan settles, or it sits there
    // forever (the spinner already disappears; nothing else invalidates it).
    setStatus('');
    state.scanning = false;
    state.scanned = true;
    paintChannels();
  }
}

async function addManualFolder(): Promise<void> {
  const folder = await window.sc.pickFolder();
  if (!folder) return;
  // Main resolves any level (library folder, StarCitizen, LIVE, Bin64) and
  // remembers the hit for the next launch.
  const ch = await window.sc.discoverManual(folder);
  if (!ch) {
    showSnackbar(t('discover.manualNotFound'), 'error');
    return;
  }
  const same = (c: { dataP4kPath: string }): boolean =>
    c.dataP4kPath.toLowerCase() === ch.dataP4kPath.toLowerCase();
  state.channels.forEach((c) => (c.selected = same(c)));
  if (!state.channels.some(same)) state.channels.push({ ...ch, selected: true });
  paintChannels();
}

function comparisonLine(version: string | null, build: string | null | undefined, channel: string): string {
  if (!version) return '';
  const snap = connSnapshotFor(channel);
  if (!isConnected()) return `<span class="install-cmp install-cmp--unknown">${t('install.cmp.unknown')}</span>`;
  if (!snap) return `<span class="install-cmp install-cmp--unknown">${t('install.cmp.unknown')}</span>`;
  const serverBuild = String(snap.buildNumber ?? '').trim();
  // Hotfixes keep the x.y.z: the same version with another build is not the same data.
  if (version === snap.patchVersion && build && serverBuild && build !== serverBuild) {
    return `<span class="install-cmp install-cmp--newer">${t('install.cmp.otherBuild', { build: serverBuild })}</span>`;
  }
  if (version === snap.patchVersion) {
    return `<span class="install-cmp install-cmp--same">${t('install.cmp.same', { version: snap.patchVersion })}</span>`;
  }
  return `<span class="install-cmp install-cmp--newer">${t('install.cmp.newer', { version: snap.patchVersion })}</span>`;
}

function lastUploadedLine(channel: string): string {
  const snap = connSnapshotFor(channel);
  if (!snap) return '';
  const when = new Date(snap.createdAt);
  const rel = Number.isNaN(when.getTime()) ? snap.createdAt : when.toLocaleString();
  return `<span class="install-last-upload">${t('install.lastUploaded', { when: rel })}</span>`;
}

function resumeBannerHtml(): string {
  const job = state.resumableJob;
  if (!job?.resumable) return '';
  const text = job.resumeHint
    ? t('upload.job.resumeBanner', { hint: job.resumeHint })
    : t('install.resumeGeneric');
  return `
    <div class="install-resume-banner">
      <span>${escapeHtml(text)}</span>
      <button type="button" id="install-resume-btn" class="btn btn-primary">${t('upload.job.resumeAction')}</button>
    </div>`;
}

export function renderInstall(): string {
  const updateBanner =
    state.manualUpdate && !state.manualUpdateDismissed ? renderDiscoverUpdateBanner() : '';
  const connected = isConnected();
  // Unchanged subthemes are skipped (lib/subthemes.ts); this per-run switch
  // re-extracts and re-uploads everything anyway. Only meaningful with a
  // session — without one nothing is uploaded, so nothing is skipped either.
  const forceToggle = `
        <label class="sc-toggle" data-tip="${t('install.forceAll.hint')}">
          <input type="checkbox" id="install-force-all" ${state.forceAll ? 'checked' : ''} />
          <span>${t('install.forceAll.label')}</span>
        </label>`;
  const primary = connected
    ? `${forceToggle}
       <button id="btn-to-setup" type="button" class="btn btn-primary" data-tip="${t('discover.next')}" data-tip-key="Enter">${t('discover.next')}</button>`
    : `<button id="btn-connect-continue" type="button" class="btn btn-primary" data-tip="${t('install.connectAndStart')}" data-tip-key="Enter">${t('install.connectAndStart')}</button>
       <button id="btn-to-setup" type="button" class="btn">${t('install.extractOnly')}</button>`;
  return `
    <div class="view step-install">
      ${updateBanner}
      <h1>${t('discover.title')}</h1>
      <p class="view-intro">${t('discover.subtitle')}</p>
      ${resumeBannerHtml()}
      <div id="channels-mount" class="view-body"></div>
      <div class="btn-row view-footer" id="discover-next" hidden>
        ${primary}
      </div>
    </div>
  `;
}

export function wireInstall(): void {
  wireDiscoverUpdateBanner();
  $('#install-resume-btn')?.addEventListener('click', () => void jumpToResumeUpload());
  $('#btn-to-setup')?.addEventListener('click', () => void startRunFromInstall());
  $('#install-force-all')?.addEventListener('change', (e) => {
    state.forceAll = (e.target as HTMLInputElement).checked;
  });
  $('#btn-connect-continue')?.addEventListener('click', () => {
    // Continue only on a real session — a failed or closed browser login
    // would otherwise move on silently, its error hidden in the closed popover.
    void connectNow().then(() => {
      if (isConnected()) void startRunFromInstall();
      else showSnackbar(t('session.connectFailed'), 'error');
    });
  });

  if (!state.scanned && !state.scanning) {
    void autoScan();
  } else {
    paintChannels();
    if (state.scanned) void refreshInstalls();
  }
}

/** The installs changed on disk (`refreshInstalls`): repaint the cards, keep keyboard focus on the picked one. */
export function repaintChannels(): void {
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.['idx'];
  paintChannels();
  if (focused !== undefined) document.querySelector<HTMLElement>(`#channels-mount input[data-idx="${focused}"]`)?.focus();
}

/** Primary action for the Enter shortcut on this step. */
export function primaryAction(): void {
  // No install found yet / still scanning: the footer is hidden, so is its action.
  if (($('#discover-next') as HTMLElement | null)?.hidden) return;
  if (isConnected()) {
    void startRunFromInstall();
  } else {
    ($('#btn-connect-continue') as HTMLButtonElement | null)?.click();
  }
}

function paintChannels(): void {
  const mount = $('#channels-mount');
  const nextRow = $('#discover-next');
  if (!mount) return;

  if (state.scanning) {
    mount.innerHTML = `
      <div class="scan-loading">
        <span class="spinner" aria-hidden="true"></span>
        <span>${t('discover.scanning')}</span>
      </div>`;
    if (nextRow) nextRow.hidden = true;
    return;
  }

  const hasChannels = state.channels.length > 0;
  const cards = state.channels
    .map(
      (c, i) => `
      <label class="channel-card ${c.selected ? 'selected' : ''}" data-card="${i}">
        <div class="channel-card-top">
          <span class="channel-pill ${c.channel}">${c.channel}</span>
          <input type="radio" name="install-pick" data-idx="${i}" ${c.selected ? 'checked' : ''} />
        </div>
        <span class="channel-name">${c.version ? 'v' + c.version : c.channel + ' (no version)'}</span>
        ${c.buildNumber ? `<span class="channel-build">${escapeHtml(t('conn.build', { n: c.buildNumber }))}</span>` : ''}
        <span class="channel-path" data-tip="${escapeHtml(c.installPath)}" data-tip-tier="label">${escapeHtml(c.installPath)}</span>
        <span class="channel-size">${(c.sizeBytes / 1024 ** 3).toFixed(1)} GB</span>
        ${c.updating ? `<span class="install-cmp install-cmp--unknown">${t('install.updating')}</span>` : comparisonLine(c.version, c.buildNumber, c.channel)}
        ${lastUploadedLine(c.channel)}
      </label>
    `,
    )
    .join('');

  const empty = hasChannels ? '' : `<p class="discover-empty">${t('discover.none')}</p>`;

  mount.innerHTML = `
    <div class="channel-track">
      ${cards}
      ${empty}
      <button id="btn-manual" type="button" class="channel-add-card">＋ ${t('discover.addManual')}</button>
    </div>
  `;

  mount.querySelectorAll('input[type=radio]').forEach((el) => {
    el.addEventListener('change', (e) => {
      const idx = Number((e.target as HTMLInputElement).dataset['idx']);
      if (!Number.isInteger(idx)) return;
      state.channels.forEach((c, i) => (c.selected = i === idx));
      noteInstallPath(state.channels[idx]?.dataP4kPath);
      // The pick is remembered, so the next launch preselects it.
      const picked = state.channels[idx]?.installPath;
      if (picked) void window.sc.rememberInstall(picked);
      mount.querySelectorAll('.channel-card').forEach((el2, i) => el2.classList.toggle('selected', i === idx));
      syncNextButton();
    });
  });
  $('#btn-manual')?.addEventListener('click', () => void addManualFolder());
  // The disk dials of the resource dock follow the drive the picked install is on.
  noteInstallPath(state.channels.find((c) => c.selected)?.dataP4kPath);

  if (nextRow) nextRow.hidden = !hasChannels;
  syncNextButton();
}

/** "Weiter" only makes sense with exactly one install picked that is ready to read — say so via the disabled state. */
function syncNextButton(): void {
  const next = $('#btn-to-setup') as HTMLButtonElement | null;
  if (!next) return;
  const picked = state.channels.find((c) => c.selected);
  const ready = Boolean(picked && !picked.updating);
  next.disabled = !ready;
  // Says why the button is disabled — a label-tier tip by the tooltip rules.
  next.dataset.tip = ready ? t('discover.next') : t(picked ? 'install.updating' : 'discover.pickOne');
  next.dataset.tipTier = ready ? 'info' : 'label';
}
