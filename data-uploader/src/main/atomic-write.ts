/**
 * Replace a small state file in one step: write a sibling temp file, then
 * rename it over the target. A plain `writeFileSync` truncates first, so a kill
 * in between (the installer force-kills the app during an update) left half a
 * JSON file: a lost upload job, or settings and installId back at defaults.
 */

import { renameSync, rmSync, writeFileSync } from 'node:fs';

/** Windows refuses the rename for a moment while a virus scanner holds the target. */
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_ATTEMPTS = 5;
const RENAME_WAIT_MS = 20;

export function writeFileAtomic(path: string, text: string): void {
  const tmp = `${path}.tmp`;
  try {
    writeFileSync(tmp, text, { encoding: 'utf-8', mode: 0o600 });
    for (let attempt = 1; ; attempt++) {
      try {
        renameSync(tmp, path);
        return;
      } catch (err) {
        if (attempt >= RENAME_ATTEMPTS || !BUSY.has((err as NodeJS.ErrnoException).code ?? '')) throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_WAIT_MS);
      }
    }
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}
