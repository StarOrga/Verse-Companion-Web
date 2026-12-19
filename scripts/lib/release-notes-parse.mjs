// Pure parsing helpers behind scripts/gen-release-notes.js (CHANGELOG.md →
// public/release-notes.json). Kept free of fs side effects so
// scripts/release-notes-parse.test.mjs can test them under `node --test`.
//
// Per bullet the generator emits { title, text, area?, link? }:
//   - area / topic: the topic the entry is about (news, codex, uploader, …), derived
//     deterministically from the entry's "Area:" prefix, its link and its
//     wording. The "Diese Woche" notice ranks the week's topics by it, and the
//     other apps of this repo (Data Uploader, Starscape, browser extension)
//     carry an app tag from it.
//   - link: an in-app route the entry is about. Source, in this order:
//       1. an explicit trailing marker `→ /route` on the bullet (the ship
//          convention, `.claude/skills/ship/SKILL.md` rule 14), checked only
//          for a known first route segment so a typo cannot ship;
//       2. the first path in the text that is EXACTLY a static route of the
//          app (`/verse/news`, `/codex/fps`), minus admin/auth-only routes.

/** Topic table, most specific first. `id` maps to `releaseNotes.area.<id>`. */
export const AREAS = [
  { id: 'uploader', re: /data[\s-]?uploader|\buploader\b/i },
  { id: 'starscape', re: /starscape|wallpaper app|desktop app/i },
  { id: 'extension', re: /browser[\s-]extension|\bextension\b/i },
  { id: 'feedback', re: /feedback|kartei/i },
  { id: 'translations', re: /translat|übersetz|\blocales?\b/i },
  { id: 'news', re: /\bnews\b|comm-link|jump point|ingame-event|\bevents?\b|this week in star citizen/i },
  { id: 'gallery', re: /galerie|gallery|constellation/i },
  { id: 'patches', re: /\/verse\/patches|verse patches|patches tile|patch notes|patch stability|stabilit/i },
  { id: 'verse', re: /^verse\b|\/verse\b|holo ?(table|tisch)|holotisch|starmap|star map|\bplanets?\b|explorer|\bdock\b/i },
  { id: 'codex', re: /codex|blueprint|keybind|refinery|commodit|trade route|\bfps\b|\bshops?\b|upcoming ships?/i },
  { id: 'social', re: /\bfriends?\b|social|profile|\brank\b|\btier\b/i },
  { id: 'hangar', re: /hangar|fleet|loadout|locker/i },
  { id: 'mining', re: /mining|\bspots?\b|\bops\b/i },
  { id: 'admin', re: /\badmin\b|telemetry|posthog/i },
  { id: 'settings', re: /settings|einstellungen/i },
];

/** Areas that are their own app (shown with an app tag on the entry). */
export const APP_AREAS = new Set(['uploader', 'starscape', 'extension']);

/** Route roots never auto-linked from prose: admin, auth and one-off bridges. */
const NO_AUTO_LINK = /^(admin|collab|login|handoff|concept|set-password|invite|shared|unavailable|desktop|badge|hangar\/shared|hangar\/import|apps\/uploader\/auth|apps\/starscape\/connect)(\/|$)/;

/** Trailing link marker on a raw bullet: "… text. → /verse/news" (backticks/parens optional). */
const MARKER = /\s*\(?\s*→\s*`?(\/[A-Za-z0-9\-._~/?#=&%:]*)`?\s*\)?\s*$/;

/** A path in prose: starts after whitespace/(/quote, never inside a URL. */
const INLINE_PATH = /(?:^|[\s("'„“])(\/[a-z][a-z0-9-]*(?:\/[a-z0-9][a-z0-9\-_]*)*)/g;

/**
 * Collect the app's route paths from the route files' `path: '…'` literals.
 * `static` = full paths without params; `roots` = every first segment.
 */
export function collectRoutes(appRoutesSrc, verseRoutesSrc = '') {
  const paths = (src) => [...src.matchAll(/path:\s*'([^']*)'/g)].map((m) => m[1]);
  const all = [...paths(appRoutesSrc), ...paths(verseRoutesSrc).map((p) => (p ? `verse/${p}` : 'verse'))];
  const statics = new Set();
  const roots = new Set();
  for (const p of all) {
    if (!p || p === '**') continue;
    const first = p.split('/')[0];
    if (first && !first.startsWith(':')) roots.add(first);
    if (!p.includes(':')) statics.add(p);
  }
  return { statics, roots };
}

/** Split a raw bullet into the bullet without its marker and the marker's route ('' when none). */
export function takeMarker(raw) {
  const m = raw.match(MARKER);
  if (!m) return { rest: raw, marker: '' };
  return { rest: raw.slice(0, m.index).trimEnd(), marker: m[1] };
}

/** Validate an explicit marker route: same-origin path with a known first segment. */
export function validMarker(route, routes) {
  if (!route.startsWith('/') || route.startsWith('//')) return false;
  const path = route.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  if (!path) return false;
  return routes.roots.has(path.split('/')[0]);
}

/** First path in the prose that is exactly a static, viewer-facing route; null when none. */
export function detectLink(text, routes) {
  for (const m of text.matchAll(INLINE_PATH)) {
    const path = m[1].replace(/[.\-_]+$/, '').replace(/^\//, '');
    if (routes.statics.has(path) && !NO_AUTO_LINK.test(path)) return `/${path}`;
  }
  return null;
}

/**
 * Topic of an entry: its "Area:" prefix first, then its link, then its wording.
 * Returns { area } for a known topic, { topic } for an unknown but label-like
 * prefix ("Search:", "Tooltips:") — changelog content, shown as written — or {} (general).
 */
export function classify(title, text, link) {
  const full = `${title} ${text}`.trim();
  const match = (s) => (s ? (AREAS.find((a) => a.re.test(s))?.id ?? null) : null);
  const prefix = full.match(/^([^:›.]{2,32}?)\s*(?::|›)\s/)?.[1]?.trim() ?? '';
  const byPrefix = match(prefix);
  if (byPrefix) return { area: byPrefix };
  if (/^[A-ZÄÖÜ][^\d"„“]{1,23}$/.test(prefix) && prefix.split(/\s+/).length <= 3) return { topic: prefix };
  const area = match(link ?? '') ?? match(full);
  return area ? { area } : {};
}
