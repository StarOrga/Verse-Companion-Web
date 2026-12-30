/**
 * The power a run went with, carried across the restart an uploader update
 * needs (Jerry, 2026-12-30: "sollte sich auch gemerkt werden, welcher Modus vor
 * der Pause aktiv war").
 *
 * The run that continues after an update is started by the uploader itself, and
 * a self-started run takes the ⚙ sentence's preset (`autoRunPreset`). Someone
 * who ran on "Volle Leistung" and only let the update in would find it back on
 * "Gaming". So the limits in effect are written down when the app quits into an
 * update while a run is open, and the next version applies them instead.
 *
 * Only for that one restart: used once, only when the version really changed,
 * and only for {@link CARRY_MAX_AGE_MS}. Every other automatic start keeps the
 * operator's own setting.
 *
 * Pure — `main/index.ts` owns the settings file and the clock.
 */

import type { StoredResourceLimits } from './settings-store.js';

export interface UpdateCarry {
  limits: StoredResourceLimits;
  /** The version that wrote it — an update that did not install carries nothing. */
  fromVersion: string;
  at: number;
}

/** Later than this it is a new day at the PC, not the end of an update. */
export const CARRY_MAX_AGE_MS = 12 * 60 * 60_000;

/** What to write down when the app quits; null when there is nothing to carry. */
export function carryOnQuit(i: {
  /** An uploader update is staged and installs with this quit. */
  updateStaged: boolean;
  /** An extraction or upload is running, or an unfinished upload waits for its resume. */
  runOpen: boolean;
  limits: StoredResourceLimits;
  version: string;
  now: number;
}): UpdateCarry | null {
  if (!i.updateStaged || !i.runOpen) return null;
  return { limits: i.limits, fromVersion: i.version, at: i.now };
}

/** The limits the first automatic run after this start takes, or null for the operator's preset. */
export function carriedLimits(
  carry: UpdateCarry | null | undefined,
  version: string,
  now: number,
): StoredResourceLimits | null {
  if (!carry || carry.fromVersion === version) return null;
  const age = now - carry.at;
  return age >= 0 && age <= CARRY_MAX_AGE_MS ? carry.limits : null;
}
