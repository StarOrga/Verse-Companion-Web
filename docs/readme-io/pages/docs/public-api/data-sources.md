---
title: Data Sources & Community APIs
excerpt: What the Verse Companion API serves, what it deliberately does not, and the community APIs to use for the rest.
---

The Verse Companion Public API serves **only data Verse Companion produces
itself**: values extracted from the game files (ships, components, keybinds),
patch channel detection and the aggregated news feed. It never re-serves data
that another community project collects and publishes.

That is deliberate. The projects below do the hard work of collecting their
data; they deserve your traffic, your attribution and your feedback, and their
API always has the freshest copy. If your tool needs their data, call them
directly.

## Community APIs

| Project | What it offers | API |
|---|---|---|
| **UEX** | Commodity prices, trade routes, refinery yields, item prices, crowd-sourced terminal data | [uexcorp.space/api](https://uexcorp.space/api) |
| **Star Citizen Wiki API** | Ships, vehicles, items, Comm-Links, galactapedia | [api.star-citizen.wiki](https://api.star-citizen.wiki) · [source on GitHub](https://github.com/StarCitizenWiki/API) |
| **Star Citizen Wiki (starcitizen.tools)** | The community wiki, readable over its MediaWiki API | [starcitizen.tools/Star_Citizen:API](https://starcitizen.tools/Star_Citizen:API) |
| **FleetYards** | Ship database, fleets, hangars | [fleetyards.net](https://fleetyards.net) |

Verse Companion itself uses UEX for the commodity prices shown in the app, through
a server-side proxy. Those prices are **not** part of this API — use UEX.

Each project sets its own terms, rate limits and attribution rules. Read them
before you build on it.

## What this API serves

| Data | Source | Scope |
|---|---|---|
| Ships, components | extracted from the game files by Verse Companion | `ships:read`, `components:read` |
| Keybinds | the game's default profile plus categories curated by Verse Companion | `keybinds:read` |
| Patch versions | Verse Companion's channel detection | `patch:read` |
| News | links to RSI Comm-Links, patch notes and videos (titles, URLs, thumbnails — the articles stay on their sites) | `news:read` |

Missing something that is Verse Companion's own data? Ask on the
[Support](doc:support) page.
