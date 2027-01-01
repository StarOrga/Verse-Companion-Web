/**
 * The days the Verse celebrates on its start page, every year, on the reader's calendar. A show runs
 * through its whole days without a break and everywhere at once: out there nobody waits for one time
 * zone's midnight.
 */
export const HOLIDAYS = ['newYear', 'lunar', 'valentine', 'patrick', 'easter', 'halloween', 'christmas'] as const;
export type HolidayId = (typeof HOLIDAYS)[number];

/**
 * First day of the lunar year, as month * 100 + day. A list, not a calculation: the browsers' own
 * Chinese calendar is a day off wherever the new moon falls next to midnight in Beijing (2027: it says
 * 7 February, 2030: 2 February). After the last year listed the show no longer runs.
 */
export const LUNAR_NEW_YEAR: Readonly<Record<number, number>> = {
  2027: 206, 2028: 126, 2029: 213, 2030: 203, 2031: 123, 2032: 211, 2033: 131, 2034: 219, 2035: 208, 2036: 128,
  2037: 215, 2038: 204, 2039: 124, 2040: 212, 2041: 201, 2042: 122, 2043: 210, 2044: 130, 2045: 217, 2046: 206,
  2047: 126, 2048: 214, 2049: 202, 2050: 123,
};

/** Easter Sunday of a year in the Gregorian calendar (Meeus/Jones/Butcher). */
export function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

/** Whole days from `from` to `to` on the calendar, whatever the clocks were changed by in between. */
const daysBetween = (from: Date, to: Date): number =>
  Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86_400_000);

/** The holiday a day belongs to, or null. */
export function holidayOn(now: Date): HolidayId | null {
  const year = now.getFullYear(), day = (now.getMonth() + 1) * 100 + now.getDate();
  if (day === 1231 || day === 101) return 'newYear';
  // Before the lunar new year, which can fall on the same day (2037, 2048).
  if (day === 214) return 'valentine';
  if (day === 317) return 'patrick';
  if (day === 1031) return 'halloween';
  if (day >= 1224 && day <= 1226) return 'christmas';
  const lunar = LUNAR_NEW_YEAR[year];
  if (lunar) {
    // New Year's Eve and the day itself.
    const d = daysBetween(new Date(year, Math.floor(lunar / 100) - 1, lunar % 100), now);
    if (d === -1 || d === 0) return 'lunar';
  }
  // Good Friday to Easter Monday.
  const e = daysBetween(easterSunday(year), now);
  return e >= -2 && e <= 1 ? 'easter' : null;
}

/** The whole of 1 January, from 00:00 to midnight on the reader's calendar: New Year's becomes continuous fire. */
export function isNewYearsDay(now: Date): boolean {
  return now.getMonth() === 0 && now.getDate() === 1;
}

/** The one celebration a day belongs to: 31 December and the 1 January after it share theirs. */
export const seasonOf = (holiday: HolidayId, now: Date): number | string =>
  holiday === 'newYear' ? now.getFullYear() - (now.getMonth() === 0 ? 1 : 0) : `${holiday}-${now.getFullYear()}`;
