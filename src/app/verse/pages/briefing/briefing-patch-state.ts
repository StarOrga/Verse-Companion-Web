import type { PatchLineGroup } from '../../../news/patch-notes';
import { releaseLabel } from '../../../core/patch-label';
import { linesInTesting } from '../../../news/patch-stats';
import type { VerseDigestItem, VersePatchStatus } from '../../data/verse.models';
import { cleanVersion, type HeroChannel } from './briefing-patch-title';

/**
 * Which main line is LIVE and which one comes next, from every source the hub
 * already holds. Admin feedback #503 (2026-12-19): with 5.0 LIVE the Patches
 * moon read "5.0 · Wann der nächste Patch kommt und was er ändert" — the live
 * line looked like the coming one. The moon now names a live line as live and
 * only calls a line "next" when it sits above every line known to be live.
 */
export interface PatchLineState {
  /** The highest line any source reports LIVE ("5.0"), null when none does. */
  readonly live: string | null;
  /** The lowest line above `live` that runs in a test channel, null when none is known. */
  readonly next: string | null;
}

/** "5.0.1-PTU.9000" / "5.0" -> [5, 0, 1] / [5, 0]; null for anything that is not a version. */
function segments(v: string | null | undefined): number[] | null {
  const m = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{1,2}))?/.exec((v ?? '').trim());
  return m ? [m[1], m[2], m[3]].filter((x) => x !== undefined).map(Number) : null;
}

/** The main line of a version: "5.0.1-LIVE.123" -> "5.0"; null for a non-version. */
export function lineOf(v: string | null | undefined): string | null {
  const s = segments(v);
  return s ? `${s[0]}.${s[1]}` : null;
}

/** Line order by main line ("5.0.1" counts as 5.0): positive when `a` is the higher one, 0 for a non-version. */
export function compareLines(a: string, b: string): number {
  const x = segments(a);
  const y = segments(b);
  return x && y ? x[0] - y[0] || x[1] - y[1] : 0;
}

/**
 * The version a LIVE release-notes title names: "Star Citizen Alpha 5.0 LIVE
 * Release Notes" -> "5.0", "Alpha 4.10.2 LIVE Patch Notes" -> "4.10.2". Only a
 * title that says LIVE right after the version and calls itself release/patch
 * notes counts, so a PTU thread or a "what's coming in 5.1" story never does.
 */
export function liveVersionOfTitle(title: string | null | undefined): string {
  const m = /\balpha\s+(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)\s+live\b.*\b(?:release|patch)\s+notes\b/i.exec(title ?? '');
  return m ? m[1] : '';
}

export interface PatchLineSources {
  /** The patch-note feed, grouped by line. */
  readonly groups: readonly PatchLineGroup[];
  /** The digest's patch block: `line` is the newest LIVE line (`patch_stability_patches`). */
  readonly digest: VersePatchStatus | null;
  /** Further versions known to be LIVE (roadmap "Live Version", the LIVE notes slug). */
  readonly liveHints?: readonly (string | null | undefined)[];
  /** Titles of stories on the page: a LIVE release-notes title proves its version is live. */
  readonly titles?: readonly (string | null | undefined)[];
}

/**
 * The LIVE line is the HIGHEST line any source calls live — one source lagging
 * behind (the feed still on 4.x while the digest and the LIVE notes say 5.0)
 * cannot pull it back. The next line is the lowest line above it that a test
 * channel runs: the feed's untested lines and the digest's PTU / EPTU / Evocati
 * builds. A Hotfix runs on the LIVE line and is never "next".
 */
export function patchLineState(src: PatchLineSources): PatchLineState {
  const liveCands = [
    src.groups.find((g) => g.line && g.isCurrentLive)?.line,
    src.digest?.line,
    src.digest?.channels?.['live'],
    ...(src.liveHints ?? []),
    ...(src.titles ?? []).map(liveVersionOfTitle),
  ];
  const lives = liveCands.map(lineOf).filter((l): l is string => !!l);
  const live = lives.reduce<string | null>((a, l) => (!a || compareLines(l, a) > 0 ? l : a), null);

  const ch = src.digest?.channels ?? {};
  const info = src.digest?.channelInfo ?? {};
  const testCands = [
    ...linesInTesting(src.groups).map((g) => g.line),
    ch['ptu'], ch['eptu'], ch['evocati'],
    info['ptu']?.version, info['evocati']?.version, info['eptu']?.version,
  ];
  const next = testCands
    .map(lineOf)
    .filter((l): l is string => !!l && (live === null || compareLines(l, live) > 0))
    .reduce<string | null>((a, l) => (!a || compareLines(l, a) < 0 ? l : a), null);
  return { live, next };
}

/**
 * True when `version` has already reached LIVE and must not read as coming: a
 * line below the live one, the live line's own release (x.y / x.y.0), or a
 * point release at or below the full live version where that is known
 * ("5.0.1" while 5.0.2 is live). A point release above it (5.0.1 in the PTU
 * while 5.0.0 is live) is still coming.
 */
export function isShipped(version: string | null | undefined, state: PatchLineState, liveVersion?: string | null): boolean {
  const v = segments(version);
  if (!v || !state.live) return false;
  const byLine = compareLines(`${v[0]}.${v[1]}`, state.live);
  if (byLine !== 0) return byLine < 0;
  const full = segments(liveVersion);
  if (full && lineOf(liveVersion) === state.live) return (v[2] ?? 0) <= (full[2] ?? 0);
  return (v[2] ?? 0) === 0;
}

/** One translatable line: an i18n key and its params. */
export interface MoonCopy {
  readonly key: string;
  readonly params: Readonly<Record<string, string>>;
}

/**
 * The Patches hook: "Wann 5.1 kommt und was es ändert" while a next line is
 * known, "Was 5.0 geändert hat …" while only the live line is, the generic
 * line without either.
 */
export function patchesHook(state: PatchLineState): MoonCopy {
  if (state.next) return { key: 'verse.gates.patches.hook', params: { next: state.next } };
  if (state.live) return { key: 'verse.gates.patches.hookLive', params: { line: state.live } };
  return { key: 'verse.gates.patches.hookNoLine', params: {} };
}

/** What the Patches moon announces about a digest patch item, before translation. */
export type PatchFresh =
  | { readonly kind: 'live'; readonly version: string }
  | { readonly kind: 'build'; readonly channel: HeroChannel; readonly version: string };

/**
 * A digest patch item as the moon's "new" line: the LIVE line item
 * (`patch:<line>`) and a build whose version is the live one read "5.0 ist
 * live"; a test build that is still coming reads "PTU · 5.1.0". A test build
 * of a version that already shipped is stale and announces nothing (null), so
 * the hook stands alone. `liveVersion` is the full live version where known.
 */
export function patchFresh(
  item: Pick<VerseDigestItem, 'key' | 'kind' | 'title'> | null | undefined,
  state: PatchLineState,
  liveVersion: string | null | undefined,
): PatchFresh | null {
  if (!item || item.kind !== 'patch') return null;
  const [type, a, b] = item.key.split(':');
  const full = cleanVersion(liveVersion ?? '');
  if (type === 'patch' && a) {
    return { kind: 'live', version: releaseLabel(lineOf(full) === lineOf(a) ? full : a) };
  }
  if (type === 'build' && a && b) {
    const version = cleanVersion(b);
    if (full && version === full) return { kind: 'live', version: releaseLabel(version) };
    const channel: HeroChannel = a === 'eptu' ? 'eptu' : a === 'evocati' ? 'evocati' : a === 'hotfix' ? 'hotfix' : 'ptu';
    // A hotfix runs on the live line; any other test build of a shipped version is stale.
    if (channel !== 'hotfix' && isShipped(version, state, full)) return null;
    return { kind: 'build', channel, version: releaseLabel(version) };
  }
  return null;
}
