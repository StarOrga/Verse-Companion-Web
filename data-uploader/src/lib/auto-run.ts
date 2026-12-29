/**
 * Auto-run decision — "is the local data.p4k newer than what the site already
 * has, and should we therefore run the whole pipeline unattended?"
 *
 * Pure by design: this is the one piece that decides whether the tool starts a
 * multi-hour extraction + upload with nobody watching, so it must be testable
 * without Electron, a game install, or a network.
 *
 * The comparison is deliberately conservative — **only a confident "the local
 * build differs from the uploaded one" starts a run.** Anything ambiguous
 * (unreadable local version, no session, no server snapshot) resolves to "do
 * nothing". Wrongly skipping costs one manual click; wrongly starting burns
 * hours of CPU and re-uploads a build the server already has.
 */

import type { ChannelTag, DiscoveredChannel } from './discovery.js';
import type { CatalogSnapshot } from './sync.js';
import type { GaveUpPart } from './retry-limit.js';
import type { SubthemeKey, SubthemePlan } from './subthemes.js';

export type SkipReason =
  | 'no-session'
  | 'no-snapshot'
  | 'no-channels'
  | 'unknown-local-version'
  | 'already-uploaded'
  /** The RSI launcher is still writing the install. */
  | 'game-updating'
  /** Only parts are open that automatic runs gave up on (lib/retry-limit). */
  | 'gave-up';

export interface AutoRunDecision {
  run: boolean;
  /**
   * Why a run starts: `identity` = the local x.y.z or build differs from the
   * server's; `parts` = same identity, but the ledger names parts still open.
   */
  kind?: 'identity' | 'parts';
  /** The channel to process — only set when `run` is true. */
  channel?: DiscoveredChannel;
  /** Local x.y.z of the install. */
  localVersion?: string;
  localBuild?: string | null;
  /** What the server currently holds for that channel (null = nothing yet). */
  serverVersion?: string | null;
  serverBuild?: string | null;
  /** The subthemes the run has to do — absent = all (ledger unknown). */
  pending?: SubthemeKey[];
  reason?: SkipReason;
  /** Set with `gave-up`: the parts and what failed in them. */
  gaveUp?: GaveUpPart[];
}

export interface AutoRunInputs {
  signedIn: boolean;
  channels: DiscoveredChannel[];
  snapshot: CatalogSnapshot | null;
}

/** Channels are ranked so an unattended run picks the one that matters most. */
const CHANNEL_PRIORITY: readonly ChannelTag[] = ['LIVE', 'PTU', 'EPTU', 'TECH-PREVIEW'];

/** The server tags channels lowercase (`live`); discovery uses uppercase. */
function serverIdentityFor(
  snapshot: CatalogSnapshot,
  channel: ChannelTag,
): { version: string; build: string | null } | null {
  const tag = channel.toLowerCase();
  const hit = snapshot.channels.find((c) => c.channel.toLowerCase() === tag);
  if (!hit) return null;
  const build = String(hit.buildNumber ?? '').trim();
  return { version: hit.patchVersion, build: build || null };
}

export function decideAutoRun(input: AutoRunInputs): AutoRunDecision {
  // An unattended run must never pop a browser login — that would leave the
  // machine sitting on an OAuth page instead of uploading.
  if (!input.signedIn) return { run: false, reason: 'no-session' };
  if (!input.channels.length) return { run: false, reason: 'no-channels' };
  // Without a snapshot we cannot know what is already uploaded. Running anyway
  // would re-extract + re-upload the current build on every single launch.
  if (!input.snapshot) return { run: false, reason: 'no-snapshot' };

  const ordered = [...input.channels].sort(
    (a, b) => CHANNEL_PRIORITY.indexOf(a.channel) - CHANNEL_PRIORITY.indexOf(b.channel),
  );

  let sawUnknown = false;
  let sawUpdating = false;
  for (const channel of ordered) {
    if (channel.updating) {
      // The manifest already names the new build while the archive is half patched.
      sawUpdating = true;
      continue;
    }
    if (!channel.version) {
      // Version file missing/unparseable — we cannot prove it is new, so we
      // must not act on it. Keep looking; a later channel may be decidable.
      sawUnknown = true;
      continue;
    }
    const server = serverIdentityFor(input.snapshot, channel.channel);
    // Identity = x.y.z + build: any of the four values differing is worth a
    // check (the ledger then decides which parts actually need work).
    const localBuild = (channel.buildNumber ?? '').trim();
    const buildDiffers = Boolean(localBuild) && Boolean(server?.build) && server!.build !== localBuild;
    if (server?.version !== channel.version || buildDiffers) {
      return {
        run: true,
        kind: 'identity',
        channel,
        localVersion: channel.version,
        localBuild: localBuild || null,
        serverVersion: server?.version ?? null,
        serverBuild: server?.build ?? null,
      };
    }
  }

  if (sawUpdating) return { run: false, reason: 'game-updating' };
  return { run: false, reason: sawUnknown ? 'unknown-local-version' : 'already-uploaded' };
}

/** "4.10.3 (13165946)" — the identity as the log and the status line show it. */
export function formatIdentity(version: string | null | undefined, build?: string | null): string {
  const v = version || '?';
  return build ? `${v} (${build})` : v;
}

/** One channel's ledger answer, as `sc:autorun:decide` gathered it. */
export interface LedgerVerdict {
  channel: DiscoveredChannel;
  /** null = ledger not readable / no session — proves nothing either way. */
  plan: SubthemePlan | null;
}

/**
 * Combine the identity comparison with the subtheme ledger — the one place
 * that turns "something differs" into "these parts need work":
 *
 * - identity differs, ledger read and nothing pending → no run: the server
 *   already holds every part of this exact build (only a label differed);
 * - identity differs, ledger names pending parts → run those (`kind: 'identity'`);
 * - identity differs, ledger unreadable → run (conservative: all parts);
 * - identity equal, ledger names pending parts (missing content, or a subtheme
 *   revision bumped) → run exactly those (`kind: 'parts'`);
 * - otherwise → the decision as it was.
 *
 * Only a ledger actually read (`reason: 'ledger'`) may start or stop a run.
 * When all that is left are parts automatic runs gave up on, the answer says so
 * instead of "already uploaded".
 */
export function applyLedger(base: AutoRunDecision, verdicts: readonly LedgerVerdict[]): AutoRunDecision {
  const decision = decideByLedger(base, verdicts);
  const gaveUp = verdicts.flatMap((v) => v.plan?.gaveUp ?? []);
  if (decision.run || decision.reason !== 'already-uploaded' || gaveUp.length === 0) return decision;
  return { run: false, reason: 'gave-up', gaveUp };
}

function decideByLedger(base: AutoRunDecision, verdicts: readonly LedgerVerdict[]): AutoRunDecision {
  const planOf = (c: DiscoveredChannel): SubthemePlan | null =>
    verdicts.find((v) => v.channel.installPath === c.installPath && v.channel.channel === c.channel)?.plan ?? null;
  if (base.run && base.channel) {
    const plan = planOf(base.channel);
    if (plan?.reason !== 'ledger') return base;
    if (plan.pending.length === 0) return { run: false, reason: 'already-uploaded' };
    return { ...base, pending: [...plan.pending] };
  }
  if (base.reason !== 'already-uploaded') return base;
  for (const v of verdicts) {
    if (v.plan?.reason === 'ledger' && v.plan.pending.length > 0) {
      return {
        run: true,
        kind: 'parts',
        channel: v.channel,
        localVersion: v.channel.version ?? undefined,
        localBuild: v.channel.buildNumber ?? null,
        pending: [...v.plan.pending],
      };
    }
  }
  return base;
}

/**
 * Only the 3D hulls are open: the catalogue, its bundle, the metadata and the
 * silhouettes are all on the server for this build — the run continues the
 * models alone, without reading the P4K for the catalogue again.
 */
export function isModelsOnly(pending: readonly SubthemeKey[] | undefined | null): boolean {
  return Boolean(pending && pending.length > 0 && pending.every((k) => k === 'hulls'));
}

/**
 * A run that continues only parts the server cannot hold without a local
 * build: the silhouettes and/or the 3D hulls. Everything else (the catalogue,
 * its bundle, the metadata) is on the server for this identity.
 *
 * What these two builds need as input is the extract's own manifests
 * (`skins/_build_manifest.json`, `silhouettes/_build_manifest.json`: the
 * ship/entity list with geometry and material references) plus the install's
 * Data.p4k. The server holds neither, so when no extract of this build is left
 * on disk the extractor runs again LOCALLY to re-create them — and nothing of
 * it is uploaded: no bundle, no metadata/catalogue, no new `codex_builds` row.
 * `steps` is the whole list of network-facing work; it never names the bundle
 * or the metadata.
 */
export interface ContinuationPlan {
  /** `reuse`: this build's extract is still on disk. `local`: re-create it from the P4K, upload nothing from it. */
  extract: 'reuse' | 'local';
  /** The only steps that run, in order. */
  steps: ('silhouettes' | 'hulls')[];
}

export function isLocalOnly(pending: readonly SubthemeKey[] | undefined | null): boolean {
  return Boolean(pending && pending.length > 0 && pending.every((k) => k === 'hulls' || k === 'silhouettes'));
}

export function planContinuation(
  pending: readonly SubthemeKey[] | undefined | null,
  extractOnDisk: boolean,
): ContinuationPlan | null {
  if (!isLocalOnly(pending)) return null;
  const steps: ContinuationPlan['steps'] = [];
  if (pending!.includes('silhouettes')) steps.push('silhouettes');
  if (pending!.includes('hulls')) steps.push('hulls');
  return { extract: extractOnDisk ? 'reuse' : 'local', steps };
}

/**
 * Installs worth asking the subtheme ledger about once `decideAutoRun` said
 * `already-uploaded`: only those with a readable version AND build number (the
 * ledger key), in channel priority order. Without a build number nothing could
 * be skipped, so such an install would restart the pipeline on every launch.
 */
export function pickSubthemeCandidates(channels: readonly DiscoveredChannel[]): DiscoveredChannel[] {
  return channels
    .filter((c) => Boolean(c.version) && Boolean(c.buildNumber && c.buildNumber.trim()))
    .sort((a, b) => CHANNEL_PRIORITY.indexOf(a.channel) - CHANNEL_PRIORITY.indexOf(b.channel));
}

/** One-line log/UI summary of a decision. */
export function describeDecision(d: AutoRunDecision): string {
  if (d.run && d.channel) {
    const local = formatIdentity(d.localVersion, d.localBuild);
    const parts = d.pending ? ` parts [${d.pending.join(', ')}]` : ' parts [all]';
    if (d.kind === 'parts') return `${d.channel.channel} ${local}: same build on the server,${parts} open — starting`;
    const server = d.serverVersion ? formatIdentity(d.serverVersion, d.serverBuild) : 'none';
    return `${d.channel.channel}: local ${local} vs server ${server}${parts} — starting`;
  }
  return `no auto-run (${d.reason})`;
}

/**
 * Should an unattended launch close itself again?
 *
 * The operator asked for an autostart that does not leave a tray icon behind
 * when there was nothing to do (feedback 71b1e402). This is a fixed rule since
 * the ⚙ sentence replaced the old `quitAfterAutoRun` switch: the one way to
 * keep such a launch around is "bleibt danach offen" (`afterAutoRun: 'keep'`).
 *
 * "Nothing to do" is a narrower claim than "we did not start a run": of the
 * skip reasons, only `already-uploaded` is the tool saying *the server already
 * has this build*. The others mean it could not tell (`no-snapshot`,
 * `unknown-local-version`, `no-channels`) or was not allowed to
 * (`no-session`) — quitting on those would hide a problem behind a process
 * that silently vanishes at every login.
 *
 * Foreground starts are never affected: the operator opened the window, so the
 * window stays.
 */
export function shouldQuitAfterAutoRun(input: {
  /** Launched by the login item with `--hidden`, i.e. nobody is watching. */
  startedHidden: boolean;
  /** The "danach" slot — 'keep' keeps the unattended launch open. */
  afterAutoRun: 'keep' | 'quit' | 'shutdown';
  /** Why the auto-run decided not to run. */
  reason?: SkipReason;
}): boolean {
  if (!input.startedHidden || input.afterAutoRun === 'keep') return false;
  return input.reason === 'already-uploaded';
}

/**
 * Should a launch pick a leftover upload job back up on its own?
 *
 * A resumable job outranks a new extraction (it is already paid for), and it
 * deserves the same treatment a new build gets: when a session exists, it
 * continues without a click. Before this, an autostart that found an
 * interrupted upload only printed "skipped the automatic run" and sat in the
 * tray until someone noticed.
 *
 * `paused` is the one status that needs care: the operator stopped it on
 * purpose. A foreground launch respects that and leaves the Resume button to
 * them; the login-item launch resumes it, because that is the "the PC restarted
 * overnight, carry on" case the autostart exists for. A `running` job on disk
 * was killed mid-stage, so it resumes on every launch.
 */
export function shouldAutoResume(input: {
  signedIn: boolean;
  startedHidden: boolean;
  /** Persisted job status; null when there is no resumable job. */
  status: 'running' | 'paused' | 'done' | 'error' | null;
}): boolean {
  if (!input.signedIn || !input.status) return false;
  if (input.status === 'done') return false;
  if (input.status === 'paused') return input.startedHidden;
  return true;
}

/** How long a launch the operator opened waits before it uploads a new patch. */
export const AUTO_RUN_COUNTDOWN_S = 120;

/**
 * What a launch does with a decision that found a new game patch:
 *
 * - `run`: the unattended (`--hidden`) launch starts at once — nobody is there
 *   to ask.
 * - `countdown`: a launch the operator opened shows the game-patch banner and
 *   starts after {@link AUTO_RUN_COUNTDOWN_S} unless they press "Abbrechen"
 *   (or "Jetzt hochladen" earlier).
 * - `none`: nothing to start, the countdown was cancelled for this app start,
 *   or the operator already started something themselves.
 */
export function launchAction(input: {
  run: boolean;
  startedHidden: boolean;
  /** "Abbrechen" was pressed on the banner during this app start. */
  cancelled: boolean;
  /** The operator left the Install step or already started a run. */
  operatorBusy: boolean;
}): 'run' | 'countdown' | 'none' {
  if (!input.run || input.operatorBusy) return 'none';
  if (input.startedHidden) return 'run';
  return input.cancelled ? 'none' : 'countdown';
}

/** "1:47" — whole seconds left on the countdown, never negative. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
