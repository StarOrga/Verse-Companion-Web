/**
 * The end of every upload run: outlines, hulls, and what becomes of the extract.
 * A full run does it after the Codex step (`runLocalParts`), a run whose Codex is
 * already on the server does only this (`runContinuation`).
 *
 * `paused` = a pause unwound a step. The job and the extract stay as they are.
 */

import type { ContinuationPlan } from './auto-run.js';
import { buildAndUploadSkins, type SkinsOutcome } from './hull-step.js';
import { t } from './i18n.js';
import { partSettled } from './part-outcome.js';
import { gaveUpText, leftOutPart, noteIncomplete } from './retry-notice.js';
import { subthemeName, type StepCalls, type StepContext, type StepExtract, type StepView } from './run-steps.js';
import { runSilhouetteStep, type SilhouetteStepOutcome } from './silhouette-step.js';
import type { LedgerKey } from './subtheme-ledger.js';
import type { SubthemeKey } from './subthemes.js';

export type PartsEnd = 'done' | 'paused';

export interface LocalPartsRun {
  result: StepExtract;
  ledgerKey: LedgerKey;
  /** Subthemes the plan leaves out. */
  skipped: ReadonlySet<SubthemeKey>;
  bundleId?: string;
}

/** Paused with work left — a pause that came in after the last upload has nothing to hold. */
async function pausedForResume(sc: StepCalls): Promise<boolean> {
  const job = await sc.uploadJob.get();
  return job.state?.status === 'paused' && job.resumable;
}

/** The outlines did not land. The warning once automatic runs give them up, else ''. */
async function giveUpOutlines({ sc }: StepContext, sil: SilhouetteStepOutcome, key: LedgerKey): Promise<string> {
  if (sil !== 'warn') return '';
  return noteIncomplete('silhouettes', (part, run) => sc.subthemes.incomplete(key, part, run));
}

/** The hulls did not land. True once automatic runs give them up; the warning then replaces the run's own. */
async function giveUpHulls({ sc, view, state }: StepContext, key: LedgerKey): Promise<boolean> {
  const warn = await noteIncomplete('hulls', (part, run) => sc.subthemes.incomplete(key, part, run));
  if (!warn) return false;
  state.skinUploadStatus = warn;
  view.log(warn, 'warn');
  view.setAuthStatus(warn, 'warn');
  return true;
}

/**
 * The hull step; an exception ends the step, never the run. Only `ok` is
 * recorded: a lost ship or missing tools leave the hulls open for the next run.
 */
async function hullStep(ctx: StepContext, result: StepExtract, key: LedgerKey): Promise<SkinsOutcome> {
  const { sc, view, state } = ctx;
  try {
    const skins = await buildAndUploadSkins(ctx, result);
    if (skins === 'ok') void sc.subthemes.record(key, ['hulls']);
    return skins;
  } catch (err) {
    view.progress?.update({ indeterminate: false });
    const msg = `${t('skins.buildFailed')}: ${(err as Error).message}`;
    // Kept for the final "Upload OK" line, which would otherwise paper over it.
    state.skinUploadStatus = msg;
    view.setStage(view.activeStage() ?? 'skinsBuild', 'warn');
    view.setAuthStatus(msg, 'warn');
    view.notePart('models', { kind: 'missing', warn: msg });
    return 'held';
  }
}

/** Steps 2 and 3 of a full run, then the cleanup. The Codex is already confirmed, so nothing here fails the run. */
export async function runLocalParts(ctx: StepContext, run: LocalPartsRun): Promise<PartsEnd> {
  const { sc, view, state } = ctx;
  const { result, ledgerKey, skipped } = run;

  // ── Step 2 · Silhouetten: build → send to that build ─────────────────────
  view.goStep('silhouettes');
  const sil = await runSilhouetteStep(ctx, result, skipped.has('silhouettes'));
  if (sil === 'paused') return 'paused';
  if (sil === 'ok') void sc.subthemes.record(ledgerKey, ['silhouettes']);
  const silGivenUp = await giveUpOutlines(ctx, sil, ledgerKey);
  if (silGivenUp) view.log(silGivenUp, 'warn');

  // ── Step 3 · 3D-Modelle: build → upload ──────────────────────────────────
  view.goStep('models');
  let hullsSettled = skipped.has('hulls');
  let skins: SkinsOutcome = 'held';
  if (hullsSettled) {
    view.setStage('skinsBuild', 'skipped');
    view.setStage('skinsUpload', 'skipped');
    const part = leftOutPart('hulls', state.subthemePlan?.gaveUp);
    view.log(part.kind === 'missing' ? part.warn : t('subthemes.skipped', { name: subthemeName('hulls') }));
    view.notePart('models', part);
  } else {
    skins = await hullStep(ctx, result, ledgerKey);
    hullsSettled = skins === 'ok';
  }
  view.progress?.stop();

  // Paused during the model step — never clean up an out_dir a resume needs.
  // The step's own answer decides: by now the job may already say "running"
  // again (tray Resume), and finishing it here would end the run half done.
  if (skins === 'interrupted' || (!hullsSettled && (await pausedForResume(sc)))) return 'paused';

  // Every step confirmed — drop the job file so the next launch doesn't offer
  // to resume an upload that already finished.
  await sc.uploadJob.finish();
  if (!hullsSettled && skins === 'warn') hullsSettled = await giveUpHulls(ctx, ledgerKey);

  // An open part needs the extract: without it the next start reads the whole P4K again.
  if (!hullsSettled || !partSettled(sil, silGivenUp !== '')) {
    view.log(t('subthemes.contOpen'));
    // Without the flag the startup sweep eats this extract once it is a day old.
    void sc.cleanup.keepForContinuation(result.output_dir);
    return 'done';
  }
  // Upload confirmed — reclaim the run's extracted files so they don't fill
  // the disk. Best-effort: the main process guards + swallows failures.
  const cleaned = await sc.cleanup.extractDir(result.output_dir, {
    bundleId: run.bundleId,
    channel: result.channel,
    version: result.patch_version,
  });
  if (cleaned.ok) {
    // A model step that lost ships must not be papered over by "Upload OK":
    // the codex IS confirmed, but the operator still has to act on the
    // failed liveries, so that verdict stays on screen — as a warning.
    const skinsWarn = state.skinUploadStatus;
    view.setAuthStatus(
      `${t('upload.uploadOk')} · ` + t('upload.cleaned') + (skinsWarn ? ` · ${skinsWarn}` : ''),
      skinsWarn ? 'warn' : 'ok',
    );
  }
  return 'done';
}

/**
 * A continuation never shows a step it does not run: the Metadaten rows
 * (bundle, entries) and whatever is not pending are marked skipped up front,
 * so no row flashes "running" for work that never starts.
 */
export function markContinuationStages(view: StepView, cont: ContinuationPlan): void {
  view.setStage('bundle', 'skipped');
  view.setStage('entries', 'skipped');
  if (!cont.steps.includes('silhouettes')) {
    view.setStage('silBuild', 'skipped');
    view.setStage('silUpload', 'skipped');
  }
  if (!cont.steps.includes('hulls')) {
    view.setStage('skinsBuild', 'skipped');
    view.setStage('skinsUpload', 'skipped');
  }
}

/**
 * The open parts are only the silhouettes and/or the 3D hulls (lib/auto-run
 * `planContinuation`): this runs exactly `cont.steps`. No bundle, no metadata,
 * no catalogue upload, no new codex build row - the silhouettes attach to the
 * published row the server already holds, the hull build skips every ship
 * already built on disk, so an interrupted model build continues.
 */
export async function runContinuation(
  ctx: StepContext,
  result: StepExtract,
  ledgerKey: LedgerKey,
  cont: ContinuationPlan,
): Promise<PartsEnd> {
  const { sc, view, state } = ctx;
  markContinuationStages(view, cont);
  let silOk = !cont.steps.includes('silhouettes');
  let hullsOk = !cont.steps.includes('hulls');
  let sil: SilhouetteStepOutcome = 'skipped';
  let skins: SkinsOutcome = 'held';
  if (!silOk) {
    view.goStep('silhouettes');
    const buildId = await sc.catalog.currentBuild(ledgerKey).catch(() => null);
    if (!buildId) {
      // Nothing to attach the outlines to - never mint a row for them.
      view.setStage('silBuild', 'skipped');
      view.setStage('silUpload', 'skipped');
      view.log(t('subthemes.noLiveBuild'), 'warn');
      view.setAuthStatus(t('subthemes.noLiveBuild'), 'warn');
      view.notePart('silhouettes', { kind: 'missing', warn: t('subthemes.noLiveBuild') });
    } else {
      sil = await runSilhouetteStep(ctx, result, false, buildId);
      if (sil === 'paused') return 'paused';
      if (sil === 'ok') {
        silOk = true;
        void sc.subthemes.record(ledgerKey, ['silhouettes']);
      }
    }
  }
  if (!hullsOk) {
    view.goStep('models');
    skins = await hullStep(ctx, result, ledgerKey);
    hullsOk = skins === 'ok';
  }
  view.progress?.stop();
  if (skins === 'interrupted' || (!(silOk && hullsOk) && (await pausedForResume(sc)))) return 'paused';
  await sc.uploadJob.finish();
  state.continuation = null;
  // Given up counts as settled here: nothing waits for the extract any more.
  const silGivenUp = await giveUpOutlines(ctx, sil, ledgerKey);
  if (silGivenUp) silOk = true;
  if (!hullsOk && skins === 'warn') hullsOk = await giveUpHulls(ctx, ledgerKey);
  const given = [gaveUpText(state.subthemePlan?.gaveUp), silGivenUp, state.skinUploadStatus].filter(Boolean).join(' · ');
  if (silOk && hullsOk) {
    // Everything open is on the server: the extract has served its purpose.
    await sc.cleanup.extractDir(result.output_dir, { channel: result.channel, version: result.patch_version });
    view.setAuthStatus(given || t('subthemes.contDone'), given ? 'warn' : 'ok');
    if (!given) view.setOpenParts(null);
  } else {
    // Kept on disk: the next start continues from it — flagged, so the startup
    // sweep does not take it once it is a day old.
    void sc.cleanup.keepForContinuation(result.output_dir);
    if (!state.skinUploadStatus) view.setAuthStatus(t('subthemes.contOpen'), 'warn');
  }
  return 'done';
}
