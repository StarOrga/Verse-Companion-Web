/** Step 2 of a run: build the top-down outlines and send them to the build's Codex row. */

import { t } from './i18n.js';
import { partOutcome, type PartOutcome } from './part-outcome.js';
import { leftOutPart, setLost } from './retry-notice.js';
import { pauseRequested, pyLogForwarder, subthemeName, type StepContext, type StepExtract } from './run-steps.js';
import { silhouetteReport } from './silhouette-report.js';

/** Silhouette build counter keys (singular entity kinds) → extract counter keys. */
const SILHOUETTE_KIND_COUNTER: Record<string, string> = {
  ship: 'ships',
  vehicle: 'vehicles',
  component: 'components',
  weapon: 'weapons',
  item: 'items',
};

export type SilhouetteStepOutcome = PartOutcome | 'skipped' | 'paused';

/**
 * Step 2 · Silhouetten. Builds the top-down outlines (Holotable + tile art)
 * locally, then sends them to the build row the Codex step created. Non-fatal
 * like before: without outlines the Codex simply shows its entries without
 * geometry — only a pause stops the run here.
 */
export async function runSilhouetteStep(
  ctx: StepContext,
  result: StepExtract,
  skip: boolean,
  buildId?: string,
): Promise<SilhouetteStepOutcome> {
  const { sc, view, state } = ctx;
  if (skip) {
    view.setStage('silBuild', 'skipped');
    view.setStage('silUpload', 'skipped');
    const part = leftOutPart('silhouettes', state.subthemePlan?.gaveUp);
    view.log(part.kind === 'missing' ? part.warn : t('subthemes.skipped', { name: subthemeName('silhouettes') }));
    view.notePart('silhouettes', part);
    await sc.catalog.silhouettesSkipped();
    return 'skipped';
  }
  const job = await sc.uploadJob.get();
  if (job.state?.silhouettes?.status === 'done') {
    if (job.state.silhouettes.skipped) {
      // The run this one resumes left them out: nothing was uploaded, nothing is due.
      view.setStage('silBuild', 'skipped');
      view.setStage('silUpload', 'skipped');
      view.notePart('silhouettes', { kind: 'skipped' });
      return 'skipped';
    }
    // A resume past this step: its rows are on the server already.
    view.setStage('silBuild', 'done');
    view.setStage('silUpload', 'done');
    view.notePart('silhouettes', { kind: 'done' });
    return 'ok';
  }

  // 1. build
  view.startStage('silBuild');
  setLost('silhouettes', []);
  view.log(`▶ ${t('pipeline.stage.silBuild')}`);
  const notes: string[] = [];
  let warned = false;
  let built: SilhouetteOutcome = 'held';
  try {
    built = await buildSilhouettes(ctx, result, {
      shouldStop: () => pauseRequested(sc),
      report: (msg, cls, extras) => {
        const line = extras?.detail ? `${msg}: ${extras.detail}` : msg;
        notes.push(line);
        view.log(line, cls === 'ok' ? 'success' : cls);
        if (cls !== 'ok') warned = true;
        view.tipStage('silBuild', notes.join('\n'));
      },
      onProgress: (current, total) =>
        view.setStageMeta('silBuild', `${current.toLocaleString()} / ${total.toLocaleString()}`),
    });
  } catch (err) {
    warned = true;
    const line = `${t('silhouettes.buildFailed')}: ${(err as Error).message}`;
    notes.push(line);
    view.tipStage('silBuild', line);
  }
  view.progress?.update({ indeterminate: false });
  if (built === 'stopped') {
    view.setStage('silBuild', 'paused');
    return 'paused';
  }
  if (built === 'failed' || built === 'held') {
    view.setStage('silBuild', 'warn');
    view.setStage('silUpload', 'skipped');
    view.notePart('silhouettes', { kind: 'missing', warn: notes.join('\n') || t('silhouettes.buildFailed') });
    // The job keeps the step open, so a resume tries it again.
    return built === 'held' ? 'held' : 'warn';
  }
  view.setStage('silBuild', warned ? 'warn' : 'done');

  // 2. upload
  if (!state.authToken) {
    view.notePart('silhouettes', { kind: 'missing', warn: t('pipeline.silUploadFailed') });
    return 'held';
  }
  view.startStage('silUpload');
  view.progress?.update({ phaseLabel: t('pipeline.stage.silUpload'), indeterminate: true, detail: '', hint: '' });
  const unsub = sc.catalog.onEvent((ev) => {
    if (ev.phase !== 'codex_silhouettes') return;
    view.setStageMeta('silUpload', `${ev.current.toLocaleString()} / ${ev.total.toLocaleString()}`);
    view.progress?.update({
      phaseLabel: t('pipeline.stage.silUpload'),
      current: ev.current,
      total: ev.total > 0 ? ev.total : undefined,
      overallPct: ev.total > 0 ? (ev.current / ev.total) * 100 : undefined,
      indeterminate: false,
    });
  });
  try {
    const res = await sc.catalog.silhouettes(state.authToken, result.output_dir, buildId ?? null, built === 'ok');
    if (res.ok) {
      const n = res.counts?.['silhouettes'] ?? 0;
      view.progress?.update({ overallPct: 100, indeterminate: false });
      view.setStage('silUpload', 'done', n.toLocaleString());
      view.notePart('silhouettes', { kind: 'count', n, warn: warned ? notes.join('\n') : undefined });
      return partOutcome({ notBuilt: built === 'incomplete', refused: false, notUploaded: false });
    }
    if (res.error === 'paused' || res.error === 'cancelled') return 'paused';
    const msg = `${t('pipeline.silUploadFailed')}: ${res.error ?? '—'}`;
    view.setStage('silUpload', 'warn');
    view.tipStage('silUpload', msg);
    view.log(msg, 'warn');
    view.notePart('silhouettes', { kind: 'missing', warn: msg });
    // None of them is there, so the warning after the last attempt names the answer.
    if (res.refused) setLost('silhouettes', [res.error ?? 'HTTP 4xx']);
    return partOutcome({ notBuilt: false, refused: !!res.refused, notUploaded: !res.refused });
  } catch (err) {
    const msg = `${t('pipeline.silUploadFailed')}: ${(err as Error).message}`;
    view.setStage('silUpload', 'warn');
    view.tipStage('silUpload', msg);
    view.notePart('silhouettes', { kind: 'missing', warn: msg });
    return 'held';
  } finally {
    unsub();
    view.progress?.update({ indeterminate: false });
  }
}

/** How a silhouette build ended: `held` = it could not start, `stopped` = a pause/abort. */
type SilhouetteOutcome = 'ok' | 'incomplete' | 'failed' | 'held' | 'stopped';

interface SilhouetteBuildHooks {
  /** True once the operator paused/aborted — checked at stage boundaries. */
  shouldStop: () => Promise<boolean>;
  /** Where the outcome line goes: the upload status box, or the run log. */
  report: (msg: string, cls: 'ok' | 'warn' | 'error', extras?: { detail?: string }) => void;
  /** Per-entity position — the Upload card's stage row shows it. */
  onProgress?: (current: number, total: number) => void;
}

// Build the top-down outline (Codex Holotable + generic tile-view art) for
// every ship/weapon/component/armor item the extract's silhouette manifest
// named. Runs as the last step of the extraction (local work, no network);
// the upload only falls back to it when that run's outcome is unknown. Reuses the SAME cgf-converter binary the 3D-skin build downloads
// (`ensureTools()` is idempotent — a no-op once the binary is on disk, so
// calling it again here never re-downloads it). Entirely non-fatal: a failure
// here only means the Codex falls back to "ohne Geometrie" for this run.
async function buildSilhouettes(
  { sc, view, installFor }: StepContext,
  result: StepExtract,
  hooks: SilhouetteBuildHooks,
): Promise<SilhouetteOutcome> {
  const progress = view.progress;
  const ch = installFor(result);

  const manifest = `${result.output_dir}/silhouettes/_build_manifest.json`;
  const label = t('silhouettes.building');

  // 1. ensure cgf-converter (shared with the skin build — see module docstring).
  const toolsLabel = t('skins.stepTools', {}) || 'Build-Tools werden geladen';
  progress?.update({ phaseLabel: toolsLabel, indeterminate: true, detail: '' });
  const unsubTools = sc.skin.onToolProgress((pct) =>
    progress?.update({ phaseLabel: toolsLabel, current: pct, total: 100, overallPct: pct, indeterminate: false }),
  );
  const tools = await sc.skin.ensureTools();
  unsubTools();
  if (await hooks.shouldStop()) return 'stopped';
  if (!tools.ok) {
    progress?.update({ indeterminate: false });
    hooks.report(`${t('silhouettes.toolsFailed')}: ${tools.error ?? '—'}`, 'warn');
    return 'held';
  }

  // 2. build silhouettes (streams; per-entity progress + cache-hit/error logs
  // from silhouette_build_app.py, same events.py shape the skin build uses).
  progress?.update({
    phaseLabel: label,
    indeterminate: true,
    detail: '',
    hint: t('silhouettes.hint'),
  });
  const silhouetteCounters: Record<string, number> = {};
  const forwardLog = pyLogForwarder(view);
  const unsub = sc.silhouette.onEvent((ev) => {
    if (ev.type === 'phase' && ev.phase) {
      progress?.update({ phaseLabel: `${label}: ${ev.phase}`, overallPct: ev.pct });
    } else if (ev.type === 'progress') {
      if (typeof ev.current === 'number' && typeof ev.total === 'number') hooks.onProgress?.(ev.current, ev.total);
      progress?.update({
        // The card appends "x / y" itself; the lead names the work.
        stageLabel: label,
        current: ev.current,
        total: ev.total,
        overallPct: ev.pct,
        detail: ev.detail,
      });
    } else if (ev.type === 'count' && ev.counter) {
      // The build counts per entity kind (`ship`, `component`, …); show them
      // under the same plural labels the extract uses.
      silhouetteCounters[SILHOUETTE_KIND_COUNTER[ev.counter.key] ?? ev.counter.key] = ev.counter.value;
      progress?.update({ counters: { ...silhouetteCounters } });
    } else if (ev.type === 'log') {
      if (ev.level === 'error') progress?.update({ detail: ev.message ?? '' });
      forwardLog(ev);
    }
  });
  const built = await sc.silhouette
    .start({
      p4kPath: ch.dataP4kPath,
      outDir: result.output_dir,
      converterPath: tools.path ?? '',
      toolVersion: result.tool_version,
      build: {
        channel: result.channel,
        patchVersion: result.patch_version,
        buildNumber: result.build_number,
      },
      manifestPath: manifest,
    })
    .finally(unsub);
  progress?.update({ indeterminate: false });
  // `paused` / `cancelled` come back when the operator stopped the build —
  // control flow, not a failure (same as the skin build's own pause path).
  if (!built.ok && (built.error === 'paused' || built.error === 'cancelled')) {
    return 'stopped';
  }
  if (!built.ok) {
    hooks.report(t('silhouettes.buildFailed'), 'warn', { detail: built.error ?? undefined });
    return 'failed';
  }
  const { lines, failed } = silhouetteReport(built.result, t);
  for (const line of lines) hooks.report(line.text, line.level);
  setLost('silhouettes', failed);
  return failed.length ? 'incomplete' : 'ok';
}
