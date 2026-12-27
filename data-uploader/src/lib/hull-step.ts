/** Step 3 of a run: build the 3D hulls and packages and send them. */

import { t, tOr } from './i18n.js';
import type { PartOutcome } from './part-outcome.js';
import { setLost } from './retry-notice.js';
import { pauseRequested, pyLogForwarder, type StepContext, type StepExtract } from './run-steps.js';
import {
  packagesNotBuilt,
  shipsToUpload,
  skinsOutcome,
  skinUploadFrame,
  skinUploadStatus,
  tallySkinUpload,
} from './skin-upload-summary.js';
import { shortNames } from './short-names.js';
import { SKINS_CACHE_PREFIX, skinsCacheLabel } from './skins-cache.js';

/** Short name of a package kind (`fps_weapon` / `item` / `armor`) for the stage meta. */
const packageLabel = (kind: string | undefined): string => tOr(`skins.packageKind.${kind ?? ''}`, kind ?? '');

export type SkinsOutcome = PartOutcome | 'interrupted';

// Build + upload every ship's 3D liveries as part of the confirmed bundle
// upload — skins are a sub-property of each ship, not a separate view. Driven
// by the extract's skins/_build_manifest.json and cached per patch version:
// the first run of a patch is long (builds all glbs), re-runs skip ships that
// are already built + uploaded. Entirely non-fatal — the bundle upload has
// already succeeded, so any skin failure only means liveries aren't refreshed.
export async function buildAndUploadSkins(ctx: StepContext, result: StepExtract): Promise<SkinsOutcome> {
  const { sc, view, state, installFor } = ctx;
  const progress = view.progress;
  state.skinUploadStatus = null;
  setLost('hulls', []);
  if (!state.authToken) return 'held';
  const ch = installFor(result);
  view.startStage('skinsBuild');

  const manifest = `${result.output_dir}/skins/_build_manifest.json`;
  const cacheLabel = skinsCacheLabel(result.output_dir, result.channel, result.patch_version);
  const skinsOut = `${ch.installPath}/.sc-companion-extracts/${SKINS_CACHE_PREFIX}${cacheLabel}`;
  const label = t('skins.building');

  // 1. ensure cgf-converter (first-use download ~117 MB).
  const toolsLabel = t('skins.stepTools');
  progress?.update({ phaseLabel: toolsLabel, indeterminate: true, detail: '' });
  const unsubTools = sc.skin.onToolProgress((pct) =>
    progress?.update({ phaseLabel: toolsLabel, current: pct, total: 100, overallPct: pct, indeterminate: false }),
  );
  const tools = await sc.skin.ensureTools();
  unsubTools();
  // The tool download is a single long fetch with no checkpoint of its own, so
  // honour a pause that arrived while it ran instead of starting a multi-hour
  // build the operator just asked us to stop.
  if (await pauseRequested(sc)) return 'interrupted';
  if (!tools.ok) {
    progress?.update({ indeterminate: false });
    const msg = `${t('skins.toolsFailed')}: ${tools.error ?? '—'}`;
    view.setAuthStatus(msg, 'warn');
    view.setStage('skinsBuild', 'warn');
    view.notePart('models', { kind: 'missing', warn: msg });
    return 'held';
  }

  // 2. build glbs (streams; first run per patch is long, cached runs are quick).
  // Reads ev.pct (phase events) AND ev.current/ev.total (ships progress
  // events, see skin_export_app.py) so the card shows "ship X / Y" plus a
  // moving overall bar instead of just a static phase word.
  progress?.update({
    phaseLabel: label,
    indeterminate: true,
    detail: '',
    hint: t('skins.hintBuild'),
  });
  const skinCounters: Record<string, number> = {};
  const forwardLog = pyLogForwarder(view);
  const unsub = sc.skin.onEvent((ev) => {
    if (ev.type === 'phase' && ev.phase) {
      progress?.update({ phaseLabel: `${label}: ${ev.phase}`, overallPct: ev.pct });
    } else if (ev.type === 'progress') {
      if (typeof ev.current === 'number' && typeof ev.total === 'number') view.setStageMeta('skinsBuild', `${ev.current} / ${ev.total}`);
      progress?.update({
        stageLabel: label,
        current: ev.current,
        total: ev.total,
        overallPct: ev.pct,
        detail: ev.detail,
      });
    } else if (ev.type === 'count' && ev.counter) {
      // One count per ship id — hundreds of keys. Shown as two totals.
      skinCounters[ev.counter.key] = ev.counter.value;
      const perShip = Object.values(skinCounters);
      progress?.update({
        counters: { ships: perShip.length, skins: perShip.reduce((a, b) => a + b, 0) },
      });
    } else if (ev.type === 'log') {
      if (ev.level === 'error') progress?.update({ detail: ev.message ?? '' });
      forwardLog(ev);
    }
  });
  const built = await sc.skin
    .start({ p4kPath: ch.dataP4kPath, outDir: skinsOut, manifest, skipExisting: true, gameBuild: result.build_number })
    .finally(unsub);
  // `paused` / `cancelled` come back when the operator stopped the build (main
  // kills the Python child on pause — see `interruptLocalSkinBuild`). That is
  // control flow, not a failure: the caller reads the job state and reports it.
  if (!built.ok && (built.error === 'paused' || built.error === 'cancelled')) {
    progress?.update({ indeterminate: false });
    progress?.stop();
    return 'interrupted';
  }
  if (!built.ok || !built.ships) {
    progress?.update({ indeterminate: false });
    const msg = tOr('skins.buildFailed', '3D-Skins-Build fehlgeschlagen (Bundle ist hochgeladen)');
    view.setAuthStatus(msg, 'warn', { detail: built.error ?? undefined });
    view.setStage('skinsBuild', 'warn');
    view.notePart('models', { kind: 'missing', warn: built.error ? `${msg}: ${built.error}` : msg });
    return 'warn';
  }
  const ships = shipsToUpload(built.ships, built.failedShips);
  const notBuilt = built.failedShips?.length ?? 0;
  const lostPackages = built.failedPackages ?? [];

  // 3. upload (upload-cache skips ships already shipped in a prior run).
  // Determinate from the first frame: main streams a `progress` event per ship
  // (see skin-ingest `onProgress`). Without it this stage was a single opaque
  // await — the card kept the build stage's numbers, the bar never moved, and a
  // finished run was indistinguishable from a hung one.
  const uploadLabel = tOr('skins.stepUpload', 'Liveries werden hochgeladen');
  view.setStage('skinsBuild', notBuilt > 0 ? 'warn' : 'done', ships.length.toLocaleString());
  if (notBuilt > 0) view.tipStage('skinsBuild', t('skins.notBuilt', { n: notBuilt }));
  view.startStage('skinsUpload');
  progress?.update({
    phaseLabel: uploadLabel,
    indeterminate: false,
    current: 0,
    total: ships.length,
    overallPct: 0,
    detail: '',
    hint: tOr('skins.hintUpload', 'Große Livery-Dateien werden übertragen — je nach Größe dauert das.'),
  });
  const unsubUpload = sc.skin.onEvent((ev) => {
    if (ev.type === 'progress' && ev.stage === 'packages') {
      // Ships are done; the FPS / item / armor packages follow in the same
      // call and get their own label and counter.
      const total = ev.total ?? 0;
      const cur = ev.current ?? 0;
      view.setStageMeta('skinsUpload', `${packageLabel(ev.phase)} ${cur} / ${total}`);
      progress?.update({
        phaseLabel: tOr(`skins.stepPackages.${ev.phase ?? ''}`, packageLabel(ev.phase)),
        current: cur,
        total,
        overallPct: total > 0 ? (cur / total) * 100 : undefined,
        detail: ev.detail ?? '',
        hint: tOr('skins.hintPackages', 'Die Schiffe sind fertig — jetzt folgen Waffen-, Item- und Rüstungspakete.'),
      });
    } else if (ev.type === 'progress') {
      if (typeof ev.current === 'number') view.setStageMeta('skinsUpload', `${ev.current} / ${ev.total ?? ships.length}`);
      const total = ev.total ?? ships.length;
      progress?.update({
        current: ev.current,
        total,
        overallPct: total > 0 ? ((ev.current ?? 0) / total) * 100 : undefined,
        detail: ev.detail ?? '',
      });
    } else if (ev.type === 'log' && (ev.level === 'warn' || ev.level === 'error')) {
      progress?.update({ detail: ev.message ?? '' });
    }
  });
  const outcome = await sc.skin
    .upload(
      state.authToken,
      ships.map((s) => ({ shipId: s.ship_id, dir: s.export_dir })),
      skinsOut,
    )
    .finally(unsubUpload);
  if (outcome.interrupted) {
    progress?.stop();
    return 'interrupted';
  }
  // Only the upload sees whether the build left weapon, item or armor packages.
  if (built.ships.length === 0 && notBuilt === 0 && lostPackages.length === 0 && outcome.packages.length === 0) {
    progress?.update({ indeterminate: false });
    view.tipStage('skinsBuild', t('skins.none'));
    view.setStage('skinsUpload', 'skipped');
    view.notePart('models', { kind: 'missing', warn: t('skins.none') });
    return 'ok';
  }
  // One tally feeds the card AND the status line (lib/skin-upload-summary):
  // `current / total` is live / attempted, the percentage is that same
  // fraction, and skipped (no livery model) or failed ships are named in the
  // detail line. The old frame painted live over ships.length with a
  // hard-coded 100 % — "251 / 276 (100 %)" — and the status line that
  // explained the gap was overwritten by the cleanup message moments later.
  // ships.length as the total: when the R2 cost gate stops the run, the
  // ships it never reached are named as "not attempted".
  const tally = tallySkinUpload(outcome.results, ships.length, [...outcome.packages, packagesNotBuilt(lostPackages)], notBuilt, built.withheld);
  setLost('hulls', [
    ...(tally.noStorage ? [t('skins.noStorage')] : []),
    ...(built.failedShips ?? []).map((s) => s.ship_id),
    ...lostPackages,
    ...tally.refused,
    ...tally.damaged,
    ...tally.waiting,
  ]);
  // Repaint into a terminal state BEFORE the caller stops the clock: the card
  // freezes on whatever this last frame says, so it must not still read
  // "uploading" with a phantom ETA.
  progress?.update({
    ...skinUploadFrame(tally, t),
    indeterminate: false,
    hint: '',
  });
  const status = skinUploadStatus(tally, t);
  // They end the same way every time: said once per run, nothing stays open for them.
  if (tally.withheld.length) view.log(t('skins.withheld', { names: shortNames(tally.withheld) }), 'warn');
  state.skinUploadStatus = status.level === 'warn' ? status.message : null;
  // Success is a check mark with its line as the tooltip; a lost ship stays
  // in the status box, because the operator has to act on it.
  view.setStage('skinsUpload', status.level === 'warn' ? 'warn' : 'done', `${tally.live} / ${tally.attempted}`);
  view.tipStage('skinsUpload', status.message);
  // The 3D-model tile on Done: ships whose models are live now (fresh + cached).
  view.notePart('models', { kind: 'count', n: tally.live, warn: status.level === 'warn' ? status.message : undefined });
  if (status.level === 'warn') view.setAuthStatus(status.message, status.level);
  return skinsOutcome(tally, lostPackages.length);
}
