/**
 * This PC's own run history (`<userData>/run-history.json`) — what
 * `lib/run-insights.ts` calls "usual". Stays on this machine; telemetry only
 * ever sees the comparison. Best-effort: without the file nothing is "usual"
 * yet, and a failed write never reaches a run.
 */

import { app } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import log from 'electron-log';
import { parseHistory, type RunHistory } from '../lib/run-insights.js';
import { writeFileAtomic } from './atomic-write.js';

const path = (): string => join(app.getPath('userData'), 'run-history.json');

let cache: RunHistory | null = null;

export function loadHistory(): RunHistory {
  if (cache) return cache;
  let text: string | null = null;
  try {
    text = existsSync(path()) ? readFileSync(path(), 'utf-8') : null;
  } catch {
    /* unreadable: starts over */
  }
  cache = parseHistory(text);
  return cache;
}

export function saveHistory(next: RunHistory): void {
  cache = next;
  try {
    writeFileAtomic(path(), JSON.stringify(next));
  } catch (err) {
    log.debug(`[run-insights] history not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}
