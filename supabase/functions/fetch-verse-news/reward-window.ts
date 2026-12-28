// --------------------- Reward window (feedback #535) ---------------------
// How long a reward post is worth acting on. Luminalia's gift calendar was
// published on 2026-12-08 and opens a gift every day until the 22nd; its Twitch
// Drops post is from the 1st and runs until January 2. Sorted by publish date alone
// both had long left the top of the news while there was still something to get.
//
// The window is the first date RANGE the post names ("From December 10 to January
// 2", "from December 10 through 22"), read with the event timeline's own date
// parser. No range, or an implausible one → no window, never a guess.
//
// Pure, erasable TS: runs on Edge and under `node --test reward-window.test.ts`.

import { extractDateRanges } from '../sc-events-sync/matcher.ts';

/** First and last day (`YYYY-MM-DD`, UTC, both inclusive) a reward can be collected. */
export interface RewardWindow {
  start: string;
  end: string;
}

const DAY_MS = 86_400_000;
/** Longer than any RSI campaign so far; a "2026 – 2027" style range is not a window. */
const MAX_DAYS = 60;
/** A range this far ahead of the post belongs to something else it mentions. */
const MAX_LEAD_DAYS = 60;

export function rewardWindow(text: string, publishedAt: string): RewardWindow | undefined {
  const published = new Date(publishedAt);
  if (!text || !Number.isFinite(published.getTime())) return undefined;
  const hit = extractDateRanges(text, published).find((r) => {
    if (r.single) return false;
    const start = Date.parse(r.start);
    const end = Date.parse(r.end);
    return (end - start) / DAY_MS <= MAX_DAYS
      && (start - published.getTime()) / DAY_MS <= MAX_LEAD_DAYS
      // Hub publish times are only "2 days ago": one day of slack.
      && end >= published.getTime() - 2 * DAY_MS;
  });
  return hit ? { start: hit.start, end: hit.end } : undefined;
}
