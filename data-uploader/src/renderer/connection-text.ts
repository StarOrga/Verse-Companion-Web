/** Texts of the connection tile: how long ago the sync was, and why it failed. */

import { t } from '../lib/i18n.js';

export function relTime(unixSeconds: number): string {
  const deltaSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (deltaSec < 60) return t('sync.justNow');
  const mins = Math.floor(deltaSec / 60);
  if (mins < 60) return t('sync.minutesAgo', { n: String(mins) });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('sync.hoursAgo', { n: String(hours) });
  const days = Math.floor(hours / 24);
  return t('sync.daysAgo', { n: String(days) });
}

export function connErrorText(code: string): string {
  if (code === 'reconnect') return t('session.expiredHint');
  if (code === 'not_connected') return t('session.offline');
  if (code === 'sync_failed') return t('sync.failed');
  return code;
}
