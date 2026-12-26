// Did a scheduled job do nothing at all? pg_cron ignores the answer, but `withPosthog(..., { cron: true })`
// reads its status: a job that failed completely and still answered 200 counted as a healthy run.
// A partial failure stays 200 (the parts that worked are stored, the rest is in the body and the log).

/** ok = did its work, failed = tried and could not, idle = had nothing to do. */
export type PartResult = 'ok' | 'failed' | 'idle';

/** True when at least one part failed and none did its work. */
export function failedCompletely(parts: readonly PartResult[]): boolean {
  return parts.includes('failed') && !parts.includes('ok');
}
