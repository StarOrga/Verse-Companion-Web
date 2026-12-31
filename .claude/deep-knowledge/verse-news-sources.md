# Verse News — Source APIs and Fallbacks

The Verse News feed proxies multiple sources through the `fetch-verse-news` edge function. Order of preference, with rationale:

## Primary: Star-Citizen-Wiki API

- Endpoint: `https://api.star-citizen.wiki/api/v2/comm-links`
- Format: JSON, no key required, rate-limited but generous.
- Source code: <https://github.com/StarCitizenWiki/API> — scrapes RSI Comm-Link automatically.
- Pros: structured data (title, slug, summary, image, channel, published_at), translated.
- Cons: third-party — outage means we serve stale or empty. Mitigated by SW data-cache (15 min freshness).

Fields used: `id`, `title`, `rsi_url` (the canonical RSI permalink — **not** `url`), `created_at`, `series`, `translations` (newline-joined body text, used to derive the summary).

**Only real article permalinks survive.** The wiki API occasionally lists storefront ad promos as comm-links (channel `Undefined`, e.g. "Fly with D-Box" → `/promotions/<code>`, which 404s); entries with no `rsi_url` would otherwise fall back to the bare `/comm-link` index. Both produce a card whose "open on RSI" link dead-ends on a 404 or a redirecting error page, so `fetchCommLinks` filters to `/comm-link/<category>/<id>-<slug>` permalinks via `isCommLinkArticleUrl` (`comm-link-url.ts`). Ship-promo *transmissions* (a real `/comm-link/` article that RSI client-side redirects to a ship landing page, e.g. "Grey's Market Basher") return HTTP 200 and are intentionally **kept** — they cannot be told apart from a normal article server-side.

**Thumbnails require `?include=images`.** Without that query param the API returns only an `images_count` integer and omits the `images` array — that is why early versions showed no thumbnails. With it, the first image's `rsi_url` is the RSI-CDN thumbnail. There is no top-level `image_url` field, and there is no `summary` field.

**The `images` include is really a MEDIA include.** A comm-link that embeds a clip lists `source.mp4` / `source.webm` right next to `source.jpg` under the same media id. Those must be filtered out (`media-urls.ts` `isImageUrl`, deny-list by extension) before the urls reach the image cache: `imageIdentity()` collapses every asset of one media id onto a single cache key, and with a video as the download sample the cache re-downloaded hundreds of MB per request forever without recording a failure (2026-07-29, PR #309 — took the endpoint to 15–22 s and blanked the Starscape weekly summary). Deny-list, not allow-list, because the signed `/i/<sha1>/…` proxy urls carry no extension and are real images.

**One artwork can arrive under several media ids.** RSI publishes a photo series as independent assets, so a media id dedupe cannot see that they are the same picture. The Foundation Festival 2026 comm-link (`21211`) shipped 8 images, 4 of them the same hangar with the same camera and lighting — two of those the SAME armour set, front view and back view. In the Starscape grid that reads as one photo repeated, every tile linking to the same comm-link. `perceptual-hash.ts` (256-bit dHash of the decoded cover, stored in `verse_wallpapers.phash`) rejects a candidate within 48 bits of a wallpaper already in the gallery. Measured on the live table: the whole studio cluster spans 23–29 bits, the nearest UNRELATED pair is 90 — the threshold sits in an empty band ~60 bits wide. Colour is deliberately not part of the signal; there is no threshold that separates the two same-suit shots (29) from the different-suit ones (23), and the suits are too small a share of the frame for a colour term to split them either. One artwork per scene is the right outcome for a wallpaper gallery. Backfill for rows captured before the filter: `npm run wallpapers:dedupe` (dry run by default).

**…and the same artwork also arrives in several CROPS, which a hash cannot see.** The dHash above is fully backfilled and doing its job — measured 2026-09-03, all 49 live rows carry a correct hash and the *closest* pair in the table is 78 bits apart, well outside the 48-bit gate. The gallery still repeated pictures because RSI does not republish the same frame: it republishes the same render at 21:9, at 16:9, square, and wrapped in a HUD banner, each under its own media id and often across *different* comm-links (one Stingray render appeared in `21275`, `21242` and `21289`). A crop shifts every cell of a 16×16 global grid, so those pairs measure 78–115 bits — further apart than unrelated artwork. `variant-signature.ts` is the crop-tolerant answer: a 20 px-tall RGB thumbnail per row (`verse_wallpapers.thumb`, `v1:<w>x<h>:<base64>`) plus a shift search over the two crop families (height-normalised → slide x; width-normalised → slide y), scored on luma correlation **and** colour distance — both gates must pass (≥ 0.80 and ≤ 20). Colour is load-bearing here in a way it is not for dHash: two dusk landscapes correlate at 0.865 while sitting 41 colour units apart. On the live table that classifies all 1176 pairs with zero errors (6 true pairs at 0.831–0.917 / 9.1–18.3; nearest false pair 0.823 / 23.6). Nothing is deleted — look-alikes get a shared `variant_group` and a `variant_role` (`primary` = most pixels, `ratio` = genuinely different shape >1.15× apart, `duplicate` = same shape fewer pixels), and the two consumers read that differently on purpose: **the web gallery** asks for `single`+`primary` and shows one tile per artwork (`?image=<id>` share links stay resolvable for every row, hidden or not), while **the Starscape tray app** also fetches the `ratio` rows and collapses each group itself — one url per artwork, picked by the smallest log-distance between the row's aspect and the monitor's, pixel count only as the tiebreak (`wallpaper-app/src/net.rs`, `collapse_variant_groups`). That is what the 21:9-vs-16:9 exception is FOR: on an ultrawide the 3840×1646 cut beats the 16:9 one even though the 16:9 one carries more pixels. Both consumers degrade safely if the migration has not landed yet — the gallery retries unfiltered on `42703`, the tray retries `LIST_PATH_LEGACY` on a 400. The crawler backfills signatures a few rows per crawl inside the existing decode budget and regroups only when something moved, so a steady state costs one indexed read.

**The `images` array is a MEDIA LIST in document order, not an editorial pick — and `images[0]` is the hero only by luck.** "Letter From The Chairman" (`21301`, 2026-08-27) shipped 8 images whose first three are a 3671×956 lower third (Chris Roberts in the left fifth, flat navy across the remaining 80%) and two 3840×114 `dividing-lines-*.webp` rules; the actual banner sat at index 3. Cover-cropped into a 16/9 tile the lower third paints its empty middle, so the card rendered as a blank panel while the RSI page showed a banner.

**The page's own `og:image` IS the editorial pick.** Every comm-link carries one — verified across `transmission`, `Comm-links` and Roadmap Roundup permalinks — always as `media.robertsspaceindustries.com/<id>/heap_thumb.jpg`, whose `cover` variant is a 2.33 ratio banner. So `resolveHeroImages` no longer scrapes it only as a last resort for entries with NO images: for the newest `HERO_OG_LOOKAHEAD` (12) entries it is fetched up front and **promoted to the front** of the media list (the rest still feeds the slideshow, the wallpaper capture and the image cache). Entries further down that have no image at all keep the historic fallback, bounded by `MAX_OG_FALLBACK`.

Cost is bounded three ways: the two capped target sets above, a shared `OG_PHASE_BUDGET_MS` wall clock (each fetch's own timeout is clamped to what is left of it), and a module-scope memo that survives between requests on a warm isolate — a comm-link's og:image never changes, so a hit is free and correct. Misses are memoized too, or a page with no usable tag is re-fetched forever; a fetch that ran out of budget is NOT memoized, because that is a timeout rather than a verdict about the page. Only ~8 KB into a ~34 KB page is needed, so `readHead` stops the body read at 64 KB and cancels the stream. Only RSI-hosted og urls are accepted (the page is untrusted).

The client hardens the same thing from the other side (`news-thumb.component.ts`): a candidate must be *artwork* (`h ≥ 140`, ratio ≤ 8 — rules and spacers are furniture, never a slide) and, to be the static title image, landscape within `1.2 … 3.0`. The upper bound is the half that was missing — "wide" used to be unconditionally good, which is how a 33:1 divider qualified. Candidates are measured strictly in order and ONE AT A TIME (the mounted one is the one being scanned), so nothing is downloaded speculatively.

## Fresh comm-links: RSI's own hub list (feedback #461)

The wiki mirror lags by days to weeks. On 2026-12-12 its newest permalink was `21431` (Nov 2) while RSI had published the whole Luminalia 2956 run and five weeks of TWISC, so the winter event with its gift calendar never reached Verse News. The one wiki entry that did arrive (`21463`, the Luminalia contest) carried a non-permalink `rsi_url` and was dropped as a promo.

`fetchCommLinks` now reads RSI's comm-link hub list (`POST /api/hub/getCommlinkItems`, two pages, parsed by `sc-events-sync/rsi-pages.ts` `parseHubItems`) next to the wiki list. Every hub article whose RSI id no wiki permalink covers joins the feed (`rsi-hub.ts` `hubSupplement`) with the hub title, the `channel_item_full` thumbnail and the card teaser as summary; its og:image is resolved like any other entry. The hub only knows a relative age ("2 days ago"), so those publish times are approximate; a wiki entry for the same id always wins. A hub failure degrades to the wiki list alone.

The hub list leaves the Patch-Notes channel out, so `fetchCommLinks` also reads RSI's server-rendered channel page `GET /en/patch-notes` (~50 KB, same `content-block2` markup, `parseHubItems` unchanged). Of its first three Patch-Notes permalinks, those whose RSI id the wiki or hub lack join the feed as `channel: 'patch'`, `source: 'patch-notes'` (`rsi-hub.ts` `patchNotesSupplement`), so a patch that went LIVE today brings its key art (og:image promoted like any other entry) before the wiki mirror catches up (feedback #501). The Verse hub's Patches tile reads that art through a client fallback chain (`briefing-hub.ts` `patchImages`): the LIVE line's own notes → a news post naming the line ("Alpha 5.0 will be moving to LIVE …", LIVE posts and articles first) → the earlier lines' art; an image that fails to load hands over to the next link.

## Reward signal (feedback #461)

Every editorial item gets `reward: 'ingame' | 'account' | 'both'` when it hands out free items (`reward-signal.ts`): `ingame` = gift boxes and presents in game, red envelopes, event/mission rewards; `account` = Twitch Drops, redeemable codes, referral bonuses, contest prizes, free pledge/hangar items and the website gift calendar ("a new gift to unwrap each day", "daily … surprise", web hangar — feedback #462). Wiki entries are classified on the whole English body. Hub items (fresh comm-links the wiki has not mirrored yet) are classified on title + teaser + the article page's own `og:description` + the article body (page → `htmlUrl` → `/alexandria/` body, the path `sc-events-sync` reads), fetched once per article and warm instance under a 4 s budget; only the verdict is memoised. Videos use title + teaser. Spectrum threads never carry a reward (server and client mirror): an Announcements thread is the discussion over an article, the badge belongs to the comm-link (feedback #464). A Spectrum thread whose title or head before the first `:` / ` - ` equals a comm-link's title or head within 7 days is dropped from the feed as that comm-link's duplicate (`spectrum-dedupe.ts`; "Luminalia 2956: Celebrate the Glow Festival With Us!" vs. "Luminalia 2956 - Glow & Behold"). Known reward titles are joined with the text verdict, not only a fallback: Luminalia = `both` (in-game gift boxes + the website calendar, every year since 2951), Red Festival and RSI Discovery Month = `ingame`, contests / referral bonuses = `account`; a Twitch Drops title is always `account` only (its "in-game item" is claimed to the account). Sales (store bundle, ship sale, warbond, subscriber promotions) and weekly round-ups (TWISC, monthly report, roadmap roundup) are never flagged — a pledge-store sale is not a reward. The feed is rebuilt on every fetch (2 min memo) and `news_cache` stores no reward, so a rule change needs no backfill, only the function deploy. The client mirror `src/app/news/news-rewards.ts` (keep in sync) is joined with the server verdict (it only ever adds a half), fills a cached feed from before the field and marks timeline events from their name + summary, joined with the reward posts that name them. The kind stays in the data only; readers see the tags below. A reward post gets a 1.25× stage lift (`REWARD_STAGE_BOOST`).

### Tags: Ingame, Belohnung, Pledge-Store (feedback #535)

`src/app/news/news-tags.ts` decides, `sc-reward-badge` draws, on every surface (hub rows, cards, stage, detail view, event cards):

- **Belohnung** (gift): free items, one wording wherever they land. No account / in-game variants.
- **Ingame** (gamepad): something to do in the game itself. An event wears it when it is played in the game (`isIngameEvent`, `event-venue.ts`), a post only when it also carries an in-game reward. A known family overrules the text: Luminalia's calendar gives in-game items but is opened on the website, so no "Ingame".
- **Pledge-Store** (price tag): a paid offer, never a reward.

There is no counter-tag: "Online", "Stream" and the neutral "Event" are gone, the missing "Ingame" says it. A showcase you only watch (CitizenCon) therefore wears nothing, or "Belohnung" when it has Drops.

### A reward stays in the news while it runs (feedback #535)

`reward-window.ts` reads the first plausible date range of a reward post (teaser, og:description, body) with the event matcher's date parser and the feed carries it as `rewardWindow: { start, end }` (UTC days, inclusive; absent when the post names none). The Verse hub (`hubEntries`) ranks such a post like a running event until its last day and shows "Läuft · bis …"; events and running rewards share two of the four rows and keep them on a day with many fresh posts. An event and the post it links to are one row. A hub-sourced reward post takes the article's og:description as its summary, because the list teaser ("Let the ceremonial lamps burn bright.") hides what there is to get.

## Primary for patch notes: Spectrum forum 190048

- Endpoint: `POST https://robertsspaceindustries.com/api/spectrum/forum/channel/threads`
  with `{ channel_id: 190048, page, sort: 'newest' }` and header `X-Tavern-Id: 1`.
- `X-Tavern-Id` is the **community** id (1 = Star Citizen), not the channel — the
  same value for the Announcements forum (`channel_id` 1) and this one.
- Channel 190048 is the SC "Patch Notes" forum and is where RSI publishes
  **everything**: the LIVE release notes, every PTU/Evocati wave, the point
  releases (4.8.1, 4.8.2) and the rolling "Hotfix Central" threads.

None of that reaches the Comm-Link wiki API. Before feedback 44e90e30 the `patch`
channel was fed only by comm-links whose *series* string happened to contain
"patch"/"release"/"hotfix" — in practice near-zero, so 4.9 and its hotfixes never
appeared at all while RSI's own site had them.

`fetchPatchNotes` reads two pages (~100 threads ≈ the last half-dozen patch
lines, back roughly nine months) and dedupes by thread id: **pinned threads are
repeated at the top of every page**, so without that the current release notes
would appear once per page fetched.

These threads carry no `media_preview` and we do not ask for one
(`mapSpectrumThread` `withImage: false`) — so patch notes cost nothing in the
image cache, the wallpaper crawl, or storage. The client renders the channel
placeholder.

`time_modified` looks like an "edited at" but tracks the **last reply** (it moves
in lockstep with `replies_count`), so it is deliberately not surfaced: an
"updated 2 days ago" badge would mean "someone commented", not "there are new
notes". A LIVE hotfix thread announces its own updates in its title instead
("Hotfix Central (Updated 7.30.2026)").

### Grouping is client-side and data-derived

`src/app/news/patch-notes.ts` parses the version out of each title and groups by
**main patch line** (first two segments), newest line first, entries newest first
inside a line — the shape feedback 44e90e30 asked for. Nothing is keyed off a
list of known versions, so 4.10 and 5.0 group themselves.

Two traps the parser exists to avoid:

1. **Numeric ordering.** `4.10` sorts ABOVE `4.9`. Segments are compared as
   numbers; a string compare puts 4.10 below 4.9.
2. **Dates and build numbers in titles.** `(Updated 7.30.2026)` would otherwise
   open a patch line "7.30", and `12358556` is a build number, not a version. The
   version is read from the `Alpha <x.y[.z]>` anchor first, and the generic
   fallback rejects any token adjacent to more digits or dots.

Patch notes are excluded from the time buckets (`Heute / Diese Woche / Älter`) in
every channel view — they own their own section, and the `patch` filter chip
narrows the page down to it.

### "When is the next patch?" has exactly one answer

`computeNextPatch()` in `src/app/news/patch-stats.ts` is the only place that
dates the next MAIN patch. Everything that shows the answer renders it:

| Surface | Route | What it renders |
| --- | --- | --- |
| "Aktuell im Verse" card (`buildVerdict`) | `/verse/news` | the sentence and its basis caption |
| Monitor panel (`sc-patch-monitor`) | `/verse/patches` | the headline date, the distance and the rail's goal marker |
| Forecast table, `live` row | `/verse/patches` (charts carousel) | the projected date |

The rule, in order:

1. a main **line** already sits in a test ring → its first test build plus the
   median lead time (that build demonstrably exists, so it beats the rhythm);
2. otherwise → the live line's release plus the median **line** cadence.

Both branches are **line-level**. That is the whole point: a version-level read
counts `4.10.1`'s PTU thread as "the next build", which is true and is not the
next main patch — and it is exactly how the card came to print "nächster
Hauptpatch in 20 Tagen" while the monitor panel two clicks away said "14. Okt.,
in ~6 Wochen" (feedback ae9f8cba, 2026-09-06). Sub-patch questions keep their
own version-level series in the `subPatch` / `ptuSubPatch` forecast rows.

Two details that also have to stay shared, or the surfaces read as two claims
about one date:

- **the phrasing bucket** — `nextPatchDistance()` decides days vs weeks
  (day-exact inside a fortnight, `~n Wochen` beyond it);
- **the basis caption** — `NextPatchEstimate.basis` says which measurement
  produced the number, so the card stops captioning a lead-time projection
  "Schätzung aus der bisherigen Patch-Kadenz".

There is deliberately **no announced-date branch**: RSI publishes no release
dates and the roadmap payload carries a quarter (`Q3 2026`), never a day. An
announced date would outrank both branches if a source for one ever appeared.

`src/app/news/next-patch.spec.ts` pins the invariant by rendering both surfaces
against one feed and comparing what they say.

### The build in the PTU: estimate + announced deployment (feedback #317)

A point release in the test ring (4.10.3 while 4.10.2 is live) is NOT the next
main patch, so the monitor never dated it. `sc-ptu-release` on `/verse/patches`
answers it with two separate values, never blended:

- **our estimate** — `computeTestBuildRelease()` (`patch-stats.ts`): the open
  test build (`openPtuBuild`, generic — whatever is the immediate next
  release) plus the median time a *version* took from its first test build to
  its first LIVE note (`4.10.0` and `4.10` count as one build);
- **the official date** — the one first-party date RSI does publish: a LIVE
  deployment scheduled on the status site. `fetch-verse-news` reads the cState
  issue index (`status.robertsspaceindustries.com/issues/index.json`) and
  returns `deployment: { title, at, url } | null` — the earliest unresolved
  issue titled like "Live Deployment"/"Release" (PTU/Evocati/preview windows
  excluded) that started at most 12 h ago (`scheduled-deployment.ts`, node
  tests). Null → "Noch kein offizielles Datum" plus a link to the status site.
  The issue does not name a version; while a PTU build is open, the next LIVE
  deployment is that build.

## Patch CONTENT: `rsi-roadmap` edge function (feedback 961ab0a5)

Everything above gives the patch board patch note **titles**. The `rsi-roadmap`
function is where the board gets what a patch actually *contains* — the planned
scope from RSI's roadmap and the published bullet points from the note itself.
Two upstream sources, one function, one cache table (`public.rsi_patch_cache`),
because they are one feature. The client never talks to RSI.

### Roadmap "Release View"

- Endpoint: `GET https://robertsspaceindustries.com/api/roadmap/v1/boards/1`
- Public, unauthenticated, no cookie/token, no Cloudflare challenge.
  **Verified 2026-08-23: 200, 820,799 bytes.** Envelope is
  `{success, code, msg, data}`; `data.releases[]` holds 39 releases back to
  Alpha 3.1 with their cards, `data.categories[]` the discipline id→name map
  (AI, Characters, Core Tech, Gameplay, Locations, Missions and Events, Ships and
  Vehicles, Weapons and Items).
- The parser (`functions/rsi-roadmap/roadmap.ts`) keeps only the current and the
  next release plus a two-name footnote: **820,799 bytes in, 10,316 bytes out.**

Three traps it exists to avoid:

1. **`releases[].released` is a dead field.** The live 4.9 release reports
   `released: 0` alongside `status: "Released"`; only pre-4.x rows still set the
   integer. Read `status` (`Released` / `Committed` / `Tentative`) and nothing
   else — a `released`-based filter shows an empty "current patch".
2. **Board order is ascending, so the current patch is at the TAIL.** `order` is
   authoritative and the array is not guaranteed sorted. Which release is *live*
   is read primarily from the hand-maintained status line in
   `data.description` (`Live Version: 4.9.0 … ▪ PTU Version: Alpha 4.10 12442953`)
   and only then from "last release with status Released".
3. **`releases[].description` is not a date.** `"Q3 2026"` for what is coming,
   `"December 23rd, 2021"` for what shipped. Rendered verbatim, never parsed.

Thumbnails are absolute on modern cards and relative (`/media/…`) on 2018-era
ones, so they are resolved against the RSI base and then **host-allowlisted
against the app's CSP `img-src`** (`ALLOWED_IMAGE_HOSTS` in `roadmap.ts`) — a url
outside it would only be blocked later, in the browser.

The Progress Tracker GraphQL endpoint is deliberately unused: it masks every
error into an identical `CFUException` (including "no such field"), so an
operation there cannot be probed or version-checked from outside.

### Patch-note bodies (Spectrum thread content)

- Endpoint: `POST https://robertsspaceindustries.com/api/spectrum/forum/thread/nested`
  with `{ slug, channel_id: "190048", sort: "votes", page: 1 }` and header
  `X-Tavern-Id: 1` — the same community id as the list endpoint above.
  **Verified 2026-08-23: 200, ~126–170 KB per thread.**
- The `slug` is the last path segment of the permalink the feed already carries
  (`…/forum/190048/thread/<slug>`), so no extra lookup is needed.
- The body is Draft.js under `data.content_blocks[] → {type:'text',
  data:{blocks, entityMap}}`. `entityMap` arrives as an **array**, not the
  spec's object; both forms are read.

Block types are not consistent between notes, which is the whole difficulty:

| note | `header-one` | `blockquote` | `unordered-list-item` | `unstyled` |
|---|---|---|---|---|
| 4.9 LIVE Release Notes | 4 | 5 | 5 | 24 |
| 4.10 PTU RC1 Patch Notes | 2 | 0 | 28 | 6 |

`header-one` → heading, `blockquote` → sub-heading, `*-list-item` → bullet. An
`unstyled` line is prose *unless* it carries a whole-line BOLD range (4.10 PTU
writes every section label that way and has no heading block below the title) or
starts with a hand-typed bullet glyph. Neither rescue is universal — 4.9 LIVE's
"Important Build Info" has no style range and stays prose — so both sit on top of
the block type rather than replacing it. A miss costs a line its label, never the
line itself. Measured output: 170 KB thread → 4.6 KB outline, 28 bullets.

Images and embeds inside a note are **not** read. A patch note's meaning is in
its text, and pulling images in here would drag this function into the image
pipeline that has repeatedly taken `fetch-verse-news` down (546 OOM).

### Load shape

The roadmap is one document per visit. Outlines are per note and lazy: the board
seeds the newest note per channel and fetches the rest when a row is expanded.
`RoadmapService.SLUGS_PER_REQUEST` (5) is deliberately equal to the function's
`MAX_UPSTREAM_FETCHES` — a slug the function declines to fetch is
indistinguishable from a note with no contents, so the client never asks for more
than the server will fetch. The two constants must move together. At most two
outline requests are in flight at once, which is what keeps "expand every note"
from putting a hundred concurrent Spectrum fetches on RSI.

## Secondary: RSI status RSS

- Endpoint: `https://status.robertsspaceindustries.com/index.xml`
- Format: RSS XML — parsed inline with a lightweight `matchAll` regex.
- Returns recent service updates (maintenance windows, incidents).
- Mapped into `VerseFeed.status.services` and an `overall` heuristic.

> The stability sampler reads the richer `issues/index.json` (severity, resolvedAt, full
> history) instead of the RSS — see `patch-stability.md`. Candidate for replacing the RSS
> parse here too.

## Tertiary (fallback, not yet wired up)

- Official RSI Comm-Link RSS: `https://robertsspaceindustries.com/en/comm-link/rss` — historically flaky after RSI redesigns. Keep in mind as a fallback if Star-Citizen-Wiki API ever goes dark.
- `leonick.se/feeds/rsi/atom` — community-maintained Atom feed. Same idea as above.
- `scghosts.org` — news aggregator with its own feed.

## Schema mapping

```ts
interface VerseNewsItem {
  id: string;
  title: string;
  url: string;
  publishedAt: string;     // ISO
  channel: 'comm-link' | 'spectrum' | 'status' | 'patch' | 'youtube';
  summary?: string;
  thumbnail?: string;
  images?: string[];
  category?: string;       // series name
  source: 'comm-link' | 'patch-notes' | 'spectrum' | 'youtube' | 'status';
  reward?: 'ingame' | 'account' | 'both';
  rewardWindow?: { start: string; end: string };
}
```

If the Comm-Link API returns a relative `url`, the proxy prepends `https://robertsspaceindustries.com`.

## Video retention (feedback e7082310)

Videos are the one channel with a hard age limit: **rolling 31 days** (today +
this week + this month), defined once in `video-retention.ts` and mirrored by
`VIDEO_RETENTION_DAYS` / `pruneExpiredVideos` in `src/app/news/news.service.ts`.
Reason is storage, not editorial: every kept video keeps a thumbnail in the
`news-images` bucket, which is the project's scarcest online resource.

Three places enforce it:

1. `fetchYouTube` drops aged-out entries **before** `captureWallpapers` /
   `cacheImages` run, so an expired clip never reaches storage at all.
2. `enforceVideoRetention` (end of the request, best-effort) stamps
   `verse_image_cache.video_published_at` for the thumbnails of the videos it
   just served, then deletes the stamped rows whose date left the window —
   together with their storage objects, enumerated via `storage.list(<hash>)`
   rather than assumed file names. Objects are removed first; the row is the
   only handle on them, so it is deleted only after the bytes are gone.
3. The client re-applies the cut on every payload — the service worker can
   serve a far older cached feed offline, whose thumbnails no longer exist.

`video_published_at IS NULL` means "not a video image": comm-link/patch artwork
and rows cached before this shipped. `< cutoff` never matches NULL, so article
art is structurally out of the sweep's reach. The legacy untagged video rows
are a bounded one-time residue (~30 KB YouTube thumbnails each); rows still in
the feed get tagged on the next run.

Not done on purpose: skipping the `news-images` cache for `i.ytimg.com` urls
entirely. YouTube's CDN has no referer/expiry problem, so caching those thumbs
buys nothing — but that is a change to the shared cache path, tracked separately.

**`*.ytimg.com` must stay in the CSP either way.** The mirror only downloads a
handful of images per run, so a freshly published video always reaches the
client as a raw `i<n>.ytimg.com` url for a while — and until 2026-08-30 that
host was in no directive, so the browser blocked it and the card showed an
empty tile that never recovered (waiting does not help; only the mirror catching
up does). It is granted in **both** `img-src` and `connect-src`: ngsw re-issues
every subresource inside the worker, where only `connect-src` applies. Dropping
the cache for these urls would make the CSP grant the *only* thing standing
between a new video and a blank thumbnail — so that grant is a precondition of
the change above, not an alternative to it.

## YouTube thumbnail resolution

The RSS feed only lists `hqdefault.jpg` (480×360, black bars baked in → 480×270
of picture), which the 21:9 news stage upscaled into a smear. `fetchYouTube`
HEAD-probes `maxresdefault.jpg` (1280×720, full-bleed) per retained video and
swaps it in on a 200 (`youtube-thumb.ts`). Never try-and-fall-back on the
client: a missing maxres answers 404 with a 120×90 grey placeholder body that
an `<img>` renders without firing `error`.

## Caching strategy

- Edge function: `Cache-Control: public, max-age=300, s-maxage=900` — Supabase CDN caches for 15 min.
- Angular service worker: data-group `verse-news` with `maxAge: 15m`, strategy `freshness` (try network, fall back to cache).
- Result: a fresh page hit shows news within 15 min of the source publishing, even when offline.

## Star Citizen events timeline: `sc-events-sync`

VC-Web owns the event timeline (`public.sc_events`). `sc-events-sync` (pg_cron, every 6 h at :17) matches
Star Citizen Wiki comm-links against the known event families and upserts through the service-role-only
`sc_events_upsert_scraped()` (never touches locked rows, never downgrades confirmed, never deletes). The desktop
app reads `rpc/sc_events_feed` (authenticated only) and `sc_events_health()`. Migration `20261016120000` is
older than `20261016125100`: on an environment that already applied the later one, `db push` needs `--include-all`.

The wiki API drops out for seconds at a time (404 on every page, feedback #559): each page gets three attempts with
pauses of 2 s and 8 s, all pages together at most 45 s (`page-retry.ts`). Only a longer outage answers 502 `source_unusable`.

### Side posts never stand for the event (feedback #535)

"Twitch Drops: Luminalia 2956" names the family and has a date range, so it competed with "Luminalia 2956 - Glow & Behold" (the gift calendar) for the one Luminalia row. The matcher clamps publish dates by id, both ended up with the same one, and the higher id won the tie: the row linked to the Drops and ran until January 2 instead of December 22. `isSidePost` (Drops, contest, giveaway, referral, bundle, warbond, ship sale; title or permalink slug) now ranks such a post below every other source. It still fills an estimated row while nothing better exists, and the event's own post corrects a row filed from a side post whatever the dates say. A row that gets another post has its picture looked up again in the same run.

### RSI's own pages: fresh dates and the official picture (feedback #400)

**The wiki mirror lags.** On 2026-11-23 its newest comm-link was `21431` (Nov 2) while RSI had published the
whole IAE 2956 run (`21386`–`21462`): `iae-2956` stayed `estimated` 11-20..12-03 although RSI said Nov 13–27, and
no picture of it could be found. Ids are not a freshness signal either — `21389` (Countdown) is older than the
mirror's newest id and still missing from it. So `sc-events-sync` also reads RSI directly (`rsi-pages.ts`, pure,
node tests):

1. **Hub list** — `POST https://robertsspaceindustries.com/api/hub/getCommlinkItems`
   `{channel:'',series:'',type:'',text:'',sort:'publish_new',page}` → `{success, data: "<html>"}`, 20 posts a
   page as `<a class="content-block2" href="/comm-link/<ch>/<id>-<slug>">` with title, `channel_item_full`
   thumbnail and a relative age ("2 weeks ago" → approximate `publishedAt`). 4 pages per run.
2. **Article page** — server-renders only meta tags plus `data-platform-client-props`, whose
   `content.htmlUrl` points at the body (`/alexandria/html/…`). og:image = the editorial hero.
3. **Article body** — plain HTML: the text (dates for the matcher) and every picture as signed
   `/i/<sha1>/<token>/<file>` paths, each in several crops (`resize(3000,…)`, a portrait cut, a 4 px blur) plus
   the untouched original; `articleImages` keeps one url per file, the original first.

Event-titled hub posts the mirror lacks (up to 8) are read and matched like mirror posts. Then every running or
upcoming row (−7 … +120 days) gets `sc_events.extra.image = { url, kind, from }`: the edition's posts (family +
in-game year in the title; own post first, then titles with schedule/free fly, countdown/save the date, about)
are read until one carries a picture whose **file name** says schedule/calendar/line-up
(`iae2956-schedule-16x9-72dpi.jpg` sits in "Countdown To IAE 2956", not in the schedule post itself) —
`kind: 'schedule'`; none → the own post's og:image, `kind: 'hero'`. `kind: 'admin'` is never replaced, a locked
row only gets a picture when it has none, a row is re-checked at most every 20 h (`extra.image_checked_at`).
Budget: 10 article reads for pictures, one 70 s wall clock for all RSI requests; an RSI failure lands in the
run's `error`, never degrades it. No migration: `extra` already exists and is readable to signed-in users.

The teaser (`sc-events-teaser`) shows the picture on the event's card as its own anchor to the full-size file
(`news:event_open` with `target: 'image'`); a `schedule` spans the whole row and is shown uncropped.

## In-game events in Verse News and the hub (feedback #389)

No new upstream: both halves come from data the app already has.

- **The "Events" chip** in the stream is a topic, not a source: a comm-link,
  video or Spectrum post counts when its title names an event
  (`isEventNews`, `src/app/news/news-events.ts`). The family patterns mirror
  `FAMILIES` in `supabase/functions/sc-events-sync/matcher.ts` — keep the two
  in sync — plus the dynamic scenarios the timeline carries no family for
  (XenoThreat, Siege of Orison, …), the plain word "event", and every name in
  the timeline with its year stripped (so a hand-curated event finds its
  posts). Roadmap Roundups, Monthly Reports and patch notes never count.
- **The "In-game" chip** (`?filter=ingame`) holds the posts that wear the Ingame tag (`newsTags`), so it is
  not the "Events" chip: Luminalia is an event, but its calendar is opened on the website. Sorted like
  the rewards below.
- **The "Rewards" chip** (`?filter=rewards`) holds every post `itemReward` marks, the ones still in
  their `rewardWindow` first (ending soonest on top), the hero included. `sc-reward-run` says on the
  card and in both detail views whether a reward runs, is still to come or has ended (`rewardRun`),
  because a finished gift calendar otherwise looks like a running one.
- **The teasers** (`sc-events-teaser`) read `public.sc_events` directly
  (`VerseEventsService`, hidden and cancelled rows excluded; duplicate rows of
  one edition folded by `dedupeEvents`): `news_top` above the stream,
  `news_bottom` under it (the upcoming calendar, 120-day horizon), `hub` under
  the three hub columns. `news_top` and `hub` pick by `topEvents` (running
  first, a free-item / free-fly event leading; then what starts within 30
  days; else only the next *confirmed* event). Since #513 `news_top` is a
  dismissible notice in the shared `sc-news-notice` frame (with the ships
  notice); the dismissal is stored per event set + phase
  (`eventSetSignature`, key `verse-companion.events-notice.dismissed`), so a
  new or starting event brings it back.
  The table is readable for signed-in users only (RLS), so the teaser loads
  only with a user and renders nothing signed out. A row links to its RSI
  comm-link when the timeline knows one; the head links to
  `/verse/news?filter=events`, which selects the chip.
- Dates are UTC days (`start_date` / `end_date`), end day inclusive; an
  `estimated` row says so next to its date.
