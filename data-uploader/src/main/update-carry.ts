/**
 * Settings, clock and limits around `lib/update-carry.ts`: a run that goes on
 * after an uploader update keeps the power it had before.
 */

import log from 'electron-log';
import { TOOL_VERSION } from '../lib/release-token.js';
import { carriedLimits, carryOnQuit } from '../lib/update-carry.js';
import { getSettings, patchSettings } from './settings.js';
import * as resources from './resources.js';
import { updateGoesInOnQuit } from './updater.js';

/**
 * A run the uploader starts itself takes the ⚙ sentence's preset, except the
 * one that carries on after an update.
 */
export function autoRunPreset(id: unknown): ReturnType<typeof resources.view> {
  const { updateCarry } = getSettings();
  if (updateCarry) patchSettings({ updateCarry: undefined });
  const carried = carriedLimits(updateCarry, TOOL_VERSION, Date.now());
  if (!carried) return resources.applyAutoRunPreset(id);
  log.info(`[resources] continuing after the update from v${updateCarry?.fromVersion} with the limits from before: ${carried.preset ?? 'custom'}`);
  return resources.applyCarriedLimits(carried);
}

/** On quit, before the jobs go: is this an update in the middle of a run? */
export function noteLimitsForUpdate(runOpen: boolean): void {
  const carry = carryOnQuit({
    updateStaged: updateGoesInOnQuit(),
    runOpen,
    limits: resources.limitsInEffect(),
    version: TOOL_VERSION,
    now: Date.now(),
  });
  if (carry) patchSettings({ updateCarry: carry });
}
