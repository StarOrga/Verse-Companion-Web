// --------------------- Spectrum vs. comm-link duplicates (feedback #464) ---------------------
// CIG opens a Spectrum "Announcements" thread for a big comm-link: on 2026-12-10
// "Luminalia 2956: Celebrate the Glow Festival With Us!" went up next to the
// comm-link "Luminalia 2956 - Glow & Behold". It is the discussion thread over
// the same article, so Verse News listed Luminalia 2956 twice — and the thread,
// whose title names the event, took the comm-link's reward badge as well.
//
// The thread row carries no link to its comm-link (no body, `annotation_plaintext`
// is null), so the pairing reads the titles: the thread is dropped when its title,
// or its head before the first separator (":", " - ", " – ", " | "), equals a
// comm-link's title or head and the two were published within a few days.
// The comm-link stays: it carries the article, the hero image and the reward.
//
// Pure: index.ts fetches, this file filters. Runs under `node --test`.

interface Titled {
  title: string;
  publishedAt: string;
}

/** Hub publish times are only "2 days ago", so the window is generous. */
export const SPECTRUM_DUPLICATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** A head this short ("News", "Update") names no single article. */
const MIN_HEAD_LENGTH = 6;

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The normalized full title and its head before the first separator. */
export function titleKeys(title: string): string[] {
  const full = normalize(title ?? '');
  const head = normalize((title ?? '').split(/:|\s[-–—|]\s/)[0] ?? '');
  const keys = [full];
  if (head && head !== full) keys.push(head);
  return keys.filter((k) => k.length >= MIN_HEAD_LENGTH);
}

/** Spectrum threads that are not the discussion thread of a comm-link in the feed. */
export function dropSpectrumDuplicates<T extends Titled>(spectrum: readonly T[], commLinks: readonly Titled[]): T[] {
  const links = commLinks.map((c) => ({ keys: new Set(titleKeys(c.title)), at: Date.parse(c.publishedAt) }));
  return spectrum.filter((s) => {
    const keys = titleKeys(s.title);
    const at = Date.parse(s.publishedAt);
    return !links.some((c) =>
      keys.some((k) => c.keys.has(k)) &&
      (!Number.isFinite(at) || !Number.isFinite(c.at) || Math.abs(at - c.at) <= SPECTRUM_DUPLICATE_WINDOW_MS));
  });
}
