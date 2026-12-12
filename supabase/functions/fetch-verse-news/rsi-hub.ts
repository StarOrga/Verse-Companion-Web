// --------------------- RSI hub supplement (feedback #461) ---------------------
// The Star Citizen Wiki API mirrors comm-links with a lag of days to weeks. On
// 2026-12-12 its newest permalink was 21431 (Nov 2) while RSI had published the
// whole Luminalia 2956 run (21461 "Glow & Behold" and its contest) and five weeks
// of TWISC — Verse News simply did not have them, so the winter event with its
// gift calendar never reached the stream or its stage. The one wiki entry that
// did arrive (21463) carried a non-permalink `rsi_url` and was dropped as a promo.
//
// RSI's own comm-link hub list (POST /api/hub/getCommlinkItems, parsed by
// sc-events-sync/rsi-pages.ts, already used for the event timeline) is always
// current. Every hub article the wiki has not mirrored yet joins the feed as a
// comm-link with the hub's title, list thumbnail and teaser text. The hub knows
// only a relative age ("2 days ago"), so its publish time is approximate; a
// wiki entry for the same id always wins, it carries the exact time and the body.
//
// Pure: index.ts fetches, this file merges. Runs under `node --test`.

import { bodyText, type HubItem } from '../sc-events-sync/rsi-pages.ts';

/** The subset of the feed item this module fills. */
export interface HubNewsItem {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  channel: 'comm-link';
  summary?: string;
  thumbnail?: string;
  images?: string[];
  source: 'comm-link';
}

/** The numeric RSI comm-link id of a permalink ("…/transmission/21461-Luminalia-2956" → 21461), or null. */
export function commLinkIdOf(url: string): number | null {
  const m = /\/comm-link\/[^/]+\/(\d+)-/.exec(url);
  return m ? Number(m[1]) : null;
}

/**
 * Hub articles the wiki list does not carry, as feed items. `known` are the ids
 * (feed item id or the id in its url) the wiki already delivered.
 */
export function hubSupplement(hub: readonly HubItem[], known: ReadonlySet<number>): HubNewsItem[] {
  const seen = new Set<number>();
  const out: HubNewsItem[] = [];
  for (const h of hub) {
    if (known.has(h.id) || seen.has(h.id)) continue;
    seen.add(h.id);
    out.push({
      id: String(h.id),
      title: h.title,
      url: h.url,
      publishedAt: h.publishedAt,
      channel: 'comm-link',
      summary: h.excerpt ? h.excerpt.slice(0, 280) : undefined,
      thumbnail: h.thumb || undefined,
      images: h.thumb ? [h.thumb] : undefined,
      source: 'comm-link',
    });
  }
  return out;
}

/**
 * RSI ids a list of feed items already covers, read from the permalink only: the
 * wiki's own `id` is not guaranteed to be RSI's, so it never suppresses a hub item.
 */
export function knownCommLinkIds(items: ReadonlyArray<{ url: string }>): Set<number> {
  const ids = new Set<number>();
  for (const it of items) {
    const fromUrl = commLinkIdOf(it.url);
    if (fromUrl !== null) ids.add(fromUrl);
  }
  return ids;
}

/** RSI's site-wide fallback description, set on articles without a teaser of their own. */
const GENERIC_DESCRIPTION = /official go-to website for all news/i;

/**
 * The article's own teaser from its page head (og:description, else description) —
 * "Celebrate Luminalia 2956 by unwrapping a new gift every day …" — or '' when the
 * page carries only RSI's site-wide fallback text (feedback #462).
 */
export function articleDescription(pageHtml: string): string {
  const m = /<meta[^>]+property=["']og:description["'][^>]+content="([^"]*)"/i.exec(pageHtml)
    ?? /<meta[^>]+name=["']description["'][^>]+content="([^"]*)"/i.exec(pageHtml);
  const text = m ? bodyText(m[1]) : '';
  return GENERIC_DESCRIPTION.test(text) ? '' : text;
}
