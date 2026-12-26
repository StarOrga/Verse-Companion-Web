import { app, ipcMain } from 'electron';
import log from 'electron-log';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RetryLimit, type LimitedPart } from '../lib/retry-limit.js';
import type { LedgerKey } from '../lib/subtheme-ledger.js';
import type { SubthemeKey } from '../lib/subthemes.js';
import { TOOL_VERSION } from '../lib/release-token.js';
import { writeFileAtomic } from './atomic-write.js';

let _limit: RetryLimit | null = null;

/** The attempt counter of this installation (`userData/auto-attempts.json`). */
export function retryLimit(): RetryLimit {
  if (_limit) return _limit;
  const path = join(app.getPath('userData'), 'auto-attempts.json');
  _limit = new RetryLimit(
    {
      read: () => (existsSync(path) ? readFileSync(path, 'utf-8') : null),
      write: (text) => writeFileAtomic(path, text),
    },
    TOOL_VERSION,
  );
  return _limit;
}

/** These parts landed, so their attempts start over. Best effort. */
export function clearAttempts(key: LedgerKey, parts: readonly SubthemeKey[]): void {
  try {
    retryLimit().clear(key, parts);
  } catch (err) {
    log.warn(`[subthemes] attempts not cleared: ${(err as Error).message}`);
  }
}

/**
 * A run ended with this part incomplete. Answers whether automatic runs give it
 * up now (lib/retry-limit) — then nothing waits for the extract any more.
 */
export function registerRetryLimitIpc(): void {
  ipcMain.handle(
    'sc:subthemes:incomplete',
    (_e, key: LedgerKey, part: LimitedPart, run: { automatic: boolean; failed: string[] }): boolean => {
      try {
        const gaveUp = retryLimit().note(key, part, run);
        log.warn(
          `[subthemes] ${part} incomplete for ${key.channel} build ${key.buildNumber} (${run.automatic ? 'automatic' : 'manual'} run)` +
            `${gaveUp ? ', no further automatic attempt' : ''}: ${run.failed.slice(0, 50).join(', ') || 'no single name'}`,
        );
        return gaveUp;
      } catch (err) {
        log.warn(`[subthemes] attempt not counted: ${(err as Error).message}`);
        return false;
      }
    },
  );
}
