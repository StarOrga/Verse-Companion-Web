/** HTTP status of a finished run: 5xx only when it achieved nothing (it broke, or the source gave nothing usable). */
export function runStatus(status: 'ok' | 'degraded' | 'failed', nothingRead: boolean): 200 | 500 | 502 {
  if (status === 'failed') return 500;
  return nothingRead ? 502 : 200;
}
