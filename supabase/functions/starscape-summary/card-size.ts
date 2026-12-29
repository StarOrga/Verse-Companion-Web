// The card is drawn in a handful of sizes only: every other size used to be a
// render of its own (news crawl, six images, rasterizing), so any made-up `w`/`h`
// started one. The wallpaper app sends the primary screen's resolution and
// cover-fits the answer, and the raster is capped at 1920 px anyway, so what
// counts is the shape of the screen: one size per shape in use.

export interface CardSize { width: number; height: number }

export const CARD_SIZES: readonly CardSize[] = [
  { width: 1280, height: 720 },  // 16:9, small and scaled laptop screens
  { width: 1920, height: 1080 }, // 16:9 up to 4K
  { width: 1920, height: 1200 }, // 16:10
  { width: 1920, height: 1280 }, // 3:2
  { width: 1600, height: 1200 }, // 4:3 and 5:4
  { width: 2560, height: 1080 }, // 21:9
  { width: 3840, height: 1080 }, // 32:9
  { width: 1080, height: 1920 }, // upright
];
const DEFAULT: CardSize = { width: 1920, height: 1080 };

const positive = (raw: string | null, fallback: number): number => {
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** The drawn size for the asked one: the closest shape, then the smallest that is wide enough, else its largest. */
export function cardSize(w: string | null, h: string | null): CardSize {
  const width = positive(w, DEFAULT.width);
  const ratio = width / positive(h, DEFAULT.height);
  const off = (s: CardSize) => Math.abs(Math.log(s.width / s.height / ratio));
  const best = Math.min(...CARD_SIZES.map(off));
  const shape = CARD_SIZES.filter((s) => off(s) - best < 1e-9).sort((a, b) => a.width - b.width);
  return shape.find((s) => s.width >= width) ?? shape[shape.length - 1];
}
