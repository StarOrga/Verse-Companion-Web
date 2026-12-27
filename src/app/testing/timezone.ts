/**
 * Runs `check` in another time zone. CI and the cloud run in UTC, where a bare calendar date read as UTC midnight and a
 * day of 23 or 25 hours never show; the readers live elsewhere. Chromium's own override, so `Date` and `Intl` follow it.
 *
 * Render before the call and keep `check` small: `core/locale/date-format` caches its `Intl` formatters for the page,
 * which every spec file of the run shares (isolate: false), and a formatter keeps the zone it was made in.
 */
import { cdp } from 'vitest/browser';

interface TimezoneSession {
  send(method: 'Emulation.setTimezoneOverride', params: { timezoneId: string }): Promise<unknown>;
}

export async function inTimezone(timezoneId: string, check: () => void): Promise<void> {
  const session = cdp() as unknown as TimezoneSession;
  await session.send('Emulation.setTimezoneOverride', { timezoneId });
  try {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(timezoneId);
    check();
  } finally {
    // An empty id takes the override away.
    await session.send('Emulation.setTimezoneOverride', { timezoneId: '' });
  }
}
