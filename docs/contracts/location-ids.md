# Contract: place ids (`codex_locations` and the desktop app)

Two id systems name the same place:

| Where | Id | Example |
| --- | --- | --- |
| `codex_locations.id`, written by the Data Uploader | DataCore `StarMapObject` record name | `Stanton4a` |
| Desktop app catalog, saved targets and spots | slug | `stanton.calliope` |

**The slug stays the id in the app.** Users store it, so it never changes. The app keeps the map `slug -> record name` in `modules/shared/verse-nav/data/location-id-map.json` (Verse-Companion-App) and applies it when it reads mirrored rows with `source = data-uploader` (`game-data-locations.js`). This replaces the one-time conversion of stored places named in the 2026-11-21 decision on #1196: nothing stored has to be converted.

## What the app does with a row

- Mapped, with a position of its own: the bundled place moves to it. Id, name, rotation, orbital-marker radius and aliases stay the app's, so third-party values (Valalol, SC Wiki) do not have to travel in the row.
- Position borrowed from a host (`attributes.positionFrom`): ignored.
- Not mapped: added under its record name when it has its own position, no bundled place in that system has the same name, and its type is outpost, station, asteroid, comm-array, clinic, city, jumppoint or lagrange.
- A bundled place without a row stays. Game data lacks 250 of them by name (clinics inside stations, derelict outposts, the QV stations).

## Turning the upload on

Apps up to v0.116.1 replace their whole catalog with the rows: saved places would point at ids that no longer exist, and planets would lose their rotation. So `uploadLocationsEnabled()` (`data-uploader/src/main/catalog-bridge.ts`) is switched on only after an app release with the merge has reached the users.

One in-game check is also open: the game files place the Stanton Lagrange stations 1 to 13 Mm away from the bundled positions (`.claude/deep-knowledge/p4k-format.md`, "Verse locations"). Compare one `/showlocation` at such a station before switching.

Checked against LIVE 4.10 (2026-12-10): 478 places mapped, 211 new (182 asteroid bases, 18 Lagrange points, 11 outposts), no bundled place lost its coordinates.
