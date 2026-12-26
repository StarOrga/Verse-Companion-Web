# Verse Companion — Hangar Import (Chrome MV3 extension)

Imports the ship list from the user's **own** RSI hangar page into
[Verse Companion](https://versecompanion-alpha.vercel.app).

The web app cannot read robertsspaceindustries.com itself — the same-origin
policy and RSI's lack of a public hangar API make server- or browser-side
scraping impossible. A browser extension is the only place where the page the
user is *already looking at* can be read, which is exactly what this does.

## Design constraints

- **No bundler, no npm dependencies.** Plain ES modules and one manifest. The
  whole extension is reviewable by reading five files.
- **No new backend surface.** No edge function, no service-role key, no RLS
  policy, no token. The extension never talks to a Supabase or Companion
  server; the web app writes the ships with the user's own existing session.
- **Minimal permissions.** `storage` plus host permissions scoped to
  `robertsspaceindustries.com/…/account/pledges*` and the two Companion
  origins. No `tabs`, no `scripting`, no `<all_urls>`, no background worker.

## Files

| File | Role |
| --- | --- |
| `manifest.json` | MV3 manifest — permissions, content-script matches |
| `src/lib/hangar-core.js` | Pure logic: DOM parsing, fingerprint, nudge policy, payload shape. No `chrome.*`, no network. Unit-tested by the web app's Karma suite (`src/app/hangar/rsi-hangar-core.spec.ts`) |
| `src/lib/hangar-core.d.ts` | Type surface for the TypeScript test |
| `src/content/rsi-hangar.js` | Runs on the RSI hangar page: login check, crawl, offer banner, handover |
| `src/content/companion-bridge.js` | Runs on the Companion origin: hands the payload to the page via `postMessage`, records the commit |
| `src/popup/*` | Status, privacy notice, "offer again", "forget stored data" |
| `_locales/{en,de}` | All user-facing strings (`chrome.i18n`) |

## Handover flow

```
RSI hangar page                     chrome.storage.local            Companion tab
──────────────────                  ────────────────────            ─────────────
parse ship names  ──┐
fingerprint         │
nudge decision      │
[user clicks Import]├──► pendingImport ─────────────────────► companion-bridge
window.open(/hq/hangar/import)                                        │ postMessage
                                                                   ▼
                                                          Angular review screen
                                                          [user confirms]
                    ◄──── nudgeState.lastImport ◄──────── committed(fingerprint)
```

No credential, cookie or token is read at any point, and nothing leaves the
browser. The payload contains ship names and the pledge label they came from —
nothing else.

The click opens the review tab directly when the ship list was already read on
this page load. When the pledge pages have to be crawled first, the browser may
no longer count the click and would block the tab, so the banner then shows a
link to click instead.

## The update nudge

The "don't nag me ten times a day" rule lives in `shouldOfferImport()`:

1. Hash the fleet into a stable fingerprint (FNV-1a over the sorted
   `shipName#count` list).
2. Offer the import when the fleet has **never** been imported, or when the
   fingerprint **differs** from the last imported one.
3. Stay silent when the fingerprint is unchanged — an untouched hangar never
   asks again.
4. A "Not now" suppresses **that exact fingerprint** for 7 days. Buy a ship the
   next day and the fingerprint changes, so the offer returns immediately;
   change nothing and it stays quiet.

The popup can always re-open an offer that was dismissed, so the cooldown can
never lock a user out.

Page crawling is throttled: the pledge pages are re-read at most every 15
minutes, and only the fingerprint plus the ship count are persisted between
visits — never the ship list itself.

## Install (developer mode)

Until the Chrome Web Store review is done:

1. `chrome://extensions` → enable **Developer mode**.
2. **Load unpacked** → select this `browser-extension/` directory (from a
   checkout), or the `sc-hangar-extension/` folder unpacked from the released
   zip (see below).
3. Open <https://robertsspaceindustries.com/en/account/pledges> while signed in.

Also documented in-app at `/apps/extension`.

## Release / packaging

End users download a packaged zip that is *only* the extension — never a
repository archive. `.github/workflows/browser-extension-build.yml` zips this
folder verbatim into a single top-level `sc-hangar-extension/` directory and
publishes it to the public binaries-mirror repo behind a **moving tag**:

```
https://github.com/StarOrga/Verse-Companion-Binaries
  └── releases/tag/browser-extension-latest
        ├── sc-hangar-extension.zip            ← the fixed URL /apps/extension links
        └── sc-hangar-extension-<version>.zip  ← same build, version history
```

- **Trigger:** every push to `main` that touches `browser-extension/**` (plus
  `workflow_dispatch`). Merging a change here republishes the asset; the
  download URL is version-less and therefore never goes stale.
- **On a PR** the workflow only packages and uploads a workflow artefact, so
  packaging is gated before merge but nothing is published.
- **Credential:** `BINARIES_RELEASE_TOKEN` — the same fine-grained PAT (Contents
  R/W on the mirror repo only) that the wallpaper-app and data-uploader releases
  use. No token lives in this repo or in the web bundle.
- The zip is a byte-for-byte copy of this folder, so the download can be diffed
  against the public source. Bump `manifest.json` → `version` when the released
  behaviour changes; the versioned asset name follows it.

### Local development against a dev server

`http://127.0.0.1:4200` is deliberately **not** in the manifest. To test the
handover locally, add `"http://127.0.0.1:4200/*"` to `host_permissions`, to the
companion content-script `matches`, and to `COMPANION_ORIGINS` in
`hangar-core.js` — and do not commit that.

## Selector drift

RSI's hangar markup is not a contract. `parseHangarDocument()` is deliberately
tolerant (multiple selector candidates, allow-list of ship item kinds) and
drops anything it is unsure about. Combined with the per-row confirm screen in
the web app, a broken selector degrades to "fewer ships offered", never to
"wrong data imported". If RSI reshuffles the page, update
`PLEDGE_ROW_SELECTORS` / `ITEM_LIST_SELECTORS` and the spec fixtures.
