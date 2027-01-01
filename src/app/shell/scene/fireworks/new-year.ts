/**
 * New Year's in the Verse: the whole of 31 December and 1 January, every year, on the
 * reader's calendar.
 * Within that window the show runs without a break and everywhere at once. The one thing tied to
 * the clock is how much goes up: from midnight on it is continuous fire (isNewYearsDay).
 */
export function isNewYearShow(now: Date): boolean {
  const m = now.getMonth(), d = now.getDate();
  return (m === 11 && d === 31) || (m === 0 && d === 1);
}

/** The whole of 1 January, from 00:00 to midnight on the reader's calendar: continuous fire. */
export function isNewYearsDay(now: Date): boolean {
  return now.getMonth() === 0 && now.getDate() === 1;
}
