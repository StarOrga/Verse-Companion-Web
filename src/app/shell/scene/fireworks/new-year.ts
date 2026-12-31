/**
 * New Year's in the Verse: the whole of 31 December and 1 January, every year, on the
 * reader's calendar.
 * Within that window the show runs without a break and everywhere at once — out there nobody
 * waits for one time zone's midnight, so no rocket is tied to a clock.
 */
export function isNewYearShow(now: Date): boolean {
  const m = now.getMonth(), d = now.getDate();
  return (m === 11 && d === 31) || (m === 0 && d === 1);
}
