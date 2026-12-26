/**
 * How often the uploader tries a part again on its own. A ship, package or
 * outline that fails to build fails the same way every time, and its part stays
 * open on the server: without a limit every start would build it again for hours
 * and the extract would stay on the disk.
 *
 * Counted per game build and uploader version, automatic runs only. A run the
 * operator starts always tries everything; a new version or build starts at zero.
 */

import type { SubthemeKey, SubthemePlan } from './subthemes.js';
import type { TextIO } from './version-store.js';

export const MAX_AUTO_ATTEMPTS = 3;

export type LimitedPart = Extract<SubthemeKey, 'hulls' | 'silhouettes'>;

/** A part automatic runs leave alone now, with what failed in it last. */
export interface GaveUpPart {
  part: LimitedPart;
  failed: string[];
}

interface Entry extends GaveUpPart {
  build: string;
  toolVersion: string;
  attempts: number;
}

export interface BuildKey {
  channel: string;
  buildNumber: string;
}

/** Names kept per part; the warning shows only the first few of them. */
const MAX_NAMES = 50;

const isLimited = (k: string): k is LimitedPart => k === 'hulls' || k === 'silhouettes';

/** Null when the build number is unknown: then nothing can be told apart, so nothing is counted. */
function buildId(key: BuildKey): string | null {
  const build = key.buildNumber.trim();
  return build ? `${key.channel.toUpperCase()}/${build}` : null;
}

export class RetryLimit {
  private entries: Entry[] | null = null;

  constructor(
    private readonly io: Pick<TextIO, 'read' | 'write'>,
    private readonly toolVersion: string,
  ) {}

  private load(): Entry[] {
    if (this.entries) return this.entries;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(this.io.read() ?? 'null');
    } catch {
      /* unreadable: count from zero again */
    }
    this.entries = (Array.isArray(parsed) ? (parsed as Entry[]) : []).filter(
      (e) => e?.toolVersion === this.toolVersion && isLimited(e.part) && Array.isArray(e.failed),
    );
    return this.entries;
  }

  /** A run ended without this part being complete. Returns true once automatic runs give it up. */
  note(key: BuildKey, part: LimitedPart, run: { automatic: boolean; failed: readonly string[] }): boolean {
    const build = buildId(key);
    if (!build) return false;
    const entries = this.load();
    let entry = entries.find((e) => e.build === build && e.part === part);
    if (!entry) {
      if (!run.automatic) return false;
      entry = { build, part, toolVersion: this.toolVersion, attempts: 0, failed: [] };
      entries.push(entry);
    }
    if (run.automatic) entry.attempts += 1;
    entry.failed = [...new Set(run.failed)].slice(0, MAX_NAMES);
    this.io.write(JSON.stringify(entries));
    return entry.attempts >= MAX_AUTO_ATTEMPTS;
  }

  /** These parts are complete on the server. */
  clear(key: BuildKey, parts: readonly SubthemeKey[]): void {
    const build = buildId(key);
    const entries = this.load();
    const kept = entries.filter((e) => e.build !== build || !parts.includes(e.part));
    if (kept.length === entries.length) return;
    this.entries = kept;
    this.io.write(JSON.stringify(kept));
  }

  gaveUp(key: BuildKey): GaveUpPart[] {
    const build = buildId(key);
    return this.load()
      .filter((e) => e.build === build && e.attempts >= MAX_AUTO_ATTEMPTS)
      .map(({ part, failed }) => ({ part, failed }));
  }
}

/** The plan of an automatic run: parts that were given up are left out and named. */
export function withoutGaveUp(plan: SubthemePlan, gaveUp: readonly GaveUpPart[]): SubthemePlan {
  const out = gaveUp.filter((g) => plan.pending.includes(g.part));
  if (plan.reason === 'force' || out.length === 0) return plan;
  const parts: SubthemeKey[] = out.map((g) => g.part);
  return {
    ...plan,
    skip: [...plan.skip, ...parts],
    pending: plan.pending.filter((k) => !parts.includes(k)),
    gaveUp: out,
  };
}
