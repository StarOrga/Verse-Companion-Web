import { stageArtCandidates } from '../upcoming-ships.service';
import { rsiVariant } from '../../news/news-image-variants';

/** One picture of a ship: several files of the same motif, never two motifs. */
export interface ShipPicture {
  /** Identity of the motif (the RSI media folder, else the url). */
  readonly id: string;
  readonly title: string;
  /** Files that prove the picture exists and show at once, first choice first. */
  readonly quick: readonly string[];
  /** Files for the large view, first choice first; `quick` is the fallback. */
  readonly large: readonly string[];
  /** The full-resolution upload behind "open original" / "download"; null = the shown file is all there is. */
  readonly original: string | null;
}

const RSI_MEDIA_RE = /^(https:\/\/media\.robertsspaceindustries\.com\/[^/]+)\//;

function motifId(url: string): string {
  return RSI_MEDIA_RE.exec(url)?.[1] ?? url;
}

function picture(title: string, urls: readonly string[]): ShipPicture {
  const lead = urls[0];
  const rsi = RSI_MEDIA_RE.test(lead);
  const wallpaper = 'wallpaper_1920x1080';
  return {
    id: motifId(lead),
    title,
    quick: urls,
    // Full HD first: the lightbox stage is 16:9 and up to 1480px wide.
    large: rsi ? [...new Set([rsiVariant(lead, wallpaper), ...stageArtCandidates([lead])])] : [],
    original: rsi ? rsiVariant(lead, 'source') : null,
  };
}

/**
 * Every picture the app holds of a ship, without repeats: its own hero art first, then the renders
 * of its paints, then the store renders of the other models of the hull family (Idris-M, Idris-P),
 * each under its own name. Records that share a render (editions) give one picture.
 */
export function shipPictures(
  own: { readonly title: string; readonly urls: readonly string[] },
  paints: readonly { readonly label: string; readonly imageUrl: string | null }[],
  family: readonly { readonly title: string; readonly urls: readonly string[] }[],
): ShipPicture[] {
  const models = [...family].sort((a, b) => a.title.length - b.title.length || a.title.localeCompare(b.title));
  const all = [
    own,
    ...paints.map((p) => ({ title: `${own.title} · ${p.label}`, urls: p.imageUrl ? [p.imageUrl] : [] })),
    ...models,
  ];
  const out = new Map<string, ShipPicture>();
  for (const { title, urls } of all) {
    if (urls.length === 0) continue;
    const pic = picture(title, urls);
    if (!out.has(pic.id)) out.set(pic.id, pic);
  }
  return [...out.values()];
}

/** The first url that really loads as an image, or null when none does. */
export async function firstLoading(urls: readonly string[]): Promise<string | null> {
  for (const url of urls) {
    const ok = await new Promise<boolean>((done) => {
      const img = new Image();
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = url;
    });
    if (ok) return url;
  }
  return null;
}
