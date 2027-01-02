# Changelog

All notable changes to SC Companion are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.332.17] - 2027-01-02

### Fixed
- Ship page: remote turrets are counted and grouped by what they are; the Idris-M shows its 4 remote turrets, with point defence and camera turrets in rows of their own. Changing or resetting a weapon in a grouped row reaches every turret of it. → /codex/ship/AEGS_Idris_M

## [0.332.16] - 2027-01-02

### Changed
- Files: translations and 3D uploads need far fewer reads from the file storage, in preparation for the move to Backblaze. Nothing switches yet.
- Data Uploader 0.93.0: sends model lists and ship drawings together with the confirmation, so the server need not read them back.

## [0.332.15] - 2027-01-02

### Added
- Ship page: descriptions the game ships without your language now appear translated in the wording of the game texts, for signed-in users; German covers almost every ship. → /codex?kind=ship

## [0.332.14] - 2027-01-02

### Fixed
- Ship package upload: a short outage of the storage usage check no longer stops the upload, it is asked a second time; repeated refusals are reported to the team.

## [0.332.13] - 2027-01-02

### Fixed
- Feedback box: closing it while a picture, a page screenshot or a saved draft is still loading no longer causes an error. → /

## [0.332.12] - 2027-01-02

### Fixed
- Error reports: the browser's harmless "ResizeObserver loop" notice is no longer sent as an app error.

## [0.332.11] - 2027-01-01

### Fixed
- Opera: planets, projections and fireworks run with lighter graphics, in Opera only, and the settings say so; other browsers keep the full picture, also in energy saver mode. → /settings

## [0.332.10] - 2027-01-01

### Fixed
- HQ: the planet stays zoomed in behind the star chart and no longer pops in and out; leaving the HQ first zooms out, then glides across space to the next page. → /hq

## [0.332.9] - 2027-01-01

### Fixed
- Feedback panel: a team member's topic that needs no release says so and can be declined on its card, and the list of running topics no longer reads as if they were not submitted yet. → /

## [0.332.8] - 2027-01-01

### Fixed
- Codex: "new ships in 5.0" counts only ships that are really new; updated ships get their own line, and the number, the chips and the list behind them show the same ships. → /codex

## [0.332.7] - 2027-01-01

### Changed
- The Verse, the Codex with HQ and the new page frame are out of beta: everyone sees them now, without a switch. New areas start in beta again. → /verse

## [0.332.6] - 2027-01-01

### Added
- Verse: "Show only the fireworks" in the fireworks window hides everything except planets, stations and the window itself. Escape or the same button brings the page back. → /verse

## [0.332.5] - 2027-01-01

### Changed
- Verse: on 1 January the fireworks never pause and the planet is much fuller. A new amount slider in the fireworks window goes from 0 to 500 %. → /verse

## [0.332.4] - 2026-12-31

### Changed
- Animations on the start page keep running while the page can be seen, also on a second monitor or half behind another window. A new setting stops them while you are not active here. → /settings

## [0.332.3] - 2026-12-31

### Changed
- Beta feedback panel: the topic title alone leads to its place, with a small arrow and a soft hover instead of underlined lines; the extra link line under it is gone.

## [0.332.2] - 2026-12-31

### Added
- Files: uploads, news images and the nightly backup can use Backblaze; each server function has a daily share of its calls. Nothing switches yet.

## [0.332.1] - 2026-12-31

### Added
- Classic feedback panel: the title of an opened topic and a "Go there" link under it lead to the place the topic is about and make it blink, as in the beta panel; in the list the link stands under the row.

## [0.332.0] - 2026-12-31

### Added
- Verse: on 31 December and 1 January fireworks go up all over the planet on the start page (new view). A small button at the bottom lets you launch towns, rockets, the HQ salute and giants yourself, switch each one off and set the speed. → /verse

## [0.331.11] - 2026-12-31

### Added
- Files: a second way to deliver 3D models, images and codex data is ready (Backblaze behind the Vercel cache); the site does not use it yet.

## [0.331.10] - 2026-12-31

### Added
- Feedback panel: a topic can lead to the place it is about instead of the page its author stood on; a topic about the panel itself opens the panel on its card.

## [0.331.9] - 2026-12-31

### Fixed
- Patch headlines: the daily run repeats its first reads when the database briefly refuses a fresh token, instead of ending.

## [0.331.8] - 2026-12-31

### Fixed
- Events: a short outage of the comm-link source no longer ends the event sync; each page is tried three times with pauses in between.

## [0.331.7] - 2026-12-31

### Changed
- Feedback panel: the title of a topic leads to the place it is about. Shipped topics without a remembered page lead to the page their change went live on.

## [0.331.6] - 2026-12-30

### Added
- Feedback panel: when nothing waits on the team, it shows how many topics are in progress or queued, when it is worth looking again, and offers that time for Google, Outlook, Apple and other calendars.

## [0.331.5] - 2026-12-30

### Changed
- Patches are written the same way everywhere: 5.0 or 4.10. The exact release, such as 4.10.3, stands only where that release is the subject: patch notes, test builds, verdicts and comparisons.

### Fixed
- News: "Alles zu 5.1" and the card of an announced patch open the page of that patch instead of the notes of the last test builds. → /verse/patches
- News: the release notes of 5.0 and 4.10.3 open with their contents and the day they were published.
- News: the date beside a patch is the day that patch went live, no longer the day of its latest point release.

## [0.331.4] - 2026-12-30

### Fixed
- The PostHog guard no longer opens a second topic for an error that a shipped fix already covers.

## [0.331.3] - 2026-12-30

### Fixed
- Database: the largest Codex table is compacted once at night and the store of server answers every Sunday, so the space of deleted rows is given back.

## [0.331.2] - 2026-12-30

### Changed
- Feedback panel: the tab for everything that waits on the admins now reads "Team ist dran" ("Team's turn"), and its count looks the same for everyone and for a single person or group.

## [0.331.1] - 2026-12-30

### Fixed
- The Companion in the desktop app no longer says it cannot do something while the button below does exactly that.

## [0.331.0] - 2026-12-30

### Added
- Data Uploader 0.92.0: after an uploader update restarts an interrupted run, the run continues with the power it had, for example full power, instead of the default setting.
- Data Uploader 0.92.0: reports by itself what stood out in a run: unusually slow objects and steps, work done twice, power that stayed unused and why, warnings and errors.

### Changed
- Data Uploader 0.92.0: reads the extracted game files at once instead of one by one and saves preview pictures much faster.

### Fixed
- Data Uploader 0.92.0: unchanged 3D models are no longer built again after a restart, and unchanged ships are no longer uploaded again after a new game build. The first run after this update still converts some older parts once.

## [0.330.0] - 2026-12-30

### Added
- The Companion in the desktop app understands follow-up questions and corrections: its AI now knows the last few sentences. Nothing of it is stored.

## [0.329.5] - 2026-12-29

### Added
- Feedback panel: every topic with a known page links to it. The page opens in the pins view at the exact spot, with the topic's bubble open.

### Changed
- Feedback panel: "Pages" shows a tile for every sub-page instead of one per area, and opens it where the topic was filed.

## [0.329.4] - 2026-12-29

### Changed
- Feedback panel: clicking "Your turn" again now steps through you, every other admin by user name, all collaborators and all viewers, also when nothing waits there. The colour of the name shows the role.

## [0.329.3] - 2026-12-29

### Fixed
- Codex lists of a new patch are read in small, fast steps and tried again when the database is busy. If they are still missing later, the hourly check publishes them once more by itself.

## [0.329.2] - 2026-12-29

### Changed
- Storage in the HQ (beta): the ships open the page as large pictures with the flagship up front, the Hangar tab uses the same picture cards, sets show their pieces, and empty kinds and an empty load log no longer leave blank space.

### Fixed
- Feedback: every new topic now records the mode of the page (for example star chart or classic view) and the beta switches, whichever way it is sent.

## [0.329.1] - 2026-12-29

### Fixed
- Data Uploader 0.91.2: a patch upload needs far less room in the database. The game texts of each language move to file storage as soon as that language is complete, instead of waiting there until the end.
- The database keeps two game versions per channel instead of three, plus the previous patch for the comparison, and two more tables give their free space back every night.
- The warning about a full database now names the real limits and an unfinished upload as the likely cause.

## [0.329.0] - 2026-12-29

### Added
- Preparation for smarter answers of the Companion in the desktop app: it can hand questions it cannot answer itself to Verse Companion on the web. Switched off for now, nothing visible changes.

## [0.328.4] - 2026-12-29

### Fixed
- Data Uploader 0.91.1: notices when the RSI Launcher has updated the game while the uploader is open, also when only the build number changed. It waits until the game files are complete.
- Data Uploader 0.91.1: an interrupted upload of a replaced game build is cleared on your PC and no longer offered to resume. Nothing is deleted on the server.
- Data Uploader 0.91.1: one status light at the top right instead of two.

## [0.328.3] - 2026-12-29

### Fixed
- Languages: the last three missing texts are translated in all 13 languages: "Go there" and "Back to the topic" in the feedback panel and the jump point label on the star chart.

## [0.328.2] - 2026-12-29

### Changed
- Translations: while nothing is being translated the pipeline now checks in once an hour instead of every 10 minutes, which cuts the database log volume. Running jobs and passes are checked every 10 minutes as before. (Takes effect once the migration is applied.)

## [0.328.1] - 2026-12-29

### Changed
- Every release now gets its alpha tag automatically. Nothing visible changes.

## [0.328.0] - 2026-12-29

### Added
- HQ: jump points are on the star chart, and a click on one opens the system behind it. → /hq
- HQ: the HUR, CRU, ARC and MIC stations and those in Pyro have their own spot on the star chart, with your stock and stops there. → /hq

### Fixed
- HQ: planets no longer stay missing for half a minute on Windows. → /hq

## [0.327.0] - 2026-12-29

### Added
- Friends: compare yourself with a friend in a scored duel. Your own play numbers stay hidden until you switch on "Spielbilanz" in the privacy settings; the points count either way. → /friends
- Account: a field for your RSI handle in the settings. → /settings
- Codex: the comparison also shows weapon values. → /codex
- Feedback: acceptance pictures can be animated, so a movement can be judged as a movement.

### Changed
- Speed: every page loads about 350 kB less, release notes and feedback panels load when you open them. The admin board answers much faster.
- Languages: 908 missing texts in 13 languages, and the search examples work outside German and English.
- Account: recent searches are only remembered with your consent and are cleared when you sign out.
- Friends: removing somebody from a group changes its invite code, and a blocked player no longer receives later changes to shared configurations.
- Data Uploader 0.91.0: a failed hull or package never replaces a good one, a resumed upload cannot end green with parts missing, and retries are limited.

### Fixed
- Account: nothing of one account is visible to the next one in the same tab.
- Hangar: imports take every row, failed saves say so, sets are no longer created twice. → /hq/hangar
- HQ: errors are shown instead of empty lists. → /hq
- Codex: corrected damage, cooling and shield numbers; filters and search survive Back, and the comparison ranks correctly. → /codex
- Security: suspended and blocked accounts lose access everywhere at once, and public functions no longer answer with raw database texts.
- Starscape 0.12.1: reliability fixes and updated dependencies.
- Browser extension 0.1.7: reliability fixes and updated dependencies.

## [0.326.6] - 2026-12-28

### Added
- Feedback: an opened topic has a link "Go there" under its title. It opens the page, scrolls to the spot the topic is about and lets it blink, while the topic stays open to accept, reject or correct.

## [0.326.5] - 2026-12-28

### Changed
- Feedback: point at a spot with Ctrl+Alt+click instead of F2+click. Both keys lie under the resting left hand, and the click opens no tab, no download and no selection.

## [0.326.4] - 2026-12-28

### Added
- AI translation: a product switch (ingame, Verse Companion Web, Verse Companion App, Data Uploader, browser extension, Starscape). Our own apps show their coverage per language, start an AI run per language and export the finished file, all under the one monthly limit. → /admin/translations

## [0.326.3] - 2026-12-28

### Added
- API tokens: rights sorted by category with ready-made templates, a lifetime from 7 days to one year (90 days by default), and `GET /v1/whoami` to see what a token may do. Tokens stop working once they expire or their owner is no longer an admin. The API docs now point to UEX, the Star Citizen Wiki, starcitizen.tools and FleetYards for their own data. → /admin/api-tokens

## [0.326.2] - 2026-12-28

### Removed
- The unused server function behind the old P4K web upload. Nothing visible changes.

## [0.326.1] - 2026-12-26

### Changed
- Backup of user data: the setup needs three values instead of five and works from a phone, and a check run shows that database and files can be read without storing anything.

## [0.326.0] - 2026-12-26

### Added
- HQ: one star chart stands behind all five pages: your places, stock, route and refinery orders sit on their planets, and changing the page flies there. → /hq
- HQ: a button at the bottom right switches between the star chart and the previous view. → /hq
- HQ: Start shows what is coming next with its time: arrival, end of the mission, refinery and planned Einsätze. → /hq
- HQ: Now shows ship and body values as instruments under the planet you are at. → /hq/now

### Fixed
- HQ: signing in with another account in the same tab no longer shows the storage of the one before.
- HQ: a link to an Einsatz switches to it when Plan is already open. → /hq/plan

## [0.325.10] - 2026-12-26

### Added
- Nightly encrypted backup of all user data, kept for 30 days, with a trial restore every Sunday. It starts once the storage is set up (docs/backup.md).
- Alarms when the database fills up, a scheduled job fails, a data upload cannot be published or the live site stops answering.

### Fixed
- HQ: replacing a storage place happens in one step, so a broken connection no longer leaves half a list.
- Signed-out callers can no longer ask whether two people are friends or block each other.
- Verse map: suggestions can be sent again; the daily limit used to refuse every one.
- Edge functions are deployed again when only their shared code changed, and never before their database migration.

### Changed
- Returning visitors load the site from the cache more often, and a missing file answers with a real 404.

## [0.325.9] - 2026-12-25

### Fixed
- Energy panel: with every cooler switched off the ship now reads as overheating and not ready, instead of "combat ready" with an empty cooling load. → /codex/ship/cnou_nomad
- Energy panel: it keeps its size when you change a pip, so the pips no longer slide away under the mouse; the draft note moved into the reset button's tooltip. → /codex/ship/cnou_nomad
- Ship loadout: a third shield generator that only runs as reserve is tagged and counted as passive. → /codex/ship/cnou_nomad
- Ship page: the ship panel shows the IR and EM signatures and the fuel tanks instead of dashes. → /codex/ship/cnou_nomad
- Ship page: with the weapons switched off, the damage types drop to 0, range and projectile speed read "—", and the weapon cards keep their height. → /codex/ship/cnou_nomad

### Changed
- Ship ranking: the verdict names the place in the group next to its quarter, with the average percentile behind it. → /codex/ship/cnou_nomad

## [0.325.8] - 2026-12-23

### Fixed
- Ship page: hovering or pressing the buttons in a part's window no longer brings up a scrollbar that makes everything jump.

## [0.325.7] - 2026-12-23

### Added
- Ship page: the window of a part picked in the 3D view links straight to the part's own page.

## [0.325.6] - 2026-12-23

### Fixed
- Ship page: the numbers in the key figures band stand on the same height as their names.

## [0.325.5] - 2026-12-23

### Changed
- Ship page: the 3D panel fills its whole frame, with the name and the full-screen button lying over it, and the mouse wheel zooms without Ctrl.

## [0.325.4] - 2026-12-23

### Fixed
- Ship loadout: a jump drive shows its values and grade, and the swap window compares the jump modules that fit.

## [0.325.3] - 2026-12-23

### Added
- Ship page: a click on the ship's picture opens all its pictures (paints and sister models) to page through.

## [0.325.2] - 2026-12-23

### Fixed
- Holotable: the interior element buttons only offer what the current view has. Elements the ship lacks are gone, elements on another deck are disabled and say why.

## [0.325.1] - 2026-12-23

### Fixed
- Ship loadout: a gun's own built-in parts no longer show up as empty weapon slots, such as "4× S1 — Weapon Attachment" under the railgun of the Idris-M.

## [0.325.0] - 2026-12-23

### Added
- News: a new "In-game" filter shows only posts about something to do in the game itself. → /verse/news?filter=ingame

### Changed
- News: the "In-game events" filter is now called "Events", because it also lists events on the RSI website such as Luminalia. → /verse/news?filter=events

## [0.324.4] - 2026-12-23

### Fixed
- Feedback panel (beta): topics that wait for the admin's answer, such as a finished change held for approval, stand under "Your turn" instead of "In progress" and can be answered right on the card.

## [0.324.3] - 2026-12-23

### Changed
- Feedback (admins): hold F2 and click to point at an element; Shift+click belongs to the browser again.

## [0.324.2] - 2026-12-23

### Added
- Feedback panel (admins): clicking "Your turn" again steps through the topics of each admin, of all collaborators and of all viewers, then back to all.

## [0.324.1] - 2026-12-23

### Fixed
- VC app (data uploader 0.90.2): when a silhouette build hangs, its report now names the step it stopped at.

## [0.324.0] - 2026-12-23

### Added
- News: a new "Rewards" filter gathers every post with free items, the ones still running first. → /verse/news?filter=rewards
- News: cards and the detail view say until when a reward runs, or that it has ended, such as the Luminalia advent calendar on December 22. → /verse/news?filter=rewards

## [0.323.9] - 2026-12-23

### Fixed
- Ship page, loadout: the Idris camera turrets no longer offer four empty S3 gun slots; the row now says that the turret carries no weapon.

## [0.323.8] - 2026-12-22

### Fixed
- VC app (data uploader 0.90.1): a clean 3D run no longer reports normal size-reduction steps as warnings, and armor the game never draws is left out.

## [0.323.7] - 2026-12-22

### Fixed
- Ship page, holo table (beta): a ship without a 3D model opens on its record and the other views are greyed out with the reason; the simple view no longer opens on a deck that has no floor plan yet, the 3D model shows instead.

## [0.323.6] - 2026-12-22

### Changed
- Verse start page: the star map now stands top left in the free sky, the sun and the planets moved a little towards the middle.

## [0.323.5] - 2026-12-22

### Fixed
- News: the Luminalia advent calendar shows again as a reward next to the Twitch Drops; the "online" and "account reward" tags are gone, a reward simply carries the gift, and events you have to play for carry an "ingame" tag.

## [0.323.4] - 2026-12-22

### Fixed
- Telemetry (admin): an error, a service or a desktop diagnosis that already is a feedback topic links to that topic with its number instead of offering to turn it into feedback again.

## [0.323.3] - 2026-12-22

### Changed
- Feedback: an enlarged picture is ready to draw on at once, with a magenta pen as the default; marks are applied by themselves, and there is an eraser, a reset and an undo after every action.

## [0.323.2] - 2026-12-22

### Changed
- Feedback (beta): when the clipboard already holds a picture, a new topic asks whether to attach it instead of taking a page screenshot; the camera button still takes one by hand.

## [0.323.1] - 2026-12-22

### Fixed
- Feedback (beta): a picture you pasted yourself is shown whole above the text of its topic card, no longer enlarged and half covered; a topic about the whole page prefers it over the automatic page screenshot.

## [0.323.0] - 2026-12-22

### Added
- HQ: "Jetzt" shows the live game values you release in the VC app: fuel, shields, hull, vitals, quantum travel, tracked mission, balance and server. → /hq/now
- HQ: the VC app can back up telemetry recordings online, encrypted on your PC and readable only by you.

### Changed
- HQ: ship, place and armistice zone on "Jetzt" come straight from the game while the connection is live. → /hq/now
- Privacy policy: names the released game values and the encrypted recordings. → /legal/privacy

## [0.322.4] - 2026-12-22

### Changed
- Feedback (beta): the spot line in the new-topic bubble stays on one line and shows only where the topic is attached; a long path keeps its top level and the exact element and shortens the middle with “…”.

## [0.322.3] - 2026-12-22

### Changed
- Verse: the HQ outpost sits centred on top of the planet, and sun, the three planets and the HQ are about 18 % smaller. → /verse

## [0.322.2] - 2026-12-22

### Changed
- Automation: the feedback routine, the translation pipeline and the AI texts (patch teasers, patch summaries, supply and exemplar names, event sheets) run on Opus 5.6 and Sonnet 5.6; the event date check runs on Haiku 5.5.

## [0.322.1] - 2026-12-22

### Changed
- Verse: the HQ outpost is larger (12 % of the screen width), and planets, sun, star map and admin station grow with it, so the sizes stay balanced. → /verse

## [0.322.0] - 2026-12-22

### Changed
- Verse: the HQ on the planet's edge is a rendered outpost at night (landing pad, freight lift, containers, blinking tower lamp) that follows the planet's curve, replacing the drawn hangar. → /verse
- Verse: sun, Patches planet and admin station are larger and the HQ smaller, so no clickable symbol differs more than 30 % from the average size.
- Verse: the planet's edge is sharp on dense screens, and the HQ shows twice as large on phones.

## [0.321.5] - 2026-12-21

### Fixed
- Codex: the nightly cleanup of old game builds no longer aborts when two pruned translation jobs booked the same ledger reference, so the database keeps only three builds again.

## [0.321.4] - 2026-12-20

### Fixed
- Translations: German and Italian seed imports no longer die on the CPU limit while arbitrating conflicts, and the locale publish retries its first read on a statement timeout.

## [0.321.3] - 2026-12-20

### Fixed
- Translations admin, cards tab: a one-word answer on the duel card shrinks to fit its half instead of breaking mid-word.

## [0.321.2] - 2026-12-20

### Added
- Feedback panel (beta): a finished topic opened from the Live tab can be reopened with a note ("Wieder öffnen").

## [0.321.1] - 2026-12-20

### Added
- "Was ist neu" opens with three animated counters: versions so far across all Verse Companion apps, the release rhythm (major, minor, patch) and the record day. → /release-notes

## [0.321.0] - 2026-12-20

### Added
- Data Uploader 0.90.0: a downloaded uploader update installs itself after a 120 s countdown (Install now / Cancel) before the automatic game-patch upload starts; the restarted version then counts down to the upload.

## [0.320.1] - 2026-12-20

### Changed
- Admin translations, Quellen tab: a Seed-Stand pill per source (Aktuell, Import läuft, fehlgeschlagen, nie importiert, ohne Abgleich, gesperrt) and an "x von y Quellen aktuell" summary replace the bare last-sync date.

## [0.320.0] - 2026-12-20

### Added
- Settings: "Account zurücksetzen" in the danger zone wipes your game data and preferences (hangar, loadouts, HQ, Einsätze, Verse progress, spots, wishlist) while keeping your login, profile, friends and uploads.

## [0.319.46] - 2026-12-20

### Added
- "Was ist neu" opens with a "Diese Woche" card of the week's three biggest topics, entries about a page link to it, and Data Uploader, Starscape and extension entries carry an app tag. → /release-notes

## [0.319.45] - 2026-12-20

### Changed
- The AI translation keeps the English letter case by default: ALL-CAPS strings stay ALL CAPS and capitalised words stay capitalised where the language allows it.

## [0.319.44] - 2026-12-20

### Fixed
- The sources table under Admin › KI-Übersetzung no longer clips its action buttons, and status pills, sync date and game folder no longer break mid-word.

## [0.319.43] - 2026-12-19

### Fixed
- "Seed importieren" under Admin › KI-Übersetzung › Quellen shows busy and stays disabled while that source's import runs in the background, also after a reload.

## [0.319.42] - 2026-12-19

### Changed
- A topic card in the feedback panel puts its picture behind the whole card with a scrim under the text; the author line moves into the top line and "Zur Liste" becomes a compact back button there.

## [0.319.41] - 2026-12-19

### Changed
- The Ingame-Events and upcoming-ships notices on /verse/news share one dismissible frame; ships show as Codex-style tiles, and the selection drops duplicate events and far-off estimates.

## [0.319.40] - 2026-12-19

### Changed
- The AI review card under Admin › KI-Übersetzung names the language of the translation it shows, e.g. "auf Italienisch".

## [0.319.39] - 2026-12-19

### Added
- A topic under "Eingegangen" in the feedback panel gets a "Kommentieren" button, so an admin can still add a comment to a received topic without changing its status.

## [0.319.38] - 2026-12-19

### Changed
- The Ingame-Events teaser on /verse/news drops its "Alle Event-Beiträge" link; the Ingame-Events filter chip below already does the same.

## [0.319.37] - 2026-12-19

### Fixed
- The upcoming-ships notice on /verse/news reads the ships the live patch added, so Alpha 5.0 lists all five new ships and vehicles instead of two.

## [0.319.36] - 2026-12-19

### Fixed
- The feedback panel's Seiten view puts every topic of one page on one tile (a gallery image goes on Galerie) and names admin sub-pages distinctly, e.g. „Admin · Benutzer“.

## [0.319.35] - 2026-12-19

### Changed
- Upcoming in-game events on /verse/news carry a "Demnächst" tag and, without an official picture, a large day countdown in the same 16:9 format as the running event card.

## [0.319.34] - 2026-12-19

### Fixed
- The image lightbox's top bar now carries one full-width shade, and the upvote sits top right next to open original, full screen and close.

## [0.319.33] - 2026-12-19

### Changed
- Scrolling /verse is smoother: the flying planets render only at the size they are shown, redraw less often while shrunk and stop drawing once they have landed.

## [0.319.32] - 2026-12-19

### Changed
- The patches tile on /verse shows the key art of the live patch from RSI's patch notes, falling back to a news image that names the patch and then to the earlier patch image.

## [0.319.31] - 2026-12-19

### Changed
- The hand-off QR popout keeps one fixed size while the code is created and builds the code with its own forge animation before it shows the real one.

## [0.319.30] - 2026-12-19

### Changed
- One shared, more cinematic „new since your last visit“ reveal: the gallery says „Neu in der Galerie“ for images not seen yet, and the patch news overview and the news list open with the same reveal.

## [0.319.29] - 2026-12-19

### Fixed
- On desktop the admin page no longer scrolls as a whole: the people list scrolls inside its card with sticky column headings, and the footer stays in place.

## [0.319.28] - 2026-12-19

### Fixed
- The Verse Patches tile no longer presents the live patch as the next one: a line that LIVE notes, the roadmap or the digest report as live reads „5.0 ist live“, and „next“ is only a higher line running on PTU, EPTU or Evocati.

## [0.319.27] - 2026-12-19

### Fixed
- The beta feedback panel no longer offers „Passt“ while a topic is still being delivered: the board feed now carries the review-reply flag (migration 20261219140000).

## [0.319.26] - 2026-12-19

### Changed
- The friend profile is one compact dashboard: a versus board with mirrored bars and a lead tally, the hangar as ship chips that open the ship, one shared card; on desktop the page no longer scrolls.

## [0.319.25] - 2026-12-19

### Added
- Data Uploader 0.89.0 reports how long each step (install, extraction, bundle, Codex catalogue, outlines, 3D models) and each whole run took, per game patch and build, with the performance preset and a coarse machine profile, to PostHog. „Läuft es?“ shows the times per patch.

## [0.319.24] - 2026-12-19

### Fixed
- News: a Jump Point magazine issue no longer carries the in-game + account reward badge (#500).

## [0.319.23] - 2026-12-19

### Fixed
- Codex: the landing hologram gets more vertical room and zooms out smoothly when a manual tilt would clip the hull (#499).

## [0.319.22] - 2026-12-19

### Added
- Feedback: Nachbessern on an opened topic writes in the full composer with dictation, attachments and the Komplex toggle (#498).

## [0.319.21] - 2026-12-19

### Fixed
- Footer: the Verse · Codex · HQ triad sits exactly on the page centre at every desktop width (#497).

## [0.319.20] - 2026-12-19

### Changed
- Feedback: the pin gesture is Shift+click instead of Alt+click everywhere, and the feedback tool stays usable over an open popup, lightbox or full screen (#496).

## [0.319.19] - 2026-12-19

### Changed
- Star map explorer: the head and the map frame paint at once on a hard load, the data request starts before the session check, and the LCP guard alarms only on at least 20 samples from 3 users (#494).

## [0.319.18] - 2026-12-19

### Fixed
- Gallery: the upvote sits labelled in the focused image (popup, page, fullscreen), and a click beside the popup closes it like the other info windows (#495).

## [0.319.17] - 2026-12-19

### Fixed
- Data Uploader 0.88.1: tooltips on icon buttons wait for a long hover instead of popping up on the way to a click.

## [0.319.16] - 2026-12-19

### Changed
- Start page (Verse): scrolling and the morph into the subheader run noticeably smoother, especially on slower machines (fewer dropped frames, no visual change).

## [0.319.15] - 2026-12-19

### Changed
- Verse: planets light up on hover like the sun, in their own atmosphere colour; the star map hover no longer drops out for a moment and glows stronger.

## [0.319.14] - 2026-12-19

### Added
- Codex Holotisch: hovering the ship stops its spin, click-drag turns it, and on leaving it eases back to its rest pose while the spin resumes.

## [0.319.13] - 2026-12-19

### Changed
- Galerie: the view filter is one cycle button in the page head (current view plus step dots), no extra row above the grid; the Verse page head spacing follows the spacing tokens.

## [0.319.12] - 2026-12-19

### Fixed
- Sternkarte "Erkennen": your own ship pick is marked in amber (frame, full icon, pointer) and never dims, other picks stay readable; Feedback am Ort (beta): after Alt+click the text field takes typing at once, only sending waits for the page photo.

## [0.319.11] - 2026-12-19

### Changed
- Galerie: the page header keeps title and subtitle with two clean actions (Starscape status on one line, "Galerie teilen" as a secondary action); the filter segment sits in its own row above the grid.

## [0.319.10] - 2026-12-18

### Fixed
- Phone: page content starts below the fixed shell header (its measured height plus the frame gap), so titles such as "Feedback-Board" no longer slide under it.

## [0.319.9] - 2026-12-18

### Fixed
- Feedback am Ort (beta): after Alt+click, also on a link, the bubble's text field has focus; "In Feedback umwandeln" on the telemetry page opens the bubble at the finding with its text while the beta is on.

## [0.319.8] - 2026-12-18

### Fixed
- Codex: the overview below "Mehr in Codex" ends above the footer in the beta view; Feedback am Ort: the page photo after Alt+click is created again (style copy trimmed, per-resource timeout, retry without remote images), and a failure is shown in the bubble.

## [0.319.7] - 2026-12-18

### Changed
- Feedback am Ort (beta): each pin filter chip shows one count bubble instead of a row of dots, and the pins on the page no longer carry numbers.

## [0.319.6] - 2026-12-18

### Added
- Feedback am Ort (beta): an expanded topic card shows who filed the topic and when ("Von Nova · eingereicht vor 3 Tagen").

## [0.319.5] - 2026-12-18

### Added
- Feedback am Ort (beta): the tabs Eingegangen / In Arbeit / Du bist dran / Live now also filter the Seiten view to pages with topics of that step; clicking the active tab again shows all pages.

## [0.319.4] - 2026-12-18

### Fixed
- Feedback am Ort (beta): the before/after comparison no longer jumps while hovering; the divider moves only when dragged or with the arrow keys.

## [0.319.3] - 2026-12-17

### Changed
- Feedback capture: only Alt+click marks an element now; Ctrl+click is left to the browser (opens links in a new tab), and every hint names Alt+click only.

## [0.319.2] - 2026-12-17

### Changed
- Tooltips: a button that the tooltip only names (floating buttons, close, pin, menu) shows it after a long hover (1.5 s) instead of 0.5 s. Disabled reasons, cut-off text, info icons and data marks such as stars and paint chips stay quick.

## [0.319.1] - 2026-12-17

### Fixed
- Codex: "Mehr in Codex" stops below the docked header; from tablet width the overview fits one screen, only the area tree and the list scroll, and scrolling up past the list top glides back to the Codex landing.

## [0.319.0] - 2026-12-16

### Changed
- Feedback am Ort (beta): the panel is docked on the bar, exactly as wide and always the same height. Tabs Eingegangen / In Arbeit / Du bist dran / Live, a card stack with before/after for what waits on you, and "Seiten" as picture tiles that jump to the page and show its pins.
- Feedback am Ort (beta): the bar has two groups, "Melden | Zeigen" and "Nadeln · Themen · Seiten"; the draft and page counters are gone.

## [0.318.27] - 2026-12-16

### Fixed
- Codex: the Datenblatt pane gets more room. Feedback am Ort: an Alt/Ctrl click no longer closes an open search, menu or bubble; it re-aims the open bubble and keeps its text.

## [0.318.26] - 2026-12-16

### Changed
- Feedback am Ort: no more drafts. The text you type moves along with the bubble to a new spot or page; closing a bubble with text drops it with an undo toast.

## [0.318.25] - 2026-12-16

### Changed
- Search: the result list is about 20 % denser on desktop (name and meta on one line where it fits, 36 px rows with a mouse, tighter group tiles); touch and phone keep 44 px rows.

## [0.318.24] - 2026-12-16

### Added
- Feedback board and the Feedback am Ort dock update live (Supabase Realtime): changes from another tab, the dock, the routine or another admin appear without a reload.

## [0.318.23] - 2026-12-16

### Changed
- Codex: Raffinerie & Material, Warenpreise, Handelsrouten and Tastenbelegungen sit left and right of "Mehr in Codex" under the stage; a click scrolls down and opens that tool in place.

## [0.318.22] - 2026-12-16

### Fixed
- Search: raw materials such as Iron / Eisen are found as their own group, an exact name ranks first, English names are always searched and matches in your language come before English-only ones.

## [0.318.21] - 2026-12-16

### Changed
- Feedback board: opened from the Feedback am Ort overview, the board starts fully folded and opens the topic you last looked at in the dock.

## [0.318.20] - 2026-12-15

### Fixed
- Start screen: the orbiting dots, the VC letters and the shimmer over the name keep moving while the app builds its first page, instead of freezing for a moment. Same look as before.

## [0.318.19] - 2026-12-14

### Fixed
- Feedback routine: every merge now raises the version before it is tagged, so release tags and version files no longer drift apart.

## [0.318.18] - 2026-12-14

### Changed
- News crawler: the wallpaper variant maintenance no longer downloads every thumbnail signature on each crawl (about 22 MB less Supabase egress a day, #1401).

### Fixed
- Version files realigned with the release tags (0.318.8 to 0.318.17 had been tagged without a bump).

## [0.318.17] - 2026-12-13

### Notes
- 0.318.8 to 0.318.17 were tagged on merges #1388 to #1400 without a version bump or changelog entry; see those PRs.

## [0.318.7] - 2026-12-13

### Added
- Store-style promo image (`/brand/promo.jpg`) as link preview (og:image); the jerry-tools hub shows it as the app's detail image.

## [0.318.6] - 2026-12-13

### Fixed
- Verse subpages: the big planet behind News, Patches and Galerie shows the real planet from the first frame instead of a flat disc that jumped to it after a second.
- Verse News: no more blank moment between the loading skeleton and the content.
- Intro: the hub planet fades in where its outline stands instead of vanishing and rising again from below.

## [0.318.3] - 2026-12-12

### Fixed
- Feedback routine: the heartbeat dot no longer turns red while the dev PC is on but busy. The gate stamps its proof of life with its first query, its token read and git calls give up after a fixed time, and slow steps are named in the watcher log.

## [0.318.2] - 2026-12-12

### Fixed
- Feedback: the "Melden" box grows out of the Melden button above the dock, typing stays fluid while the page image is taken, the crosshair box is no longer cut off, and both dock buttons got clean, matching icons.

## [0.318.1] - 2026-12-12

### Fixed
- Verse hub: the news tiles (the big entry and the rows below it) and the single news page show the reward badge too; store bundles and ship sales get a neutral "Pledge-Store" tag.

## [0.318.0] - 2026-12-12

### Changed
- Feedback: "Melden" opens the text box right away with the cursor in it; pointing at a spot moves to a crosshair button next to it.

### Fixed
- Feedback routine: the Vorher/Jetzt-live review images wait for the rendered page instead of the loading screen, fall back to an installed Chrome/Edge, and "Jetzt live" can be taken from a local dev server.

## [0.317.1] - 2026-12-12

### Fixed
- Verse News: Luminalia posts and the website gift calendar are recognised as account (pledge) rewards too, fresh RSI comm-links are checked against their full article text, and the news detail view shows the reward badge.

## [0.317.0] - 2026-12-12

### Added
- Verse News: posts and events that hand out free items carry a reward marker (in-game, account, or both) and are preferred for the top slot.

### Fixed
- Verse News: comm-links are also read straight from RSI's comm-link list, so articles the wiki mirror has not caught up with (Luminalia 2956 and everything since November 2) appear again.

## [0.316.3] - 2026-12-12

### Fixed
- Codex: the key-figure band shows values from 100 up as whole numbers rounded down, right-aligned and never cut off; a tooltip shows the exact value.

## [0.316.2] - 2026-12-12

### Fixed
- Codex: the classic ship view's analysis cards (Offensive, Defensive, Ship) hold still while pinned during scroll instead of wobbling.

## [0.316.1] - 2026-12-12

### Fixed
- Codex: the 8 px gap above the stuck key-figure band in the classic ship view is transparent instead of a dark strip.

## [0.316.0] - 2026-12-12

### Changed
- Codex: in the classic ship view the Hardpoints card starts folded down to its heading, and Hardpoints, fixed hardpoints and the data sheet sit at the bottom of the page.

## [0.315.0] - 2026-12-12

### Added
- Codex: the classic ship stage lists the ship's size class (e.g. "Size S3").
- Data Uploader 0.88.0: ships whose stock fit sizes no hold (Nomad, Salvation, 135c, MTC) get their cargo SCU from the hull's own cargo grid.

## [0.314.7] - 2026-12-12

### Fixed
- Codex: in the classic 3D viewer the mouse wheel scrolls the page again (Ctrl + wheel zooms), and a clicked part sits centred in its box without spilling out below.

## [0.314.6] - 2026-12-11

### Fixed
- German game strings: one-word labels are no longer forced into short forms ("Speichern" stays, not "Merken"); a label of up to 12 characters always passes the length check.

## [0.314.5] - 2026-12-11

### Security
- Data Uploader 0.87.4: packaging and 3D conversion tools updated, which closes the remaining security advisories.

## [0.314.4] - 2026-12-11

### Changed
- German game strings: short labels now avoid ä, ö, ü and ß where a natural alternative exists and stay within the space the game gives them; descriptions and dialogue keep normal German. Revised lines are no longer overwritten by the daily community sync.

## [0.314.3] - 2026-12-10

### Fixed
- Codex: in the classic ship view the key-figure band keeps 8 px distance from the bar above it while scrolling.

## [0.314.2] - 2026-12-10

### Fixed
- Data Uploader 0.87.3: mission markers and templates no longer count as places.

## [0.314.1] - 2026-12-09

### Security
- Data Uploader 0.87.2: image library and packaging tools updated, which closes all critical security advisories.

## [0.314.0] - 2026-12-06

### Added
- Feedback: the dock unfolds from its launcher, and Ctrl+click opens a feedback bubble on the spot.

## [0.313.0] - 2026-12-06

### Added
- Codex: item pages show what dismantling the item yields and what that yield is worth.

## [0.312.1] - 2026-12-04

### Fixed
- Translation orchestrator: a fast tick sent with the public key is now throttled (one per 8 s), so the public key can no longer drive the orchestrator at any rate; the 10-second cron lane is unaffected.
- Commodity prices: when UEX fails or answers with an empty list, the last good price list (up to 6 h old) is served, marked stale, instead of an error.

## [0.312.0] - 2026-12-04

### Added
- Crew work orders: a sold order can correct its sale amount.

### Fixed
- Login: a cleaner header with an active underline. The sign-in button stays live and says what is missing. Every text is at least 13px, and the consent buttons no longer wrap on phones.
- Crew work orders:
  - An invalid sale amount asks again with a hint.
  - The Einsatz link opens in-app.
  - Lists no longer flicker on refresh.
- HQ: an old `/hq/ops?einsatz=` link still opens that Einsatz.
- HQ stock: stock at a deleted spot reads "Gelöschter Spot".
- Admin feedback: the background poll no longer greys out the actions or clears their errors.
- Codex: shotgun damage counts every pellet on the ship side too, whichever pellet field the weapon names.
- Dates: a calendar date no longer shows as the day before for readers west of Greenwich.

## [0.311.0] - 2026-12-03

### Added
- HQ: Lagebild start page with week-based insights, rail navigation, spots as stock places and a move action with its own line in the Load log
- HQ crew work orders for mining and salvage: refinery step, estimates from own orders, payout split; sourced refinery reference values in the Codex
- Codex: commodity price table (one block per commodity on phones) with outlier marks on community prices, and a trade route finder at /codex/trade-routes that offers wish-list ships
- Codex beta view and Holotisch item view link the best sell place and recipe materials
- Codex shows armour and shield resistances, FPS fire modes and mining laser and module values (data arrives with the next Data Uploader release)
- Admin: sticky section bar with linkable sections on /admin; two-pane feedback board in the beta view from desktop width
- Data Uploader: done screen counts silhouettes and 3D models; extraction of resistances, fire modes and mining values
- News: /v1/news is served from news_cache, filled by fetch-verse-news

### Changed
- One phone bottom lane for page bars, docked bars and toasts; shared labels raised to the 13px floor
- Undefined --sc-fg replaced with StarUI text tokens; Data Uploader resource dock on the StarUI scale
- Dates are written with the month name
- Database policies hardened per the Supabase security advisor (anon EXECUTE revoked, policies rewritten)

### Fixed
- Shotgun DPS and alpha count every pellet on the ship page, in the weapon popup and in the rail graph
- Codex browse filters reachable on phones; the sc-select filter box takes focus once the list has rendered; sort direction arrow drawn as a stroke

## [0.310.1] - 2026-12-03

### Changed
- The repository's migration history matches the live database again (five migrations that were already applied are now recorded on main)

## [0.310.0] - 2026-12-03

### Added
- Installed web app (PWA) gets its own icon: the Verse Companion mark with a small globe badge, so it is distinguishable from the native desktop app on the desktop and taskbar. The apps menu's "install as web app" entry shows the same icon instead of a bare globe. Favicon and browser tab stay unchanged.

## [0.308.0] - 2026-12-03

### Changed
- Page headers are more compact: no eyebrow line above the title, the subtitle stays on one line (full text as tooltip when cut) and the space above the content shrinks; the admin user page gains about 60px

## [0.307.10] - 2026-12-03

### Fixed
- Feedback „Alle Themen“: counters now include the admin „Wartet auf dich“ rows and follow „Diese Seite | Überall“, so they match „Du bist dran“.
- Abnahme card: a review without captured images says once why instead of two empty „Kein Bild aufgenommen“ frames; a failed image load no longer reads „Bild wird geladen“ forever.

## [0.307.9] - 2026-12-03

### Changed
- The fast translation lane only runs while translation work is waiting, and old cron run records are cleaned up after three days, which cuts the database's log volume (Supabase log quota)

## [0.307.8] - 2026-12-02

### Fixed
- Translation back-translation spend is booked again (the ledger accepted no `back` rows), and a brief database connection drop in the translation cron now answers 503 with retry-after instead of reporting an internal error

## [0.307.7] - 2026-12-02

### Changed
- Claude's test browsers keep every database read for a minute and edge-function answers for their own cache time, so automated test runs no longer reload the same data hundreds of times a day (Supabase egress quota)

## [0.307.6] - 2026-12-01

### Fixed
- Sternkarte: the Erkennen section is always shown; a map without an open riddle explains why or shows the answer, and offers a button to the newest map whose ship can still be guessed (#1337)

## [0.307.5] - 2026-12-01

### Fixed
- Sternkarte: each patch appears once in the switcher, and Live opens the patch that is actually live with its constellation, instead of a renamed tip line shown as a second 5.0 (#1335)

## [0.307.4] - 2026-12-01

### Fixed
- HQ start on phones: the title no longer breaks mid-word, the search field shows one text at a time, and the Lager/Planen tiles are no longer cut off or hidden under the bottom dock (#1336)

## [0.307.3] - 2026-12-01

### Fixed
- Feedback routine: topics without a stored route (old panel) now also get the Vorher/Nachher review images; the run passes the page the change lives on (#1334)

## [0.307.2] - 2026-12-01

### Fixed
- Feedback watcher: its own checkout updates again; a regenerated project map no longer blocks the fast-forward, so watcher fixes reach the PC.

## [0.307.1] - 2026-12-01

### Fixed
- Feedback watcher: an expired Claude login ("OAuth session expired") now pauses the queue instead of failing every topic three times; a failed run names its real error instead of "error (success)".

## [0.307.0] - 2026-11-29

### Changed
- Codex energy dock: coolers run at the state their pips reach (for example 70 %, 85 %, 100 %), the cooling load counts the reactor's work like in game, and the IR signature rises with the cooling load, also above 100 % (#1316)

## [0.306.1] - 2026-11-29

### Fixed
- Codex energy dock: the cooling load is computed from the power segments each consumer runs on and shown as a bar with a 100 % mark; IR, EM and cross-section show as icons with their value, so EM no longer runs out of the dock

## [0.306.0] - 2026-11-29

### Added
- Every star map can be guessed: patch lines without their own upload and the announced next patch ("5.0 · Nächster Patch") get a constellation from the same ship rule.

### Fixed
- A star map without a constellation shows a fighter outline instead of a zig-zag pattern.

### Changed
- Dependencies: Angular group, npm-dependencies group and the data-uploader dev dependencies updated.

## [0.305.0] - 2026-11-29

### Added
- Codex ship page: the gun inside a gimbal or turret mount can be swapped directly; stats and crafting sit in one menu per card (#1311)
- Codex ship page on phones: each analysis card stands under its own loadout section (#1310)

### Fixed
- Codex ship page: the docked KPI band sits flush under the search bar, nothing scrolls through the gap (#1312)
- Codex ship page: quantum range shows the real distance instead of "∞ Gm", the ranking word follows the ship's place, and the radar's hidden battery port no longer shows an empty card (#1313)
- Item path: the wish animation test runs again (#1314)

## [0.304.0] - 2026-11-29

### Added
- Feedback „Am Ort“ (beta area `feedback`): report at the clicked spot with a bubble, draft pins stored in the account, the „Alle Themen“ overview, a status path for authors, and for admins routine-drafted questions with one-click send plus batch acceptance with before/after images.
- Feedback topics carry route, view, device, app version and spot as own fields; collaborators' topics skip the manual release.

## [0.303.4] - 2026-11-29

### Fixed
- Codex landing: "new in this patch" lists only the active tab's category, so ships no longer appear under Tools (#446)

## [0.303.3] - 2026-11-29

### Changed
- Data Uploader 0.87.1: update-check failures reach telemetry by cause (unknown build, server, other, not installed) with the HTTP status; offline failures are no longer reported (#418)

## [0.303.2] - 2026-11-29

### Changed
- Data Uploader: cargo-grid gaps of the extract roll up into one log line; only ship-interior data gaps (noDims, noPos) stay a warning (#417)

## [0.303.1] - 2026-11-29

### Added
- Admin telemetry: the AI cost card links the Claude billing page for the current credit balance (#421)

## [0.303.0] - 2026-11-29

### Added
- Codex: price age on item pages, compare legend ("lower is better"), share button on the index and FPS list, weapon ballistics and component resource rows
- Style guide (`docs/design/STYLEGUIDE.md`) and radius tokens
- Concept review page for the planned HQ redesign, crew work orders and StarHead ideas

### Changed
- Beta shell: reliable anchor scroll and share links, scroll restore on Back/Forward, smoother background, calmer motion
- Admin and settings pages share one page header, retry states and date format; role changes ask first
- HQ: wish list rows take half the height; labels lifted to the 13px floor
- Data Uploader: spacing and type polish

### Fixed
- Codex stat units, phone rows, dismantle yield and locale gaps
- Edge functions: api, process-p4k and ingest-catalog fixes

## [0.302.11] - 2026-11-29

### Added
- The AI card on the telemetry page can show the remaining monthly AI budget (`Budget $X · noch $Y frei`) once the server secret `AI_MONTHLY_BUDGET_USD` is set.

## [0.302.10] - 2026-11-29

### Changed
- The ordinary admin pages (users, integrations, feedback board, events) open with the same page header as Telemetry: a Kommandozentrale crumb, eyebrow, title and subtitle.

### Fixed
- The page header now projects a custom title into its heading.

## [0.302.9] - 2026-11-29

### Added
- Telemetry error findings show since when they appear next to their count (`8× · seit 2 Tg.`), with the exact first and last time in a tooltip.

## [0.302.8] - 2026-11-29

### Changed
- The Apps menu names the PWA entry "Verse Companion als Web-App installieren" with a globe icon, so it no longer reads like a desktop app.

## [0.302.7] - 2026-11-29

### Changed
- The Data Uploader page drops its download panel (the download lives in the Apps menu); the latest build and the Holotable silhouette coverage get the space.

## [0.302.6] - 2026-11-29

### Changed
- Admin › Telemetrie: the services card counts healthy services ("7/7 Dienste ok") and lists every external service with its status.

## [0.302.5] - 2026-11-29

### Changed
- The "Einrichtung" steps on the Data Uploader page show only until you have uploaded; afterwards the card is gone.

## [0.302.4] - 2026-11-29

### Changed
- "Codex: neu in diesem Patch" no longer labels the entry on the table "auf dem Tisch" (the highlight already shows it); "neu" stays.
- On desktop the codex list and the values panel beside the holo table are wider, so entry names are cut off less; the table keeps its size, the labels next to the hologram give up the room.

## [0.302.3] - 2026-11-28

### Changed
- Beta Holotisch loads big ships faster: the Idris builds half the page elements up front, and the parts picker opens quicker.
- Holotisch columns keep part names whole, fold to one open block per column on phones, and no longer slide under the floating buttons.
- Smoother Holotisch motion that respects reduced-motion settings.

### Fixed
- The Gladius plan in "Einfach / Alle Räume" is centred instead of cut off in a corner.
- The parts picker no longer lists Low Poly duplicates and sits below the top bar.
- The page no longer jumps when the Holotisch replaces its loading view on large screens.

## [0.302.2] - 2026-11-28

### Fixed
- The start screen no longer restarts when a new release loads on opening: its animation runs on across the reload, holds briefly and fades into the page instead of cutting
- Holotisch loading states share one look (lock ring and scan line); the loading ship's outline is drawn whole and nose up, as on the table

## [0.302.1] - 2026-11-28

### Fixed
- The Codex „neu in diesem Patch“ navigation shows recognisable category icons (ship, pistol, helmet, component, tool)

## [0.302.0] - 2026-11-28

### Added
- Holotisch columns follow the chosen Einsatz and compare every value against the factory loadout, with saved configurations marked on the same bar
- Einsätze a ship is not equipped for are disabled with their reason
- Data Uploader extracts mining laser, salvage head and salvage hold figures (extract schema 8)
- Usage dashboard tiles for the Einsatz choice and „Alle Werte“

### Fixed
- Hull HP, armour, cargo and the quantum range now appear on the ship page

## [0.301.1] - 2026-11-28

### Changed
- Holotable view: identical hardpoints are always grouped (no split toggle there; the classic view keeps it), and the fixed systems sit in the area columns they belong to — Bewegung, Offensive, Signatur & Kühlung, Verteidigung — open and clickable, without the "nicht konfigurierbar" tag (#411).

## [0.301.0] - 2026-11-28

### Added
- Ship page, Holotisch view: part cards in every column (defence, movement, signature) show their share of the column, e.g. a shield generator's share of the shield HP.

### Changed
- Ship page, Holotisch view: lowering the weapons column in the energy zone lowers the firepower figure step by step for energy weapons, in the chip and in the column head; ballistic weapons keep firing until the column is off.
- Ship page, Holotisch view: one wording per value in German and English (e.g. "Klassenmitte", "Kühllast").

### Fixed
- Ship page, Holotisch view: a class without ships reads "Kein Klassenrang" instead of "only 0 ships"; missing missiles and tiny shares no longer show as "0"; long German labels in the energy columns no longer break mid-word; screen readers hear energy changes.

## [0.300.6] - 2026-11-28

### Added
- Search and item detail pages show a small rendered image of each item (FPS weapons, armour, ship components) instead of the category icon; a new setting under Settings → Codex switches between rendered images and icons. The renders are untextured material-colour previews for now; they appear after Data Uploader 0.87.0 has rebuilt the parts (#402).

## [0.300.5] - 2026-11-27

### Changed
- Classic ship view: the analysis cards follow their loadout sections while scrolling — Offensive stays pinned until the missiles end, Verteidigung starts at the shield generators, and the ship card is pulled up smoothly to Antrieb & Systeme (#409).

### Fixed
- Classic ship view: a leftover 16px gap no longer pushes the Offensive card below Bewaffnung (#408).

## [0.300.4] - 2026-11-27

### Fixed
- Classic ship view: the Analyse column's first card (Offensive) starts at the same height as Bewaffnung in the Loadout column, and every Loadout box shares the analysis cards' rounder 8px corner (#408).

## [0.300.3] - 2026-11-27

### Changed
- Classic ship view: career, crew and cargo sit as a short list on the right under the 3D switch; mass, systems and countermeasure counts are gone, the remaining counts ("3 Waffen", "8 Raketen", tractor beam, shield generators) are smaller chips on the picture's bottom edge (#407).

### Fixed
- Ships whose cargo bed the extract lists without SCU (Nomad, Mustang, Reliant …) no longer claim "Kein Laderaum"; they show "Laderaum · ?" with an explanation (#407).

## [0.300.2] - 2026-11-27

### Changed
- Info windows (component window, craft dialog, weapon detail, compare tray, news detail, patch dossier, HQ log/stats) close on a click beside them, past a 20px safety margin around the frame; windows with input still close only via X, Cancel or Escape (#406).

## [0.300.1] - 2026-11-27

### Removed
- Feedback board: the opt-in "green light while the PC is on" setting is gone again; the routine title tint works as before (#405).

## [0.300.0] - 2026-11-27

### Added
- Classic Codex ship page: energy pips now act on shields, energy weapons, radar and coolers; cards, KPI band and analysis read the powered loadout.
- Crafting quality on the classic ship page: quality chip per blueprint part, slider dialog per recipe slot with presets, crafted stats in every number.
- Damage-by-source table (pilot, remote turrets, manned turrets, missiles) and real item names in the offensive table.
- Data uploader 0.86.0 keeps the ship-level weapon regen pool and capacitor-assignment data.

### Fixed
- Sustained DPS no longer mixes shot and energy units (Nomad now 837 sustained, matching erkul).
- Reserve shield generators count as HP pool only, without power or regen.
- Quantum speed in the ship facts was shown 1000x too high.
- Quantum drive is all-or-nothing in NAV; pip clicks and module swaps keep the scroll position; the KPI delta chip no longer shifts the band.
- The factory baseline is compared under the same power deal, so no phantom regen delta shows on open.

## [0.299.0] - 2026-11-26

### Added
- Ship page, Holotisch view: an energy zone like the game's power screen. Each consumer has a column of segments you can set; the effect on firepower, signature and cooling shows as chips.
- Ship page, Holotisch view: each part column opens with its key number, the rank in the class and the class median; part cards show the grade as "Güte C" on an A–D scale, the state as a dot and the part's share.
- Ship page, Holotisch view: the bottom strip appears once you scroll past the columns, and each category opens a panel (at most a third of the screen) with its graphics, e.g. "How long can I fire flat out, and what stops me?".

### Changed
- Ship page, Holotisch view: the perspective tiles at the page end are gone; their figures live in the strip panels.

## [0.298.15] - 2026-11-26

### Added
- Settings (admins): "Green light while the PC is on" makes the feedback title glow steadily green while the feedback routine's PC is alive.

## [0.298.14] - 2026-11-26

### Changed
- Ship page: the ship's 3D model now downloads quietly in idle time on desktop connections, so pressing "3D" opens straight into the model; the prefetch steps aside for anything the user opens.

## [0.298.13] - 2026-11-26

### Added
- Search: ship rows in the quick search and the Codex search show a small colour picture of the ship.

## [0.298.12] - 2026-11-26

### Fixed
- Ship loadout: closing the swap picker or another large popup no longer jumps the page back to the top; it stays where you were.

## [0.298.11] - 2026-11-25

### Fixed
- Verse hub: scrolling down to the footer no longer snaps the page back up; the footer is now reachable below the events teaser.

## [0.298.10] - 2026-11-24

### Fixed
- Ship page (holotable, beta view): no jump when scrolling back to the top, the panel tabs and the room chips are no longer cut off, no double frames on the area tiles, more room around the parts list; on tablet and phone the bottom strip and the view row no longer sit under the floating buttons.

## [0.298.8] - 2026-11-23

### Added
- In-game events: the event card shows the official RSI picture (e.g. the IAE schedule graphic), opening full size in a new tab; the sync now reads RSI news posts directly for fresh dates and pictures.

## [0.298.7] - 2026-11-23

### Fixed
- Admin feedback board: a shipped topic whose confirmation is still being posted reads "Wird ausgeliefert · Bestätigung folgt" instead of waiting for the admin's sign-off.

## [0.298.6] - 2026-11-23

### Fixed
- Feedback panel on phones: one 12px side gutter for the whole sheet, topic titles on two lines, "Neues Thema" takes over the sheet, area chips in one scrollable row, the Alt+click admin tip hidden on touch screens, the send key stays beside "Abgenommen", and drawn search/filter icons replace broken font glyphs.

## [0.298.5] - 2026-11-23

### Fixed
- Data Uploader release workflow: tag-push and manual release runs now queue behind each other and refuse to overwrite another build of the same version, so one version is never published twice with two release tokens.

## [0.298.4] - 2026-11-23

### Fixed
- Data Uploader 0.85.1: a bundle the server already holds (`duplicate`) is no longer reported to error telemetry as a failed upload; real upload failures still are.

## [0.298.3] - 2026-11-23

### Changed
- Holotable deck plan: the line under the plan that named the picked room is gone; the room now sits in the top line beside the bow mark and the deck ("▲ Bug · Deck 01 · Maschinenraum").

## [0.298.2] - 2026-11-22

### Changed
- Release mirror references point at the renamed `StarOrga/Verse-Companion-Binaries` repo.
- Visible "SCC" / "Star Citizen Companion" text renamed to "VC" / "Verse Companion" (UI strings in all locales, Starscape label, docs).

## [0.298.1] - 2026-11-22

### Fixed
- Translation cards: a language row no longer says "54 offen" while its deck shows everything done. The board counts the same cards as the deck, and cards that wait for the next learn pass are shown as waiting.

## [0.298.0] - 2026-11-22

### Added
- Collaborators can review the AI translation flash cards on their own page (/collab/translations): pick the languages they speak, answer cards, judge single KI decisions and see the weekly board. Taking over a whole language at once stays with admins.

## [0.297.4] - 2026-11-22

### Fixed
- The Admin station on /verse opens the admin hub instead of user management.

## [0.297.3] - 2026-11-22

### Fixed
- Patch board: a patch note from today reads "heute" / "today" instead of "seit 0 Tagen" / "for 0 days".
- Verse: News and Patches show the door planet at the same, smaller size again (the round-4 concept size).

### Removed
- The patch-lesestand concept page (decided "discard" at its close-out; it stays in git history).

## [0.297.2] - 2026-11-22

### Fixed
- Game strings of a new build reach the server one language at a time. For 4.10.3 the step had died after the upload, so no language arrived and every AI translation of that build failed with "English source texts missing".
- AI translation: a full run on a build without English texts is refused at once instead of creating a job that fails. Jobs ended by hand show "Ended by hand" instead of "Unknown error".

## [0.297.1] - 2026-11-22

### Fixed
- App connect page (Data Uploader / Starscape): the checkmark now sits exactly between the two orbs and the streak burst starts from it; the glow that lay over the footer is gone.

## [0.297.0] - 2026-11-22

### Added
- The web app speaks thirteen more languages: Spanish (Spain and Latin America), French, Hindi, Italian, Japanese, Korean, Polish, Brazilian Portuguese, Russian, Turkish, Simplified and Traditional Chinese. The browser language is detected; the choice is saved to the profile.
- Desktop app language packs: Latin American Spanish, Turkish and Traditional Chinese, all packs proofread. Web and desktop app now offer the same languages.

### Fixed
- Translation cost estimates in the game-string pipeline used list prices for batch jobs and showed twice the real cost.
- The AI cost ledger of all server functions priced Claude Sonnet 5.5 and Opus 5.5 at twice their list price.

## [0.296.0] - 2026-11-22

### Changed
- Subheader search: the field starts right after the brand and runs up to the icons, with the same width on every page. The Codex kind switch is now the last step of the path ("Codex › Kommend ▾"), and the hit count sits inside the field.
- Phone: the closed search is a wide field with its placeholder instead of a lone magnifier.

## [0.295.0] - 2026-11-22

### Changed
- Starscape sign-in now ends on the website's connect screen: after connecting, the browser tab shows "Verbunden" in the same stage as the Data Uploader instead of a bare Starscape page. Failures name their cause there (wrong sign-in session, no sign-in received). Needs Starscape 0.12.0; older versions keep their own page.

## [0.294.0] - 2026-11-22

### Changed
- Search: groups are ordered by their best match (exact name > word > partial > typo), equal groups go ships > components > weapons > items; the page context only breaks ties and never buries an exact hit; own hangar hits lead when they match as well.
- Search: typo tolerance per word (e.g. "libertor" finds the Liberator), always ranked below real matches; class-name-only hits rank below name hits.

## [0.293.1] - 2026-11-22

### Changed
- Feedback routine: a topic is marked shipped only when the requested change is done; a ship reply never ends in an open question (decided default stated as fact, or the topic is parked as a question instead).

## [0.293.0] - 2026-11-22

### Added
- Admin → KI-Übersetzung → Karteikarten is now a card game: the Duell-Karte answers by tap, arrow keys or swipe, with undo through the app toast.
- Languages you don't judge are decided by the KI with a German back-translation; you only veto. A sheet in the „Tagesziel & Sprachen“ box picks which languages stay in your deck.
- Weekly points (20 per decision plus a daily-goal bonus), a streak and a leaderboard with names.

### Changed
- Spelling-only pairs, foreign bracket text and clear majorities no longer become cards; spelling patterns become one convention question for all languages, with a per-language exception.
- The translation page's tabs move to a section rail at the page edge, like HQ; the crumb reads „Admin“.
- „Nicht meine Entscheidung“ replaces skipping a card.

### Removed
- The old card RPCs, the stored English card question and the `skipped` card status (database migration).

## [0.292.0] - 2026-11-22

### Added
- Patch News: new "Live zuerst" board (Verse beta) with Live / PTU tabs, the newest live patch and the next live patch on top, a dated timeline with images, and every PTU build as its own row.
- Patch News: read state per channel — new notes get a quiet badge, "Gelesen" keeps the content visible, "Nochmal lesen" brings it back. Stored in your account, or in the browser when signed out.

### Changed
- Patch dossier: one section order for every patch (contents, stability, community, your verdict, first steps, next patch), image-and-text tiles, a gallery, separate fixed / known-issue lists; the stability number is shown openly.
- Backup: `PATCH_BOARD_V2` in `src/app/news/patch-board-flag.ts` set to `false` restores the previous board.

## [0.291.0] - 2026-11-22

### Changed
- Data Uploader sign-in: after "Verbinden" the browser tab returns to the connect stage and shows "Verbunden" (or what went wrong) there, instead of the uploader's bare loopback page (uploader 0.85.0).
- The connect screen reads as title + one line of info + one button; the Cancel button is gone (closing the tab sends nothing).
- The installed app is now called "Verse Companion" on Android, iOS and desktop.

## [0.290.1] - 2026-11-21

### Fixed
- Data.p4k uploads are recognised as ZIP again and no longer load the whole file into memory to read its header.
- Telemetry and API rate limits can no longer be dodged with a forged client IP; request limits are counted atomically.
- The translation spend ledger keeps its history when old builds are cleaned up.
- Concept pages, the codex holo/set stages and the HQ spots stage follow a language switch immediately and no longer act on stale answers.
- The data uploader also uploads skin packages for ships that were already marked, and refuses incomplete extracts instead of publishing an empty catalog.

### Changed
- Desktop app language packs (10 languages) are complete and reviewed.

## [0.290.0] - 2026-11-21

### Added
- Admin translations: every language row shows its coverage as a bar with a percentage; "Start full run" appears only for an approved language that still has gaps.

## [0.289.4] - 2026-11-21

### Fixed
- Data Uploader 0.84.5: the header shows the channel as a traffic light instead of three different version strings; the account popover compares your game build with the server and names what is still open.
- Data Uploader update errors show a translated sentence with a download button instead of the raw HTTP error with response headers.
- Uploader releases: one build per version; a release is registered only after its run is green and the mirror serves that build. Installs stuck on the second 0.84.3 build update again.

## [0.289.3] - 2026-11-21

### Fixed
- Codex holotable: a tall hull is no longer cut off at the bottom of the hologram; the zoom is capped per ship so the turning hull keeps its full height, flat hulls keep the bigger size (admin feedback #392).

## [0.289.2] - 2026-11-21

### Removed
- Typing without focus no longer opens or fills the main search (Verse, HQ, Codex); it collided with page hotkeys and element focus. Ctrl+K and `/` still open the search (admin feedback #385).

## [0.289.1] - 2026-11-21

### Fixed
- Admin feedback: topics the routine creates read "KI" (EN "AI") with the bot icon instead of "Ohne Konto"; "Ohne Konto" stays for a user topic whose account is gone (admin feedback #390).

## [0.289.0] - 2026-11-21

### Added
- Verse News: in-game events are their own category ("Ingame-Events" chip, /verse/news?filter=events), fed by the event timeline and event posts in the feed; running and upcoming events are teased above and below the stream and in the Verse hub (admin feedback #389).

## [0.288.10] - 2026-11-21

### Changed
- Codex holotable: the 3D model is much bigger (hologram area 58 × 82 % of the stage, zooming with its width) and the stat panels left and right are narrower with smaller text; tablets and phones give the model more room too (admin feedback #392).

## [0.288.9] - 2026-11-21

### Fixed
- Verse map: hovering the HQ outpost no longer draws corner brackets, only a faint glow; the HQ label sits upright above the outpost instead of running into the planet and the news card, and the hover area follows the page scroll (admin feedback #388).

## [0.288.8] - 2026-11-21

### Fixed
- Admin feedback: the "Wer?" filter no longer shows an "Unbekannt" chip. Topics without an account used to share one bucket labelled after whichever row came first; each sender now has its own chip — the PostHog-Wächter, the Dienst-Wächter (hourly service check, with its own avatar tooltip) and "Ohne Konto" for a topic whose author is gone or that the routine filed itself. The thread uses the same names (admin feedback #390).

## [0.288.7] - 2026-11-21

### Fixed
- Data Uploader 0.84.4: two liveries that shared an icon are paired by id, so "Invictus Blue and Gold" no longer shows the Grey icon (Retaliator, Constellations, Avengers, Syulen)
- Data Uploader: a crashed 3D or silhouette build and a refused upload now name their cause in the log
- Data Uploader: an extract the 3D models still need is no longer swept the next day, so no full P4K re-read

## [0.288.6] - 2026-11-21

### Fixed
- Data Uploader 0.84.2: Verse locations read from the real game data get readable types, real system positions for the Lagrange rest stops, gateways and Nyx stations, system rows and cities; a star is no longer a fallback position (#1195). The microTech moons were already right — the bundled catalog has them mirrored.

## [0.288.5] - 2026-11-21

### Fixed
- Data Uploader 0.84.3: 3D skins of the Retaliator, the Constellation Taurus / Phoenix, the Avenger variants and the Syulen variants upload again. Two liveries of one ship could share one skin id, so the server refused the whole ship on every upload; each livery now keeps an id of its own, and the server names a duplicate id (400 `duplicate_skin_id`) instead of failing with a bare error (admin feedback #383). Needs a new uploader run.

## [0.288.4] - 2026-11-21

### Fixed
- Data Uploader 0.84.2: the 3D step reports a sign of life before every paint icon it renders, so a slow icon run under load no longer trips the 20-minute stall watchdog, and a stall during the first ship is reported as `ships` instead of `discover` (admin feedback #382).

## [0.288.3] - 2026-11-21

### Fixed
- Catalog uploads: a batch that runs into the database statement timeout and is retried smaller no longer opens an error issue in PostHog — it is counted as its own `server:ingest_timeout` event with the op, table and batch size; only a run's final failure is an error. Copying the unchanged tables at the end of a re-upload now retries a slow chunk with half the rows (2000 → 1000 → 500) instead of failing the finalize step (admin feedback #380).

## [0.288.2] - 2026-11-21

### Fixed
- Type to search now works in the header every reader gets by default: on Verse, HQ and every other page whose only search is the header search, a letter typed with nothing focused opens the search with that letter. The 0.286.0 version only reached the beta header, so it did nothing for readers without the shell beta. Codex pages keep starting their own search bar.

## [0.288.1] - 2026-11-21

### Fixed
- Data Uploader: dismantle yield and the "dismantlable" flag now come from the game data — the item's recipe × the global dismantle efficiency (0.5), minus the blacklisted resources. Before, every blueprint came out "unknown" (#1058). Needs a new catalog upload.

## [0.288.0] - 2026-11-21

### Added
- HQ Jetzt: warning chips in the live strip for low fuel (10 minutes from the event, hydrogen or quantum named) and a queued hangar request with its position and remaining wait (#1193)

### Changed
- Shared contracts with the desktop app: the web copy is now the master, the app mirrors it with a sync script

## [0.287.0] - 2026-11-21

### Added
- HQ session logbook: a costs line per session — fines with the paid aUEC, injuries, medbed treatments and insurance requests (#1192)
- HQ Statistik: fines and fuel-warning tiles from the events the desktop app already uploads (#1191)
- Data Uploader: extracts the Verse locations from the game data (starmap records + socpak positions) and can ingest them per build; the upload stays off until the switch-over (#1194)

### Fixed
- Codex silhouettes: every item, weapon, component and ammo without a traceable mesh now records why, naming skinned meshes (.skin/.chr/.cdf), so the coverage tile explains every missing silhouette (#1004)

## [0.286.2] - 2026-11-21

### Fixed
- Codex holotable: the Akte expands again after it was collapsed (the empty table-head row above it caught the clicks, on touch also the collapse), and the Akte, Kaufen tab and parts list use the four spacing steps of the design system instead of hand-picked gaps, so "N Bauteile" no longer sits flush under the parts search.

## [0.286.1] - 2026-11-21

### Fixed
- `ingest-catalog`: after `finalize` the catalog lists are published by a call of their own (`lists_publish` with `detach`) instead of on the worker that just ran the ingest, so its CPU limit no longer puts the list files at risk.
- Popup back-gesture specs wait up to 5 s for a history traversal, so they no longer fail on a loaded machine.
- `package-lock.json` carries the app version again and is bumped with every release.

## [0.286.0] - 2026-11-20

### Added
- Type to search: on a page whose only search is the bar's search (Verse, HQ, Codex, also scrolled down), typing a letter with nothing focused goes straight into that search. It stays off while a text field, a dialog or a menu has focus, after Tab moved focus to a control, on pages with a search or filter field of their own, and for shortcuts, digits, Space and `/`.

## [0.285.1] - 2026-11-20

### Fixed
- Admin feedback: the one-tap answer buttons (e.g. Umsetzen / Verwerfen) stay under their question when a later notice without options arrives, and the question stays in view; a human reply still clears them.

## [0.285.0] - 2026-11-20

### Changed
- Codex: outlines in the lists, thumbnails and on the holotable load from files per build instead of the database, so list pages no longer send a silhouette query.

### Added
- `ingest-catalog` op `silhouettes_publish` and `scripts/codex-silhouettes-to-r2.mjs`: publish a build's silhouettes as shard files to R2 in small steps; runs by itself after `finalize`.
- Assets Worker serves `codex-silhouettes/` (index short-cached, shards immutable).

## [0.284.2] - 2026-11-20

### Changed
- Codex: the "Einordnung" ranking on a ship page reads the parts of the fleet's stock loadouts from one file per build instead of the database. The first ship page of a build sends 112 fewer database reads (26 MB); the ranking shows the same values.

## [0.284.1] - 2026-11-20

### Fixed
- Codex holotable: switching between two ships keeps the stage up and dimmed instead of showing the first-visit skeleton; the dim lifts once the next ship's head and values are in, and the head band no longer grows after the stage settles.

## [0.284.0] - 2026-11-20

### Added
- Install as an app: an install card in a calm moment after a successful action (from the second visit, touch devices only). On Android it opens the native one-tap install, on iPhone/iPad a short guide. After "Later" it rests 14, 45 and then 120 days, after that only the "Install app" entry in the apps menu and settings offers it.
- App icon: monochrome icon for Android themed icons, a cleaner maskable icon, store screenshots for the install sheet and iOS web-app tags.
- Holotable immersive mode: one button puts the hull, schema or 3D view on the whole screen, with a labelled stats rail, a side panel, pinch and pan on the model and a double tap to reset; Esc, back or ✕ leave it.
- Phones and tablets: one Tools dial holds the view switch, beta and share instead of separate floating buttons.

### Changed
- Phone on its side: the header is one 48 px row that hides when scrolling down and returns when scrolling up; search sits in the header.
- Holotable on phones: the values are a bottom sheet (peek, half, full) and the hull takes more of the screen (portrait 38 % → 56 %); on its side the page shows hull and values next to each other. On iPad the hull grows from 43 % to 56 % of the height.
- Touch targets are at least 48 px (52 px for the main action), the breadcrumbs stay on one row and text never goes below 12 px.

### Fixed
- Pages no longer jump while loading: placeholders hold the final heights (item page, gallery, release notes, patches, upcoming ships).
- On a phone on its side the patch ticker on the Verse page no longer prints under the navigation.
- Pinching the 3D model no longer zooms or scrolls the whole page.

## [0.283.5] - 2026-11-20

### Changed
- Codex: item names, ship cards, class comparisons and blueprint categories on the Codex pages come from the build's list files instead of the database. A Codex page sends ten fewer database reads, three more once a build is published again.

## [0.283.4] - 2026-11-20

### Changed
- Ship detail pages now use the same page template slots as item pages (head, stage, panel, strip); the layout looks the same.

## [0.283.3] - 2026-11-20

### Fixed
- Holotable: the glass head band no longer covers the interior chips or the tabs; the tab pill fits the panel at every width.
- Holotable: the stage keeps its frame when switching views and decks, the outline stays until the new 3D model is drawn, and part dots wait for the model.
- Phones: the interior chips stay on one line, so the stage no longer jumps.
- Item Änderungen tab shows curated stat names with a fixed better/worse direction.

### Changed
- Ship and item detail pages share one panel component.

## [0.283.2] - 2026-11-20

### Fixed
- Automated browser checks no longer lose Codex list rows to a CORS block when the shared catalog cache was filled from another address (local dev server vs. the live site).

## [0.283.1] - 2026-11-20

### Changed
- Data Uploader 0.84.0: the sidecar opens the Data.p4k through a compact index. Opening the archive takes 404 MB instead of 2.7 GB, a codex run peaks at 2.65 GB instead of 4.48 GB, with byte-identical output.
- Data Uploader: the RAM limit never goes below what one run needs (3.5 GB), and 3D workers are planned with 2 GB instead of 3 GB each.

## [0.283.0] - 2026-11-20

### Added
- Codex: list data (browse lists, counts, filters, rank comparisons, missiles, German-name search) can be served as fixed files per game build instead of from the database; the database stays the fallback. Takes effect once the files are published for a build.

### Changed
- Automated browser checks and the mobile gate share a catalog cache and queue their database requests, so they no longer load the live database like a stress test.
- Codex search by German name returns every match instead of at most 100 when the list files are available.

### Fixed
- Codex weapon rank comparison no longer stops at the first 1,000 weapons when the list files are available.

## [0.282.3] - 2026-11-19

### Changed
- Classic ship view: the Analyse cards carry the loadout's area colours and symbols — Offensive in the offensive red, Defensive in the defensive blue, and each group of the Schiff card (flight, mass, systems, signature, hull) in its area.

## [0.282.2] - 2026-11-19

### Fixed
- Loading screen: the glow behind the logo fades out softly on every side instead of ending in a hard edge on the left.

## [0.282.1] - 2026-11-19

### Changed
- Classic ship view: 'Bei RSI ansehen' and 'Pledge-Link hinzufügen' now sit in the header action row next to 'Vergleichen' and 'Schiff wechseln'.

## [0.282.0] - 2026-11-19

### Added
- Codex detail pages share one template: a glass head band that sticks under the subheader and slims on scroll, one tab pill and one panel for ships, weapons and items.
- Item pages show an Änderungen tab with the stats that changed since the previous patch.
- HQ storage shows its path (HQ › Lager › Inventar) in the subheader.
- The wish sky now sits behind the empty wish list and the top of the wish window.

### Fixed
- Gap between the holotable views bar and the KPI strip.

## [0.281.9] - 2026-11-19

### Fixed
- Nachschub name proposals work again for signed-in web sessions: the `nachschub-names` function no longer sits behind the gateway JWT gate that rejected every web call with 401.

### Docs
- PostHog audit concept: final report (round 3) with live screenshot.

## [0.281.8] - 2026-11-19

### Fixed
- /verse: the HQ outpost now joins the staged entrance with the planets and texts (with 'Patches') on a menu switch and on reload, instead of showing up with the globe.

## [0.281.7] - 2026-11-19

### Changed
- Storage concept (admin-only): round 4 folds in the round-3 decisions and asks the last open questions before the build.

## [0.281.6] - 2026-11-19

### Changed
- Classic ship view: explanatory notes such as the scale legend show as tooltips instead of written-out text.

## [0.281.5] - 2026-11-19

### Changed
- Classic ship view: the header no longer carries a factory-loadout button; the factory fit lives in the loadout.

## [0.281.4] - 2026-11-19

### Fixed
- Holotable 3D: a focused part shows no dashed rings beneath it any more, only its green highlight and its label.

## [0.281.3] - 2026-11-19

### Fixed
- Holotable: switching to 3D no longer freezes the page; a loading animation shows where the model will appear and the page stays scrollable while it loads.

## [0.281.2] - 2026-11-18

### Fixed
- Ship and item pages: the edition and skin dropdown opens fully visible above the page instead of being cut off by the content around it.

## [0.281.1] - 2026-11-18

### Changed
- Ship page, classic view: "Bei RSI ansehen" and "Pledge-Link hinzufügen" sit up next to the ship name instead of at the end of the action row.

## [0.281.0] - 2026-11-19

### Added
- HQ: a "Spots" page lists the places you saved in the desktop app; rename or delete them and the app takes it over on its next sync (#1056).
- HQ Statistik: a logbook with one card per game session — duration, quantum jumps, contracts, aUEC balance and losses (#896).
- HQ Bestand: the Ersatz suggestions also offer materials that the same blueprint accepts (#1057).
- The desktop app's UI language packs are now hosted under `/i18n/scc-app/` so translation fixes reach players without an app release (#1055).

### Changed
- HQ live contract v3: blueprints the desktop app puts on your shelf count as owned in the Sammlung and the Nachschub craft check (#1045).

## [0.280.0] - 2026-11-19

### Added
- A wish stays on the wishlist when it is assigned to an Operation. Item, ship, blueprint and preview pages in the Codex show the same two stations, wish and ownership, and assign a wish to an Operation in place; the Holotisch hangar menu reads the same way.
- Removing a wish asks only when assigned pieces are hit, takes them from the newest Operation first and can be undone in one step. Releasing a line in the HQ offers to delete the wish as well.
- The Archiv in HQ Planen can delete an archived Operation.
- An Operation with plain lines from before this change asks once whether they should stand as wishes on the wishlist. Nothing changes without the answer.

### Changed
- The supply group is called "Operation" everywhere and carries the Route glyph, and every undo toast has the new look.
- The HQ start tile counts only lines of active Operationen.

### Fixed
- Undo of a wish removal gives back exactly what the removal took, so a change made on another device in between survives, and a ship wish comes back with its name and notes.
- A fulfilled wish line stays fulfilled when a second device pushes an outdated copy of it.
- An archived Operation no longer keeps open wish lines.
- Name proposals for a new Operation work for signed-in users; the service had rejected every request.

## [0.279.2] - 2026-11-18

### Changed
- Admin concept "Lager — Suche, Mengen & stabile Leiste": round 3 (quantity matches across one or more stops with a per-user filter, one-click Einlagern and Rausnehmen with undo).

## [0.279.1] - 2026-11-18

### Fixed
- /verse: the HQ outpost under the HQ event link no longer appears with the world; it fades in with its beacon in the staged entrance.

## [0.279.0] - 2026-11-18

### Added
- Beta holotable shows a ship's interior: decks as a filter under the view row, a 3D view with a ghost hull, doors by kind (incl. brig cells), ladders, lifts, stairs and cargo grids.
- Clicking a room fills Bauteile with its deck, height, cargo, powering relay and contents; an interior overview by type and a mini search across outside parts and inside elements.
- Role presets (combat, cargo, medical, industry) pick the interior groups and the start deck; cargo that cannot be placed is named instead of hidden.
- Data Uploader 0.83.0 extracts the interior from Data.p4k.

### Fixed
- The holotable no longer scrolls sideways on phones.

## [0.278.2] - 2026-11-18

### Changed
- Admin concept "Lager — Suche, Mengen & stabile Leiste": round 2 (storing and taking out from a hit, compact multi-location rows, load log, place autocomplete, own location).

## [0.278.1] - 2026-11-18

### Fixed
- Admin concept pages: Ctrl/⌘ + click (or a long press) sets a note on any element of a mock, not only on paragraphs and list rows, also on pages published earlier. A concept tab left open overnight picks up a new ticket by itself and keeps following new rounds.

## [0.278.0] - 2026-11-17

### Changed
- 3D view of a ship: the picture keeps the same brightness from every angle and no longer turns see-through when a part is hovered or selected.
- 3D view: clickable parts glow as their own bodies, also through the hull, and take hover and click themselves; the small rings are gone.
- 3D view: a selected part is green with an outline, a short pulse and a name tag, while the hull and the other parts dim. The other parts stay clickable.

### Added
- 3D view: leave a selection with a second click on the part, a click into empty space, Escape or "Alle Bauteile" in the side panel. Works with the keyboard and on a phone in portrait and landscape.

### Fixed
- 3D view: a selected part no longer hides under a coloured halo, and the ship no longer flares up when something is selected.

## [0.277.3] - 2026-11-17

### Fixed
- 3D views and the start-page planet: when a part of the page cannot be loaded (usually an old tab after an update), the page shows a hint with "Neu laden" instead of staying empty, and an untouched page reloads itself once to pick up the new version.

## [0.277.2] - 2026-11-17

### Fixed
- Data Uploader 0.82.1: a stalled job is reported under one stable message per job and stage, so a late timer no longer opens a new error report each time.

## [0.277.1] - 2026-11-17

### Fixed
- 3D model upload: a short storage hiccup while a ship's hull is checked or tidied up is answered as "try again" instead of a server error, and Data Uploader 0.82.1 retries it with a back-off, so the ship no longer goes missing after the run.

## [0.277.0] - 2026-11-17

### Added
- Search: one row per ship. A ship's editions (Standard, Valiant, Pirate …) and your own variants are mini links of that row instead of rows of their own; the row itself opens the standard edition.
- Search: the page you are on no longer shows up in the suggestions. For a near-exact term it stays as a greyed "Du bist hier" row that only closes the search.
- Star map: the ship to recognise is picked automatically for every patch (a new ship of the patch, else the newest one from the last patch that had any) and repairs itself when its record changes.

### Changed
- Ship page: the Akte's collapse control is a quiet pair of arrows; "Wo zu kaufen" lives only in the Akte's buy tab; the four perspectives line up with the four groups of the lower strip.
- Data Uploader 0.82.0: the game version is x.y.z plus build, read from the installation. A start only continues what is still open and says which parts.

### Fixed
- Data Uploader: it no longer reports "4.10.0" for every 4.10.x build and no longer restarts a full upload on every start while only the 3D models were open.
- Star map 4.10: the guess shows seven ships again instead of empty placeholders.
- Verse start: the page no longer scrolls a little further behind its second page, and the footer sits on the line of the round buttons.
- Fleet patch overview, mission search and the maker filter no longer time out on the server.
- Ship page: the jump to the sources opens the Akte's buy tab; in the classic header the hangar button no longer covers the Akte's tabs; Akte tiles without a picture show a neutral ring instead of a made-up ship outline.

## [0.276.0] - 2026-11-17

### Added
- Codex ship pages: every loadout area has its own symbol and a top line in its area colour (offensive red, defensive blue, movement violet, signature & cooling ice cyan), in the classic view and the holo table alike; manned turrets get their own block and countermeasures a new flare symbol.

## [0.275.0] - 2026-11-17

### Added
- A translation job holds what it is really billed against its budget (its estimate plus a quarter) and against the monthly cap. A large job sends its first batch group alone and reads its bill: more than 10 % above the estimate, it stops and waits for approval with the corrected figure instead of sending the rest.
- Admin: the job list says why a job waits for approval and which paid steps a job left out because its budget or the month was used up.

### Changed
- The judge sample and the second attempts of a translation job are only paid while the job's budget allows it; a job that has spent it publishes what passed and counts the texts left untranslated.

### Fixed
- A translation job that ends early also counts a judge batch and second attempts that were sent and never read against the month.
- The cost of an answer is taken from the model that ran it, also when the provider names a dated snapshot of it.

## [0.274.2] - 2026-11-17

### Changed
- Concepts: the area-symbols and holo-table-border concept page has a fourth round with colour alternatives for signature and cooling, star-shaped countermeasure symbols, real snowflakes for coolers and gear or engine symbols for propulsion and systems.

## [0.274.1] - 2026-11-17

### Fixed
- The import of a community language pack no longer runs out of memory: the pack is downloaded, stored and split in pieces instead of being held whole.

## [0.274.0] - 2026-11-17

### Added
- Translation learning, the import of community language packs and the overlay rebuild run as background passes in small slices, so they finish on a string table of production size. Learning now runs after every publish and import.
- A full translation run of a language estimates itself in the background and then waits for approval with its cost and string count; the job list shows how far an estimate or a publish is.

### Changed
- Every step of a translation job (estimate, batches, quality checks, publish) works in slices of a fixed size, whatever the number of strings. Admin: the cost of a full run is confirmed when it is approved.

### Fixed
- CIG's own translations are respected: they were looked up under the wrong table name, so strings CIG already translates were translated again.
- The nightly sync of community language packs no longer ends in a killed worker.
- A translation job that is started again books the spend of its second run.
- Cancelling a translation job no longer leaves a paid batch behind or sends its texts again as corrections; the part of a job that was sent and never read is counted against the monthly budget.
- A translation job stops after three unanswered batch creations instead of risking one paid duplicate after another, and it survives network errors while it waits for a batch.
- What an admin or a community pack wrote for a text while a job was running is no longer overwritten by the job, and the overlay served by default is always the one of the live build.

## [0.273.6] - 2026-11-17

### Fixed
- Server errors reach error tracking as one issue per function, status and error code (desktop crashes per product and error type) instead of one catch-all issue for every error.

## [0.273.5] - 2026-11-17

### Fixed
- Creating a feedback topic from a telemetry finding while another topic is open in the feedback panel now closes that topic and shows the composer with the new text; opening an existing topic from telemetry switches to it.

## [0.273.4] - 2026-11-17

### Fixed
- A finished translation is published right away instead of waiting until the other languages of the same upload have been estimated.
- Publishing a translation no longer ends in a killed worker: the learning pass, which does not fit one request yet, is recorded as due instead of being run with the publish.

## [0.273.3] - 2026-11-17

### Fixed
- A translation job can no longer submit the same batch twice when two runs resume it at the same moment.
- A translation job no longer gets stuck in validation when the worker is killed right after the quality-check batch was created.

## [0.273.2] - 2026-11-17

### Fixed
- Translation jobs no longer hang in the estimate: the orchestrator works through the string tables in slices instead of loading everything into one request, which the edge runtime killed on every tick.
- A translation job whose worker is killed three times in a row now fails with a clear message instead of retrying forever.

### Removed
- The unused `verify-release-token` edge function.

## [0.273.1] - 2026-11-17

### Security
- Public cron endpoints (event sync, event sheets, patch teaser, translation source sync) take an atomic run claim, so parallel anonymous calls can no longer start several paid runs at once. The event sync runs at most once per hour.
- Uploader ingest, ship links, concept pages, API tokens and the translation admin functions check the role through `is_admin` / `is_collaborator`: a suspended or unapproved account no longer passes.
- `readme-sync` accepts only the real service key, not a token that merely claims the service role; service-key comparisons run in constant time.

## [0.273.0] - 2026-11-17

### Added
- An empty wish list now shows a night sky and "Wunsch suchen": it opens the search of the page you are on, with the cursor already in the field.
- Adding a wish plays a short shooting-star moment on its symbol. When a wished item arrives in your Hangar or Inventar, the note reads "… ist da — Dein Wunsch ist in Erfüllung gegangen".

### Changed
- The wishlist is now called "Wünsche" (Wishes) and has one symbol everywhere, a shooting star: in the header, on every item, in the search and in the large window. Saved news keep the bookmark.
- Small popouts that open at their button (apps, wishes, the HQ app chips) show only the coloured edge; the side rail with icon and vertical title is gone there. The HQ chip now reads "Jetzt starten".

### Fixed
- The account menu no longer scrolls sideways.
- The "Mit der App" card in the HQ keeps its full width instead of shrinking to its chip.

## [0.272.0] - 2026-11-16

### Added
- Gallery: filter segment with an animated, three-phase staged load; "Sammlung" replaces "Meine Votes".
- Holo dossier: tabs Datenblatt / Beschreibung / Kaufen with a fixed panel size; the Kaufen tab lists the nearest shops to the HQ, a fuzzy mini search and wishlist entries with their source. The last tab is remembered across ships.
- Data Upload: bundle history as an inline timeline (disable per patch, delete per bundle, choose the leading bundle) and the holotable silhouettes moved here from the admin users page.
- Admin users page: requests and invites in one access panel, people panel with search.
- Login redesigned as the "Brücke" with an intro scene, Discord/Google logos and the real header and footer.

### Changed
- Search misses are tracked in PostHog (`search:miss_show`) instead of the admin card "Häufig ohne Treffer"; the `search_misses` table is dropped.
- Star-map glyph removed from the Galerie, Patches and News headers.

### Fixed
- Lightbox: the right-most pixel column of the screen is clickable again.
- Unit tests can no longer write to the cloud database (guard in the Vitest setup); the 1292 "gladius" misses came from a spec.
- Login brand channel readable on phones; energy verdict pill has a full touch target.

## [0.271.5] - 2026-11-16

### Fixed
- Text fields no longer get an extra frame when you click into them. The focus ring now shows only while you move through the page with Tab; a clicked field just recolours the border it already has. This covers the search field in the header, the quick search and every input in settings, social, hangar, Codex and admin.
- With Tab, the ring of the round search field now follows the field itself instead of drawing a rectangle inside it.

## [0.271.4] - 2026-11-16

### Fixed
- Admin event datasheets: confidence now follows who states a value: RSI comm-links, RSI pages and Spectrum posts by CIG staff (now read) give 85–95 % and publish directly, the wiki and the previous edition stay in review. Rewards are captured in full (mode rewards, entry gifts, contest prizes; for unannounced editions the previous year's as a suggestion), and prerequisites read "None" when nothing was found (#364).

## [0.271.3] - 2026-11-16

### Security
- Sign-up gate: an account is only created for an invited address, through a verified Google / OAuth sign-in or an admin invite. A direct sign-in no longer leaves an unapproved account behind.
- Unapproved and suspended accounts count as viewers for every role check and can no longer write to their own rows, the star-map game tables or their profile name.
- AI functions and the translation overlay require an approved account; deleting an account removes its invitation.
- Login redirects are limited to the production site (a wildcard and two retired hosts were allowed before).

### Changed
- Admin people list marks accounts that were never approved and approves them with one click.
- The login page explains a rejected sign-up and points to the access request.

## [0.271.2] - 2026-11-15

### Fixed
- Data Uploader 0.81.5: an upload paused before an uploader update now restarts at the extraction when the update changed the metadata extraction, and only the silhouette or 3D step when just those changed — no more mix of old and new data on the server. Unchanged data is still skipped.
- Data Uploader 0.81.5: opening the uploader while its update is still installing waits for the install and restarts by itself instead of failing with "No module named sc_extract".

## [0.271.1] - 2026-11-15

### Fixed
- Admin event datasheets: the crawl + AI pipeline now reads every event that has no current sheet (past editions and announced 2957 events, not only the running ones), finds each event by its own comm-link, a year-aware comm-link title search and the wiki page regardless of case, and "Fehlende auswerten" on /admin/events backfills them all at once. Estimated values of unannounced editions wait for admin approval.

## [0.271.0] - 2026-11-15

### Changed
- Every remaining action button in Admin, Codex, settings, Starscape, the consent banner, the phone hand-off, the feedback panel, the P4K history, the extension install page and About now uses the one action control (scAction). Each view shows at most one primary step, and destructive actions use the danger tone (#970).

### Added
- Prebuild guard `check-legacy-actions` fails the build on a new legacy `.sc-btn` / `.btn` / `.link-btn` button (#970).

## [0.270.21] - 2026-11-15

### Fixed
- Data Uploader 0.81.4: the 3D build no longer reports a false "no progress" stall while a large part is converting — skin jobs get 20 minutes, every converter call logs the part it works on, standby no longer counts, and a real stall report names the phase, counter and last log line.

## [0.270.20] - 2026-11-15

### Changed
- Codex: in "New in this patch" the component types (Armour and the others) switch every 24 s instead of every 8 s, so each one stays on the holotable long enough to read.

## [0.270.19] - 2026-11-15

### Fixed
- Data Uploader 0.81.3: big ship hulls (Polaris, Galaxy, Constellations …) are simplified as far as they stay gap-free instead of being kept unsimplified when the first simplify step tore them — Polaris 8.38 → 4.20 MB, Galaxy 3.23 → 1.41 MB. Hulls within the size budget are unchanged.

## [0.270.18] - 2026-11-15

### Changed
- Sign-in, password, star map, briefing and news retry buttons use the shared action control — the sign-in form keeps the page's one main step (#970).

### Fixed
- Main action buttons keep a readable 12 px label on touch screens.

## [0.270.17] - 2026-11-15

### Fixed
- Data Uploader 0.81.2: the 25 ships that never got a 3D model (Galaxy, Polaris, Perseus, Salvation, the Constellations, all Vanguards, Vulture, Hull B, Blade, Guardian MX, San'tok.yāi …) now build one. The uploader runs a fixed geometry converter; every existing model stays exactly as it was, so nothing is rebuilt.

## [0.270.16] - 2026-11-15

### Fixed
- Desktop app: signing in from Verse Companion versions up to 0.109.1 no longer ends on the 404 page — /desktop/connect forwards to /apps/starscape/connect and keeps the sign-in handoff (cb, state).

## [0.270.15] - 2026-11-15

### Fixed
- Ship energy panel (classic view): the readiness verdict shows a short label with the full reason in a tooltip, and the cooling-load numbers moved into their tooltip, so nothing runs past the field any more.

## [0.270.14] - 2026-11-15

### Changed
- A concept link opens the concept full screen in a new tab; the in-app page with a sub-header in between is gone.

## [0.270.13] - 2026-11-15

### Fixed
- Codex "New in": the hotfix build carries the live patch label (4.10.3) instead of the older branch name, entries are grouped by category with a header per block, and unnamed entries no longer show raw keys.

## [0.270.12] - 2026-11-15

### Changed
- HQ: retry, undo, crew, sharing and stock buttons use the shared action control — one main step per view, red tone for revoke and remove (#970).

## [0.270.11] - 2026-11-15

### Added
- Feedback composers have a microphone button for dictation (Alt+M / ⌥M), shown in its tooltip; spoken text appears live at the cursor.

## [0.270.10] - 2026-11-15

### Changed
- Telemetry: a finding that already has a feedback topic shows a speech bubble with a check mark that opens that topic.

## [0.270.9] - 2026-11-15

### Changed
- The "new version" notice is now a toast in the bottom-right stack (like undo), stays until you reload.
- All toasts line up with the round buttons at the bottom right; on phones they share one edge with the compare tray.
- The compare tray uses the same frame as the toasts and shows real names in its chips.

### Fixed
- Popups (undo, apps, wishlist) no longer show square corners around their rounded frame.
- Popup side rails no longer show a generic stand-in icon; only a fitting icon or a thin accent edge.

## [0.270.8] - 2026-11-15

### Removed
- The unused xAI (Grok) provider is gone: no more hourly xAI check, no Grok fallback for event summaries, and no xAI entry in the service list.

## [0.270.7] - 2026-11-15

### Changed
- Hangar: every action button uses the shared action control — one main step per view, red tone for delete (#970).

## [0.270.6] - 2026-11-15

### Fixed
- Data Uploader 0.81.1: 3D package re-runs no longer rewrite the 17 MB part index after every package — a fully cached pass is minutes instead of hours.
- Data Uploader: a statement timeout on a catalog batch splits the batch at once instead of resending it unchanged; silhouette batches start smaller.
- Data Uploader log: failed model conversions name the converter's real exception, cached ships are summarised in one line, and a Windows shutdown under a running job is recorded with its resume point.

## [0.270.5] - 2026-11-15

### Fixed
- Codex rank: a ship's place and the group median now count each hull once — editions and duplicate records of one hull no longer inflate a comparison group (#968).

### Changed
- Social pages: every action button uses the shared action control (one main step per page, red tone for report and delete) (#970).

## [0.270.4] - 2026-11-15

### Fixed
- The hourly service check now records the reason a provider gives for a refused request (for example missing credits or a blocked key) instead of a bare HTTP status, with any key in it masked.

## [0.270.3] - 2026-11-15

### Fixed
- With admin access the header no longer runs past a 1280 px window or breaks onto two rows at 1440 px: the admin entries fold into the Admin menu below 1600 px.
- Popup row cascades keep their exact 30 ms rhythm even on a busy machine.

## [0.270.1] - 2026-11-15

### Fixed
- Swap picker on phones: the "compare with" and "delta against" switches no longer run off the screen; their labels sit above them and the hint wraps.
- The image viewer no longer closes on a click beside the picture; use ✕ or Escape.

### Changed
- One quantity stepper everywhere (wish cart, wish list, HQ Nachschub), with labelled −/+ buttons and touch-sized targets.
- Choice pills in the HQ dialogs (claim channel, Nachschub target, wish/sell, buy/mine, mode, kind) share one control with arrow-key support.

## [0.270.0] - 2026-11-15

### Added
- Every popup now shares one frame in the "Kommando-Spalte" look: a coloured strip on the left with the popup's symbol and a vertical area label, the title and ✕ in the head, actions left in the footer with the main action first, and only the content scrolls.
- Admin-only popups carry a red top edge, admin-and-collaborator popups a copper one.
- On phones dialogs, panels and large windows open fullscreen; the back gesture closes the popup first and only then leaves the page.

### Changed
- Dialogs never close on a click beside them; Escape closes them and focus returns to where it was. The confirm dialog gets an ✕.
- Popup widths follow the four overlay sizes everywhere; the apps menu, wish list, hand-off and wish cart lost their own widths.
- Form fields in popups carry their label inside the field.
- Toasts have no ✕; the app notice offers "Später" instead.

## [0.269.1] - 2026-11-15

### Fixed
- The patch-tip update (one announced target, ±1 day) now actually reaches the database: its migration shared a version number with another one and would have been skipped.

## [0.269.0] - 2026-11-15

### Changed
- Focus indication is now a soft glow that only appears when navigating by keyboard — no more hard rings after a mouse click.
- Star maps never show a default constellation: with nothing discovered yet you see one single star, otherwise only the shape you discovered. The legend is gone; hovering a star explains it.
- Patch tip: there is only ever one tip — on the next patch CIG has actually announced. Without an announced patch there is no tip. A tip now counts as a hit within ±1 day (was ±2); existing tips were re-evaluated.
- Codex landing: "Alle …" and "+N neue & aktualisierte" sit together as one group, the hologram beam fans out from a light point, and the data sheet lists up to seven values with a "<Name> ansehen" button.
- Codex detail pages of items without a 3D model open on the Akte.
- The label in the search field takes only its text width and widens to show its remove button on hover.

### Fixed
- Small texts on the rank page, the patch-tip hint and the data sheet now meet the 12 px mobile minimum.

## [0.268.1] - 2026-11-15

### Fixed
- Admin telemetry: the attention line uses the singular when exactly one topic needs attention

## [0.268.0] - 2026-11-15

### Added
- PostHog as the single telemetry source: typed event catalogue across all areas, error-only session replay, dead clicks and heatmaps, source maps, `/ingest` proxy
- Server-side PostHog: errors and cron runs of every edge function, Claude call costs (`ai_calls` ledger + `$ai_generation`), desktop telemetry forwarding
- „PostHog-Wächter“: new errors, trend breaks, quota warnings and service outages land on the admin feedback board with problem, PostHog link and a proposed fix
- Admin telemetry page as topic cards, including external services (Claude, PostHog, Supabase, R2, UEX, RSI, xAI, readme.io)
- PostHog dashboards, actions and flags as code (`npm run posthog:apply`)

### Removed
- Own `telemetry_events` table and stats RPC, own web-vitals capture

## [0.267.1] - 2026-11-15

### Changed
- /verse HQ: the comm mast now towers over the hangar, the hall is lit on both flanks, the departing fighter shows its landing gear, the storage yard is two flat rows of containers instead of a pyramid, the runway lamps under the entrance blink from both outer ends in to the centre and stay within the hangar width, and the hangar carries the number "1".

## [0.267.0] - 2026-11-15

### Added
- Popups open as a hologram "Vektor-Aufriss": a spark at the trigger, a short light line, the outline unrolling from it, the window filling from the top and the content resolving from blur; closing collapses back into the spark.
- Large windows get a scrim with a faint dot grid instead of the horizon and star plate.

### Changed
- Open and close timings are staged per popup kind (menu 300 ms, dialog 500 ms, large window 900 ms); a re-open reverses from where the close stands; reduced motion shows popups instantly.
- The page no longer zooms in behind a large window.

## [0.266.0] - 2026-11-15

### Changed
- Codex: the "Schleichen" preset now works like silent running in the game: weapons, shields, quantum, tractor, radar and life support off, the drive at its minimum and the coolers only as high as needed to stay under 100 % cooling; a second cooler that is not needed goes off.
- Codex: the cooling meter is computed like in the game (100 % = output of the active coolers at their power), shows the headroom or the shortfall in percent and marks more than 100 % as a warning.

## [0.265.5] - 2026-11-15

### Added
- Concepts: an admin-only concept page for the HQ storage area: its own search over item, location and quantity, three quantity modes (one location, split across locations, nearby locations), a stable tab bar, and point notes by Ctrl/⌘+click that now also work on the mock.

## [0.265.4] - 2026-11-15

### Changed
- Starscape app: the wallpaper follows your rank like the website — Companions from tier 3 and the Amber tint from tier 4.
- Rank page: the extras (community star map, sun collection, badge and reward ideas) are tidy cards now; the locked ideas section reads as a calm hint, and the comet tip header wraps cleanly on phones.

## [0.265.3] - 2026-11-15

### Fixed
- HQ: in the recent changes list the item name uses the full width between amount and bookmark button; location and time share one line below it.

## [0.265.2] - 2026-11-15

### Fixed
- Codex: stacked modules (guns, shields, coolers, drives, missiles and more) keep the "3×" only on values that add up, such as damage, DPS, power and signatures; range, projectile speed, fire rate and timings show once. Modules with different stats are no longer stacked into one row.
- Codex: the energy dock can no longer be set above what the power plant supplies; info texts open beside the pips instead of covering them, the facts area is more compact, the screen-edge dock keeps every system on one row and starts level with the ship picture.

## [0.265.1] - 2026-11-15

### Changed
- Rank page: the header shows your current star map in outline, like the star map page, instead of the generic planet emblem.

## [0.265.0] - 2026-11-15

### Added
- Rank page: reward ideas with voting from tier 5 (Astrograf, 18 stars); admins can archive ideas. Replaces the old "suggest a top entry" form.
- Comet: an x.y.z tip that hits earns a sun splinter; three splinters make a small sun in the sun collection. Splinters never count as stars.
- New rank rewards: Companions (tier 3, older patch constellations faintly in your sky) and Amber tint (tier 4).
- Verse hub: the star-map planet shows a dot when the rank page has something new.

### Changed
- Rank tiers now count lit stars (1 · 3 · 7 · 12 · 18 · 26 · 35) instead of completed star maps, so every star moves the bar.
- Comet: the x.y.z tip comes first when a hotfix target is known; the target is now also detected from Evocati patch notes on Spectrum, before PTU or EPTU exist.
- Wallpapers: your constellation glows softly with a faint blue veil behind it, and 4K, phone and ultrawide are available from tier 1. The Starscape app draws the same glow and veil.

### Fixed
- Star map on phones: the comet strip no longer sits under the bottom search bar and feedback launcher.

## [0.264.0] - 2026-11-15

### Added
- Codex: the Offensive analysis of the classic ship view lists the mounted missiles in their own table (name, size, tracking signal, count, damage per missile and in total) with the full salvo, kept apart from the guns DPS. Missiles were missing before because their warhead damage was read from the place guns keep it.

## [0.263.3] - 2026-11-15

### Fixed
- Codex: the reset icon of a swapped module now sits in the corner of the favourite/hangar control, left of the info button, and no longer shifts the row when it appears or disappears; the reset icon at the Loadout heading keeps its space too.

## [0.263.2] - 2026-11-15

### Changed
- Concepts: the area-symbols and holo-table-border concept page has a third round that shows the classic view with every choice made so far, keeps the alternatives collapsed and adds the open points (cooler as thermometer, manned turrets, what goes into the holo table now).

## [0.263.1] - 2026-11-14

### Fixed
- Codex: a new data upload of an already published game build no longer writes into the live catalog while it runs. Every upload is staged as its own build, takes over what it skipped from the previous one, is checked for completeness and only then replaces the live build in one step, so the Codex never shows a mix of old and new data or half an upload.
- Codex: derived lookups ("matching ships", changed-in-patch markers) and cached comparison numbers now follow every new upload instead of keeping the data of an earlier one.

## [0.263.0] - 2026-11-14

### Added
- Rank page (`/verse/explorer/rank`) with seven tiers, an animated ladder, your star map as a gallery-style tile with lightbox and 4K / phone / ultrawide downloads, the series, rank rewards and "Meine Sternbilder"
- Comet tips on concrete x.y.z patches next to the line tip
- Admin satellite on the Verse hub and a completion celebration the next time you open a finished star map

### Changed
- Star map: gallery-style header, frameless "?" tour for every reader (it now explains everything the Logbuch did), quiet patch switcher top left, no sun, the comet leads, calmer background, rank crest with a "new" marker
- HQ on the Verse hub redrawn as hangar and storage yard; the hub's star-map miniature matches the map inside
- Wallpaper: realistic night sky without Milky Way, your constellation small but readable

### Fixed
- The star-map glyph in Verse headers no longer turns yellow after a comet hit

## [0.262.0] - 2026-11-13

### Changed
- Classic ship view: the explainer notes of the loadout blocks (shield generators, passive shield, countermeasures, missing stock weapons) moved behind an info icon with a tooltip at the block heading.

## [0.261.0] - 2026-11-13

### Added
- Classic ship view: a reset icon at the Loadout heading returns the whole loadout to stock (asks first when more than one slot changed), and every swapped slot and sub-slot has its own reset icon.

## [0.260.1] - 2026-11-13

### Changed
- Concept page for area symbols and holo-table borders: iteration 2 (admin picks preselected, redrawn turret/pod/shield-generator/O2 symbols, red offensive and blue defensive borders).

## [0.260.0] - 2026-11-12

### Added
- Connect screens for the Data Uploader and Starscape share one stage in the splash/404 look (VC Web — link — app).

### Changed
- Boot splash shows its logo, streaks and word only after 600 ms and leaves with a fade and a short push-in.
- The hint after "SCC-App starten" is a star toast that leaves by itself once the app is connected.

### Fixed
- Starscape connect page no longer answered by the 404.
- Data Uploader 0.81.0: no sends to a disposed renderer, no second run after a renderer reload, catalog upserts hash each payload once (statement timeouts), known-bad LOD0 meshes skipped, short converter cwd, async safeStorage, updater without the failing differential download, mission props no longer counted as ships, transient blueprint sign retry, heartbeat logging.

## [0.259.6] - 2026-11-12

### Changed
- Codex loadout: identical items stack in every block like the weapons do — shield generators and countermeasures included — as "3× …" with the "Einzeln" toggle; a passive shield generator keeps its own row next to the active ones. The shield note counts the generators instead of saying "all three".

## [0.259.5] - 2026-11-12

### Fixed
- Tooltips no longer stack: hovering an element with its own tooltip inside another tooltip-bearing element (e.g. a stat chip inside a loadout slot card) opens only the inner tooltip; the outer one returns when the pointer is back on the outer element.

## [0.259.4] - 2026-11-12

### Changed
- Codex loadout (classic view): the block boxes (Bewaffnung and the other loadout blocks) are built like the Offensive card — same 4px rounding, an even 1px border without the square-looking accent bar on top, same card background — and the weapon rows inside are rounded at 4px too.

## [0.259.3] - 2026-11-12

### Changed
- Codex mission bar: the unclear "Linse zurücksetzen" button is now "Zurück auf „Alles“", explains itself in a tooltip and only appears while a mission other than "Alles" is picked (ship and armour-set pages).

## [0.259.2] - 2026-11-12

### Fixed
- Concept pages linked from admin feedback (`/concept/<id>`) render as the real, clickable page instead of their HTML source. They load through a small loader page on the site that only accepts this project's own concept-page function.

## [0.259.1] - 2026-11-12

### Fixed
- The Verse Companion logo is the desktop app's current icon again everywhere on the site — browser tab, home-screen icon, link previews, header, login and apps menu — and in the browser extension, the Data Uploader 0.80.1 and Starscape 0.11.2. The site had kept the September version after the app redrew its icon in October.

## [0.259.0] - 2026-11-11

### Added
- Ships without authored decks (Idris) get decks derived from floor height, marked as derived in the deck plan, the hull facts and the Holotable; stairs, ladders and lifts appear on every level they connect and name where they lead (uploader 0.80.0).

## [0.258.1] - 2026-11-11

### Fixed
- Admin feedback, Alt+click picker: a click in the header, the bar, a navigation, a menu or a dialog now names that region ("Kopfzeile", "Menü „Konto“") instead of the page's route, and the Codex view only stands in front of clicks inside the page. An icon or image inside a button or link names the button or link ("Button „Profilbild (Konto-Menü)“" for the avatar) instead of a nameless "Bild".

## [0.258.0] - 2026-11-11

### Fixed
- Data Uploader 0.79.0: ship values validated against the wiki and erkul (Starlancer MAX/TAC, ROC/ROC-DS, Idris-M/P) — armour from the fitted armour item, ore pods by their real capacity, ground-vehicle top and reverse speed, fuel capacity, liveries from the game data (names, which ship they fit, 3D hull for the Starlancer), Wikelo special names, mission/event copies of a ship no longer listed as ships, no more hull-mass warning per variant.
- Codex ship facts show hull HP, hull mass and armour instead of a gap.

## [0.257.4] - 2026-11-11

### Fixed
- Header: the profile picture now sits level with the Merkliste and apps buttons instead of 2–3 px higher.

## [0.257.3] - 2026-11-11

### Fixed
- Verse hub (shell beta): the HQ link and label sit on the ground station on the planet; the space station no longer says HQ.
- Verse hub: News, Patches and Galerie show their name under the planet on hover, like the sun, instead of a tooltip.
- Verse hub: the placeholder below the stage has the hub's height, so the scrollbar no longer jumps when the hub appears.

## [0.257.2] - 2026-11-11

### Fixed
- Missile Einordnung: the comparison groups now hold what their names say. "Alle Lenkraketen" compares against every missile of its kind (no torpedoes, no rockets), "Alle Infrarot-Lenkraketen" only against the same tracking signal (IR, EM or cross-section), and "Alle S2-Lenkraketen" only against exactly the same size.

## [0.257.1] - 2026-11-11

### Fixed
- Kennzahlen: Dauer-DPS is no longer a copy of Salven-DPS. It now counts the pauses for reloading, energy regeneration and overheating; where a weapon has no known cycle yet, the cell says so instead of repeating the burst value.

## [0.257.0] - 2026-11-11

### Changed
- The Data Uploader is now called Verse Data Uploader everywhere: on the site, in the app's window and tray, and in the Windows start menu.

## [0.256.1] - 2026-11-11

### Fixed
- Swap picker: coolers, shields and drives show their type ("Kühler") under the name instead of repeating the product name in English.

## [0.256.0] - 2026-11-11

### Added
- Kamera-Welt (shell beta): Verse, Codex and HQ share one continuous camera scene. Page loads and every page and subpage switch are camera pans and zooms on straight paths instead of background swaps; the header morphs into the subheader, and on phones it moves into the bottom thumb bar.
- Verse hub projector: the newest item projects first, 5 s on and 5 s off, then projects back out in reverse.
- Popups open and close as one motion (Horizont); small menus close as a real reverse.
- Hovering, focusing or pressing a link prepares the target page's code and data before the click.

### Changed
- Reduced motion crossfades only the scene in 420 ms; the page stays clickable during the fade.
- Codex, HQ and the Verse hub build their lower parts after the camera has landed, so the flight stays smoother.

### Fixed
- Scrolling on /codex and /hq: far fewer stutter frames (snap no longer pulls back each wheel notch, no page-wide restyles while scrolling).
- Ship detail on phones: the floating button column no longer covers the Hangar button.
- Restored the named loadout layouts with share link and the Codex landing side panes, which an earlier merge had dropped.

## [0.255.0] - 2026-11-10

### Changed
- Settings → Feedback-Button: switching the feedback button off now also hides the beta button for collaborators and admins — one shared setting.

## [0.254.0] - 2026-11-11

### Added
- Holotisch: type callouts with a swap button, the ◆ marker for parts that differ from the stock loadout, a hangar menu for Werk, exemplars and wishes, AI name and summary per exemplar.
- Holotisch: changes in your own exemplar save on their own with a short toast; parts inside gimbals can be saved; wishes keep their loadout.
- Deck plan and room chips show translated room names.

### Changed
- Holotisch: one bottom row (Akte · Außen · Innen · part filters), a lighter header, a fixed right card (Einordnung · Bauteile · Änderungen) with rank, group picker, hexagon ⇄ bars and a single-line patch choice.
- 3D view keeps its distance while rotating.

### Fixed
- Swap picker was empty for coolers, shields, quantum drives and life support, and wrapped item names letter by letter.
- Opening an exemplar no longer leads to a dead hangar route; removing the active exemplar no longer leaves its draft behind.

## [0.253.0] - 2026-11-11

### Added
- Settings → Feedback-Button: an admin can switch the feedback title to a plain green/red routine light (working or reachable = green, offline or paused = red), saved per account; everyone else keeps the four-colour light.

## [0.252.0] - 2026-11-11

### Added
- Codex classic ship view: clicking a hotspot in the 3D overlay opens a small popup over the Einordnung with that part's own 3D model and its key values; another hotspot swaps it, X or Escape close it.

## [0.251.2] - 2026-11-10

### Fixed
- Codex classic ship view: the "Nur n Schiffe in dieser Gruppe" hint of the Einordnung is a small warning marker beside the group bar with the text as its tooltip, so picking a small group no longer shifts the card or the headline.

## [0.251.1] - 2026-11-10

### Fixed
- Codex classic ship view: the hangar button sits in its own row above the headline, so the ship picture and the Einordnung start on the same line and the picture still ends level with the Einordnung.

## [0.251.0] - 2026-11-10

### Added
- Codex classic ship view: "Zur 3D-Ansicht wechseln" opens a small non-modal overlay over the picture and "Dein Exemplar" with the same 3D view as the Holotisch, nose front-left and a slow counter-clockwise turn over the front (still under reduced motion), plus a "Vollbild" button; X or Escape go back.

## [0.250.6] - 2026-11-10

### Changed
- Codex classic ship view: the "Zelle & feste Systeme" block starts collapsed also under the default "Alles" Einsatz and opens with a click; every other block still starts expanded.

## [0.250.5] - 2026-11-10

### Fixed
- Codex Einordnung: the scope bar (Alle/Art/Größe/Signal) always stays visible; a missile group with too few differing values keeps its scope and shows "Nicht genug Vergleichswerte" instead of the score, plus the bars for the values that still differ.

## [0.250.4] - 2026-11-10

### Fixed
- HQ inventory: all containers share one tile size instead of a quantity-based one, and Hangar and Sammlung tiles keep a fixed height; long names and details are shortened instead of growing the tile.

## [0.250.3] - 2026-11-10

### Changed
- Codex classic ship view: the Loadout column drops its outer card; like Analyse, only the heading (Loadout, count, info) sits above the individual area boxes, which keep their backgrounds.

## [0.250.2] - 2026-11-10

### Changed
- Codex classic ship view: the Einordnung card shows the same content as on the Holotisch (group names, comparison line, "Besser als n %", side note and the same values) while keeping its classic layout and position.

## [0.250.1] - 2026-11-10

### Fixed
- HQ: a dialog that blocks page scroll (e.g. "Einträge löschen?") no longer makes the collapsed headline expand as if the page were back at the top.

## [0.250.0] - 2026-11-10

### Changed
- Codex classic ship view: the separate draft box is gone; the Einsatz row now carries a narrow layout dropdown ("Neu" plus the saved layouts), a save icon with an unsaved-changes dot, the share link and a cart icon (still disabled), while the Einsatz chips keep their size.

## [0.249.0] - 2026-11-10

### Added
- Codex ship loadout: every missile shows its damage as the headline figure (rack total), plus range, speed and lock time, and a tag with its seeker signal (infrared, electromagnetic or cross-section); a value missing in the data leaves its line out.

## [0.248.2] - 2026-11-10

### Fixed
- Codex classic ship view: the empty crumb row above the headline is gone, so the maker and role line sits under the normal page spacing instead of a large gap.

## [0.248.1] - 2026-11-10

### Fixed
- **Deck plans: rooms land on their deck (Data Uploader 0.77.1).** Rooms the game data files under no deck now go to the deck of the authored rooms on their floor level, taken from the ship and its sister hulls. The Starlancer MAX shows its rooms on Deck 01 and Deck 02 instead of all 24 under "All rooms"; the Carrack keeps 5 rooms under "Other rooms" instead of 20, the Ironclad none instead of 7. Ships whose whole family names no deck for any room (890 Jump, Retaliator, Redeemer, Starlifter, Vulture) keep the "All rooms" deck. Takes effect with the next uploader run.

## [0.248.0] - 2026-11-09

### Added
- Classic ship view: saved loadouts become named layouts per ship (Layout 1, 2, …) with a switch, "Neues Layout", "Layout speichern" into the picked layout, and a button that copies a share link opening the layout as an unsaved draft for the receiver.

## [0.247.1] - 2026-11-09

### Fixed
- Codex landing: the Codex list on the left and the Datenblatt on the right now always share the hologram box, so both side panes are the same size and the Datenblatt frame fills its pane.

## [0.247.0] - 2026-11-09

### Changed
- Codex landing: the "neu in diesem Patch" list keeps the current patch first and fills the remaining rows with items from earlier patches, each under its own patch heading, without growing the panel.

## [0.246.1] - 2026-11-09

### Changed
- Codex classic ship view: the separate tool row under the ship picture is gone; edition and livery pickers and the remaining actions now sit in the action row.

## [0.246.0] - 2026-11-09

### Added
- New start screen: a quantum streak field with the animated app logo while the app loads.
- A real "not found" page for unknown addresses (4 · logo · 4 with suggestions) instead of silently landing on Verse.
- A calm "Das dauert länger als sonst" hint with retry when a page takes more than about 8 seconds.
- Codex ship pages draw the ship's real silhouette while they load.

## [0.245.1] - 2026-11-09

### Changed
- HQ: **Lager** replaces "Bestand" as the umbrella term; its parts are Inventar, Hangar and Sammlungen. The HQ rail entry, the search scope ("Im Lager suchen …") and every message follow. English uses "Storage" / "Collections".

## [0.245.0] - 2026-11-09

### Added
- Header wishlist popout: up to 7 positions with quantity stepper, move into a Nachschub and remove, then the whole wishlist.

### Changed
- Apps and profile buttons share the wishlist's icon style; opening one header popout closes the others.
- Profile menu: sign-out as an icon next to name and email; order Social, Einstellungen, Admin, Integrationen, Ansehen als.
- Phones no longer show the Apps button or app launch/status surfaces in HQ.
- Admin hub and HQ overview heroes no longer show a subtitle line.

### Fixed
- Nachschub events: ticking an event selects all its rewards.
- HQ Statistik no longer scrolls past its content.

## [0.244.1] - 2026-11-09

### Changed
- Codex patch list: completely new ships and items come first, each with a "neu" tag, then the updated ones; the link reads "+ N neue & aktualisierte".

## [0.244.0] - 2026-11-09

### Added
- HQ Bestand as a cargo deck: tabs Alles · Inventar · Hangar · Sammlung without counts, one filter bar with Codex sub-kinds and a grouped place select, bays per place, resource containers with average quality, table mode, selection by highlight.
- Reservations for friends or free text with amount, quality stack and expiry; friends see reservations made for them.
- Load log at the top with the last changes and the last ten removals; reorder all of them.
- Search alternatives at ≤ 3 hits: found elsewhere, wish and plan with a minimum quality, swap, craft.
- Add a Bestand selection to an existing or new Nachschub; new Nachschub type "Verkauf" with an aUEC goal; gather line over several places.
- Quality stacks per inventory item (backward compatible with the shipped desktop app), dismantle-yield fields in the Codex.

### Fixed
- The HQ quick-scroll rail no longer covers page content on 1024–1340 px screens.
- The Bestand header no longer overflows on phones; the subheader search chip follows the Bestand tab.

## [0.242.0] - 2026-11-09

### Added
- Not-found pages for unknown Codex entries, locker sets and gallery images, with a way back to the list.

### Fixed
- "Mehr in Codex" sits exactly where "Mehr im Verse" sits, at every window size.
- "Neu in <Patch>" compares against the previous patch, not against a rebuild of the same patch; the nightly cleanup keeps that comparison build.
- Behind an open dialog the rest of the page can no longer be reached with the keyboard or a screen reader.
- After deleting a Nachschub the focus moves to the next one, never onto its delete button.
- The Bestand tab (Inventar/Hangar/Sammlung) is kept in the address, so a reload or a shared link opens it again.
- "In einen Nachschub" in the wish list does nothing while nothing is selected.
- The "add" tiles in Bestand are announced as buttons.

## [0.241.3] - 2026-11-09

### Changed
- Development: the Codex landing's data-sheet fit (#320) is tested at four real window sizes instead of forced landing heights.

## [0.241.2] - 2026-11-09

### Fixed
- HQ "App starten": a browser that has seen the app waits 15 s for it before saying it got no word, so a slow start no longer shows "Die App hat nicht reagiert"; the hint can be closed while waiting.
- HQ page rail: hovering a page shows its name as plain text instead of a pill; the bar on the left marks the current page.
- HQ Nachschub: a new Nachschub is never named "Neuer Nachschub" — an event-only one takes the event's name, otherwise "Vorrat vom <Datum>"; Einsatz names read naturally ("Titan-Erz abbauen") and suggested names avoid lists and colon forms.

## [0.241.1] - 2026-11-09

### Changed
- Development: test comments describe the Vitest test window instead of Karma's, and the overlay scroll spec waits for the router instead of a fixed 40 ms.

## [0.241.0] - 2026-11-09

### Added
- Codex landing: when a patch brings nothing new, the list offers entries of the category to discover instead of an empty box — no wheel and no scrolling, the rest sits behind "+ N weitere"; what counts as new or changed is now recorded per patch, so a second build of the same patch no longer erases it.
- Codex head: "1× im Hangar · Gezeigt: Serie" makes clear the page shows the stock ship, not your own copy.
- Silhouettes of components, ammo and small items follow the real outline from their best side, with fine inner edges (Data Uploader 0.76.0, takes effect after the next upload).
- Admin feedback: an item counts as done only once it is live; merged but not yet deployed shows "Deploy ausstehend".

### Fixed
- Codex: category tabs stay on one row at a 1280px window; the hero no longer calls a discovery pick or a merely changed entry "neu".
- Feedback watcher: a hanging database call no longer ends a run with "exit null", and a second start no longer runs alongside the first.

## [0.240.2] - 2026-11-09

### Fixed
- Codex ship list: the shop location follows the price directly instead of sitting far to the right with a large gap; size and the HQ icons keep the right end of the row.

## [0.240.1] - 2026-11-09

### Fixed
- HQ Planen: "In einen Nachschub" from the cart on another page opens the Nachschub flow again instead of failing.
- HQ Nachschub flow: "Kaufen" / "Abbauen" set the way of a material line (clicking the active one no longer flips it); a refused rename shows its error; an event chosen while editing binds the Nachschub to that event.
- HQ: Einsätze of a deleted Nachschub no longer linger on the Start tile or get ticked by the live agent.
- HQ events: a claim whose Bestand write fails stays open with an error; ended events leave long-open tabs; the end-of-event archive runs per account and after a failed load.
- HQ Bestand: handing out a reservation larger than what is left no longer fails silently.
- HQ texts: the Start "Jetzt" tile names event steps, the Jetzt log shows German dates and names common game events, the new-Nachschub dialog shows the same slot number as the board.
- "Auf dem Handy weitermachen": the connected-phone hint and the sign-out confirmation show text instead of raw keys.
- HQ person stage: the "Waffen" archive link opens the weapons list instead of Verse.
- Covered controls: HQ content no longer sits under the page rail (1024–1439 px) or the app-status chip on phones; the beta switch stays below dialogs; the wishlist cart footer keeps clear of the feedback button on phones.
- Footer: the fan-site notice closes on Escape and on a click beside it.
- Wishlist: a removal is saved when the tab is hidden or closed inside the undo window.

## [0.240.0] - 2026-11-09

### Changed
- Development: the unit tests run on Vitest in a real Chromium browser instead of Karma and Jasmine; the whole suite takes about 45 s instead of 80 s.

## [0.239.7] - 2026-11-09

### Changed
- Feedback chat: "＋ Neues Thema" puts the cursor straight into the input, and Ctrl/Alt hide the launcher and panel only while the pointer is outside the panel.

## [0.239.6] - 2026-11-09

### Changed
- Admin hub: tiles in three labelled groups (people & access, operations, content & data) on one even grid, all tiles the same width with no lone tile in a row.

## [0.239.5] - 2026-11-08

### Changed
- HQ start: Inventar and Planen tiles share one fixed size, their text links are gone (the tooltip on hover/focus says what opens), and open events are one slim line (count, names, "+N").

## [0.239.4] - 2026-11-08

### Fixed
- HQ (beta): the old hangar tab page is gone — `/hq/hangar` now opens HQ Bestand › Hangar.
- Removed the dead app bridges `/hangar/import`, `/starscape`, `/uploader/auth` and `/desktop/connect` (their callers use the removed host).
- Browser extension 0.1.5: no more old host, popup opens the hangar again; uploader download link and sitemap point at live pages.
- Starscape 0.11.1: signs in and opens the gallery on the current host again.
- FPS equip: "Meine Sets" leads to the sets instead of the hangar.

## [0.239.3] - 2026-11-08

### Changed
- Verse: the auroras over the background planet are always visible, drifting slowly between weaker and stronger phases with more frequent strong bursts (a faint still aurora under reduced motion).

## [0.239.2] - 2026-11-08

### Changed
- Classic ship view: the "Dein Exemplar" / "Haben?" card sits directly under the ship picture instead of in the headline column.

## [0.239.1] - 2026-11-08

### Fixed
- Codex landing: the data sheet beside the hologram projector matches its top and bottom at every window size and after every item switch.

## [0.239.0] - 2026-11-08

### Added
- HQ: the App-Status chip bottom left on every HQ page, Start included, also before the desktop app was ever connected. Four states with their own mark: App fehlt (dashed ring, "App downloaden"), App aus (grey ring, "zuletzt vor …", "App starten"), App bereit (green ring, "wartet auf Star Citizen"), Tracking (glowing dot, the last event that matters for the page).
- HQ: every page explains on the chip what the app does there ("Aussicht"); while the app is missing it opens once per page.

### Changed
- HQ: the chip sits right of the hand-off launcher instead of under it, above the footer on Statistik and above the page bar on tablets.
- HQ: the Start "Jetzt" tile and the Jetzt connect block use the same state words and buttons as the chip.
- The desktop app is called "App" in the UI (no more "Companion-App" / "SCC-App"); "vor 1 Tag" instead of "vor 1 Tagen".

## [0.238.8] - 2026-11-08

### Fixed
- Feature branches no longer create Vercel deployments at all (`git.deploymentEnabled`): canceled previews counted toward the Hobby limit of 100 per day and blocked production deploys.

## [0.238.7] - 2026-11-08

### Added
- Ship detail (classic): save named loadouts per ship in this browser, recall or delete them from the Einsatz row; a disabled "Komponenten in den Warenkorb" button prepares the future cart.

## [0.238.6] - 2026-11-08

### Fixed
- Codex: after scrolling down into "Mehr in Codex" you can scroll back up; the address bar shows /codex or /codex#more instead of /codex/index, old /codex/index links still land below with their filters.

## [0.238.5] - 2026-11-08

### Fixed
- Codex landing: the "new in this patch" list is only as tall as its content and lists the new items of every category, each with its category glyph.

## [0.238.4] - 2026-11-08

### Fixed
- Classic ship view: the ship picture grows with the masthead, so actions and tools end level with the classification card and the empty block above the KPI band is gone.

## [0.238.3] - 2026-11-08

### Changed
- Patches: a click on 4.10.3 opens the 4.10.3 changes ("part of Alpha 4.10", with a link back to the whole patch); under 4.10 the newest version is listed first, and the PTU panel links to both.

## [0.238.2] - 2026-11-08

### Fixed
- Codex index: the area tree always ends inside the visible screen (also embedded in /codex), the page keeps scrolling past its end, and a click on an open group like "Hersteller" folds it without leaving the area.

## [0.238.1] - 2026-11-08

### Changed
- Codex index: every ship row has the same height; the aUEC price sits right next to the maker, the location has a fixed end column of at most two lines (all shops in the tooltip), and the HQ icons stay in the same row (on phones they move to a line below).

## [0.238.0] - 2026-11-08

### Added
- Codex: "Mehr in Codex" — the full index with filters is the lower part of /codex, reached by scrolling like "Mehr im Verse"; /codex/index links straight into it.
- Codex: Klassisch / Holotisch for every non-ship item (corner toggle, Klassisch first, then remembered); Holotisch ranks weapons, shields, power plants, coolers and quantum drives against their peers.
- Star map: the header shows your current star map in small; "Komet" is now "Patch-Tipp".
- A muted copper colour marks surfaces admins and collaborators see; red stays admin-only.

### Changed
- No visible "Nur Admin" / "Nur Admin & Collaborator" hints anywhere — the colour carries it, screen readers and tooltips keep the words.
- Codex landing data sheet is as tall as the column beside it and never scrolls; engine physics rows are gone.
- HQ: "App downloaden" / "App starten"; the event marker reads "N offene Events" with the names on one line and "+N".

### Fixed
- Data Uploader: the dock's CPU total matches Task Manager and never freezes at 100 % (uploader 0.75.3).
- HQ: "Companion-App verbunden" only when the SCC app is connected; start page and Jetzt agree.
- Star map: a tip whose day has passed reads missed.
- HQ start page error on load (event names), and two small-text spots on phones.

## [0.237.1] - 2026-11-08

### Changed
- Dependencies: Angular build/CLI/CDK/Material 22.2.6, supabase-js 2.119.0, Supabase CLI 3.0.0, uploader vitest 5.1.0.
- `npm run db:push` passes `--remote --yes` (Supabase CLI 3 targets the local stack otherwise) and `npm run functions:deploy` passes `--yes`.
- jasmine-core and @types/jasmine stay on 6.x: jasmine 7 breaks zone.js testing, Dependabot skips their majors for now.

## [0.237.0] - 2026-11-08

### Added
- New Nachschub: the Wunschliste has its own search inside the flow; hits go onto the wishlist and are ticked at once.
- Crafting checks the blueprint (Sammlung) and the ingredients (Inventar) and plans a mission for a missing blueprint and the missing material.
- `blueprint.received` from the companion app puts the blueprint into the Sammlung and closes its mission step (undoable).
- Planen: "Einsatz hinzufügen" inline under the Einsätze, guided by what you do, to what, where and how many.

### Changed
- Cart: a click on a position's picture or name ticks it; the Codex page is its own arrow. "In einen Nachschub" opens the flow on its Einsätze.
- New Nachschub has two steps (Auswählen, Einsätze); the name sits on top, the summary step is gone.
- Planen always shows all seven slots, then the Archiv; "In Jetzt ausführen" and "Leeren" are gone from the panel.
- Modal dialogs close only through their X, Abbrechen or Escape, never on a click beside them.

## [0.236.0] - 2026-11-08

### Added
- Verse landing: an HQ station in the sky shows one line about the HQ (running event, open Nachschub, or an all-clear) and links to the HQ.
- Gallery: upvote in the single view and in fullscreen.
- Apps menu: the SCC App shows its version and download size, read through the new `scc-release-meta` edge function.
- Data Uploader: the time estimate covers the whole run and learns from your earlier runs.

### Changed
- Patch renames are handled everywhere: 4.11 now appears as 5.0 in the comet tip, star map and patch news.
- A comet tip whose date has passed shows "missed".
- Verse landing: larger sun placed lower, smaller star map and planets.
- Holotable: the Top-3 block is gone; perspectives and the Einsatz bar form one box.
- Apps menu: two-line descriptions, real tray icons, no collaborator badge.
- Data Uploader: dock shows the mode without the word "Performance"; times read as hours and minutes.
- Starscape: tray menu styled like the Data Uploader's.

### Fixed
- Data Uploader shows available updates at start and after a manual refresh.
- 3D packages no longer fail on duplicate placement ids; converter failures retry cleanly.
- Uploads no longer fail on a transient storage signing error.

## [0.234.0] - 2026-11-08

### Added
- Ship and item pages open with one head strip: patch, whether it is in your Hangar or Inventar, and your variant. The build number is gone from the head.
- Ownership card on top of the panel ("Haben?" / "Dein Exemplar" / "Dein Bestand") with wishlist, hangar, rename, note, pin and remove; inventory items can now carry a note and a pin.
- Klassisch / Holotisch is a toggle button in the bottom-right corner, above the feedback button.

### Changed
- One share button per page, on the feedback button's line; on ship pages it opens the share menu incl. "save & share as hangar link".

### Fixed
- The share button no longer floats on its own above the Holotisch bar.
- Opening a hangar ship no longer flashes the Codex address first.

## [0.233.0] - 2026-11-08

### Changed
- Verse Companion rename, stage 2: saved browser state (hangar recents, upcoming-ship favorites and baseline, news bookmarks) moves from `sc-companion.*` to `verse-companion.*` keys on first read, nothing is lost; the cookie-consent decline clears both names.
- The browser-extension handover uses `verse-companion-*` message ids. The web still talks to extensions up to 0.1.3 and accepts both ids.
- Edge functions identify themselves as `VerseCompanion/x` in their User-Agent.
- The package and build output are now named `verse-companion` (`dist/verse-companion/browser`).
- Translator outreach mails and the AI translation credit say Verse Companion.

### Added
- The social preview image (OG) carries the official Fan Kit "Made by the Community" logo.
- Browser extension 0.1.4: accepts both bridge ids and sends the new one.

## [0.232.6] - 2026-11-08

### Fixed
- HQ events: an event whose estimated end lies more than two weeks in the past no longer shows as open in Planen and on Start.

## [0.232.5] - 2026-11-08

### Fixed
- Admin event sheets: "Neu auswerten" reaches the extraction again (the browser preflight was refused).

## [0.232.4] - 2026-11-08

### Fixed
- Admin event sheets: "Neu auswerten" reaches the extraction again (the browser preflight was refused).

## [0.232.3] - 2026-11-08

### Changed
- Footer: the always-visible fan-site notice line is gone; the disclaimer stays in the "Made by the Community" badge bubble and on About, Imprint and Login.

## [0.232.2] - 2026-11-08

### Fixed
- Event data sheets: the AI extraction no longer fails with a 400 from the model API.

## [0.232.1] - 2026-11-08

### Fixed
- Browser extension 0.1.3, Starscape and the Data Uploader point to https://versecompanion-alpha.vercel.app after the old addresses were removed.

## [0.232.0] - 2026-11-08

### Changed
- Bestand: "Blaupause anlegen" picks the blueprint from the Codex instead of free text, so it links to its page and its materials
- Ship verification probes the Verse Companion host

## [0.230.1] - 2026-11-08

### Fixed
- Event migrations renumbered past a version already taken on the remote ledger, so `db push` applies them instead of skipping the event data sheet.

## [0.230.0] - 2026-11-08

### Added
- HQ: limited-time events as a Nachschub way — event data sheet with AI extraction (`sc-event-sheet`) and admin review with history, event and sightseeing Nachschub, one "+" slot with an "Event verfügbar" teaser, events in the new-Nachschub dialog, "Event" as a fourth way per line, Jetzt offer in the event area, claim as pledge / ingame / both, HQ Start marker with deadline, done events in Statistik.

### Changed
- HQ Planen: the slot row shows only the next free slot and starts with the oldest Nachschub.

## [0.229.0] - 2026-11-08

### Fixed
- Nachschub audit: an owned ship can be wished again with a quantity, and buying a wished ship fulfils one copy
- Nachschub lines close once per stock gain, counted from each line's own starting stock; arrivals are no longer counted twice
- Undo of "Leeren" and "Löschen" brings the Nachschub lines back
- Einsätze can be proposed for existing lines, renamed and added by hand; the cart handles all 7 slots taken
- Esc and outside click close dialogs and popovers reliably; locale dates and retired wording fixed
- Blueprint material wishes use one multiplier; the ship detail page has a wish stepper

## [0.228.0] - 2026-11-08

### Changed
- The app is now called **Verse Companion** – unofficial fan tool for Star Citizen. Name and public host live in one place (`src/brand.json`, `scripts/apply-brand.mjs`).
- New public address: https://versecompanion-alpha.vercel.app (sc-companion.vercel.app keeps working).
- The fan-site notice, the link to robertsspaceindustries.com and the trademark notice are now always visible in the footer, on the login page and on About, with the official Fan Kit "Made By The Community" logo.
- Browser extension 0.1.2: clearer store description, new host.

## [0.227.0] - 2026-11-08

### Added
- Game translation: community packs (German, Italian, Brazilian Portuguese, Japanese, Russian) can be imported once as the starting point; CIG's own text always wins, the AI only fills gaps and new patch lines
- Translation learning step: glossary, style and term corrections grow with every upload at low token cost, with a capped web research budget
- Admin Karteikarten for translation calls the AI can't settle, with points, streak and leaderboard
- Admin hint when CIG changes a line an admin had corrected, with the original diff
- Maintainer outreach drafts per licence (drafts only, approval by protected admins, never sent automatically)

### Changed
- Translation spend from learning is booked separately in the ledger and counts toward the monthly cap

## [0.226.1] - 2026-11-08

### Fixed
- Nachschub and Einsatz names are suggested again in the browser (the naming function rejected the browser's preflight request)

## [0.226.0] - 2026-11-08

### Added
- HQ Nachschub: up to 7 named Nachschübe with Einsätze and an archive, filled from the wishlist; names suggested automatically
- Wishlist with quantities, a Warenkorb dialog and „Passt dazu“ suggestions (armor, weapons, ship components, missiles, consumables)
- Schnellzugriff in the header: recently opened (top 3, up to 7) and the top of the wishlist
- Bestand tab „Sammlung“: blueprints, collected news and up-voted wallpapers
- Per-line choice in an Einsatz: buy, craft or gather; lines without a merchant get a Codex link, a place picker or removal

### Changed
- Codex item detail (weapons, armor, blueprints, missiles) in the holotable style with wishlist and inventory nodes
- Planen shows only Nachschübe and Einsätze; the old selection/route mode, prices, community opt-in, blueprint progress and shared Einsätze left Planen
- „Lesezeichen“ is gone: news are collected instead

### Fixed
- Holotable stat chips are 48 px tap targets on touch devices

## [0.225.16] - 2026-11-07

### Fixed
- Codex index: the "Area" tree on the left now fits the screen below the header and above the bottom launcher row, so its last entries stay reachable when you scroll it to the end.

### Added
- Codex index: every group in the "Area" tree (for example Manufacturers) has a fold button, and clicking the open group you are in folds it again, without leaving the area.

## [0.225.15] - 2026-11-07

### Added
- Patch News: a panel for the build currently in the PTU (generic, e.g. 4.10.3) shows when it should reach LIVE: our estimate from the median PTU-to-LIVE time of earlier versions, and separately the official LIVE deployment RSI schedules on its status site with a source link, or "no official date yet".

## [0.225.14] - 2026-11-07

### Fixed
- Verse News, Patches and Gallery: the end of the list keeps clear of the footer, so the news stream's "show N more" button no longer sits under the footer's area links.

## [0.225.13] - 2026-11-07

### Changed
- Codex ship list: a row only says "from" when the shops really ask different prices; a single price reads as the plain price. Maker, price and shop now sit in fixed columns, so a long maker name no longer shifts the price, and the shop is written out ("Area18 – Astro Armada", "+N more" with all shops in the tooltip) instead of "1 place".

## [0.225.12] - 2026-11-07

### Added
- Codex blueprint list: signed-in readers get an "Only mine" filter (`?own=1`) and an "I have this blueprint" toggle per row, a second way besides the SCC App to mark a blueprint as owned. Both use the HQ inventory blueprint shelf the item path already writes.

## [0.225.11] - 2026-11-07

### Fixed
- Missile pages: the 3D model opens with the nose turned towards the reader at a three-quarter angle instead of showing the exhaust.
- Missile pages: when the current data has no damage, speed, agility and range yet, the Einordnung says so and names the uploader version that brings them, instead of an empty card with a bare dash.

## [0.225.10] - 2026-11-07

### Fixed
- Admin feedback: the panel now stays faded while either Ctrl or Alt is held, in any press/release order — holding Alt, pressing Ctrl and letting go of Alt no longer stops Ctrl from working. Ctrl+click and Alt+click still pick after such a mixed sequence.

## [0.225.9] - 2026-11-07

### Added
- HQ stock: the stock list works like a store counter — −/+ per row, store, take out, set the amount, delete with a confirmation, and reservations ("1 SCU for player X / sale") with free and reserved amounts per row.

## [0.225.8] - 2026-11-07

### Fixed
- Data uploader 0.75.2: after the ships, the weapon, item and armor package upload shows its own progress instead of sitting on "312 / 312", and uploads four packages at once.

## [0.225.7] - 2026-11-07

### Fixed
- /verse news: a tile now opens as soon as the pointer moves slowly over it or stops on it, while a fast sweep across the tiles opens nothing (pointer speed instead of a rest timer).

## [0.225.6] - 2026-11-07

### Fixed
- Data uploader 0.75.1: FPS weapons whose model is a single mesh (every unbranded gun, the Behring P8-AR, the Hedeby Gallant and their paint variants) now get a 3D package instead of a "package skipped" warning per variant; leftover skips are one summary line per run.

## [0.225.5] - 2026-11-07

### Fixed
- Feedback routine: the headless run is pinned to Opus with medium effort and a 5-minute prompt cache; complex topics get devops agents with higher effort.

## [0.225.4] - 2026-11-07

### Changed
- Dependencies: Angular 22.2.4/22.2.5, ngx-translate 18.1, posthog-js, tslib, eslint and typescript-eslint updated; the data uploader moves to Electron 45.1.

## [0.225.3] - 2026-11-07

### Changed
- Missile pages: the Einordnung now ranks damage, speed, agility and range.

## [0.225.2] - 2026-11-07

### Changed
- Footer bar: Verse, Codex and HQ links now sit in the footer; the test block under the Verse patches is gone.

## [0.225.1] - 2026-11-07

### Fixed
- Verse hub: news tiles keep their original open/close speed; only the delay before a tile reacts to the pointer is 30 % as fast.

## [0.225.0] - 2026-11-07

### Added
- Holotable lower part rebuilt: parts first in four columns under the strip's areas, a left side column with description, where to buy and variants & compare, perspectives docked onto the strip with an energy row (swipe on phones).
- Schema view: deck plan as chips in "Einfach", callouts on the drawing instead of the list below it, keyboard-focusable markers.
- Own ship under HQ > Hangar (shell beta): the ship page renders the Codex view in place with rename, note, pin and remove.
- Starscape tray menu: fan-made entry, the pause item names its action (pause / resume), "Meine Sternbilder" under "Bildauswahl", autostart and diagnostics under "Konto".

### Changed
- Einordnung is the first panel tab; groups under 8 ships stay pickable with a "nur N Schiffe" hint; a picked group is remembered per ship for 12 hours.
- Shell beta: no hangar button on the holotable, landing or classic page; the Codex shows no personal mode and sends old `?mine` / `?v=` links to the HQ ship page.
- Gallery subtitle credits Cloud Imperium Games and links the Starscape app; the word "crawl" is gone.

### Fixed
- The HQ patch hint opens the own ship's variant instead of the hangar list.

## [0.224.0] - 2026-11-07

### Added
- HQ Planen shows how far each blueprint is: one card per blueprint counts the materials in Nachschub that are ready (#895).
- HQ Planen lists commodity prices per terminal from UEX, labelled as a community source with their age (#902).
- Groups on the Social page: create a group, invite by code, roles, leave, remove and delete; an Einsatz can be shared with a group. Blocks are respected everywhere (#903).
- A shared Einsatz shows every invitee who accepted, who declined and who took which slot, by name (#938).
- Ship signatures come from a model of the power allocation: idle, current, maximum and quantum EM and IR, labelled as a model with its formula (#967).

### Changed
- "EM max" was the value at default allocation; it is now called current, and the maximum is a real maximum (#967).

## [0.223.1] - 2026-11-07

### Fixed
- Codex landing: the 3D ship in the hologram fills its box again instead of sitting small, low and cut off.
- Codex landing: the bracket beside the hologram is exactly as tall as the callout column on the left.

## [0.223.0] - 2026-11-07

### Added
- The Codex index has its own search in the list head, next to "Neu/Aktualisiert im letzten Patch" and the sort.
- Ships can be filtered by role (the eight RSI roles), crew (1, 2–3, 4–8, 9+) and size S1–S6. Sizes appear after the next game data upload.
- Ship rows show where to buy them: "ab X aUEC · N Orte". The shop button opens every in-game offer right under the row, with the item path and a link into the HQ plan.
- Settings → Codex can show game objects nobody can use (doors, seats, displays …) as "Nicht nutzbar". The search then lists them after every usable hit.
- Data Uploader 0.75.0 reads the ship size class from the game files.

### Changed
- The Codex index stands in two columns from the top: title and area tree on the left, filters and list on the right.
- The area tree follows what a player uses: ship weapons, missiles and bombs, modules and ore pods and ship ammunition sit under Schiffe; Waffen and Munition hold on-foot gear only. Components are grouped by kind, items by food and drinks, clothing, medical and gadgets, attachments, suits, paints, decoration and misc. Ships have a sub area per manufacturer, blueprints per group.
- Game objects nobody can use are hidden from the area tree, the lists and the search.

## [0.222.0] - 2026-11-07

### Added
- HQ Jetzt shows your current zone while you play: restricted area, comm array down, armistice or monitored space. A zone from an earlier session never shows as current.
- HQ Statistik has a completion rate tile with failed and abandoned contracts.
- HQ Bestand marks a ship as last destroyed for 7 days after the SCC app reports its loss.

### Changed
- Recently opened pages in the search are stored only with the preferences consent, and declining removes them. Without a decision "Zuletzt geöffnet" stays empty.

## [0.221.0] - 2026-11-07

### Changed
- The Codex landing swaps its sides: the Codex list stands left, the values right. "Weitere Werte" is now "Datenblatt".
- Nothing on the holotable is a link or carries an arrow any more. The way to an item's page is the button in the Datenblatt.
- The Codex list keeps its title and tabs at the top and "Alle ..." and Tastenbelegungen at the bottom on every tab. With nothing new the middle is gone; with too much, five rows turn like a wheel around the item on the table.
- "+ N weitere" opens the index filtered to what is new or updated in the last patch.
- The beta switches moved into one small round button above the feedback button, on both page frames. The pills bottom left and the chip top right are gone.

### Added
- The Codex index has a filter "Neu/Aktualisiert im letzten Patch".
- Items whose values changed in a patch are marked "aktualisiert" in the Codex list.

### Fixed
- The Codex list no longer reports thousands of new items after a patch.

## [0.220.1] - 2026-11-07

### Fixed
- HQ shows live while you play even when the Starscape App was started after the game. Before, the old end of your last session kept the live marker off for the whole session.

## [0.220.0] - 2026-11-06

### Added
- Every item now has one path: wishlist, Nachschub and Inventar, with the same control on search, Codex, HQ, Hangar and friend pages. Ships end in the Hangar instead of the Inventar.
- A filled stop shows its state and a link to the list, an empty stop adds. Besorgt asks where the item lies, and Nachholen on an Inventar row adds it to Nachschub again.
- One bookmark in the header opens the last opened and wished items of the page's type, in News the last read and bookmarked ones, plus Nachschub.
- Blueprints have all three stops. Their material comes along into Nachschub in exact SCU, and removing the blueprint takes it out again.
- The uploader now extracts which missions award a blueprint. The blueprint page shows them after the next upload.
- The search words wunschliste, fehlt mir and inventar list their own set, and wished items rank first.

### Changed
- One wishlist for everything, also for announced ships. The separate list for announced ships is gone.
- The HQ page and step 3 are called Inventar, shared sets offer "Kopie anlegen", and the Spind tab is called Sets.
- The star is gone from compare, announced ships, flagship, set favourite and news. Compare uses a balance scale, news a bookmark, and the flagship stands first with a text mark.
- The old hangar detail page redirects. Rename, notes, flagship and remove live in "Verwalten" on the hangar card.

### Fixed
- Storing an item from the search counts as owned, and the wish state of announced ships lights up correctly.
- Moving a wish to Nachschub keeps the wish when the line cannot be saved.
- The share button shows its real label.
- No text on the Holotable falls below the readable minimum.

## [0.219.0] - 2026-11-06

### Changed
- The Holotable on a ship page now fits one screen: the model on the left, one panel with tabs for parts, rank and changes, and the data strip along the bottom. Description, where to buy, deck plan and variants stand open below it.
- Hovering the 3D model no longer dims the rest of the ship. A click holds the part, the wheel scrolls the page and Ctrl + wheel zooms.
- The rank compares each ship on seven axes that fit its class, so a freighter is judged as a freighter. The rim sits at the group's 95th percentile and small values stay visible on the hexagon.
- The schema view offers Simple, top, side and front views.

### Added
- On a phone held sideways, the 3D view fills the screen. A close button returns to the page.

### Fixed
- Components in the part panel show the manufacturer's name instead of its code.

## [0.218.0] - 2026-11-06

### Changed
- The entrance on /verse now plays on your first visit of the day whichever way you come, not only when the app opens there. Coming through the menu, the header and search already stand.
- The holo sends after the comet instead of at the same time, and on later visits its first message is readable right away.
- Any click, scroll or key ends the entrance.
- A reload shows the stars, then fades the hub in as one, without a placeholder bar. The planets fade in once they are drawn, without an empty ring first.

## [0.217.3] - 2026-11-06

### Fixed
- Switching to /verse stutters less: the page now builds in steps instead of all in one long frame.

## [0.217.2] - 2026-11-06

### Fixed
- Coming back to /verse no longer builds the moons anew, which took a noticeable moment during the page change.

## [0.217.1] - 2026-11-06

### Fixed
- Coming back to /verse no longer builds the moons anew, which took a noticeable moment during the page change.

## [0.217.0] - 2026-11-06

### Added
- The Verse projection builds the preview panel in one sweep: its light bar runs down to build the panel and back up to write the text.

### Changed
- The planet sits higher on the Verse page, and "Mehr im Verse" now always stays visible below the panel.
- The preview panel keeps one size for every message; long titles and texts are shortened.

### Fixed
- The light cone coming from the Galerie planet no longer looks like two crossed cones.

## [0.216.1] - 2026-11-06

### Fixed
- Less stutter when scrolling /verse and when changing pages to and from it.

## [0.216.0] - 2026-11-06

### Added
- Admins: holding Ctrl or Alt while the feedback panel has an open text field fades the panel out, so elements behind it can be marked too. Letting go or clicking brings it back with the result.

### Removed
- The image popup in feedback no longer has a close button that sat cut off behind the picture. Clicking next to the picture or pressing Escape closes it.

## [0.215.0] - 2026-11-06

### Changed
- /verse takes far less computing power: the background moves at a calm 15 frames per second, and it stands still while the window has no focus, then starts again softly.
- Switching pages no longer stutters: the starry sky is now a single image.
- Three random stars twinkle in the sky instead of the whole sky pulsing.
- The typing demo in the search field stops after three rounds.

## [0.214.0] - 2026-11-06

### Added
- HQ Start shows Bestand, Jetzt and Planen at fixed places, with Statistik as a quiet link below.
- Keys 1 to 4 jump to Bestand, Jetzt, Planen and Statistik; a tooltip names them after a long hover.
- The installed app offers shortcuts to Bestand and Jetzt.
- "Route öffnen" on Start opens exactly that saved route on Planen.

### Changed
- The HQ pages now run Start, Bestand, Jetzt, Planen, Statistik.
- A patch that touches your ships or sets takes the title of the HQ hero.
- While the game runs, Jetzt shows the next step of your first planned Einsatz, and no button without one.
- The app button says "SCC-App downloaden" until the app is known on the account or in this browser.
- The hint to the next page looks like the one in the Verse and stands back while the page runs on below the screen.
- HQ texts say "Route" instead of "Weg".

### Removed
- The first-visit steps, the friends line, the patch line and the chips on HQ Start. Friend requests stay on the social page.

## [0.213.1] - 2026-11-06

### Fixed
- About, HQ, Hangar and the Codex landing fit a desktop screen with their footer, without a few pixels of scroll.

## [0.213.0] - 2026-11-06

### Added
- Verse hero: the title names the channel and the full version ("LIVE · Neues in 4.10.2"), planned patches can appear in the rotation, and a generated teaser title replaces it once one exists.
- Codex landing: categories run across the top with the active one always named, a list click opens the entry on the holotable, and only the arrow leaves for the sub-page. Non-ships get a silhouette too.
- HQ Stock: the page is one overview with quick links; search, filters, views by place, name or amount, the Codex picker and the capture form live in a popup with rows loading while you scroll.
- patch_versions is now kept current by the daily patch sampling, so the public API and the digest report LIVE and PTU versions.

### Changed
- Admin moves into the account menu on desktop and phone.
- Phones show the same elements as desktop; Codex tool pages keep a filter button.
- New standard icons for wishlist, restock and stock.

### Fixed
- Clicking a recent search term and leaving no longer jumps to the Codex landing.
- The open account menu lies over the beta chip instead of under it.

## [0.212.0] - 2026-11-06

### Added
- HQ Stock: the item field of "Put something in storage" suggests ships, items, components, weapons and ammunition from the Codex. Text without a match says it does not exist and cannot be saved. An entry is saved with its Codex reference (kind and class name in the existing class_name column, no migration).
- HQ Stock: entries in "Lager per Ort" with a reference are links: a ship opens your own hangar ship (else its Codex page), an item its Codex page, a bare class name from the app or log the Codex index search for its name.

## [0.211.4] - 2026-11-06

### Fixed
- HQ Stock: "Blueprints in the Codex" now opens the blueprint list (all blueprints, A to Z) instead of the Codex landing page.

## [0.211.3] - 2026-11-06

### Added
- HQ Now: while no live data flows (app not running, or live sync still off) a short note says what the page shows - your location and ship, the next step of a planned run, the latest events - with three examples.

## [0.211.2] - 2026-11-06

### Fixed
- HQ: the page headings (Now, Plan, Stock, Stats) sit further below the sub-bar (48 px instead of 24 px), and the gap under the heading is the same 16 px on every page.

## [0.211.1] - 2026-11-06

### Fixed
- The Codex front page now fits the window without a sliver of scrolling just to reach the footer; the hologram's scan band no longer stretches the page below it.

## [0.211.0] - 2026-11-06

### Added
- Missile pages open like ship pages: the 3D model, one-word keywords, a comparison against other missiles and a data block. Damage, speed, agility and range appear once a build is uploaded with the new uploader (0.73.3).

## [0.210.3] - 2026-11-06

### Fixed
- Verse hub: the opened news image keeps the same gap to the divider lines above and below as a collapsed row's thumbnail.

## [0.210.2] - 2026-11-05

### Fixed
- Feedback routine: workers get feedback attachments as files instead of URLs that answer 404, and a stylesheet change no longer waits for `npm ci`.
- Feedback routine: the ship fallback finds the plugin's current server.

## [0.210.1] - 2026-11-05

### Changed
- Verse hub: the news tiles open at 30 % of the former speed.

## [0.210.0] - 2026-11-05

### Added
- Verse: a Verse / Codex / HQ link row sits centred at the very bottom of the page, under the patches, as a test.

## [0.209.1] - 2026-11-05

### Fixed
- Verse hub: the stability chip on the live patch card sits flush right on the title line.

## [0.209.0] - 2026-11-05

### Changed
- Verse start page: the planet and the small bodies now render away from the page itself, so the page stays responsive while they start. On a desktop graphics card the longest freeze drops from about 4 s to about 0.2 s, and the planet stands after about 2 s. Picture, transitions and animations stay as they are.
- Verse start page: the full entrance plays once per day on each device. A reload or a new tab on the same day shows the short opening instead.
- Small bodies load ready-made maps, a one-time download of 0.9 to 3 MB depending on the screen.
- The app stores only its core ahead of time when installed. Everything else loads when needed and in the background, so a new version costs far less to pick up.
- Without a graphics card the planet takes longer to appear (about 18 s instead of about 5 s), but the page stays usable meanwhile.

### Fixed
- "New" markers in the Codex now see every item in the build, not only the first 10,000, and need one request instead of about 20.

## [0.208.3] - 2026-11-05

### Fixed
- Verse hero title and hub texts: the halo is down to one faint dark blur, with no visible field and no glow on hover.

## [0.208.2] - 2026-11-05

### Fixed
- Feedback routine: headless runs start in a detached runner checkout, so workers can commit past the main-branch guard.
- Feedback routine: workers verify through `web-ci` on their PR instead of parallel local builds, and a run lands green PRs before it opens a new wave.

## [0.208.1] - 2026-11-05

### Fixed
- Social: empty request and blocked cards no longer push the invite box far down, and the empty friends text no longer points to an add box above.

## [0.208.0] - 2026-11-05

### Added
- Social page in the profile menu: friend requests, a personal invite link, private groups (orgs and Einsatzgruppen), a comparison with your friends and a page for each friend
- HQ shows friends where they help, and only then: open requests on Start, shared Einsätze with crew slots and RSVPs in Planen, who is online in Jetzt, shared sets and ship variants in Bestand
- Share ship variants and Einsätze with friends or groups, and take a friend's set or variant into your own HQ as a copy
- Choose what friends see, in general and per friend: hangar, flagship, online status and comparison numbers. All are on by default; the Social page says so once

### Changed
- /friends now leads to /social, the Settings card is gone, and the menu shows how many requests are waiting
- Ending a friendship removes what you shared with each other for good, including shared sets. It does not come back if you become friends again
- Privacy page describes what friends can see and how to switch it off

### Fixed
- Build guard no longer counts an old build as success

## [0.207.5] - 2026-11-05

### Fixed
- A finished feedback topic no longer waits hours for a slower one in the same batch

## [0.207.4] - 2026-11-05

### Changed
- Data Uploader: the metadata step takes about half as long on the live game archive, with identical output. Silhouette and 3D builds read from the archive through the same faster path.

## [0.207.3] - 2026-11-05

### Changed
- The feedback routine works up to three unrelated topics at once again. Topics about the same file or element still wait for each other, and each further change is tested again on top of the one merged before it

## [0.207.2] - 2026-11-05

### Fixed
- Verse start page, News column: an opened news image now has rounded corners like everything around it, also while it zooms on hover

## [0.207.1] - 2026-11-05

### Fixed
- Verse start page, Patches column: "none running right now" and the stability chips now sit flush right in their row

## [0.207.0] - 2026-11-05

### Added
- HQ Planen shows where each item can be bought, with place and price, nearest shop first. The chosen shop feeds the map and the route, so new users now get a route.
- HQ Bestand can search your storage: enter an item, an amount and a unit to see where it lies, nearest or fullest first, with the places that make up the amount marked.
- The "next page" cue now stands at the bottom edge of every HQ page, and wheel and keys move whole pages on wide screens.

### Changed
- Supplies only take real items: adding opens the search with the supply icon marked, instead of a free-text field.

### Fixed
- Labels in HQ Bestand and Statistik were invisible on desktop.

## [0.206.3] - 2026-11-05

### Fixed
- The Verse start page: the patch or news title no longer has a visible dark box behind it, also on hover. Only a soft shadow around the letters remains

## [0.206.2] - 2026-11-05

### Fixed
- The feedback watcher's status now shows the same state as the running task

## [0.206.1] - 2026-11-05

### Fixed
- The feedback watcher can be installed without admin rights

## [0.206.0] - 2026-11-05

### Changed
- The feedback routine no longer opens a Claude session every tick. A small watcher checks the board every 3 minutes without a model and starts one headless run only when there is work
- The feedback panel's status now turns red about 18 minutes after the dev PC stops responding

### Added
- A feedback topic can no longer stall silently: after a crash, a shutdown or a hang, unfinished work is saved and retried, and after 3 failed attempts the topic gets a reply in its thread with a retry option
- Replies owed for merged changes are posted even when the run that merged them died

## [0.205.2] - 2026-11-05

### Changed
- Codex lists load much less data, so pages open with less traffic. A page of 60 ships dropped from about 331 KB to 2 KB.

## [0.205.1] - 2026-11-05

### Fixed
- Data Uploader 0.73.1: objects stored in very deep game folders, such as Starlifter interior parts and Orison hospital doors, now get their silhouette instead of being skipped.
- 3D parts from deep game folders no longer risk failing for the same reason.

## [0.205.0] - 2026-11-05

### Changed
- Data Uploader 0.73.0: the silhouette step now uses several CPU cores, so it can get much closer to the limits you set.
- Changing the limits or the mode now takes effect while silhouettes and 3D models are building, without a restart.
- 3D models can build more ships at once when the limits allow it.
- The silhouette step cuts its parallel work in half when it goes over the memory limit.

## [0.204.1] - 2026-11-05

### Fixed
- HQ Jetzt says "You are here" only while the SCC app reports a running game. Otherwise it shows "Last seen here" with the time of the last signal.
- Game locations read as names, for example "New Babbage" instead of "Stanton4_NewBabbage".
- Statistik no longer offers to start the SCC app once the app already reports game data.

## [0.204.0] - 2026-11-04

### Changed
- Classic ship view: slimmer loadout, one-line KPI strip and a pinned search bar.

### Added
- Energy dock can sit at the screen edge or in the Analyse column.

## [0.203.2] - 2026-11-04

### Fixed
- HQ Jetzt now tells a connected SCC app without live data that live sync or the game is still missing, and names the setting.
- After the game closes, HQ Jetzt shows the location as "Last seen here" with the time of the last update instead of as your current position.
- The download menu shows a freshly connected app without a page reload.

## [0.203.1] - 2026-11-04

### Fixed
- Data Uploader 0.72.1: the total CPU load now uses the same measure as Task Manager, so it no longer reads too high.
- Data Uploader: the blue share in the performance panel no longer shows the app's own CPU use far too small (by the number of processor threads).
- Data Uploader: the bars at the top of the performance panel keep the same 10 LEDs whether it is folded or unfolded.

## [0.203.0] - 2026-11-04

### Changed
- HQ: "SCC-App verbinden" and "SCC-App herunterladen" are now one button, "SCC-App starten". If the app doesn't respond, the download starts and a small hint says so. Until the next SCC app release, the app can't be started from the browser yet, so the button downloads the installer even if you already have it.
- The first-visit step for the SCC app now leads to the HQ page "Jetzt" instead of the apps overview, which doesn't list the SCC app.

## [0.202.0] - 2026-11-04

### Changed
- Opening or reloading the Verse page plays a calmer entrance: first only the star sky, then "Star Citizen Companion" in the middle, then the header, the search, the sun and the three planets build up one after the other. The comet comes last, and the first news takes over from the name. Coming back within the same visit shows everything at once.
- The big planet slides in from below as soon as it is ready, instead of the page waiting for it.

### Fixed
- A plainer second planet no longer shows underneath the planet, for example while scrolling.
- The search and the header no longer appear, vanish and appear again while the page starts.
- Headlines such as "4.10" are no longer cut off after the entrance.
- The first moment of a page load shows the star sky instead of a flat blue background.

## [0.201.0] - 2026-11-04

### Added
- With your statistics consent, the app reports how fast pages load on your device (load times only, nothing about you or what you look at), so slow spots can be found and fixed. The privacy policy names it.

### Changed
- The Verse planet is ready within a second instead of being worked out anew on every visit, and the opening sequence no longer swaps it in halfway through.
- News pages no longer keep animating the placeholders behind loaded pictures, which kept the processor busy for as long as the page was open.
- The HQ page no longer freezes for about a second when its 3D figure starts.
- Once the page you opened is ready, Codex, HQ and the Verse load quietly in the background, so switching between them is faster.
- The Codex holotable rests its animations while it is scrolled out of view.
- When the server is slow, news and upcoming ships show the last saved copy after 4 seconds instead of 10, and the server answers repeated requests from a short-lived copy instead of fetching every source again.

## [0.200.3] - 2026-11-03

### Fixed
- Data Uploader 0.72.0: the silhouette build no longer sits at 99 % for hours on big ships, and shows which ship it is retrying.
- Data Uploader: "Jetzt installieren" always answers. It waits visibly while work runs, installs on its own when the work ends or is paused, and can be cancelled.
- Data Uploader: copying the log reports failures and an empty log instead of claiming success, and the log now holds the silhouette and skin build lines.

## [0.200.2] - 2026-11-03

### Changed
- App files go back to the previous caching, because the long-term caching from 0.200.1 could keep a broken response in the browser. Faster text loading and the calmer update behaviour stay.


## [0.200.1] - 2026-11-03

### Changed
- The site's text now starts loading alongside the app, so pages show their content sooner, most noticeably on slower connections. German pages also no longer download the English texts during startup.
- App files are now cached for the long term, so repeat visits ask the server less often.

### Fixed
- A new version no longer reloads the page by itself once you have clicked, typed or scrolled. You get the update prompt instead.

## [0.200.0] - 2026-11-03

### Added
- Search finds missions, each with its own page, and result rows offer fitting ships, fitting weapons, mount, where installed, where to buy and to Einsatz.

### Fixed
- The manufacturer list no longer contains paint and shop entries.
- Codex landing: the class comparison uses ships of similar hull length when a role is too small, so small ships no longer read as far below their class.

## [0.199.0] - 2026-11-03

### Added
- Search follows the page you are on: gallery images are found as links, and in the HQ your own hangar is searched on your device only. A wishlist, popular searches and an admin list of searches without results come with it.
- Codex holotable: a Flug / Loadout switch shows the ship's loadout (weapons, shield, quantum drive, power, cooling) at its hardpoints; your choice is remembered per profile.

### Fixed
- Edge-function deploys no longer stop at the CLI's confirmation prompt.

## [0.198.1] - 2026-11-03

### Security
- Community stability votes now count an account from 7 days after its approval, not after sign-up (#885).

### Changed
- A community verdict moves the stability number by at most ±5 points at the 25-vote minimum. The full ±10 applies only from 50 effective votes (#885).

## [0.198.0] - 2026-11-03

### Added
- Players can rate how stable a running PTU or Hotfix build plays, on the patch page under "Laufende Test-Builds". The hub row shows the result and marks the chip once enough votes are in (#885).

### Security
- Hardened the LIVE stability votes: only approved accounts may vote, suspended accounts no longer count, and the public totals no longer reveal single votes (#885).

## [0.197.0] - 2026-11-03

### Added
- Ship radars are listed as components with their aim-assist range, signature sensitivity and ping cooldown; their power draw still shows in the energy views (Data Uploader 0.70.0, #842).

## [0.196.0] - 2026-11-03

### Fixed
- Ship cargo capacity is read for hulls whose cargo grid hangs behind a rack, lift, bay door or module, and ore pods count too — no ship is "not measured" anymore; the Constellation Taurus shows 174 SCU instead of 6, the Starlancer Max 224 instead of 96 (Data Uploader 0.69.0, #842).

## [0.195.0] - 2026-11-03

### Added
- Admin silhouette tile names why a hull has no Holotable silhouette (no mesh / conversion failed / empty), recorded per entity by the Data Uploader (#842).

### Fixed
- Large hulls whose full-detail mesh breaks the converter (Polaris, Perseus, Ironclad, Hull B, Vulture, Constellations …) get their silhouette from the next detail level — Data Uploader 0.68.0 (#842).

## [0.194.0] - 2026-11-02

### Changed
- Patch stability: the stabil / wackelig / instabil cut-offs follow the last finished patches (upper and lower third of their stability) once at least five are finished; before that the fixed 75 / 45 stay. Chip, long form and briefing use the same cut-offs, and the long form says when they are derived.
- Community vote: the three buttons appear in an order of their own per account, so no answer is always first.

## [0.193.4] - 2026-11-02

### Fixed
- Phones: the β chip stays below the status bar on notched phones and below the impersonation banner, level with the account buttons.

## [0.193.3] - 2026-11-02

### Removed
- Search: the leftover code of the removed "Companion fragen" offer.

## [0.193.2] - 2026-11-02

### Fixed
- Phones and tablets: the star map's buttons, stars and tour controls and the holotable pins on ship pages have 48px touch targets, so they are hit reliably.

## [0.193.1] - 2026-11-02

### Changed
- Data Uploader 0.67.1: the first pipeline step is called "Metadaten" / "Metadata" instead of "Codex" — the Codex is the whole published dataset (metadata, silhouettes, 3D models), the step only uploads its metadata.

## [0.193.0] - 2026-11-02

### Added
- Set editor: "Add missing to supplies" puts every part of the set you don't own yet into Supplies in one click, ready for Plan.

### Changed
- HQ Start: "Connect the SCC app" only ticks once the SCC app itself reports game data; an uploader or Starscape check-in no longer counts.

### Fixed
- 3D ship viewer: hotspots are large enough to tap on phones and tablets.

## [0.192.0] - 2026-11-02

### Changed
- HQ Start: the setup steps (RSI hangar · SCC app · first op) stay until all three are done; done steps get a tick, and the third ticks with the first saved op.
- HQ Plan: a fresh account sees what Plan does and an "Add supplies" button instead of empty filters and an empty map.
- HQ Now: the SCC app can be downloaded right under the "connect" hint.
- HQ Stats: before anything is recorded, clearly marked preview tiles with sample curves sit under an overlay that leads to the SCC app (connect + download) instead of six zero tiles.

## [0.191.1] - 2026-11-02

### Security
- Codex entity names can only be read per build and object; an unfiltered read of all strings is no longer possible with the public key.

## [0.191.0] - 2026-11-02

### Changed
- Codex payloads are stored once instead of once per game build: unchanged items, ships, components, weapons, blueprints, manufacturers, ammunition and silhouettes of a new build only point at the stored body. Localized entity names are derived from the payloads instead of a second copy.
- The Codex keeps the last 3 builds per channel (was 2); bodies no build uses any more are cleaned up nightly.
- Codex search reads a stored search column with its own index.

## [0.190.0] - 2026-11-02

### Changed
- Data Uploader 0.67.0: a new patch or hotfix only rebuilds the 3D models and silhouettes whose game files changed, and an uploader update only rebuilds the kinds whose build recipe changed — unchanged ones are taken over and not uploaded again. The first run after this update rebuilds the caches once.
- Data Uploader 0.67.0: a hotfix build of the same patch no longer keeps outdated 3D models — changed ships are rebuilt and uploaded again.
- Data Uploader 0.67.0: every performance dial (CPU, RAM, disk, GPU) goes up to 80 % of the machine and never beyond; the RAM dial no longer stops at what other programs leave free.

## [0.189.0] - 2026-11-02

### Changed
- Data Uploader 0.66.0: a codex upload only sends the objects that changed since an earlier build. Unchanged ships, items, texts and outlines are taken over on the server, so a second upload of the same build sends nothing and a typical patch only a small part of the catalog.

## [0.188.0] - 2026-11-01

### Changed
- Codex: the hologram on the landing stands centred over the table, a little smaller and with more room below the search. Name and key facts now sit on a dimension bracket along the hologram's right edge, and the side panels are exactly as tall as the hologram, with their light edge projected in from the screen edge.
- Codex: the scan line that builds the hologram runs smoothly and stays centred in the light beam.
- New shell: Verse, Codex, HQ and the admin hub open with the same hero — eyebrow, title and search field at the same height and in the same type.
- New shell: the search field under the page title looks like the one in the subheader — round, with a softly breathing light rim.

## [0.187.0] - 2026-11-01

### Changed
- Starscape 0.11.0: the "Update-Kanal" menu only shows for signed-in collaborators and admins — signed out or as a viewer there is nothing to choose, so it is gone.
- Data Uploader 0.65.0: the update ring now defaults to "Automatisch (höchster verfügbarer)" — it follows the highest ring your account reaches (admin: Alpha, collaborator: Beta, everyone else: Stable). A pinned ring can still be picked in ⚙ by collaborators and admins.

## [0.186.1] - 2026-11-01

### Fixed
- Background (new shell): the old planet no longer appears while pages build up or while the camera moves between Verse, Codex and HQ.
- Background: no more grid patterns behind the cinematic pages — Codex shows a soft holo glow, HQ a dark night surface with soft city lights, and the stars no longer line up into a dot grid (also on the sign-in cards).
- Sub-pages (lists, details, settings) now stand on a calm, neutral starry sky instead of their area's full stage.
- Touch screens: the signature values in the Codex ship strip are wide enough to tap.

## [0.186.0] - 2026-11-01

### Changed
- Website downloads (Apps menu, Starscape menu, `/apps/uploader`, `/download`) always hand out the stable release. Beta and alpha are picked inside each app after signing in with your SC Companion account — which rings you get depends on your role.
- The admin promote row on `/apps/uploader` now picks its own source ring.

### Removed
- The role-gated release-channel picker on the download pages.

## [0.185.1] - 2026-11-01

### Fixed
- Touch screens: codex landing, codex index, holotable plate and pins and the admin capture hint now have readable 12 px text and tap targets of at least 44 px.
- Phones: the codex landing no longer scrolls sideways.

## [0.185.0] - 2026-11-01

### Added
- **Living sun.** The sun on the Verse stage is now a real star: a boiling surface with sunspots, flames streaming from the edge, plasma loops whose material flows along them — some erupt and tear away — and now and then a flare.
- **Rotating planets.** News (Crusader), Patches and Galerie (microTech) turn slowly under a fixed sun: the day/night line, the glint and the atmosphere stay in place, only the surface moves. microTech's clouds drift faster than the ground.

### Changed
- **Realistic planet surfaces.** All three stage planets got new, procedurally drawn surfaces instead of colour gradients: Crusader with turbulent pastel bands and storms, microTech with snow, slate ridges and New Babbage glowing at night.
- **Patches planet as industrial zones.** The Patches planet is split into industrial zones like countries on a map — irregular areas with straight borders, each its own tone; at night the borders glow as transit lines with moving traffic.

## [0.184.0] - 2026-11-01

### Added
- Subheader: the search opens as a floating card with a quiet autofocus and uses the free width up to "Apps"; a cut-off hint ends in "…".
- Breadcrumb folds by width — first and last crumb always stay, the middle becomes "…".
- Codex ship page: a holodeck skeleton stage while the ship loads; holodeck parallax, count-up values and sound tones.

### Changed
- Header and subheader share one brand mark and a calmer palette (fewer text colours and fonts).
- Verse page: the new planet is there from the first frame, a reload plays the full intro again, a tab switch gets a ~1 s short intro, and the black letterbox bars became a soft gradient.
- Verse page: "Mehr im Verse" only shows while no news is visible, the PTU wave row stays on one line, the gallery mosaic always shows 7 images.
- Codex landing loads FPS/armour candidates lean — the armour page answers in milliseconds instead of ~2 s.
- Touch screens: codex labels are readable and every holotable pin and pane link is at least 44 px tall.

### Fixed
- Codex holotable animations play again; callouts end at the real hardpoints.

### Project
- Concept fidelity rules: concepts are committed before close-out, implement briefs are generated verbatim with an acceptance check, UI from a concept passes a signed-in screenshot gate before ship.

## [0.183.0] - 2026-11-01

### Added
- HQ beta: five pages (Start, Planen, Jetzt, Bestand, Statistik) with a left quick rail and a phone bottom bar
- Planen: Nachschub synced to your account, Einsätze with steps (Einsatz ×N), Top 3 / moods / custom selection, place tree, set rings and a planning map with route
- Jetzt: live game data from the SCC app (location, next step, missions, log) with automatic ticks and undo
- Bestand and Statistik pages, fleet patch lines on the HQ start page

### Changed
- /hq/ops leads to Planen when the shell beta is on

## [0.182.0] - 2026-11-01

### Changed
- Feedback (admins): Alt+click anywhere — or Ctrl+click outside links — takes the clicked element as the reference line of the feedback draft, even with the panel closed; Ctrl+click on a link still opens a new tab. Users keep the reference buttons in their own panel (feedback #243).

## [0.181.2] - 2026-11-01

### Fixed
- Codex ship page: the countermeasure sheet's ship signature now includes the hull armour's signal factor, so the recommended number of decoys is right for stealth and heavy hulls too (feedback #242).

## [0.181.1] - 2026-11-01

### Fixed
- Feedback routine: both Desktop tasks run again — they were registered on a scratch folder that was cleaned up, so every tick was skipped since 2026-10-30. The prompt now `cd`s into the repo first, uses the current repo path and is about a third shorter.
- `npm run sync:routine-prompts` no longer fails because the retired janitor task is missing.

## [0.181.0] - 2026-10-30

### Changed
- Codex start page: the hologram stays in the centre with its three key values pointing at the ship or item, the remaining values as bars on the left and a Codex list of what is new this patch on the right. Building and switching run through a scan rising out of the beam, and the table glows, sweeps and pulses like a real holotable.
- The headline rolls through seven lines per category with the patch's news and holds while you point at it.

### Added
- Codex index: "New this patch first" sorting now works for weapons, armour, components and tools too, and "+ N more in the search" on the Codex start page leads there for every category.

## [0.180.0] - 2026-10-30

### Added
- Beta: an Apps page lists the uploader, the Starscape app and the browser extension, each with its own address.

### Changed
- Beta: pages now use just two widths — the hub start screens (Verse, Codex, HQ, Admin) fill the window, everything else lines up exactly under the subheader. Wide and very large screens use the space instead of leaving empty margins, and text grows on big 4K screens.
- Popups, dialogs and notifications come in a few fixed sizes; on phones larger ones open full screen, and several notifications stack instead of overlapping.
- The footer sits on one line with the round buttons in the corners.
- Addresses are English throughout (Locker, Ops, Concept); old addresses that only forwarded somewhere else were removed.

## [0.179.1] - 2026-10-29

### Fixed
- The Verse start page's sky easter egg actually goes off now.

## [0.179.0] - 2026-10-29

### Added
- Verse start page (β shell): a small easter egg hides somewhere in the sky — find it and an asteroid comes uncomfortably close to the planet.

## [0.178.0] - 2026-10-29

### Added
- Codex subpages are one search page: an area tree with counts, manufacturer, size and grade filters on the left, result rows with silhouettes on the right, and hits from other kinds below the list. Enter in the subheader search opens it.
- Data uploader 0.64.0 builds silhouettes for every item and for ammunition, and 3D models for FPS weapons, ship items, armor and clothing (switchable in the settings) and ground vehicles.

### Changed
- Old /codex/fps and /codex/upcoming links open the new search page with their filters.
- Results no longer show the raw class name, the size bar, the category chip rows or extra badges.

### Fixed
- CIG's placeholder "UNDEFINED" is stored as empty and never shown.

## [0.177.0] - 2026-10-29

### Added
- Verse start page (β shell): the big planet is alive — a made-up world that turns once every 30 minutes under a fixed sun, so every visit shows another part of it. Its night side carries city lights, a rail network with two to five small trains that stop at stations and sometimes run back, and now and then an aurora over the thinly settled north.

### Changed
- The start page's planet is opaque all the way down — the stars no longer show through it — and its edge is smooth.
- Headline, search and hub columns sit on a soft dark pool, so city lights and stars step back behind the text.

## [0.176.0] - 2026-10-29

### Added
- Verse start page (β shell): while scrolling down, the News, Patches and Galerie planets fly with their area word into the hub's column heads and take their place; the heads' own planet and word only appear once they land.
- A scroll gesture (wheel, keys) on the start page glides all the way to the hub or back to the stage — never a half-and-half picture; a scroll that stops half way finishes in its direction.

### Changed
- "Mehr im Verse" scrolls all the way down and hides at the bottom.
- The holo relay rests (no light cone, no holo) away from the top of the page and transmits again once back at the top.

## [0.175.0] - 2026-10-29

### Added
- One stability chip — trend arrow, word and percent — on the briefing hub, the sun beacon, the patch board and the patch dossier; the comparison with the previous patch sits in its tooltip.
- The patch dossier opens with a "Stability" section that shows how the number comes about: scale, deductions, data basis, history and tickets.
- Community verdict: signed-in players rate a patch as stable, shaky or unstable and see the result after voting; a vote can be changed every 12 hours, and the community moves the number by at most ±10 points.

### Changed
- Stability uses one three-word scale everywhere (stable ≥ 75 %, shaky 45–74 %, unstable below 45 %) and no longer shows red.

### Removed
- The stability ring, bar meter, history columns and the stability panel in the LIVE patch note.

## [0.174.0] - 2026-10-29

### Added
- AI translation pipeline for game strings (global.ini) via the Claude Batch API: delta-only per data upload, off by default, 20 $ per upload and 190 $ per month caps, admin approval for every language beyond German and for any full run.
- Admin page "Übersetzungen" (/admin/translations): enable switch, caps, language approvals, jobs with approve/cancel, and a glossary editor with search, filters, lock, retranslate and history with undo.
- Edge functions `translate-orchestrator` (pg_cron tick every 10 min) and `translation-overlay` (signed-in download of the translation overlay).
- Data uploader sends the game's `build_manifest.id` with every catalog upload.
- Live-test kit `scripts/localization-live-test/` for checking in-game language switching.

### Changed
- `ingest-catalog` keeps every game language in the R2 locale publish instead of German and English only.

## [0.173.0] - 2026-10-29

### Added
- Codex landing rebuilt as a holotable: the newest flight-ready ship, FPS weapon, armor, component and tool rotate on the table, with a data card that enlarges and flips to key values and RSI paints.
- Filmstrip of new and announced ships; "+N more" opens the index sorted by newest.
- Patch news on the Codex: three AI trend lines per game build, with an unread dot that follows your account.
- HQ overview now hosts the spotlight stage and a "Your fleet in this patch" placeholder.

### Changed
- The Codex search field sits higher on the landing to give the hologram room.

### Fixed
- The search panel no longer runs past the bottom of the screen under a low search field.
- On narrow phones the header nav and wordmark no longer overlap the account buttons.
- The large search field sits exactly on the page's centre line.

## [0.172.0] - 2026-10-29

### Added
- Subheader shows "Star Citizen Companion" with a mini breadcrumb; the search has a clear button, opens with Ctrl/⌘+K everywhere and collapses to a magnifier on phones.
- Verse gallery filters: All, Newest, Community Top and My votes, with automatic loading while scrolling.
- One shared image popup: controls on hover, ‹ › and arrow keys, full screen, download and RSI link.
- Apps menu offers every channel your role may use (alpha marked admin-only).

### Changed
- Verse start page: news accordion reacts as soon as the pointer rests and stays open, news newest first, no empty gallery tiles, no veil behind the columns, hero title at most two lines, planets aligned with the subheader.
- Verse subpages (news, patches, gallery) are exactly as wide as the subheader.
- Header controls share one centre line; subheader keeps the same top gap as the header.
- Footer looks the same on every page; the community badge lost its pill background.

### Fixed
- Browser Back/Forward on image, news and patch overlays no longer loses the popup or lands on a phantom page.
- Phone header wordmark truncates instead of running under the avatar.

## [0.171.1] - 2026-10-29

### Fixed
- Beta Verse: News, Patches, Galerie and Sternkarte no longer run to the screen edge — they sit in the same content frame as the subheader; only the hub stays full-bleed.
- Account menu: the "Ansehen als" heading lines up with its entries.

## [0.171.0] - 2026-10-29

### Added
- Start page (shell beta): cinematic intro — the title sharpens letter by letter, the search is projected in, details and header follow after a calm beat, a comet ignites the constellation.
- Header and search now fuse into the subheader along the scroll; „Mehr im Verse“ plays the same transition. The subheader keeps the content width (new `--sc-content-max` token).
- Each main menu entry has its own camera view of the scene (HQ zooms down onto the surface); every switch flies directly to it.
- Opening a Verse subpage first aims at the tile, then dives in and builds the page up step by step.

### Changed
- Main header: logo top left, apps and profile top right, admin below.

### Fixed
- The logo in the docked subheader is no longer clipped.

## [0.170.1] - 2026-10-29

### Fixed
- Beta Verse: opening a news item by link shows an error with a retry button when the feed cannot be loaded, instead of an empty page.
- Patches: the board keeps its own search field when the beta shell is off.
- Beta Verse: the camera flight only runs with the Verse beta on and never freezes the page for more than 3 seconds.
- The hub tiles size correctly on phones with a moving URL bar.

## [0.170.0] - 2026-10-28

### Added
- Beta Verse: News, Patches, Galerie and Sternkarte share one page head with the planet as an emblem; clicking a planet on the hub flies the camera there, and the logo or the back link flies you back.
- Beta Verse: News opens with the newest item large on top and a feed with source filters below; the search in the bar filters the feed.
- Beta Verse: Patches shows the next patch with its readiness checklist and the community tips, and a timeline of patch cards with their sub-versions nested underneath and a stability bar on every row.
- Beta Verse: the Sternkarte has no box any more, larger stars, a patch picker and a Kartograph crest ladder showing your rank and the next ones.
- Beta shell: an Apps menu next to your avatar (Companion App, Starscape; Data Uploader for collaborators), your Kartograph rank as a small crest on the avatar, and a one-line app hint at the bottom right that expands on click.

### Changed
- "Sternbild" is now called "Sternkarte" everywhere; the Kartograph badge left the account menu.

### Fixed
- The news stage shows YouTube thumbnails in 1280×720.

## [0.169.1] - 2026-10-28

### Fixed
- Beta shell: the search sits below each main page's title, at the same spot on Verse, Codex, HQ and Admin, and the title may stay on one line; Codex has its own hero.
- Beta shell: the header stays put and folds into the search bar while you scroll; it no longer jumps on back, forward, menu switches or when opening a subpage, and reload keeps your scroll position.
- Beta shell: the search arrives from depth, shows example searches, and the docked bar carries its glow band and the light sweep on menu switches.
- Beta shell: the focused search has a single edge with the results attached to the bar; the Codex filter panel opens over the page, filter chips are short, and on phones the bar no longer collides with the avatar or the feedback button.
- Tooltips no longer throw when their overlay was already closed.

## [0.169.0] - 2026-10-28

### Added
- Beta shell: cinematic main header without a frame on Verse, Codex, HQ and Admin, with fixed nav slots and a menu switch where the content leaves while the scene camera moves.
- Beta shell: one "Admin" entry (Benutzer + Telemetrie) leading to a new Admin hub page with tiles.
- Beta shell: the avatar shows your linked profile picture (Discord first, then other providers) instead of the initial.
- Beta shell: the staged search on every main page turns into the subheader on scroll — logo in front, "◂ back" to where you came from (filters kept), full path on hover; on phones the bar sits at the bottom.
- Codex index: kind switch, active filters, hit count and the filter panel now live in the bar.

### Fixed
- HQ content sits inside the page frame instead of running to the left edge.

## [0.168.2] - 2026-10-28

### Fixed
- Beta Verse hub: the big planet now runs on behind the footer to the bottom of the page instead of ending above it.
- Beta Verse hub: on desktop the scrolled hub columns and the footer always fit on one screen; on lower screens the columns narrow and stay centred.

## [0.168.1] - 2026-10-28

### Changed
- Vercel MCP in `.mcp.json` is scoped to the sc-companion project.

## [0.168.0] - 2026-10-28

### Added
- Beta Verse hub "Funkfeuer 2": real Stanton planets send the top story as a holo transmission onto the background planet; the two-line hero gets a search capsule; the sun opens Patch-Status, the constellation opens the star map, both with hover states and a one-time idle hint.
- Hub below the stage: three equal columns on the planet.
  - News accordion with hover intent.
  - Patches show only the channels that are running, each with a verdict and the same comparison with its predecessor.
  - Galerie mosaic.
- Per-channel patch stats for PTU, Evocati and Hotfix: stability, start date and wave, read from Spectrum.

### Changed
- The phone hand-off button now sits at the same height and size as the feedback button. On the Verse hub the footer is a real row and no longer overlaps the content.

### Removed
- "Für dich" line and "Übersicht" links on the beta Verse hub.

## [0.167.2] - 2026-10-28

### Fixed

- **Holotisch: übereinanderliegende Pins aufgefächert.** Bauteile an derselben Rumpfstelle (Schildgeneratoren, Kühler, Waffenhalterungen) zeigten ihre Pins deckungsgleich, auf der Nomad waren 7 von 17 Nummern verdeckt. Solche Gruppen fächern sich jetzt kreisförmig um ihre echte Position auf, und geschätzte Ring-Pins weichen verankerten aus. Jede Nummer bleibt sichtbar, die Leader-Linien zeigen weiter auf die Gruppe.

## [0.167.1] - 2026-10-28

### Fixed

- **Neue App-Hülle (Beta „shell“): Kopf und Unterkopf verschmolzen.** Unterseiten, Werkzeuge und der angedockte Hub zeigen jetzt Bereich, Unterseiten als Tabs (Verse: News/Patches/Galerie/Sternkarte, HQ: Übersicht/Spind/Hangar/Einsätze) und eine breite Suche statt der alten Marken- und Navigationszeile, wie im Konzept-Mock. Der Hub behält eine kompakte, zentrierte Kapsel und eine große Suchzeile auf der Bühne.

## [0.167.0] - 2026-10-26

### Added

- **Neue App-Hülle als Beta („shell“).** Wer den Beta-Bereich „shell“
  einschaltet, bekommt Kopf, Fuß und Navigation neu: Eine schwebende Leiste
  vereint Brotkrumen, Bereich und Suche für alle Seitentypen. Auf
  Übersichtsseiten wächst sie aus der Suchzeile der Bühne, auf Inhaltsseiten
  verschwindet sie beim Scrollen und kommt beim Hochscrollen zurück, auf
  Werkzeugseiten bleibt sie stehen und öffnet die Filter als Schublade. Am
  Handy sitzt sie unten. Die Suche (Strg+K oder „/“) gewichtet Treffer nach
  dem aktuellen Bereich und bietet pro Treffer Schnellaktionen.
- **Fuß ohne Balken, Szenenwechsel, Overlays.** Abzeichen und Wortmarke
  stehen unten links, der Markenhinweis öffnet sich als Sprechblase,
  „Neuigkeiten“ ersetzt die Versionsnummer. Zwischen Verse, HQ und Codex
  wechselt eine Kamerafahrt die Szene (bei reduzierter Bewegung nur
  Überblenden). News, Galeriebilder und kommende Schiffe öffnen aus der Liste
  als Overlay und direkt aufgerufen als volle Seite; ein Teilen-Knopf kopiert
  den Link samt Abschnitt.
- **Auf dem Handy weitermachen.** Ein QR-Code mit einem 60-Sekunden-
  Einmalcode meldet das Handy im eigenen Konto an – erst nach einem Tipp, mit
  Warnung, wenn dort ein anderes Konto angemeldet ist. Am Desktop lassen sich
  verbundene Handys sehen und wieder abmelden.
- **Verse-Hub und kleinere Seiten.** Ein kleinerer Planet mit
  News/Patches/Galerie als Holo-Beschriftungen und eine „Für dich“-Zeile;
  Sternbilder als Umschalter der Sternenkarte, eine Logbuch-Tour, ein
  Upcoming-Teaser im Codex, Nachschub als Popup und neue Anmeldekarten.
  Ohne Beta bleibt die App wie bisher.

## [0.166.2] - 2026-10-26

### Fixed

- **Sternbild im Verse-Briefing.** Das Sternbild des aktuellen Patches (der
  Weg zur Sternenkarte) klebt nicht mehr in der oberen rechten Ecke, sondern
  hängt am rechten Rand unter der Sonne, auf Höhe der Schlagzeile – außerhalb
  ihres Lichtstreifens. Am Handy bleibt es in der oberen Zeile. Solange die
  Sternenkarten-Daten noch laden, erscheint kein Platzhalter-Sternbild mehr,
  das danach in das richtige springt: Das Sternbild kommt erst, wenn es
  feststeht, und baut sich dann Stern für Stern auf, die Verbindungen folgen.
  Beim erneuten Besuch in derselben Sitzung geht der Aufbau so schnell wie der
  übrige Einstieg; bei reduzierter Bewegung steht es sofort fertig da.

## [0.166.1] - 2026-10-26

### Changed

- **Abhängigkeiten aktualisiert (Data Uploader 0.63.1).** Angular 22.2.3,
  Supabase-Client 2.118, PostHog, model-viewer 4.4 und die Lint-Werkzeuge sind
  auf dem neuesten Stand, dazu Sicherheits-Patches für DOMPurify, fast-uri,
  follow-redirects und hono. Der Data Uploader läuft jetzt auf Electron 45 mit
  electron-vite 6 und bekommt neue Versionen von cryptography, moderngl,
  sharp, undici und meshoptimizer. Pillow 13 bleibt außen vor: Es braucht
  Python 3.11, der Uploader bringt 3.10 mit.

## [0.166.0] - 2026-10-25

### Added

- **Deckplan für fast alle Schiffe (Data Uploader 0.63.0).** Räume, die der
  Uploader keinem Deck zuordnen kann, verwirft er nicht mehr. Er legt sie auf
  ein eigenes Deck „Alle Räume“ bzw. „Weitere Räume“, wenn ein Teil der Räume
  zugeordnet ist. Die Website zeigt dieses Deck wie jedes andere. So bekommen
  307 von 360 Schiffen einen Deckplan statt bisher rund 40, darunter
  890 Jump, Starfarer, Retaliator, Redeemer, Starlifter und Vulture. In der
  Deckliste der Schiffsdaten taucht das Ersatzdeck nicht auf.

## [0.165.1] - 2026-10-25

### Fixed

- **Data Uploader 0.62.1: Die Prospector bekommt ihren Deckplan.** Bei
  890 Jump, Starfarer, Retaliator, Redeemer, Starlifter, Vulture und
  Prospector sind die Räume im Spiel keinem Deck zugeordnet. Ein Schiff mit
  nur einem Deck übernimmt sie jetzt trotzdem. Bei den anderen fehlt der
  Deckplan weiterhin: Wir haben drei Wege getestet, das Deck aus den Daten
  abzuleiten (Bodenhöhe, Nachbarräume, ein Schwesterschiff mit Zuordnung).
  Keiner traf das Deck zuverlässig genug, um es anzuzeigen.

## [0.165.0] - 2026-10-25

### Added

- **Codex: Deckplan pro Schiff.** Die Schiffsseite zeigt (klassisch und im
  Holo-Layout) einen 2D-Grundriss jedes Decks von oben, Bug nach oben: die
  Räume als echte Bodenflächen, beschriftet, wo der Name hineinpasst. Über
  Reiter mit den Decknamen wechselt man das Deck; alle Decks teilen einen
  Rahmen, ein Raum bleibt also an seinem Platz. Eine Raumliste darunter führt
  per Tastatur und auf dem Handy durch alle Räume, ein Tipp hält einen Raum
  fest. Der Plan erscheint, sobald der Data Uploader 0.62.0 die Räume
  exportiert hat (zum Start rund 40 Schiffe, z. B. Carrack, Hammerhead,
  Polaris, Ironclad).
- **Data Uploader 0.62.0 exportiert die Räume der Schiffsdecks.** Er liest
  die Innenraum-Container eines Schiffs, findet die Räume samt Deck und
  Bodenfläche und legt sie ins Ship-Payload (`decks[].rooms` + `bounds`).
  Räume in verschachtelten Containern werden vorerst übersprungen (deren Lage
  wird noch nicht gelesen) – 890 Jump, Starfarer, Retaliator, Redeemer,
  Starlifter, Vulture und Prospector haben deshalb noch keinen Deckplan.

### Fixed

- **Data Uploader: bemannte Türme mit teilweise geändertem Loadout behalten
  ihre übrigen Standardteile.** Ein Turm, dessen Schiffs-Loadout nur einzelne
  Ports belegt, bekommt die restlichen Ports jetzt aus seiner Standard-
  bestückung, statt sie leer zu lassen; ein bewusst leer gesetzter Port bleibt
  leer. Betrifft u. a. Railen, Tyilui, Retaliator und Cyclone.

## [0.164.0] - 2026-10-25

### Added

- **Verse β: Tipp auf der Sternkarte rückgängig machen.** Nach einem Klick auf
  ein Schiff (Sternbild erkennen) oder einen Tag (Komet) erscheint unten rechts
  ein Hinweis mit „Rückgängig“. Ein paar Sekunden lang lässt sich ein
  Verklicker zurücknehmen; erst danach wird der Tipp wirklich abgegeben, die
  Auflösung bleibt bis dahin verborgen. Überfahren oder Fokus hält die Zeit an.

### Changed

- **Verse β: Planeten-Texte bleiben länger stehen.** Die Zeile unter jedem
  Planeten ist jetzt gut drei Sekunden lesbar statt gut einer, und „Neu …“
  bleibt ebenfalls länger stehen.

### Fixed

- **Verse β: Sternbild-Link oben rechts mit sauberem Hover.** Statt eines
  blassen Kastens leuchtet beim Überfahren ein runder Schein hinter dem
  Sternbild auf; die Tastatur-Fokusmarkierung umrahmt jetzt genau das
  Sternbild und wird nicht mehr abgeschnitten.

## [0.163.2] - 2026-10-25

### Fixed

- **Verse β: Startseite wieder zentriert, Sternbild immer vom aktuellen Patch.**
  Der dünne Horizontstrich über den Planeten ist weg; Überschrift, Knopf und
  Story-Leisten sowie die Patch-Statuszeile stehen wieder mittig. Das
  Sternbild oben rechts (und im Header) zeigt immer den aktuellen Patch statt
  einer angekündigten Testlinie. Der eigene Sternkarten-Knopf entfällt: Das
  Sternbild selbst ist der Link zur Sternkarte und leuchtet beim Überfahren
  sanft auf.

## [0.163.1] - 2026-10-25

### Fixed

- **Über: „Neu im Verse“ bleibt nicht mehr leer.** Solange die Release-Notes
  laden, zeigt die Karte einen Platzhalter; schlägt das Laden fehl, erscheint
  ein übersetzter Fehler mit „Erneut versuchen“ statt einer leeren Karte.

## [0.163.0] - 2026-10-25

### Changed

- **Verse β: Startseite passt in einen Bildschirm.** `/verse` scrollt am
  Desktop nicht mehr: Statusleiste, Hero und Planetenband stehen über einem
  Footer-Overlay (inkl. β-Schalter). Sternbild und Sternkarten-Knopf sitzen
  oben rechts und überlappen die Überschrift nicht mehr. Der Hero zeigt pro
  Thema eine Story, die Pillen schalten nur um, der Knopf heißt „Jetzt
  ansehen“ mit „in der Galerie/News/Patches“. Ein Pause-Knopf hält alle
  Bewegung an.
- **Verse β: Planeten als Star-Citizen-Welten.** Crusader (Patches),
  microTech (News) und Hurston (Galerie) statt generischer Planeten; immer nur
  ein Planet animiert (gemeinsame 27-s-Staffel, ~22 % Ruhe), kein Tooltip,
  Beschriftungen laufen beim Überfahren weiter.
- **Sternkarte.** Der vorgeschlagene Stern ist ein pulsierender Punkt ohne
  Strahlen, offene Sterne sind Ringe; gestrichelt ist nur, wo das Sternbild
  unvollständig ist, und der Vorschlag verlängert die längste fertige Kette.
  Der Komet sagt „Tipps für 4.11 offen“ – getippt wird immer auf den nächsten
  Patch (PTU/EPTU, sonst LIVE + 1). Fußnoten der Seitenleisten entfernt,
  beide Leisten teilen ein Raster.
- **What's new wandert nach „Über“.** Footer ohne What's new und Version;
  „Über“ öffnet mit einer „Neu im Verse“-Karte und zwei früheren Releases, ein
  blauer Punkt markiert ein ungesehenes Release (gespeichert im Profil bzw.
  lokal). `/release-notes` lädt 5 Releases auf einmal nach, die neuesten 3
  sind aufgeklappt.

### Fixed

- **Galerie-Story nicht mehr dreifach.** Der Verse-Digest liefert pro Titel
  nur noch ein Bild (Migration `20261025121000`).

### Database

- `20261025120000_verse_comet_next_line` – `verse_explorer_state().upcoming`
  fällt ohne PTU auf LIVE + 1 Minor zurück; Versionsprüfung verankert.
- `20261025121000_verse_digest_gallery_per_series` – ein Galerie-Bild pro Titel.

## [0.162.2] - 2026-10-25

### Fixed

- **Codex: Hardpoints sitzen auf dem Rumpf statt im Schiffsursprung.** Viele
  Container-Ports hängen am Wurzelknoten des Rumpfs (im Ursprung) und tragen
  ihre echte Position nur im Helper-Offset der DataCore – der wurde bisher
  ignoriert, beim Idris-P lagen so 95 Hardpoints auf 0/0/0. Der Extraktor
  wendet den Offset jetzt an (gedreht in den Rahmen des Helper-Knotens); was
  auf einem Rumpf trotzdem im Ursprung landet, bekommt keine Position mehr und
  wird im Extrakt-Log pro Schiff genannt. Gegen das LIVE-`Data.p4k` geprüft:
  Idris-P, Hammerhead, Gladius und Polaris haben keinen Hardpoint mehr im
  Ursprung (#794).
- **Codex: Geschütztürme und PDC-Geschütze im Schiffs-Loadout.** Turm-,
  Waffen- und Raketen-Ports stehen nur in der Fahrzeug-XML, nicht in den
  Container-Ports – sie erreichten den Codex nie. Der Extraktor übernimmt sie
  jetzt (ohne Türen, Sitze, Lichter), und Punktverteidigungs-Geschütze (PDC)
  bekommen die Standardwaffe ihres Turms. LIVE: die Hammerhead zeigt alle 6
  Türme samt Raketenwerfern, die Idris-P 11 PDC-Geschütze (#795).
- **Die Codex-Daten ändern sich mit dem nächsten Uploader-Lauf** auf Data
  Uploader **0.61.0**; bis dahin zeigt die Seite die bisherigen Positionen.

## [0.162.1] - 2026-10-25

### Fixed

- **Feedback-Panel friert die Seite nicht mehr ein.** Das Öffnen des Panels
  (z. B. auf `/verse/news` am Handy) löste eine Endlosschleife aus: der
  Effekt des Feedback-Knopfs las das Signal mit, das er selbst schreibt, und
  schaltete das Panel unaufhörlich aus und wieder an. `setPanel` liest jetzt
  ungetrackt; ein Regressionstest sichert das ab.
- **3D-Schiffsansicht ohne GPU.** Läuft WebGL in Software (SwiftShader,
  llvmpipe, abgeschaltete Hardwarebeschleunigung), rendert die Ansicht nur
  noch bei Bedarf statt in einer Dauerschleife – ein Frame dauerte dort
  Sekunden und legte die Seite lahm.
- **Tippflächen am Handy.** Spalten der Stabilitäts-Historie, das
  Stabilitäts-Abzeichen und die Hardpoint-Marker haben auf Touch-Geräten
  mindestens 48 px Tippfläche (Aussehen unverändert); die Schiffsnamen der
  Kometen-Tippspur sind mindestens 12 px groß. Der Mobile-Gate ist damit auf
  `main` wieder grün (#806).

## [0.162.0] - 2026-10-23

### Added

- **Verse β: cinematischer „Anflug“ als Startseite.** `/verse` öffnet mit
  einer Kamerafahrt durch den Nebel: Sonne und Sternbild stehen ab dem ersten
  Bild, die Überschrift löst sich auf, der Planet zoomt beim Überfahren, Monde
  laufen auf Bahnen mit Thema, NEU-Marke und Item, die Statuszeilen zeichnen
  sich und blenden den Text ein, die Sternkarte kommt zuletzt. Das volle Intro
  läuft einmal pro Sitzung, danach die Kurzfassung; bei reduzierter Bewegung
  steht sofort der Endzustand. „Gesehen“ zählt beim Öffnen sofort; was in
  einer Verse-Sitzung mindestens 5 s sichtbar war, gilt ab der nächsten.
- **Verse β: neue Sternkarte.** `/verse/explorer` zeigt Sterne ohne Ringe
  (ruhender Kern / pulsierend / entzündet), mit Hover-Zoom und Glühen, die
  Sonne oben rechts in drei Zuständen, eine Kometen-Tippspur (der Tipp rastet
  ein, sobald das offizielle LIVE-Datum angekündigt ist, sonst zu Gunsten des
  Spielers), eine Sternbild-Rätselspur mit Teleskop (ein Tipp pro Patch:
  richtig → Stern, falsch → Auflösung ohne Stern), die Serie in einer Zeile
  („N Sternbilder in Folge entzündet“) und ein Logbuch-Seitenpanel. Keine
  Verse-Unterseite hat mehr einen Zurück-Button.
- **Freischalt-Hinweis app-weit.** Ein verdienter Stern oder eine
  Freischaltung meldet sich unten rechts als Toast, der sich selbst schließt,
  die Spur des Feedback-Knopfs freihält und ignoriert werden kann.
- **Backend.** Migration `20261023100000_verse_briefing_cinematic.sql`: RPCs
  `verse_guess_options`, `verse_guess_constellation`, `verse_claim_newship`,
  `verse_submit_prediction`, `verse_explorer_state` v2 und die von Admins
  gepflegte Tabelle `verse_patch_announcements` (angekündigte LIVE-Daten).
  Die Rätsel-Antwort stammt aus derselben Population wie die Ablenker,
  `guess_first` wird vor dem Klassenvergleich geprüft, und `verse_earn_star`
  lehnt `cx-newship` ab. Die Serie bricht nur an LIVE-Patches vor dem neuesten
  LIVE-Patch – ein Kometentipp auf den PTU-Patch macht den aktuellen LIVE-Patch
  nicht mehr zum verpassten.

## [0.161.1] - 2026-10-23

### Fixed

- **Datenbank bleibt unter dem 500-MB-Limit.** Das nächtliche Aufräumen alter
  Codex-Builds löschte zwar die Zeilen, gab den Platz aber nie frei; die
  Datenbank wuchs so wieder Richtung 500 MB (gemessen 434 MB). Jetzt läuft
  nachts (04:45–04:58 UTC) pro Codex-Tabelle ein `VACUUM FULL`, das den Platz
  der gelöschten Builds zurückgibt (von Hand ausgeführt: 434 → 241 MB, beide
  Builds 4.10.0 und 4.10.2 vollständig). Eine Tabelle ist dabei jeweils
  wenige Sekunden gesperrt (größte ~29 s).

### Added

- **R2-Aufräumen für Sprachdaten.** Die Edge Function `ingest-catalog` kennt
  die neue Operation `locale_gc` (nur Service Role): sie löscht die
  `codex-locale/<build>/`-Ordner von Builds, die es nicht mehr gibt.
  Standardmäßig nur ein Probelauf; gelöscht wird erst mit `dry_run: false`.

### Changed

- **Vercel baut nur noch `main`.** Feature-Branches erzeugen keine
  Preview-Deployments mehr; sie hatten den 10-GB-Deployment-Speicher des
  Vercel-Teams vollständig gefüllt.

## [0.161.0] - 2026-10-21

### Changed

- **Ein β-Schalter pro Menüpunkt.** Der β-Schalter unten links schaltet
  jetzt immer nur den Menüpunkt um, in dem du gerade bist – im Verse das
  Verse, im Codex den Codex. Er erscheint nur dort, wo An und Aus sich
  tatsächlich unterscheiden; auf allen anderen Seiten (etwa im HQ) gibt es
  keinen. Bisher hatte das Verse fünf Teil-Schalter, und einer davon
  blendete nebenbei den Starscape-Eintrag im Hauptmenü aus. Der
  Starscape-Eintrag hängt jetzt am Verse-β. Eine bisherige Verse-Auswahl
  wird einmalig übernommen (war irgendein Teilbereich an, ist das Verse-β
  an).
- **Die Aufteilung in Codex und HQ ist jetzt das β des Codex.** Es ist für
  alle eingeschaltet, so wie die Aufteilung schon live war. Wer es
  ausschaltet, sieht keinen HQ-Eintrag im Menü und keinen Umschalter
  „Codex | Meine“ auf den Detailseiten; die HQ-Seiten bleiben über ihre
  Links erreichbar.
- **Schiffsseite: „Serie | Meine Variante“.** Auf einer Schiffsseite heißt
  der Umschalter jetzt „Serie | Meine Variante ▾“ (EN „Stock | My
  variant“) – er nennt, was du siehst: die Serienausstattung oder eine
  deiner Varianten. Komponenten und andere Einträge behalten „Codex |
  Meine“.

## [0.160.0] - 2026-10-20

### Added

- **Decks eines Schiffs im Codex (#796).** Die Schiffsseite nennt in der
  Rumpf-Gruppe der Analyse jetzt die Decks des Schiffs, von unten nach oben
  – etwa „Lower Deck · Main Deck · Upper Deck“. Der Data Uploader 0.60.0
  liest dafür die Innenraum-Karten des Spiels aus und ordnet sie über den
  Ordnernamen allen Varianten einer Schiffsfamilie zu (284 Schiffe). Wo CIG
  ein Deck falsch beschriftet (etwa das obere Deck der Redeemer als
  „Lower Deck“), nimmt der Uploader den passenden Standardnamen des Spiels.
  Schiffe ohne hinterlegte Decks zeigen keine Zeile. Die Daten erscheinen
  mit dem nächsten Uploader-Lauf. Der 2D-Deckplan folgt in #797.

## [0.159.0] - 2026-10-20

### Added

- **Data Uploader 0.59.0 exportiert die Schwenkbereiche von Türmen und
  Gimbals (#793).** Bisher kannte der Codex nur den Blickwinkel des
  Schützen, nicht, wie weit sich ein Turm tatsächlich drehen lässt. Jetzt
  trägt jeder Turm und jedes Gimbal pro Bewegungsachse (Gieren, Nicken,
  Rollen) den kleinsten und größten Winkel und die Drehgeschwindigkeit.
  Hängt der Nickbereich von der Drehung ab – etwa bei den KI-Türmen der
  Idris, dem oberen Turm der Hammerhead oder den Seitentürmen der Polaris –,
  kommt die vollständige Tabelle mit. Die Daten erscheinen mit dem nächsten
  Uploader-Lauf; eine Anzeige im Web folgt in einem eigenen Schritt (#788).

## [0.158.1] - 2026-10-20

### Fixed

- **Data Uploader 0.58.1 zählt die eigenen Plattenzugriffe der App mit.**
  Der Uploader-Anteil an einem Laufwerk enthielt bisher nur den Lauf selbst,
  nicht die Zugriffe der App (etwa beim Hochladen extrahierter Dateien) –
  anders als bei CPU, RAM und GPU. Jetzt misst er auch den Hauptprozess der
  App; bei zwei Laufwerken zählt dessen Anteil zum Arbeitslaufwerk.
  Renderer- und GPU-Prozess bleiben außen vor: ihre interne Verbindung
  erscheint in Windows als rund 2,5 MB/s „I/O“, ohne die Platte zu berühren.

### Added

- **Hinweis „Laufwerk überlastet“.** Ist ein Laufwerk zu mindestens 90 %
  beschäftigt und braucht es 20 ms oder mehr pro Zugriff, nennt der Tooltip
  im Ressourcen-Dock das ausdrücklich – mit Antwortzeit und Uploader-Anteil –
  und erklärt, warum 100 % Auslastung bei fast 0 % Uploader-Anteil stimmen
  kann: verzögertes Schreiben aus dem Dateicache und SSD-interne Arbeit
  ordnet Windows keinem Programm zu. Gemessen wurde das an einer DRAM-losen
  NVMe, die auch bei geschlossenem Uploader bei 100 % und 35–65 ms lag.

## [0.158.0] - 2026-10-19

### Fixed

- **Data Uploader 0.58.0 findet Star Citizen auch abseits der Standardpfade.**
  Der RSI Launcher speichert seinen Bibliotheksordner verschlüsselt, deshalb
  fand der Uploader bisher nur Installationen unter festen Standardpfaden.
  Jetzt liest er das Launcher-Protokoll, Windows' eigene Spuren von
  `StarCitizen.exe` und durchsucht bei Bedarf alle Laufwerke – auch wenn
  Spiel und Launcher an verschiedenen Orten liegen. Beim manuellen Wählen
  reicht jeder Ordner auf dem Weg: Bibliothek, `StarCitizen`, `LIVE`, `Bin64`
  oder die `Data.p4k` selbst; findet sich dort nichts, sagt der Uploader das.

### Added

- **Der Uploader merkt sich den Spielordner.** Ein manuell gewählter Ordner
  oder die bei mehreren Installationen gewählte Version wird gespeichert,
  bleibt über Updates erhalten und ist beim nächsten Start vorausgewählt.
  Fehlt dort die `Data.p4k`, sucht er wieder automatisch.

## [0.157.2] - 2026-10-19

### Fixed

- **News: Teilen meldet, ob der Link kopiert wurde.** Ohne native
  Teilen-Funktion kopiert der Button den Link und zeigt kurz „Link kopiert“
  bzw. „Link konnte nicht kopiert werden“, auch für Screenreader.
- **Einheitlich „Set“ für Rollen-Sets** in Hangar, Teilen-Panel und Doku;
  die Codex-Doku nennt die Blaupausen im Index-Tab.

### Changed

- **Übersetzungen aufgeräumt:** 238 nicht mehr genutzte Schlüssel entfernt;
  ein Test hält Deutsch und Englisch auf denselben Schlüsseln.

## [0.157.1] - 2026-10-19

### Fixed

- **Handy und Tablet: kein Zoom beim Tippen, nichts unter der Home-Leiste.**
  Textfelder haben auf Touch-Geräten mindestens 16 px Schrift, damit iOS
  beim Antippen nicht mehr die ganze Seite vergrößert (das Mobile-Gate prüft
  das jetzt mit). Bildschirmhohe Flächen rechnen mit `100dvh`, damit die
  Adressleiste nichts abschneidet, und Leisten am unteren Rand halten
  Abstand zur Home-Leiste. Native Auswahllisten, Autofill und Scrollbalken
  erscheinen im dunklen Look (`color-scheme: dark`). Die Seite „Passwort
  setzen“ sitzt im normalen Seitenrahmen. Seitlich scrollende Leisten zeigen
  mit einer weichen Kante an, dass es weitergeht.

## [0.157.0] - 2026-10-19

### Added

- **Star-Citizen-Eventkalender kommt aus SC Companion.** Die Tabelle
  `sc_events` mit der RPC `sc_events_feed()` liefert der Desktop-App die
  Event-Zeitleiste (Festivals, Expos, Free Flys). Die Edge Function
  `sc-events-sync` gleicht sie alle 6 Stunden mit den offiziellen
  Comm-Links ab (über die Star Citizen Wiki API), bestätigt geschätzte
  Termine und schreibt nächstjährige Ereignisse als Schätzung fort; gesperrte
  oder ausgeblendete Einträge bleiben unangetastet. Läufe stehen in
  `sc_events_scrape_runs`, `sc_events_health()` zeigt den Zustand.

## [0.156.0] - 2026-10-19

### Added

- **Data Uploader 0.57.0: GPU im Performance-Dock, einheitliche Farben.** Die
  Grafikkarte hat jetzt einen eigenen Tacho mit Auslastung und VRAM (per
  Umschalter), gemessen wie im Task-Manager, samt dem Anteil des Uploaders.
  Statt des Schalters „GPU nutzen“ gibt es eine GPU-Grenze per Griff: ganz
  links ist die GPU aus (Voreinstellung „Beim Spielen“), „Ausgewogen“ erlaubt
  80 %, „Volle Leistung“ 100 %. Alle Tachos und die eingeklappte Zeile zeigen
  dieselbe Farbsprache: blau der Uploader (Lauf plus App), weiß andere
  Programme, dunkel frei; die Zeile liest sich als „41 % von 100 %“. Die
  Laufwerk-Karte ersetzt ihre drei Schieberegler durch einen Umschalter
  Lesen / Schreiben / Zugriffe mit einem Tacho, dessen Skala mit dem höchsten
  gemessenen Wert wächst.
  Hinweis: Wer bisher mit „Ausgewogen“ oder „Volle Leistung“ und
  ausgeschalteter GPU lief, bekommt die GPU nach dem Update zugeschaltet.

## [0.155.0] - 2026-10-16

### Changed

- **Waffen- und Komponententausch öffnet schneller.** Die Auswahlliste eines
  Slots kommt jetzt mit einer einzigen, schlanken Datenbankabfrage statt einer
  Kette aus vier bis sechs Abrufen. Sobald das Loadout eines Schiffs zu sehen
  ist, werden die Listen aller tauschbaren Slots im Hintergrund vorgeladen und
  für den Build gemerkt – der Picker ist beim Klick meist sofort da, beim
  zweiten Öffnen immer.

## [0.154.0] - 2026-10-16

### Added

- **Gegenmaßnahmen-Infoblatt zeigt Signatur statt Schaden.** In der klassischen
  Ansicht blendet das Infoblatt eines Köder- oder Störsignalwerfers die
  Schadenswerte aus (Gegenmaßnahmen machen keinen Schaden; trägt eine Munition
  je Schaden, erscheint er wieder). Stattdessen zeigt es die Signatur je
  Auslösung (IR/EM/Querschnitt), Vorrat und Wirkdauer sowie je Kanal eine
  Empfehlung, wie viele man zünden sollte, gemessen an der Signatur des Schiffs.
  Werfer, die in den Spieldaten den Namen eines fremden Schiffs tragen (etwa
  „Aegis Gladius – Decoy Launcher" auf der Nomad), heißen jetzt neutral
  „Köderwerfer" bzw. „Störsignalwerfer".

## [0.153.0] - 2026-10-16

### Changed

- **Klassische Ansicht: KPI-Zeile bleibt stehen, „Alles" klappt alles auf.**
  Die Zeile mit Alpha-Schaden, Salve, DPS & Co. bleibt beim Scrollen unter der
  Kopfzeile stehen (ab Tablet-Breite; auf dem Handy scrollt sie weiter mit, damit
  sie nicht den halben Bildschirm belegt). Unter dem Einsatz „Alles" sind jetzt
  alle Loadout-Blöcke samt Zelle, festen Systemen und Untergruppen aufgeklappt.

## [0.152.1] - 2026-10-16

### Fixed

- **Patch Notes behalten die Scroll-Position.** Schließt du ein Patch-Overlay
  (✕, Escape, Klick daneben oder Browser-Zurück), bleibst du an der Stelle im
  Board, an der du warst, statt wieder ganz oben zu landen.

## [0.152.0] - 2026-10-16

### Added

- **Feedback mit Bezug.** Ist das Feedback-Panel offen, zeigen die
  Hauptbereiche der Seite (Überschrift, Codex-Schiffsseite in Klassisch und
  Holotisch bis hin zu einzelnen Loadout-Gruppen) einen kleinen Bezug-Button.
  Ein Klick setzt eine Zeile wie „Klassische Ansicht: Loadout Bewaffnung" als
  erste Zeile in deinen Feedback-Text. Auf dem Handy, wo das Panel den ganzen
  Bildschirm füllt, gibt es die Buttons nicht.

## [0.151.0] - 2026-10-16

### Changed

- **Klassische Schiffsansicht: aufgeräumtes Schiffsbild.** Hersteller und Rolle
  stehen jetzt oben links im Bild, direkt darüber der Schiffsname; das Bild
  füllt die Karte ohne Lücken oben und unten. Alle Werte im Bild sehen gleich
  aus (Bewaffnung nicht mehr blau hervorgehoben), ein Traktorturm heißt jetzt
  „Traktorstrahl" statt ferngesteuerter Turm, und „3D" steht auf einer Höhe.
  Der Hangar-Button sitzt über dem Bild statt darin.

## [0.150.0] - 2026-10-14

### Added

- **Feedback merkt sich die Codex-Ansicht.** Schreibst du Feedback auf einer
  Codex-Schiffsseite, zeigt der Bereichs-Chip jetzt „Codex · Holotisch" bzw.
  „Codex · Klassisch" und folgt dem Umschalter, solange das Feld offen ist. Die
  Ansicht wird mit dem Thema gespeichert und am Board sowie in deinem eigenen
  Feedback-Panel wieder angezeigt.

## [0.149.0] - 2026-10-14

### Added

- **Data Uploader 0.56.0: geschätzte Dauer pro Tempo-Stufe.** Die
  Performance-Leiste zeigt während eines Laufs die Restdauer („noch ca.
  25 min") und an jeder Tempo-Stufe (Beim Spielen · Ausgewogen · Volle
  Leistung), wie lange der Lauf damit ungefähr dauern würde. Gemessen wird
  live am bisherigen Fortschritt; vorher dient die Dauer des letzten Laufs auf
  diesem PC als Grundlage. Ein Klick auf eine Stufe rechnet sofort neu.

## [0.148.1] - 2026-10-14

### Fixed

- **Energie-Dock zählt Waffen in bemannten Türmen mit.** Geschütze, die in den
  Gimbals eines bemannten Turms sitzen (zwei Ebenen unter dem Schiff, z. B. bei
  der Cutlass Black), fehlten bisher im Energiebedarf der Waffen und in der
  Schadensübersicht. Sie werden jetzt mitgezählt (Cutlass Black: Waffen 2 → 4
  Segmente); die Modulliste zeigt weiterhin nur die direkten Unterplätze.

## [0.148.0] - 2026-10-14

### Added

- **Sicherung der Desktop-App-Einstellungen in deinem SCC-Web-Konto.** Die
  Desktop-App kann ihre Einstellungen und Tastenbelegungen jetzt direkt in
  SCC-Web sichern und von dort wiederherstellen – statt wie bisher über
  Google Drive. Pro Tag gibt es eine Sicherung, die letzten drei bleiben
  erhalten. Nur du selbst kannst deine Sicherungen sehen; API-Schlüssel und
  Tokens werden vor dem Hochladen entfernt.

## [0.147.1] - 2026-10-14

### Fixed

- **Anmeldung der Desktop-App über SCC-Web endet nicht mehr auf „Forbidden“.**
  Nach dem Login unter `/desktop/connect` (und `/uploader/auth`) schickte der
  Browser bei der Übergabe an die App `Origin: null`, und die App lehnte die
  Anmeldung ab. Die Übergabe sendet jetzt den echten Ursprung der Seite (nur
  die Domain, ohne Pfad), sodass die Anmeldung in der App ankommt.

## [0.147.0] - 2026-10-14

### Changed

- **Data Uploader 0.55.0: Einstellungen als ein Satz.** Das ⚙-Fenster liest
  sich jetzt wie ein Satz mit drei Auswahlfeldern: wann der Uploader startet
  (mit Windows oder nur, wenn du ihn öffnest), mit welcher Leistung er selbst
  gestartete Läufe beginnt (Beim Spielen / Ausgewogen / Volle Leistung) und
  was danach passiert (bleibt offen / beendet sich / fährt den PC herunter).
  Sprache, Tray, Fehlerberichte und der Update-Ring (nur für Admins) stehen
  als Chips darunter; jede Änderung gilt sofort, auch der Sprachwechsel.
- **Hochladen nach einem neuen Spiel-Patch passiert immer.** Der Schalter für
  den automatischen Upload entfällt; ein unbeaufsichtigter Start ohne Neues
  beendet sich wieder, außer „danach“ steht auf „bleibt offen“. Neue
  Installationen starten mit Windows, bestehende behalten ihre Einstellung.
  Das Leistungsprofil ist nur der Startwert, das Performance-Dock kann es
  jederzeit ändern. Der Chip „Wenn fertig“ merkt sich die letzte Wahl (außer
  „PC herunterfahren“).

### Added

- **Countdown-Banner für einen neuen Spiel-Patch.** Öffnest du den Uploader
  selbst und es gibt einen Patch, den der Server noch nicht hat, startet der
  Upload nach 120 s von allein – mit „Jetzt hochladen“ und „Abbrechen“ (bis
  zum nächsten App-Start). Solange das ⚙-Fenster offen ist, hält der Countdown
  an.

### Fixed

- **Update-Banner des Uploaders wechselt die Sprache mit.** Bisher blieb ein
  sichtbares Update-Banner nach dem Sprachwechsel in der alten Sprache.

## [0.146.0] - 2026-10-13

### Added

- **Data Uploader 0.54.0: neues Performance-Dock, vergleichbar mit dem
  Task-Manager.** Die Leiste zeigt CPU, RAM und jedes beteiligte Laufwerk
  (Spiel- und Arbeitslaufwerk, auf derselben Platte zusammengefasst); jeder
  Balken trennt den Anteil des Uploaders vom Rest des PCs. Laufwerke werden
  wie im Task-Manager nach aktiver Zeit pro physischem Datenträger bewertet,
  dazu Antwortzeit, MB/s und Zugriffe/s. Aufgeklappt (höchstens 30 % des
  Fensters) gibt es Tachos mit ziehbaren Tempomat-Punkten für die Limits,
  ein leuchtender Engpass und ein Boost-Symbol für beschleunigte Schritte;
  jeder Tooltip zeigt aktuellen Wert, Mittel und Spitze der letzten 60 s.
- **GPU-Schalter für den Uploader.** Erscheint, wenn der PC einen nutzbaren
  OpenGL-Kontext hat, und rastert Silhouetten und die Lochprüfung der
  3D-Rümpfe auf der Grafikkarte. Unabhängig davon ist das Silhouetten-Rastern
  auf der CPU jetzt etwa 13× schneller (bitgenau gleiches Ergebnis); die
  Silhouetten-Caches bauen sich einmal neu auf.

### Fixed

- **Updater bietet immer das neueste Release an.** Lag schon ein Update
  bereit und erschien ein noch neueres, wurde das ältere installiert; jetzt
  wird das neueste geladen und vor der Installation erneut geprüft. Ein
  Kanalwechsel verwirft ein bereitliegendes Update des alten Kanals.

## [0.145.0] - 2026-10-13

### Changed

- **Data Uploader 0.53.0: ruhigere, ehrlichere Tachos im Ressourcen-Dock.**
  Nadeln, Bögen, Zahlen und die Balken der eingeklappten Zeile gleiten jetzt
  in etwa einer halben Sekunde zum neuen Messwert, statt jede Sekunde zu
  springen; der gezogene Griff folgt der Maus ohne Verzögerung, und mit
  „Animationen reduzieren“ bleibt es beim direkten Sprung. Ist der
  Laufwerkstyp unbekannt, endet die Disk-Skala nicht mehr bei einem
  geschätzten Nennwert, sondern beim höchsten bisher gemessenen Wert des PCs
  (wächst mit, bleibt gespeichert, lässt über dem Limit immer Platz zum
  Hochziehen). Disk-Zugriffe tragen die Einheit „Zugriffe/s“ statt „/s“.

## [0.144.2] - 2026-10-13

### Fixed

- **Data Uploader 0.52.1: Updates bleiben im Installationsordner, die
  Anmeldung bleibt erhalten.** „Jetzt installieren“ führt nicht mehr durch
  den Installer-Assistenten (der stand jedes Mal auf „nur ich“ und hätte
  neben einer Installation unter Programme eine zweite Kopie angelegt),
  sondern aktualisiert still genau die laufende Installation. Schlägt ein
  stilles Update fehl (z. B. UAC abgelehnt), meldet der nächste Start das.
  Läuft gerade eine Extraktion, installiert sich das Update beim Beenden.
  Nach einem Update oder Neustart fragen mehrere Stellen gleichzeitig nach
  einem frischen Token; das passiert jetzt nur noch einmal, und ein kurzer
  Netzausfall meldet nicht mehr „Nicht verbunden“ mit Login-Button, sondern
  „Verbindung wird wiederhergestellt…“ und versucht es selbst erneut. Die
  Sitzung wird atomar gespeichert, Abmelden oder ein neuer Login während
  einer Erneuerung gewinnt, und Lese- oder Schreibfehler stehen im Log.

## [0.144.1] - 2026-10-12

### Fixed

- **Starscape wieder im Menü.** Seit dem Verse-Tab (0.141.0) führte nur das
  β-Briefing in die Starscape-Galerie; ohne β war sie über die Navigation
  nicht mehr zu finden. Solange das Briefing-β aus ist, steht Starscape wieder
  als eigener Eintrag im oberen Menü und ist dort auf der Galerie markiert.
  Mit β führt weiterhin das Briefing hin.

## [0.144.0] - 2026-10-12

### Changed

- **Data Uploader 0.52.0: Performance-Dock zeigt die echte PC-Auslastung.**
  Das Dock heißt jetzt „Performance“ statt „Ressourcen“. Nadel und große Zahl
  jedes Tachos zeigen die Last des ganzen PCs wie im Task-Manager (Prozessor,
  Arbeitsspeicher, Disk lesen/schreiben, Disk-Zugriffe), ein dünner innerer
  Bogen den Anteil des Uploader-Laufs, der helle Bogen bis zum Griff die
  Grenze. Bisher zeigten die Tachos nur den eigenen Lauf und blieben im
  Leerlauf auf null. Die Zeile im eingeklappten Dock zeigt die PC-Last,
  Lauf und Grenze stehen im Tooltip. Werte unter 1 GB Arbeitsspeicher stehen
  in MB, Zugriffe kompakt als „3.0k“.

### Fixed

- **Data Uploader: Laufwerkstyp wird wieder erkannt.** Auf einem
  ausgelasteten PC brauchte die erste Laufwerksabfrage länger als 15 Sekunden,
  dann blieb das Laufwerk „unbekannt“ und die Disk-Skalen falsch. Die Abfrage
  hat jetzt 60 Sekunden, und ein Fehlschlag wird nicht mehr gespeichert, sodass
  der nächste Versuch neu fragt.

## [0.143.0] - 2026-10-12

### Added

- **Anmeldung mit Discord.** Auf der Login-Seite steht jetzt neben Google
  „Mit Discord fortfahren“. Das gilt auch für die Verbindung der Desktop-App
  (`/desktop/connect`), die abgemeldete Nutzer über die Login-Seite schickt.
  Neue Konten bleiben wie bisher einladungspflichtig.

## [0.142.0] - 2026-10-09

### Added

- **Data Uploader 0.51.0: Ressourcen-Dock statt Tempo-Profilen.** Am unteren
  Fensterrand steht jetzt dauerhaft ein Ressourcen-Dock: eingeklappt eine Zeile
  mit Verbrauch und Grenze, ausgeklappt (Taste T) ein Tacho pro Ressource –
  Prozessor (höchstens 90 %), Arbeitsspeicher, Disk lesen, Disk schreiben und
  Disk-Zugriffe. Die Skalen kommen aus dem PC (Kerne, RAM, NVMe/SSD/HDD), was
  andere Programme gerade belegen, ist schraffiert, die Grenze wird am Griff
  gezogen. Ein Wächter-Prozess setzt sie unter Windows hart durch: CPU-Deckel
  per Job Object über alle Unterprozesse, Disk-Budgets durch kurzes Anhalten,
  niedrige CPU-, I/O- und Speicher-Priorität. Änderungen wirken sofort, auch
  mitten im Lauf. Voreinstellungen: „Beim Spielen“, „Ausgewogen“,
  „Volle Leistung“.

### Changed

- **Data Uploader: vertikale Schritte.** Ein Lauf heißt jetzt Codex →
  Silhouetten → 3D-Modelle, jeder Schritt ein eigener Bildschirm, der sein Thema
  bis auf den Server bringt (bauen, dann hochladen), bevor der nächste beginnt.
  Die Silhouetten hängen sich an denselben Codex-Stand; Pause und Fortsetzen
  gehen in allen drei Schritten.
- **Data Uploader: nichts mehr doppelt.** Die Extraktion schreibt nicht mehr
  jeden einzelnen DataCore-Eintrag als eigene Datei auf die Platte – das las
  niemand, und es war die größte Plattenlast eines Laufs. Silhouetten lesen und
  konvertieren jedes Mesh genau einmal (parallel), Vorschaubilder, Silhouetten,
  3D-Hüllen, Teile und Interieur werden inhaltsbasiert über Läufe und Patches
  hinweg wiederverwendet und nur neu gebaut, wenn sich ihre Quelldateien oder
  der Code geändert haben.

### Fixed

- **Data Uploader: Verse-Sternbild aus dem Uploader.** Der Silhouetten-Bau der
  App schrieb das Sternbild und das Bodenfahrzeug-Flag nie mit – nur das
  Kommandozeilen-Werkzeug tat es. Beide teilen sich jetzt denselben Ablauf.

## [0.141.2] - 2026-10-09

### Added

- **Orte-Katalog für die Desktop-App:** neue Tabelle `codex_locations`
  (803 Orte, öffentlich lesbar). Die Verse-Navigation der Desktop-App spiegelt
  sie statt einer mitgelieferten Liste.
- **Spots-Sync:** neue Tabelle `user_spots` — eigene Spots der Desktop-App
  werden pro Konto synchronisiert (nur der Besitzer liest und schreibt, neuester
  Stand gewinnt, Löschungen als Tombstone).

## [0.141.1] - 2026-10-09

### Fixed

- **Explorer-Sternkarte: ein Sternbild pro Patch.** `ingest-catalog` hält das
  zuerst gewählte Schiff einer Patch-Linie fest (`insert … on conflict do
  nothing` plus Rücklesen). Ein Hotfix-Build tauscht das Sternbild nicht mehr
  mitten im Patch aus.
- **LIVE-Tag unabhängig von der Zeitzone.** Die Meteor-Vorschau im Web und die
  Starscape-App nehmen jetzt den lokalen Kalendertag, in dem `live_at` liegt.
  Vorher wurde das UTC-Datum mit dem lokalen Datum verglichen, was in Berlin,
  Los Angeles oder Tokio den falschen Tag treffen konnte. Das Ausblenden pro
  Tag und das Ende um Mitternacht bleiben wie gehabt.
- **Starscape-App: scharf bei 125–150 % Skalierung.** Die App meldet sich per
  Manifest und Laufzeit-Aufruf als per-Monitor-DPI-fähig, damit die Live- und
  Meteor-Animation nicht mehr hochskaliert und unscharf wirkt (erscheint mit
  dem nächsten Starscape-Release).
- **Datenschutz:** `sc.verse.beta` (welche Verse-Bereiche auf die neue
  β-Oberfläche umgestellt sind) steht jetzt als notwendiger Speicher-Eintrag
  auf der Datenschutzseite (DE/EN) und im Consent-Service.

## [0.141.0] - 2026-10-08

### Added

- **Verse: ein Tab statt Verse News und Starscape.** Der neue Menüpunkt
  „Verse“ bündelt alles, was im Verse passiert: das Briefing mit den 3 bis 7
  wichtigsten Punkten (die Zahl richtet sich nach dem, was wirklich neu ist),
  Patch News mit Kennzahlen, Bereitschaft und Kometen-Tipp (der Median der
  Community erscheint erst nach dem eigenen Tipp), die Galerie mit
  Teilen-Knopf an jedem Bild und „Meine Sternbilder“. Alte Adressen leiten
  weiter, auch `?image=`. Pro Bereich schaltet ein β-Schalter auf die alten
  Seiten zurück. Das Menü heißt jetzt Verse, Codex, HQ.
- **Explorer-Sternkarte.** Pro Patch gibt es 7 Sterne aus einem Pool von 10
  Aufgaben, ausgelöst auch in Codex und Hangar; ein richtiger Kometen-Tipp
  bringt eine Sonne. Das Sternbild ist die Silhouette des neuesten Schiffs,
  vom Data Uploader ohne KI auf 7 Punkte reduziert (Douglas-Peucker) und von
  `ingest-catalog` gespeichert. Belohnungen: Wallpaper, Kartograph-Rang mit
  Vorschlägen und Freundes-Abzeichen (`/badge/kartograph`),
  Community-Sternbild, Serien. Die Patch-Nummer steht als Wasserzeichen.
- **Starscape-App: „Meine Sternbilder“** im Tray, nativ in 4K gerendert, mit
  Live- und Meteor-Animation (erscheint mit dem nächsten Starscape-Release).
- **Datenbank:** Migrationen `20261009100000_verse_hub.sql` und
  `20261009120000_verse_suggestions.sql` (Fortschritt, Tipps, Sternbilder,
  Pins, Vorschläge, `verse_digest`-RPC) mit RLS und pgTAP-Tests. Nichts wird
  gelöscht.
- **Telemetrie:** Verse-Ereignisse gehen nur nach Cookie-Zustimmung an
  PostHog.

## [0.140.1] - 2026-10-08

### Fixed

- **Tests: API-Token-Spec hängt nicht mehr im sichtbaren Chrome.** Der
  Spec „create shows the plaintext token exactly once“ lief in einen
  5-s-Timeout, sobald die Karma-Seite verdeckt war (sichtbares Chrome hinter
  anderen Fenstern, z. B. nach dem Search-Bar-Spec). Der schließende Dialog
  gibt den Fokus per Animation-Frame zurück, und eine verdeckte Seite rendert
  keine Frames. Der Spec steuert die Frames jetzt selbst (`installFrameClock`).

## [0.140.0] - 2026-10-08

### Changed

- **Data Uploader 0.50.0: 3D-Modelle in zwei Schritten.** Der Schritt
  „3D-Modelle“ der Upload-Karte hat jetzt wie der Codex zwei Unterzeilen:
  „Modelle bauen“ und „Modelle hochladen“, jede mit eigenem Zustand und
  einer Zahl x/y. Fehlen die Werkzeuge oder scheitert der Bau, warnt nur die
  Bau-Zeile; gibt es keine Schiffe zu bauen, ist der Bau fertig und das
  Hochladen übersprungen. Die Zeile „3D-Modelle“ folgt beiden Unterzeilen.

### Fixed

- **Data Uploader: Schrittleiste springt nicht mehr zurück.** Der
  Upload-Abschnitt der Schrittleiste rechnet jetzt pro Arbeitsschritt
  (Bundle, Silhouetten, Einträge, Modelle bauen, Modelle hochladen) statt pro
  Hauptschritt. Vorher sprang die Leiste beim Wechsel zwischen zwei
  Unterzeilen auf den Anfang des Hauptschritts zurück – auch beim Codex.

## [0.139.0] - 2026-10-08

### Added

- **HQ – dein persönlicher Bereich.** Alles, was dir gehört, liegt jetzt im
  neuen Bereich „HQ“ neben dem Codex: Übersicht, Hangar, Spind (FPS-Sets)
  und Einsätze, oben rechts der Knopf „Nachschub“. Einsätze und Nachschub
  starten als leere Bereiche und werden in den nächsten Etappen gefüllt.
- **Codex | Meine.** Detailseiten bleiben unter `/codex/…`, haben aber einen
  Umschalter im Seitenkopf. `?v=<Variante>` öffnet bei Schiffen deine
  eigene Variante (nur dort wird gespeichert), `?mine` zeigt bei Teilen,
  auf welchem Schiff sie verbaut sind und in welchem Set sie stecken. Eine
  fremde Variante öffnet den Codex-Modus mit Hinweis.
- Loadout-Zeilen und Set-Teile im HQ sind echte Links auf die
  Codex-Detailseite (Mittelklick, Strg+Klick und „In neuem Tab öffnen“
  funktionieren).

### Changed

- Der Codex zeigt nur noch Spielwissen. Persönliches erscheint dort nur
  noch als Wegweiser: „N× in deinem HQ“ und „In dein HQ übernehmen“. Den
  Hangar-Picker auf der Codex-Startseite gibt es nicht mehr.
- Alte Links leiten weiter: `/hangar/**`, `/hangar/loadout/:id` und
  `/codex/set/:id` führen ins HQ, das alte `?config=` wird zu `?v=`.
  Geteilte Links bleiben unverändert.
- Eine gemeinsame Besitz-Abfrage ersetzt die vier eigenen „im Hangar?“-
  Rechnungen in Detail, Liste, Suche und Speicherleiste.

### Fixed

- Admin-Feedback: Die Styles liegen wieder unter dem 18-kB-Budget.
- Die Überschriften der HQ-Übersicht halten auf dem Handy die
  Mindestschriftgröße ein.

### Internal

- Migration `20261009090000_hq_sync_contract.sql`: `updated_at` mit Trigger,
  `deleted_at` als Tombstone und ein Sync-Index für die persönlichen
  Hangar-Tabellen, als Grundlage für den späteren Abgleich mit der SCC-App.
  Der Client liest `deleted_at` noch nicht, damit er nicht davon abhängt,
  dass die Migration angewendet ist.
- Die Shared-Holo-Specs laufen unter `fakeAsync` und damit deterministisch.

## [0.138.0] - 2026-10-08

### Changed

- **Data Uploader 0.49.0: Upload als Schritt-Liste.** Die Upload-Karte zeigt
  den Upload jetzt als kurze Checkliste: Bundle, Codex (mit „Silhouetten
  bauen“ und „Einträge hochladen“) und 3D-Modelle, jeder Schritt mit eigenem
  Zustand (offen, läuft, fertig, pausiert, fehlgeschlagen, übersprungen) und
  einer Zahl daneben. Die fünf Kategorie-Balken erscheinen nur noch unter
  „Einträge hochladen“, solange dieser Schritt läuft. Bundle-ID, Build-Zahlen,
  Anker-Abdeckung, Kategorie-Summen, die aktuelle Datei und die Rate stehen
  im Tooltip des jeweiligen Schritts bzw. des Fortschrittsbalkens statt als
  Textzeilen auf der Karte. Der Hinweiskasten erscheint nur noch bei Warnungen
  und Fehlern; die Unterschiede zum letzten Upload stehen als +n / −m am
  Bundle-Schritt.

### Fixed

- **Data Uploader: ehrliche Rate und Restzeit.** „~x/s“ und „Rest“ messen
  jetzt über die letzten 60 Sekunden bis jetzt. Vorher hielt ein schneller
  Schub (Cache-Treffer) seine hohe Rate und eine zu kurze Restzeit, obwohl
  der Upload danach stockte; ein Zähler, der für ein neues Ziel neu anfängt,
  setzt die Messung jetzt zurück.
- **Data Uploader: keine vollen Balken mehr, während noch gearbeitet wird.**
  Beim Fortsetzen eines Uploads standen die Kategorie-Balken schon voll, obwohl
  die Silhouetten noch gebaut wurden. Der Schritt „Einträge hochladen“ zeigt
  in diesem Fall „teilweise oben“.

## [0.137.0] - 2026-10-08

### Changed

- **Ein Suchfeld pro Seite.** Auf `/codex/index` und `/codex/fps` steht die
  globale Codex-Suche nicht mehr als zweites großes Feld über dem
  Listenfilter. Sie sitzt als Schalter „Ganzen Codex durchsuchen (Strg+K)“
  im Kopf der Seite; ein Klick, Strg+K, „/“ oder einfach lostippen klappt
  sie groß und fokussiert auf, Esc bringt den Fokus dorthin zurück, wo er
  vorher war. Die Listenfelder heißen jetzt „Diese Liste filtern …“. Auf dem
  Handy öffnet die Lupe im Seitenkopf dieselbe Suche.
- **Ehrliche Trefferzahlen.** Die Gruppen der Codex-Suche zählen
  zusammengefasste Varianten nur einmal und sagen dazu, wie viele Varianten
  zusammengefasst wurden. „Alle N im Index“ nennt weiterhin die volle Zahl.
- **Lesbare Tastenlegende.** Die Legende unter den Suchtreffern zeigt echte
  Tastenkappen statt einer Zeile Kleingedrucktem.
- **Kompakter Seitenkopf.** Zwischen 1000 und 1380 px Fensterbreite rückt der
  Kopf zusammen, statt in eine zweite Zeile umzubrechen. Unter 1180 px
  klappen die Admin-Links in ein rotes Menü „Admin ▾“ (per Tastatur
  bedienbar, Einträge mit „Nur Admin“ markiert).

### Fixed

- Nach dem Schließen der Codex-Suche landet der Fokus wieder auf dem Feld,
  aus dem sie geöffnet wurde.

## [0.136.1] - 2026-10-08

### Fixed

- **Angemeldet plötzlich auf „Nicht verfügbar“.** Eine frisch geöffnete
  Schiffsseite schickte rund 75 Codex-Abfragen gleichzeitig ab, und jede
  davon war ohne passenden Index langsam. Das belegte alle Datenbank-
  Verbindungen, die Rollenprüfung beim Seitenaufruf lief in ihr Zeitlimit,
  und man landete auf `/unavailable`. Ein neuer Datenbank-Index macht diese
  Abfragen rund hundertmal schneller, und jeder Tab stellt höchstens drei
  davon gleichzeitig.
- **Komponenten im Modell** zeigt Teile ohne eigenen Namen lesbar statt als
  rohen Klassennamen.
- Die Konsole meldet beim Laden keine veraltete Auth-Lock-Option mehr.

## [0.136.0] - 2026-10-08

### Added

- **Holotable-Pins am echten Rumpf.** Trägt die Silhouette eines Schiffs
  Hardpoint-Anker, sitzt jeder Pin genau auf seinem Anker am Rumpf. Die
  Beschriftungen stehen in einer Spalte links und rechts daneben, verbunden
  durch eine feine Führungslinie. Beschriftungen überlappen nie, Hover und
  Auswahl leuchten Pin, Linie und Beschriftung gemeinsam auf, und mit
  „Bewegung reduzieren“ erscheinen die Linien ohne Animation.
- Ohne Anker, bei sehr vielen Pins und auf dem Handy bleibt es bei der
  nummerierten Pin-Legende. Aktiv wird die Ansicht, sobald der nächste Lauf
  des Data Uploaders die Anker liefert (#642).

## [0.135.0] - 2026-10-08

### Added

- **Klassenname als Chip.** Der technische Klassenname eines Codex-Eintrags
  steht jetzt als kopierbarer Mono-Chip neben dem Titel, nie mehr als
  Untertitel. Ein Klick kopiert ihn, der Tooltip bestätigt es.
- **Zurück zur Suche.** Wer aus der Codex-Suche eine Detailseite öffnet,
  bekommt den Brotkrumen „Suche „…““ und landet mit einem Klick wieder bei
  denselben Treffern.
- **Hangar-Schiffsseite mit Brotkrumen** „Hangar › Schiff“ zurück zur Flotte.

### Changed

- **Einheitliche Codex-Detailseiten.** Gegenstände, Waffen, Komponenten,
  Blaupausen und angekündigte Schiffe öffnen mit derselben Kopfzeile und
  denselben Abschnitten; die Vorschaubilder sind deutlich größer.
- **Blaupausen nennen das hergestellte Teil** mit seinem echten Namen und
  verlinken es.
- **Index- und FPS-Karten** zeigen den Klassennamen als Chip statt als
  Fließtext und sind dadurch lesbarer.
- **Hangar-Flottenkarten** haben echte Vorschaubilder, je Karte einen eigenen
  Codex-Link, und der Flaggschiff-Knopf liegt außerhalb des Links.
- **Hangar-Schiffsseite** öffnet mit einer Kopfzeile samt Ladeskelett statt
  mit dem rohen Klassennamen als Titel.

### Fixed

- **Hangar-Vorschaubilder fehlten** bei den meisten Schiffen: die Karte nutzte
  nur die datengewonnene Vorschau. Sie nimmt jetzt das RSI-Render, dann die
  Vorschau, dann Blaupause bzw. Symbol.
- **Fehlgeschlagene Ladevorgänge** auf angekündigten Schiffen und beim
  Codex-Abgleich im Hangar zeigen einen Fehler mit „Erneut versuchen“ statt
  einer leeren Seite.
- **Gegenstandsauswahl im Hangar** zeigt nie mehr einen Übersetzungsschlüssel
  als Namen.

## [0.134.1] - 2026-10-08

### Fixed

- **Data Uploader 0.48.0: Hardpoint-Anker für Schiffs-Silhouetten auf LIVE 4.x.**
  Auf dem aktuellen LIVE-Build konnte der Uploader die Knotennamen der
  Schiffshüllen nicht mehr lesen, deshalb kamen alle Hardpoint-Positionen und
  damit alle Anker der Silhouetten leer an. Er liest die Namen jetzt aus der
  Knotentabelle selbst; ein voller LIVE-4.10-Lauf findet Positionen für 348 von
  349 Schiffen. Am Ende des Silhouetten-Builds zeigt der Uploader, wie viele
  Schiffe Anker haben. Auf der Website erscheinen die Anker nach dem nächsten
  Uploader-Lauf auf dem aktuellen LIVE-Build: Schiffe, weitere Codex-Daten und
  Silhouetten werden dabei neu hochgeladen, statt als unverändert übersprungen.

## [0.134.0] - 2026-10-08

### Added

- **Holodeck-Tastenkürzel.** Auf dem Holotable kopiert `L` den Link der Ansicht,
  `P` öffnet die Patch-Auswahl, `V` wechselt die Ansicht und `S` öffnet das
  Teilen. Kleine Tasten-Hinweise zeigen die Kürzel an Maus und Tastatur, auf
  Touch-Geräten sind sie ausgeblendet. Solange kein Textfeld den Fokus hat,
  gehen die Kürzel der Tipp-Suche vor.
- **„Speichern & teilen“ im Holodeck.** Ein Knopf speichert den Entwurf,
  verwendet einen passenden aktiven Link weiter oder erstellt einen neuen und
  kopiert ihn. Darunter stehen die aktiven Links dieser Konfiguration mit
  Kopieren und Widerrufen (mit Rückfrage).
- **Geteilte Links auf dem Holotable.** Ein geteilter Hangar-Link bietet
  „Auf dem Holotable ansehen“: das Loadout erscheint dort schreibgeschützt mit
  einem Banner, wer es geteilt hat. Übernehmen lädt den Hangar neu und öffnet
  die übernommene Konfiguration direkt als Entwurf.

### Changed

- **Energie-Dock bleibt beim Laden zu** und lässt sich minimieren; der Zustand
  wird pro Nutzer gemerkt.
- **Einordnung zuverlässiger.** Das Vergleichsdiagramm lädt fehlgeschlagene
  Teile erneut und merkt sich keine unvollständigen Ergebnisse mehr.

### Fixed

- **Holo-Leiste auf dem Handy.** Die Beschriftung „Einsatz / Alles“ überlappt
  den ersten Wert nicht mehr.

## [0.133.0] - 2026-10-08

### Changed

- **Handy: nichts liegt mehr unter dem Feedback-Knopf.** Vergleichsleiste,
  FPS-Ausrüstungsleiste, Lade-Hinweis, Holo-Leiste, Download-Verlauf und Footer
  enden vor dem runden Feedback-Knopf und halten Abstand zur Gestenleiste. Die
  Vergleichsleiste öffnet auf dem Handy als Bottom-Sheet mit einer wischbaren
  Chip-Zeile.
- **Handy: Sheets und Dialoge passen in den sichtbaren Bildschirm.** Bottom-
  Sheets, Lightboxen und Dialoge richten ihre Höhe am dynamischen Viewport aus,
  die ein- und ausfahrende Adressleiste schneidet sie nicht mehr ab.
- **Admin auf dem Handy.** Die Nutzerliste erscheint unter 640 px als gestapelte
  Karten (Name, Rolle, Aktionen ohne seitliches Scrollen). API-Token-, Telemetrie-
  und Bundle-Diff-Tabellen scrollen in ihrem eigenen Kasten statt die ganze Seite
  zu verschieben; der Token-Dialog beginnt oben und zeigt eine Zeile pro Scope.
  Im Feedback-Board klappt das Eingabefeld auf dem Handy in eine Leiste
  „Neues Thema“ ein.
- **Kürzere angeheftete Leisten.** Die Keybind-Steuerung scrollt auf dem Handy
  mit, die Abschnittsleiste der Einstellungen ist im flachen Querformat nicht
  mehr angeheftet, und das Banner der Rollenvorschau ist auf zwei Zeilen begrenzt.
- **Sets, Hangar und Holodeck auf Touch.** Rüstungskacheln und Ausrüstungsplätze
  eines Sets stehen auf dem Handy untereinander, Schließen-Knöpfe im Hangar
  haben eine echte Trefferfläche, lange Pledge- und Bestandsnamen brechen um, und
  die Energie-Pips im Holodeck wachsen auf Touch nicht mehr über die Modus-Knöpfe.
- **Größere Tippflächen.** Kompakte Knöpfe in Admin-Panels und die Schlagzeile
  oben auf /news haben auf Touch mindestens 48 px Trefferfläche.

### Fixed

- **/unavailable geht von selbst weiter.** Lädt das Profil nur langsam, zeigt
  die Seite „Dein Zugang wird geprüft …“ und springt zur gewünschten Seite, sobald
  die Freigabe da ist. Fehlertext und „Erneut versuchen“ erscheinen erst, wenn
  das Laden ohne freigegebenen Zugang abgeschlossen ist.

## [0.132.0] - 2026-10-08

### Added

- **Admin: Kachel „Holotable-Silhouetten“.** Die Admin-Seite zeigt für den
  aktuellen LIVE-Build, wie viele Schiffe eine Silhouette haben, wie viele davon
  Hardpoint-Anker tragen und welche keine haben — jede fehlende Hülle verlinkt
  auf ihre Codex-Seite. Ohne Silhouette wird aufgeteilt nach „Vorschaubild
  vorhanden“ und „RSI-Bild oder Platzhalter“. Neue Admin-Funktion
  `silhouette_coverage` in der Datenbank (#647).

### Fixed

- **Data Uploader (Entwicklung): `npm run dev` startet neben der installierten
  App.** Ein Entwicklungslauf nutzt jetzt ein eigenes Datenverzeichnis
  (`…-dev`) und verliert die Einzelinstanz-Sperre nicht mehr an den
  installierten Uploader im Tray; Einstellungen und Upload-Jobs bleiben
  getrennt. Installierte Builds sind unverändert (#632).

## [0.131.0] - 2026-10-08

### Added

- **Eine Suche für den ganzen Codex.** Schnellsuche (Strg+K), Codex-Startseite,
  eine schlanke Suchleiste auf jeder Codex-Seite, Holotisch und „Schiff
  hinzufügen“ im Hangar suchen jetzt mit derselben Suche und derselben
  Rangfolge. Außerhalb des Codex öffnet Strg+K (oder `/`) das Such-Overlay;
  im Codex holt es stattdessen die Suchleiste der Seite groß und fokussiert
  nach vorn. Einfach lostippen genügt — auch schnell getippte erste Buchstaben
  gehen nicht verloren.
- **Gruppierte Treffer** nach Art (Schiffe, Fahrzeuge, FPS-Ausrüstung,
  Gegenstände …) mit Gesamtzahl pro Art und „Alle N im Index“ als Sprung in
  den gefilterten Index. Pfeiltasten, Enter und Escape steuern die Liste;
  jeder Treffer ist ein echter Link (Mittelklick, Strg+Klick, neuer Tab).
- **Fehler werden erklärt.** Fällt eine Quelle aus, bleiben die geladenen
  Treffer sichtbar, ein Hinweis nennt, was fehlt, und bietet „Erneut
  versuchen“. Fällt alles aus, erscheint ein Fehlerzustand mit Wiederholen
  statt einer leeren Liste.

### Changed

- **Auf dem Handy** öffnet die Suche als Blatt mit eigenem Schließen-Knopf.
- **Hangar: „Schiff hinzufügen“** nutzt die gemeinsame Rangfolge und findet
  dieselben Schiffe wie die Codex-Suche.

### Removed

- **Das eigene Suchfeld des Holotischs** — die gemeinsame Codex-Suchleiste
  ersetzt es.

## [0.130.0] - 2026-10-08

### Changed

- **Codex und Hangar: ein einheitlicher Seitenkopf.** Index, FPS, Tastenbelegung,
  Blaupausen, Kommende Inhalte, Sets, Detailseiten, Hangar, Hangar-Schiff und
  Import zeigen oben dieselbe Brotkrumen-Zeile mit Titelblock darunter. Der
  Rückweg führt dorthin, wo du hergekommen bist: zurück in den Index mit deinen
  Filtern (nach der Kategorie benannt), in die FPS-Liste, den Hangar oder auf
  die Schiffseite, von der aus du eine Komponente geöffnet hast — bisher führte
  jedes „Zurück zum Codex“ auf `/codex` und verlor die Filter. Auf der
  Schiffseite sitzen Daten-Hinweis und „Klassisch | Holotisch“ jetzt rechts in
  dieser Zeile.
- **Codex-Suche und Listen ohne Engine-Interna.** Sitze, Türen, Displays,
  Steuerungen, NPC-Vorlagen, Körperteile und unbenannte Datensätze tauchen in
  Suche, Listen und Zählern nicht mehr auf (rund 6.000 von 23.600 Einträgen in
  4.10.0). Echte Lackierungen, Flair-Modelle und Komponenten bleiben. Der
  Hersteller zeigt keine Lackierungs-Kürzel wie „Paint_Gladius_…“ mehr.

### Removed

- **Die Seite `/codex/bridge` ist entfernt** (ohne Weiterleitung), samt der nur
  von ihr genutzten Bausteine.

## [0.129.0] - 2026-10-07

### Changed

- **Data Uploader 0.47.0: Silhouetten werden beim Extrahieren gebaut, der
  Upload lädt nur noch hoch.** Die Extraktion hat einen neuen letzten Schritt
  „Silhouetten bauen“; Abbrechen stoppt auch diesen Build. Der Upload läuft in
  drei Schritten: Bundle → Codex (mit den Silhouetten, auf der Website live,
  sobald der Codex-Schritt fertig ist) → 3D-Modelle (jedes Schiff live, sobald
  es hochgeladen ist). Nur bei einem Fortsetzen nach einem Neustart baut der
  Upload die Silhouetten selbst nach, meist aus dem Zwischenspeicher.

## [0.128.0] - 2026-10-07

### Added

- **Codex-Schiffseiten: die klassische Ansicht ist zurück.** Oben rechts
  schaltet „Klassisch | Holotisch“ zwischen beiden Ansichten um. Der Holotisch
  bleibt Standard; die klassische Ansicht kommt im Stand vor 0.115.0 zurück
  (Bühne mit 2D/3D-Umschalter, Einordnung, KPI-Band, Einsatz-Leiste,
  Analyse-Spalte, Energie-Dock). Die Wahl wird im Browser gemerkt und als
  `?view=classic` in den Link übernommen, ein geteilter Link öffnet also
  dieselbe Ansicht.
- Die klassische Einordnung merkt sich die Vergleichsgruppe wie der Holotisch.
- Mobile-Gate prüft die klassische Schiffsansicht mit.

## [0.127.1] - 2026-10-07

### Changed

- **Holodeck-Einordnung: lesbare Ringe.** Jede Achse reicht jetzt von 0
  (Mitte) bis zum besten Wert der gewählten Vergleichsgruppe (Rand), linear —
  die Ringe stehen für 33, 67 und 100 % dieses Bestwerts. Bei Achsen, wo
  weniger besser ist (Querschnitt), liegt der kleinste Wert der Gruppe am Rand.

## [0.127.0] - 2026-10-07

### Changed

- **Holodeck-Einordnung: das Hexagon zeigt jetzt wirklich den Vergleich.**
  Schiff und Vergleichsgruppe liegen auf einem gemeinsamen Maßstab (echte
  Werte, Min–Max über alle Schiffe, Wurzel-Skala). Die blaue Form bleibt beim
  Gruppenwechsel stehen, die gestrichelte Linie ist der Median der gewählten
  Vergleichsschiffe und wandert mit. Farbige Striche je Achse (blau = besser,
  gelb = schwächer) und gleichfarbige Achsennamen zeigen, wo das Schiff vorn
  oder hinten liegt. Der gelbe Punkt und der feste 50-%-Ring entfallen.
- Kopfzeile „Verglichen mit [Alle Schiffe | Karriere | Rolle] ⓘ“: Rolle ist
  eine neue Vergleichsgruppe; eine Gruppe ohne Daten bleibt sichtbar, ist aber
  nicht wählbar und sagt im Tooltip warum. Die Legende ist auch im Holotable
  immer sichtbar.
- Die gewählte Vergleichsgruppe wird pro Account gemerkt und folgt dir auf
  andere Browser (neu: `profiles.ui_prefs`).

### Deploy

- Migration `20261007100000_profile_ui_prefs.sql` anwenden (`npm run db:push`
  aus dem Primär-Checkout). Ohne sie bleibt die Wahl pro Browser gemerkt.

## [0.126.0] - 2026-10-04

### Changed

- **Data Uploader 0.46.0: 3D-Modelle bauen deutlich schneller, bei
  identischer Ausgabe.** Mehrere Schiffe werden parallel gebaut (Standard 3,
  Maximal 4 Worker auf 12 Threads, Minimal 1; begrenzt durch den Arbeitsspeicher
  mit 6 GB pro Worker). Jedes Mesh wird nur noch einmal konvertiert — die
  Rohausgabe der Hülle speist auch Port-Platzierung und Innenraum (Freelancer:
  92 → 46 Konverter-Läufe). Die glTF-Optimierung läuft in einem einzigen,
  langlebigen Node-Prozess statt einem pro Aufruf (45 Teile: 60 s → 11 s);
  `SC_GLTF_WORKER=0` schaltet zurück. Pro Schiff und Lauf protokolliert das Log
  die Zeit je Schritt (Konvertierung, glTF, Loch-Prüfung, Innenraum-Scan).
  Hülle, Paket, Teile und Innenraum sind Byte-für-Byte gleich zur bisherigen
  Pipeline (geprüft an Freelancer, Fortune, Cutlass Black, Gladius); die
  Loch-Prüfung bleibt unverändert.

### Deploy

- Uploader 0.46.0 veröffentlichen (Tag `data-uploader-v0.46.0`, Katalog-Eintrag
  auf alpha). Bereits gebaute Schiffe bleiben über `--skip-existing` erhalten.

## [0.125.0] - 2026-10-04

### Added

- **Data Uploader 0.45.0: unveränderte Subthemen werden übersprungen.** Hat der
  Server ein Subthema (Kategorie-Balken: Strings, Schiffe, Komponenten, Waffen,
  Items, Codex-Extras, Silhouetten, 3D-Hüllen) schon für denselben Kanal, Patch
  und Build mit der aktuellen Revision des Uploaders, wird es weder extrahiert
  noch hochgeladen; ist nichts offen, startet keine Extraktion. Der
  Installieren-Schritt hat einen Schalter „Alles neu erzwingen“. Der Auto-Lauf
  startet auch bei gleichem Patch, wenn ein Subthema offen ist.
- **Revisions-Guard in CI.** Ein PR, der die Quellen eines Subthemas ändert,
  muss dessen Revision erhöhen oder per Commit-Trailer
  `Subtheme-Unchanged: <keys>` bestätigen, dass sich die Ausgabe nicht ändert.

### Fixed

- **Data Uploader: Build-Nummer.** Die Build-Nummer kommt jetzt aus
  `build_manifest.id` (`RequestedP4ChangeNum`); bisher war sie leer und der
  Server speicherte jeden Lauf als Build „desktop“.

### Deploy

- Migration `20261004070000_uploader_subtheme_ledger.sql` (Tabelle
  `uploader_subtheme_uploads`, RPCs `list_uploader_subthemes` /
  `record_uploader_subthemes`, nur Collaborator/Admin) vor dem Uploader-Release.
- Uploader 0.45.0 veröffentlichen (Tag `data-uploader-v0.45.0`, Katalog-Eintrag
  auf alpha). Der erste Lauf nach dem Update lädt jeden Build noch einmal voll
  hoch (noch keine Ledger-Zeilen).

## [0.124.0] - 2026-10-03

### Changed

- **Data Uploader 0.44.0: Lauf-Einstellungen als Chips.** Extraktion und
  Upload zeigen im Kopf zwei Chips: ⚡ *Tempo* (Minimal / Standard / Maximal mit
  je einer Zeile Erklärung, Hotkey T, wird gespeichert) und ⏻ *Wenn fertig*
  (nichts / Uploader beenden / PC herunterfahren — gilt nur für diesen Lauf,
  scharf gestellt in Warnfarbe). Die Zielangabe „→ sc-companion · Kanal“ oben
  rechts auf der Upload-Karte ist weg.
- **Kein Setup-Schritt mehr.** Die Schritte sind Installieren → Extrahieren →
  Hochladen → Fertig. „Extraktion starten“ bzw. „Verbinden & Extraktion
  starten“ startet den Lauf direkt; das Tempo lässt sich danach jederzeit am
  Chip ändern.
- **Einstellungen klar getrennt.** „Automatik — ohne dich“ hat einen Schalter
  „Neue Patches automatisch hochladen“ (Autostart und Auto-Lauf zusammen) mit
  den Unteroptionen „Nach dem automatischen Upload“ und „Ohne neuen Patch gleich
  wieder beenden“; alles andere steht unter „Allgemein“. Die früheren getrennten
  Schalter für Autostart und Auto-Lauf entfallen.

### Fixed

- **Data Uploader: Hauptbalken voll, Kategorie-Balken leer.** Der Hauptbalken
  zeigte den lokalen Silhouetten-Bau, die Kategorie-Balken zählen aber erst
  gesendete Codex-Zeilen. „Silhouetten“ ist jetzt ein eigener Upload-Schritt
  (Bundle › Silhouetten › Codex › 3D-Modelle); solange Werkzeug-Download und
  Silhouetten-Bau laufen, sind die Kategorie-Balken abgedunkelt und eine Zeile
  erklärt warum.

### Deploy

- Uploader 0.44.0 veröffentlichen (Tag `data-uploader-v0.44.0`, Katalog-Eintrag
  auf alpha).

## [0.123.0] - 2026-10-03

### Changed

- **Data Uploader 0.43.0: nur noch das Tempo ist wählbar.** Der Setup-Schritt
  fragt nur noch, wie stark der Uploader den PC auslasten darf: *Minimal*
  (nebenbei spielen — 1 Kern, niedrigste Priorität), *Standard* (nebenbei
  surfen oder streamen — halbe Kerne, gesenkte Priorität) oder *Maximal* (der PC
  gehört dem Uploader — alle Kerne bis auf einen). Die Wahl wird gespeichert,
  gilt ab dem Start des nächsten Laufs (auch unbeaufsichtigt) und bleibt über
  den ⚡-Chip mitten im Lauf umschaltbar.
- **Kein Extraktions-Umfang mehr.** Jeder Lauf extrahiert den kompletten
  Datenstand (HD-Icons, Render-Bilder, Komponentenbaum), damit die hochgeladenen
  Daten nicht davon abhängen, welcher Uploader sie erzeugt hat.

### Fixed

- **Data Uploader: „Minimal“ wurde beim Start zu „Standard“.** Der Setup-Schritt
  bot nur den gleichnamigen Umfang an; das Tempo blieb auf Standard und der
  ⚡-Chip zeigte beim Extraktionsstart „Standard“.

### Deploy

- Uploader 0.43.0 veröffentlichen (Tag `data-uploader-v0.43.0`, Katalog-Eintrag
  auf alpha).

## [0.122.0] - 2026-10-03

### Added

- **Schiffs-Blaupausen in der Codex-Suche.** Neben einem Schiffstreffer in den
  Suchergebnissen steht eine kleine Draufsicht des Rumpfs als Linienzeichnung.
- **Blaupause als Platzhalter auf Schiffskacheln.** Kacheln in der Codex-Liste,
  der Bridge (Lanes und Hero) und im Hangar-Dashboard zeigen die Blaupause,
  bis das Store-Bild geladen ist, und blenden dann weich zum gerahmten Bild über.
- **Schema-Ansicht auf der Schiffsseite.** Die bisher deaktivierte Ansicht
  „Schema“ am Holotisch zeigt die Draufsicht mit allen markierten Hardpoints
  und darunter die Seitenansicht; Hover oder Fokus hebt einen Hardpoint hervor,
  eine Liste macht sie per Tastatur erreichbar.
- **Data Uploader 0.42.0: zeichnet die Blaupausen.** Der Uploader zeichnet aus
  jedem exportierten Rumpf (GLB) eine Drauf- und Seitenansicht als SVG
  (`full` und `icon`), speichert sie zwischen und lädt sie über die neuen
  `ingest-skins`-Aktionen `blueprint_sign`/`blueprint_commit` nach R2
  (`ship-skins/_blueprints/<sha256>.svg`) — auch für Schiffe, deren Rumpf schon
  online ist. Der Assets-Worker liefert die Dateien aus.

### Deploy

- Reihenfolge: Migration `ship_blueprints` (`ship_skins.blueprint_path`,
  `blueprint_icon_path`, `ship_skins_index`; `npm run db:push`), Edge Function
  `ingest-skins` (CI), Assets-Worker (`npx wrangler deploy`), danach Uploader
  0.42.0 veröffentlichen und einen Skin-Lauf machen, damit die Blaupausen
  entstehen.

## [0.121.0] - 2026-10-03

### Changed

- **Codex-3D-Ansicht: ein einheitlicher Hologramm-Look.** Die Varianten
  Studio und Blueprint entfallen; es bleibt der Konzept-Hologramm-Look mit
  dezenteren Scanlines und dünneren Kantenlinien auf großen Rümpfen. Der Rumpf
  hat eine einheitliche Grundfarbe, Akzente (Randlicht, Glühen, Ring,
  Führungslinie) tragen die Farbe des Herstellers.
- **Hervorgehobene Komponente mit Beschriftung.** Die gewählte Komponente
  erscheint als beleuchtetes Modell mit einer Führungslinie zu einem
  anklickbaren Label außerhalb des Rumpfs, das auf ihre Codex-Seite führt;
  ‹ › bzw. die Pfeiltasten wechseln den Slot. Leere Slots zeigen einen
  rotierenden, pulsierenden Ring (statisch bei reduzierter Bewegung).

## [0.120.0] - 2026-10-03

### Changed

- **News-Bilder kommen aus R2 statt aus Supabase Storage.** `fetch-verse-news`
  legt neue Bilder in den R2-Assets-Bucket (bei Kostenbremse oder PUT-Fehler
  weiterhin in Supabase), das Aufräumen löscht in beiden. Die App schreibt alte
  `news-images`-Adressen auf den Assets-Worker um; der Worker liefert
  `news-images/…` aus R2 und streamt bei einem Fehlschlag aus Supabase nach.
  So kosten Thumbnails keinen Supabase-Egress mehr (5 GB/Monat im Free-Tarif).
  Bestehende Bilder kopiert `scripts/r2-migrate-news-images.mjs` (Probelauf als
  Standard, `--apply`).
- **Codex-Import: nur Deutsch und Englisch.** Die `locale_strings`-Stufe von
  `ingest-catalog` nimmt nur noch de/en-Zeilen an; die App liest keine anderen
  Sprachen. Das halbiert Staging in der Datenbank und R2-Schreibvorgänge je
  Build. Die Kostenbremse bricht den Import nicht ab: schlägt die
  R2-Veröffentlichung fehl, bleiben die Zeilen stehen (Design aus 0.119.0).

### Fixed

- **Assets-Worker-Tests laufen unter Windows** (`node --test` auf ein
  Verzeichnis schlug fehl; das Skript nimmt jetzt ein Glob).

## [0.119.1] - 2026-10-03

### Fixed

- **Data Uploader 0.41.1: kein Sackgassen-Bildschirm mehr nach „Verwerfen“.**
  Wer einen unterbrochenen Upload verwirft, kommt jetzt über „Zurück“, den
  ‹-Pfeil oder Esc zurück zur Einrichtung und kann neu extrahieren. Zurück ist
  im Upload- und Extraktionsschritt immer möglich, solange nichts läuft.
  „Verwerfen“ fragt vorher nach, die veraltete Meldung „Unterbrochener Upload
  gefunden“ verschwindet, und die Tastatur-Auswahl bleibt nach dem Dialog und
  auf den Bereichs-Pillen erhalten. Esc öffnet den Abbruch-Dialog nicht mehr
  erneut, Enter auf einer Bereichs-Pille startet keinen stundenlangen Lauf mehr.
- **Data Uploader: Abbrechen und Fortsetzen ohne Wettläufe.** Ein Abbruch vor
  dem ersten Lebenszeichen der Extraktion wird beachtet und ein spät
  eintreffendes Ergebnis nicht mehr übernommen oder automatisch hochgeladen.
  Fortsetzen aus dem Tray während ein Lauf endet startet keine zweite
  Pipeline, Pause während der Browser-Anmeldung ist gesperrt, Pause
  unterbricht auch den Silhouetten-Bau, und ein bereits vorhandenes Paket
  (409) zählt als erledigt, sodass Codex und 3D-Modelle trotzdem laufen.
  Lokale Builds nehmen die `Data.p4k` des Kanals der Extraktion (PTU statt
  LIVE), der Fertig-Schritt zeigt keinen falschen 60-s-Countdown mehr.
- **Data Uploader: Fehler werden angezeigt statt still übersprungen.**
  Fehlgeschlagene Anmeldungen, eine verlorene Sitzung beim Codex-Schritt und
  eine fehlende Installation für den Kanal der Extraktion erscheinen jetzt als
  Meldung. Codex-Fehler, die ein Fortsetzen nicht beheben kann (leere oder
  fehlende Extraktion), verwerfen den Auftrag statt ein aussichtsloses
  Fortsetzen anzubieten.

## [0.119.0] - 2026-10-03

### Added

- **Codex-Brücke: neue Schiffe im Patch.** Die Reihe „Frisch in diesem
  Patch“ zeigt jetzt zuerst die Schiffe, die der aktuelle LIVE-Build neu
  mitbringt (mit „Neu“-Abzeichen), danach Schiffe mit geänderten Werten.
  Grundlage ist ein Abgleich der Klassennamen zwischen aktuellem und vorigem
  Build. Ist nichts neu oder schlägt der Abgleich fehl, bleibt die Reihe wie
  bisher.

### Changed

- **Codex: Übersetzungen kommen aus R2 statt aus der Datenbank.** Die
  Lokalisierungstexte eines Builds (alle 11 Sprachen) werden nach dem Ingest
  als kleine JSON-Pakete in R2 veröffentlicht und über den Assets-Worker
  ausgeliefert. Erst nach einer erfolgreich zurückgelesenen Veröffentlichung
  werden die Zeilen aus `codex_locale_strings` gelöscht; bei jedem Fehler
  bleiben sie stehen. Die App liest die Pakete und fällt bei 404 oder Ausfall
  auf die Datenbank zurück. Hintergrund: die freie Supabase-Datenbank stand
  bei ~496 von 500 MB, die Tabelle belegte davon 185 MB. Für bestehende
  Builds gibt es das Backfill-Skript `scripts/codex-locale-to-r2.mjs`
  (Probelauf als Standard). Offen: R2-Aufräumen für entfernte Builds ist noch
  nicht umgesetzt (~10 MB je Build).

## [0.118.0] - 2026-10-03

### Added

- **Codex: 3D-Modelle mit eingebauten Komponenten.** Schiffe zeigen im
  Holo-Tisch jetzt Rumpf, Komponenten, Waffen, Raketen-Racks und Türme genau
  an ihren Andockpunkten. Gruppen (z. B. Komponenten, Waffen, Innenraum) lassen
  sich ein- und ausblenden, einzelne Teile über die Liste. Fährt man über einen
  Hotspot (oder fokussiert ihn), wird der Rumpf durchsichtig und die Komponente
  innen drin hervorgehoben, etwa der Quantum Drive oder das Kraftwerk. Ein
  Hotspot ist ein echter Link zur Codex-Seite des Teils. Der Innenraum lädt erst
  bei Bedarf. Gegenstandsseiten (Komponenten, Schiffswaffen, Raketen, Racks,
  FPS-Waffen) haben einen neuen Abschnitt „3D-Modell“; FPS-Waffen zeigen ihre
  Aufsätze (Optik, Magazin, …) an den richtigen Halterungen. Schiffe ohne neues
  Paket nutzen weiter die bisherige Ansicht. Der 3D-Code lädt erst, wenn ein
  Modell angezeigt wird; die Startseite wird dadurch nicht größer.
- **Data Uploader 0.41.0: fertige 3D-Pakete statt Rohdaten.** Der Uploader
  extrahiert, platziert und reichert die 3D-Daten selbst an und lädt ein
  fertiges Paket hoch: Rumpf, gemeinsam genutzte Teile, optional Innenraum und
  ein Manifest mit Positionen und Codex-Verweisen. Ein Teil, das in mehreren
  Schiffen steckt, liegt nur einmal online, und hochgeladen wird nur, was noch
  fehlt (parallel, mit Wiederholungen). Neue Optionen: `--package`,
  `--interior`, `--fps`/`--weapon`, `--items`/`--item`, `--max-packages`.
  Weiterhin nur Geometrie, keine CIG-Texturen.

### Fixed

- **3D-Rümpfe ohne Lücken außen.** Die Vereinfachung des Rumpfs riss sichtbare
  Löcher (0,3–1 % der Außenhaut bei Stalker, Gladius, Cutlass), außerdem
  entfernte das Innenraum-Filtern außen sichtbare Teile und nach innen
  gerichtete Platten verschwanden. Rümpfe werden jetzt standardmäßig nicht mehr
  vereinfacht; eine Prüfung misst offene Kanten gegen das Rohmodell (Grenze
  0,2 %, gemessen 0,03–0,06 %). Ein Rumpf darf dafür bis 1,5 MB groß sein.

### Deploy

- Reihenfolge: zuerst die Migration `asset_packages` (`npm run db:push`), dann
  Edge Function `ingest-skins` und den Assets-Worker, danach Uploader 0.41.0
  veröffentlichen.

## [0.117.0] - 2026-10-03

### Added

- **Codex: Suche auch nach deutschen Namen, mit „Meintest du …“.** Findet die
  englische Suche nichts, sucht der Codex über die deutschen Namen weiter
  (Akzente egal, alle Wörter müssen passen). Bei null Treffern schlagen Index,
  Archiv-Terminal und Bridge-Scanner die nächstliegenden Namen vor
  (*gladus* → Aegis Gladius). Neue Migration `codex_search_index`
  (unaccent + Trigramm-Indizes, RPCs `codex_search` / `codex_search_suggest`,
  ~2,8 MB). Ohne die Migration fällt beides still weg.
- **Codex: „+ Zum Set“ direkt aus dem FPS-Arsenal.** Auf jeder FPS-Karte und
  auf der Detailseite von Gegenständen und Waffen wählt ein Popover Set und
  passenden Slot und rüstet sofort aus, mit Link „Zum Set →“.
- **Codex: Bridge zeigt „Frisch in diesem Patch“** aus den Werte-Änderungen
  des aktuellen Builds (versteckt, wenn es keine gibt). Landing-Seite mit
  Einstieg für leeren Hangar bzw. ohne Set.

### Changed

- **Codex: Archiv-Terminal per Tastatur** (Pfeile, Enter, Escape); jede
  abgeschickte Suche ist ein Verlaufseintrag.
- **Codex: FPS-Filter klappen auf Handys** hinter „Filter (n)“ zusammen;
  Rüstung wird wie Waffen in der Liste ausgerüstet; die Zahlen der Set-Kacheln
  stimmen mit der Liste überein.
- **Codex: Tastenbelegungen lesbar** („Leertaste“, „Linke Strg“, sprechende
  Namen statt Roh-IDs, Umbruch auf Handys); Blaupausen zeigen den
  Zutatennamen einmal, „SCU“ und „9 min“.
- **Codex: Tausch-Auswahl, Komponenten- und Waffen-Dialog** nutzen den
  gemeinsamen Dialog (Fokus, Tab-Falle, Escape).
- **Hangar: Ein neues Set öffnet sich** direkt nach dem Anlegen.

## [0.116.0] - 2026-10-03

### Changed

- **Codex: Jede Suche sucht jetzt gleich.** Scanner, Index, Archiv-Terminal,
  Ctrl+K-Schnellsuche, Arsenal, Keybinds, Tausch-Auswahl und Upcoming Ships
  folgen denselben Regeln. Vorher hatten fünf Suchfelder fünf verschiedene
  Regeln. Groß-/Kleinschreibung, Akzente und Leerzeichen spielen keine Rolle
  mehr, Trennzeichen sind optional (`p4ar`, `p4 ar` und `P4_AR` finden das
  P4-AR), und mehrere Wörter müssen alle passen. Deutsche Suchwörter finden die
  Gegenstandsart (*Gewehr* → Gewehre, *Helm* → Helme, *Rüstung* → Rüstungen).
  `*` ist ein Platzhalter. Treffer sind nach Relevanz sortiert statt
  alphabetisch: genauer Name vor Namensanfang vor Wortanfang vor Teilstück.
  Schiffe zählen nach Modellname, ein Grundgegenstand steht vor seinen Skins.
  Die Landing-Seite kürzt erst nach dem Sortieren, sodass der beste Treffer
  nicht mehr wegfällt. Schlägt eine Suche fehl, erscheint eine Fehlermeldung
  mit „Erneut versuchen“ statt einer leeren Liste. Tippfehler werden noch nicht
  korrigiert.
- **Codex: Ausrüstung für ein FPS-Set auswählen.** Jede Kachel auf der
  Set-Seite zeigt den Namen des Slots und „+ Auswählen“ bzw. „Ändern“. Das
  öffnet das Arsenal im Ausrüst-Modus: „Als Helm ausrüsten“ bzw. „Aus Helm
  entfernen“ und eine Leiste mit Bestätigung und Link zurück zum Set.
  Rüstungs-Slots lassen sich leeren und sofort wiederherstellen. Ein leeres Set
  zeigt, wo man anfängt, und „Zurück zum Hangar“ führt zurück.

### Fixed

- **Codex-Landing: Trefferkarten sind wieder lesbar.** Ein ungestylter
  Vergleichs-Pin lag über den Karten.
- **Codex: leere Ergebnisse helfen weiter.** Findet der Index oder das Arsenal
  nichts, verweist die Meldung auf die andere Kategorie mit demselben Suchwort.
- **Codex: kleinere Korrekturen.** Die Bridge scrollt nicht mehr seitlich.
  Waffen- und Rüstungsdetails zeigen lesbare Wörter statt Spiel-Kennungen
  (`WeaponPersonal`, `Medium`). Rollen bei Upcoming Ships sind übersetzt, jedes
  Feld hat genau ein ×. Touch-Ziele sind mindestens 44 px groß, auch die
  Set-Auswahl im Hangar-Picker.
- **Codex: 104 neue Tests (1666 → 1770),** darunter erste Specs für sieben
  Komponenten, die bisher keine hatten.

## [0.115.1] - 2026-10-02

### Fixed

- **Data Uploader 0.40.1: Verbindungs-Popover ohne überlappenden Text.** Der
  Server-Chip (z. B. „LIVE v4.10.0…“) steht jetzt in einer eigenen Zeile unter
  der E-Mail-Adresse und schiebt sich nicht mehr über „aktualisiert gerade
  eben“.
- **Data Uploader: neue Versionen kommen auch während eines Uploads an.** Der
  Uploader sucht alle 30 Minuten statt alle 6 Stunden nach Updates. Die
  Upload-Ansicht löst beim Arbeiten keinen Check aus, deshalb blieb eine am
  Abend veröffentlichte Version bis zum nächsten Neustart unbemerkt. Das Update
  lädt still im Hintergrund und installiert sich beim Beenden.

## [0.115.0] - 2026-10-02

### Changed

- **Codex: Das Holodeck ist die einzige Schiffsansicht.** Der Umschalter
  zwischen klassischer Ansicht und Holodeck ist weg, die klassische
  Schiffsansicht wurde entfernt. Hat ein Schiff ein 3D-Modell, öffnet die
  Detailseite direkt das 3D-Hologramm; alte Links mit `?view=holo` laden
  weiterhin. Auf Handy und Tablet erreichen die Bedienelemente des Holodecks
  jetzt die Mindestgröße für Touch und die Mindestschriftgröße.
- **Data Uploader 0.40.0: „3D-Modelle“ statt „Skins“, effizienterer Export.**
  Der Uploader nennt die Schiffsrümpfe jetzt 3D-Modelle. Der Export bleibt
  reine Geometrie ohne CIG-Texturen (das blaue Hologramm braucht keine), hebt
  aber die Andockpunkte der Komponenten (Hardpoints) mit ihrer Position im
  Schiff auf. Identische Rümpfe mehrerer Schiffsvarianten werden nur einmal
  gespeichert (per Inhalts-Hash, vom Server geprüft, max. 20 MB). Das
  Exportformat ist auf `geometry-v2` gestiegen, der Uploader exportiert daher
  alle Schiffe einmal neu.

### Added

- **Codex-Holodeck: Komponenten im 3D-Modell zeigen.** Unter dem Modell
  stehen die verbauten Komponenten, gruppiert und mit Zählern („N verbaut ·
  M im Modell“). Überfahren oder Fokussieren lässt den passenden Punkt im
  Modell leuchten, Klick oder Tippen hält ihn fest (Esc löst). Komponenten
  ohne bekannte Position sagen „Position im Modell unbekannt“ – es wird nie
  geraten. Sichtbar wird das, sobald die 3D-Modelle mit dem neuen Uploader
  neu exportiert sind.

## [0.114.3] - 2026-10-02

### Security

- **Data Uploader 0.39.1: Python-Sicherheitslücken geschlossen.** Eine neuere
  scdatatools-Version gibt es nicht (1.0.4 ist aktuell), ihre festen
  Versionsbereiche sind aber reine Metadaten. scdatatools wird deshalb mit
  `pip install --no-deps` nach den übrigen Paketen installiert
  (`requirements-nodeps.txt`), und die eingebettete Python-Laufzeit bekommt
  pycryptodome 3.23.0, sentry-sdk 1.45.1 und numpy 1.26.4. Geprüft gegen
  eine echte Data.p4k (Auflisten, verschlüsselte Einträge lesen, Game2.dcb)
  und mit 380 Sidecar-Tests. Der Fix erreicht Nutzer mit dem neuen
  Uploader-Build.

## [0.114.2] - 2026-10-02

### Security

- **Abhängigkeiten mit Sicherheitslücken aktualisiert.** piscina 5.3.2
  (über `overrides`, weil @angular/build 22.1.9 die Version exakt festlegt),
  dompurify 3.4.16 und brace-expansion 1.1.21 in der Web-App; brace-expansion
  und undici in den Build-Werkzeugen des Data Uploaders. Damit läuft auch der
  Dependabot-Job wieder durch, der an Hinweisen ohne passende Abhängigkeit
  scheiterte. Offen bleiben die Python-Hinweise des Uploaders (pycryptodome,
  sentry-sdk, numpy) – sie hängen an den festen Versionsbereichen von
  scdatatools 1.0.4.

## [0.114.1] - 2026-10-01

### Changed

- **Codex-Holodeck: Schubladen klappen auf statt zu springen.** Die
  Detail-Schublade und „Alle Werte“ in den Perspektiven öffnen und schließen
  sich jetzt über ihre Höhe. Beschriftungen haben einen einheitlichen
  Buchstabenabstand, und die hochzählende Kennzahl reserviert ihre
  Endbreite, sodass Nachbarn beim Zählen nicht mehr verrutschen.

### Fixed

- **Anmelden mit kurzem Passwort.** Das Anmeldeformular verlangte
  mindestens 8 Zeichen, obwohl Konten mit 6 Zeichen erlaubt sind – solche
  Konten konnten sich nicht anmelden. Die Längenregel gilt nur noch dort, wo
  ein Passwort gesetzt wird.
- **Handy und Tablet, angemeldet.** Größere Tippflächen und lesbare
  Schriftgrößen im Codex (Patch-Überschrift, Hangar-Auswahl, Bühne,
  Startseite), auf der Schiffsseite (Profil-Chips, Radar-Beschriftungen,
  „Einzeln“-Schalter, Lücken-Markierungen) und im Admin-Feedback samt
  Feedback-Panel. Der Mobil-Check prüft jetzt auch die angemeldeten Seiten
  auf allen vier Geräten.

## [0.114.0] - 2026-10-01

### Changed

- **Codex-Holodeck: ein Bewegungssystem, ein Projektionsbild.** Alle
  Holo-Bausteine (Bühne, Holotisch, Inspektor, Perspektiven, Leiste,
  Patch, Teilen, 3D-Ansicht) bewegen sich jetzt mit denselben Zeiten,
  Kurven und Radien. Der Holotisch bekommt eine Projektionsschicht mit
  Scanlinien und Interferenzband, eine gefüllte Rumpfsilhouette und einen
  ruhig atmenden Halo; der Wechsel Holo/3D/Schema blendet über statt hart
  zu schneiden, Pins erscheinen ohne Überschwingen, der Ping des gewählten
  Pins läuft dreimal statt endlos, und Animationen pausieren, sobald der
  Tisch aus dem Bild gescrollt ist. Die Bewegungs-Perspektive ist jetzt
  violett statt grün, damit sie nicht mit grünen „besser“-Werten
  verwechselt wird.
- **Das 3D-Hologramm materialisiert sich.** Statt eines dunklen
  Ladekastens mit Spinner baut sich das Modell nach dem Laden mit einer
  Scan-Front auf, ohne Bodenschatten, mit ruhigerer Drehung, begrenztem
  Orbit und einem metallischen Randlicht.
- **Rumpfwechsel ohne leere Panels.** Beim Wechsel des Schiffs dimmen die
  Panels kurz ab, statt zu verschwinden; der Titel blendet per Maske ein,
  und keine Ankunftsanimation läuft länger als die Ankunft selbst. Hinweise
  in der Leiste nutzen die App-Tooltips. Bei reduzierter Bewegung schneidet
  alles hart.

### Fixed

- **Tablet: Seitenleiste ausklappen schiebt den Holotisch nicht mehr weg.**
  Zwischen 641 und 1000 px rutschte der Tisch beim Ausklappen einer
  Seitenleiste in eine 0 px breite Spalte.

## [0.113.0] - 2026-10-01

### Added

- **Data Uploader 0.39.0: eigene Tooltips mit Tastenkürzeln.** Alle Hinweise
  im Uploader erscheinen jetzt im App-Stil statt als Windows-Tooltip: kurze
  Beschriftungen nach einer halben Sekunde, längere Erklärungen nach
  anderthalb, per Tastatur sofort, mit Escape weg. Die Tastenkürzel stehen
  jetzt im Tooltip statt dauerhaft neben den Knöpfen.

### Fixed

- **Ein unterbrochener Upload läuft beim Windows-Start von selbst weiter.**
  Bisher las der Auto-Lauf die Anmeldung, bevor die gespeicherte Sitzung
  wiederhergestellt war, und übersprang einen fortsetzbaren Upload. Jetzt
  setzt der Uploader ihn fort, genau wie er einen neuen Build automatisch
  extrahiert (bei aktiviertem Auto-Lauf und Anmeldung).
- **Die Unterbalken im Upload-Schritt füllen sich.** Nach einem fortgesetzten
  Upload starteten sie ohne Gesamtmenge und blieben leer; bereits erledigte
  Bereiche erscheinen jetzt sofort gefüllt.
- **Die Bundle-Zusammenfassung zeigt keinen Platzhalter mehr.** Statt eines
  unübersetzten „no extraction yet“ erscheint sie erst, wenn ein Ergebnis da
  ist, mit übersetzten Beschriftungen.

### Changed

- **Ruhigere, schärfere Schrift im Uploader.** Feste Rollen für Überschriften,
  Beschriftungen, Zahlen und Pfade; die verschwommene Schrift im
  Fortschrittsbalken ist weg. Die Zähl-Kacheln, deren Animation abgeschnitten
  wurde, sind einer schlichten Zeile gewichen.
- **Kleinerer Pfeil im Tray- und Taskleisten-Symbol** des Uploaders.

## [0.112.4] - 2026-09-29

### Changed

- **Die Kodex-Detailseite ist in Bausteine zerlegt.** Auswahl für Ausführung und
  Lackierung, Schiffsaktionen, RSI-Link-Formular, Hardpoints, Rezept und Datenblatt
  stehen jetzt je einmal im Code statt doppelt für klassische Ansicht und Holotable;
  für dich sieht alles gleich aus.
- **Mehr Luft für kommende Feinarbeit.** Die Styles der Seite sind von fast 18 kB
  auf 12 kB geschrumpft, so ist wieder Platz unter der Build-Grenze.

## [0.112.3] - 2026-09-29

### Changed

- **Die Codex-Detailseite hat ein Sicherheitsnetz aus Charakterisierungs-Tests.**
  Port-Aufklappen, Entwurf speichern, Link kopieren, Lackierungen und RSI-Link
  sind festgehalten, damit die geplante Zerlegung der Seite nachweisbar nichts
  verändert.
- **Viele bisher ungetestete Bereiche sind abgedeckt.** Codex-Dienste und
  -Bausteine, Holotable, Social (Freunde, Teilen, Moderation, Kontostatus),
  Desktop-Anmeldung, Starscape, Rechtliches und News (Roadmap-Warteschlange,
  Polling).
- **Listen-URL und „+“-Knopf auf der Karte sind abgesichert.** Kategorie, Suche
  und Filter landen in der URL; der Knopf sperrt, solange er arbeitet, und
  meldet einen Fehlschlag.

## [0.112.2] - 2026-09-29

### Changed

- **Anmeldung, Admin-Bereich und Hangar-Speichern sind durch Tests abgesichert.**
  Login-Wand, Token-Weitergabe, Weiterleitungsprüfung, Rollen- und Löschsperren
  sowie die Hangar-Schreibwege haben erstmals eigene Specs.
- **Die Unit-Tests bauen keinen echten Supabase-Client mehr.** Ein gemeinsamer
  Test-Client ersetzt Netz und Auto-Refresh, auch in der App-Spec.

## [0.112.1] - 2026-09-29

### Changed

- **Das Mobile-Gate erkennt jetzt jede Umleitung.** Landet eine Route statt auf
  der angefragten Seite auf `/unavailable`, `/news` oder einer anderen Seite,
  meldet das Gate `auth-redirect`, statt die falsche Seite als grün zu werten.
- **Neue Prüfungen für zentrale Anforderungen.** Rüstungswertung, reduzierte
  Bewegung, Sprachwechsel der Set-Bühne, Anmelde-Rücksprung, Touch-Tooltips,
  Rang-Auswahl und die Tastenbelegung auf 375 px sind durch Tests abgesichert.
- **Datenbank-Regeln als SQL-Tests.** `npm run test:db` prüft Leserechte,
  Teilen-Schutz, Build-Aufräumen und Rollenschutz gegen den lokalen Stack.

## [0.112.0] - 2026-09-29

### Changed

- **3D-Viewer lädt nur noch bei Schiffen.** Waffen, Rüstungen, Komponenten und
  Items laden die rund 470 kB für model-viewer und three.js nicht mehr mit.
- **Feedback-Board lädt nur noch Änderungen.** Jeder Poll ist ein einziger
  Request; ohne Änderung wird nichts neu berechnet, und die stille
  1 000-Zeilen-Grenze ist weg (nach dem DB-Update).
- **Tastenbelegung startet eingeklappt.** Große Profile zeigen zuerst nur die
  erste Kategorie, dazu Auf-/Zuklappen je Kategorie und für alle; eine Suche
  klappt die Treffer auf.
- **Kleineres Favicon, eine Schriftquelle.** Das Favicon schrumpft von 372 kB
  auf 15 kB, und jede Seite lädt rund 12,7 kB weniger HTML.

## [0.111.0] - 2026-09-29

### Fixed

- **Hängende Ladevorgänge enden nach 20 Sekunden.** Codex, Hangar,
  Admin-Listen, Token- und Konzeptseite zeigen dann ihre Fehlerkarte mit
  „Erneut versuchen“, statt endlos zu laden.
- **Der Login-Start kann die App nicht mehr blockieren.** Hängt das Lesen der
  Sitzung, gilt der Besuch nach spätestens 10 Sekunden als abgemeldet.
- **Ein lange offener Codex-Tab bemerkt einen neuen Patch.** Beim Zurückkehren
  in den Tab wechselt der Katalog auf den neuen LIVE-Build und sagt das einmal;
  wer bewusst einen alten Patch liest, bleibt dort.
- **Set-Einordnung und 3D-Figur sind robuster, die App startet offline mit
  Texten.** Die Einordnung zeigt einen Fehler mit „Erneut versuchen“, die
  3D-Figur fällt bei einem Grafikfehler auf die gezeichnete Figur zurück, und
  die installierte App lädt Übersetzungen aus dem Cache.

## [0.110.1] - 2026-09-29

### Fixed

- **Säulen im Stabilitätsverlauf sind echte Links.** Mittelklick, Strg-Klick
  und „In neuem Tab öffnen“ führen ins Patch-Dossier, ein aktiver Suchbegriff
  wird mitgenommen.
- **Strg-Klick lässt Download-Menüs offen.** App-Menü, Verse-Status-Chip und
  Starscape-Hinweis schließen sich nur noch bei einem einfachen Klick.
- **„Zum Hangar hinzufügen“ zeigt Lade- und Fehlerzustand.** Auf der
  Codex-Detailseite und in der Schnellsuche ist der Knopf während des
  Speicherns gesperrt, ein Fehlschlag wird gemeldet.
- **Sprache folgt dem Konto, Rohbezeichner sind weg.** Nach einem Kontowechsel
  im selben Tab gilt die Sprache des neuen Profils; Inspector, Patch-Tooltips
  und Skin-Tags zeigen lesbare Namen und lokale Daten.

## [0.110.0] - 2026-09-29

### Changed

- **Auswahllisten öffnen überall im App-Look.** Sprache, Region,
  Meldekategorie, Teilen mit Freund, Sperrdauer, Freigabe-Ring und Kanal nutzen
  jetzt die eigene Liste statt der Systemliste – auf Android kommt kein
  Vollbild-Rad mehr.
- **Keine Browser-Tooltips mehr.** Status-Banner, Patch-Zeilen, Analyse-Lücken,
  Holo-Badge, Hardpoint-Karte und Wochenwerte zeigen ihren Hinweis im
  App-Tooltip; Analyse-Lücken und Hardpoint-Marker sind auch per Tastatur
  erreichbar.
- **Symbol-Knöpfe sagen, was sie tun.** Rund 40 Knöpfe wie ✕, ✎ oder Minimieren
  zeigen ihren Namen als Tooltip; der Schließen-Knopf im Holo-Inspector nennt
  wieder die Esc-Taste.

## [0.109.0] - 2026-09-29

### Changed

- **Fehlermeldungen sind jetzt verständlich.** Statt „Failed to fetch“ oder
  Datenbanktext steht dort ein übersetzter Satz („Du bist offline …“), fast
  immer mit „Erneut versuchen“.
- **Anmeldung spricht Klartext.** Falsches Passwort, Rate-Limit oder
  abgelaufener Link werden auf Deutsch und Englisch erklärt.
- **Anonyme Fehlerberichte nur mit Einwilligung.** Unbehandelte Fehler gehen
  bereinigt an PostHog, und nur bei erlaubter Statistik.

### Fixed

- **Fehler sieht nicht mehr wie „leer“ aus.** Schnellsuche, Hangar, Picker,
  Patch-Auswahl und Detailseiten zeigen bei einem Ladefehler einen
  Fehlerzustand statt „Keine Treffer“.

## [0.108.1] - 2026-09-29

### Fixed

- **Die Aegis Avenger Titan Renegade ist wieder im Arsenal.** Der Uploader
  hielt sie für einen NPC-Klon; nach dem nächsten LIVE-Import erscheint sie in
  Liste, Herstellerfilter und Suche.
- **Der Data Uploader hängt nicht mehr bei stockender Verbindung.** Jeder
  Upload- und Anmeldeaufruf hat jetzt eine Frist; hängt ein Katalog-Request,
  wird er automatisch wiederholt.
- **R2-Kostenbremse: eine klare Meldung statt Fehlerflut.** Der Livery-Upload
  hält beim ersten Schiff an und nennt den Grund; ein kurzer Analytics-Ausfall
  blockiert nicht mehr, solange eine höchstens 24 h alte Messung aus demselben
  Monat vorliegt.

### Changed

- **Nur noch Deutsch und Englisch.** Uploader und Web-App bieten nur noch
  vollständig übersetzte Sprachen an, und der Silhouetten-Schritt zeigt echte
  Texte statt Rohschlüsseln.

## [0.108.0] - 2026-09-29

### Changed

- **Alle Dialoge halten jetzt den Tastaturfokus.** Artikel, Patch-Dossier,
  Schnellsuche, Status-Popover, Lightbox, Bundle-Historie und API-Token-Dialoge
  holen den Fokus beim Öffnen und halten Tab im Dialog. Escape schließt, danach
  steht der Fokus wieder auf dem Auslöser.
- **„Zum Inhalt springen“ als erster Tab-Stopp.** Jede Seite bietet oben links
  einen Sprunglink direkt in den Seiteninhalt.
- **Hauptüberschriften auf Codex-Start und Set-Seite.** Screenreader finden den
  Set-Namen jetzt als Überschrift der Ebene 1.
- **Tooltips sind per Tastatur erreichbar.** Lücken-Striche, Rollen-Pillen,
  Versions- und Datumsangaben zeigen ihre Erklärung jetzt auch beim Tab-Fokus.

## [0.107.1] - 2026-09-29

### Fixed

- **Geteilte Hangar-Konfigurationen und Konten lassen sich wieder löschen.**
  Folge-Kopien werden dabei zu eigenständigen Kopien, statt das Löschen zu
  blockieren.
- **Gleichzeitiges Anpinnen auf zwei Geräten endet ohne rohe Fehlermeldung.**
  Die App lädt neu und versucht es einmal erneut.
- **Log-Tabellen werden automatisch beschnitten.** API-Log nach 1 Tag,
  Telemetrie nach 120 Tagen, Ereignisdetails höchstens 4 KiB.

## [0.107.0] - 2026-09-29

### Security

- **Feedback-Anhänge sind privat.** Screenshots und Dateien sieht nur noch,
  wer sie hochgeladen hat, Admins und die Autorin des Themas. Die App zeigt sie
  über kurzlebige signierte Links.
- **Telemetrie ohne öffentlichen Ersatzschlüssel.** Ohne Server-Secrets lehnt
  der Empfang alles ab. Uploader-Releases bringen den echten Schlüssel mit.
- **Profile und Admin-Prüfung abgesichert.** Ein eigenes Profil lässt sich nur
  mit Viewer-Werten anlegen, und `is_admin(uuid)` ist nicht mehr öffentlich
  aufrufbar.

### Changed

- **Der Data Uploader verbindet sich erst nach deinem Klick.** `/uploader/auth`
  fragt mit „Verbinden“/„Abbrechen“, bevor Zugangsdaten übergeben werden.

## [0.106.0] - 2026-09-29

### Changed

- **Rückfragen im App-Stil statt Browser-Fenster.** Alle zehn nativen
  Bestätigungs- und Eingabedialoge sind durch einen übersetzten, per Tastatur
  bedienbaren App-Dialog ersetzt; ein Build-Check verhindert neue.
- **Hangar fragt vor dem Löschen.** Ein Schiff zu entfernen oder eine
  Konfiguration zu löschen braucht jetzt eine Bestätigung; die Frage nennt, wie
  viele Konfigurationen mit verschwinden.

### Fixed

- **Ehrliches Konto-Löschen.** Nicht-Admins sehen statt eines Knopfs, der nur
  scheitern konnte, den Weg über das Impressum; Fehler beim Löschen erscheinen
  als verständlicher Satz statt als Code.

## [0.105.2] - 2026-09-29

### Changed

- **Kanal-Pillen im News-Feed tragen eine neutrale Beschriftung.** YouTube
  erscheint als Original-Logo in Rot/Weiß in der vorgeschriebenen
  Mindestgröße, die Beschriftung bleibt neutral statt Warnrot.
- **Video-Kacheln kommen ohne Gefahr-Rot aus.** Rahmen, Play-Scheibe und
  „VIDEO“-Etikett nutzen die normalen App-Farben, der Play-Knopf leuchtet beim
  Hover akzentblau.
- **Schlechtere Vergleichswerte im Codex sind gelb statt rot.** Neun
  Delta-Anzeigen von KPI-Band bis Holotable-Perspektiven nutzen die Warnfarbe,
  denn ein Vergleich ist kein Fehler.
- **Das Impressum nennt die Marken vollständig.** YouTube als Marke der Google
  LLC und alle CIG-Marken im offiziellen Wortlaut des Fan-Site-Hinweises.

## [0.105.1] - 2026-09-28

### Fixed

- **Schiffsmodelle laden zuverlässig in Teilen.** Der Asset-Worker beantwortet
  Byte-Range-Anfragen korrekt mit `206`/`416` statt `bytes NaN-NaN`.
- **Ein Ausfall sieht nicht mehr aus wie ein fehlendes Asset.** Ist der
  Supabase-Fallback nicht erreichbar, antwortet der Worker ungecacht mit `502`
  statt `404`.
- **Feed, Wallpaper und Uploads hängen nicht mehr.** News-Quellen, R2-Aufrufe,
  der ReadMe-Check und der Wasm-Download haben jetzt Zeitlimits; ein
  fehlgeschlagener Wasm-Download wird beim nächsten Aufruf neu versucht.
- **Die API-Doku zeigt auf den richtigen Server.** OpenAPI-Spec und
  Einbettungs-Snippet nennen die Adresse der Edge Function.

## [0.105.0] - 2026-09-28

### Added

- **Jeder Pull Request wird jetzt automatisch geprüft.** Typecheck, Lint, alle
  Unit-Tests, der Produktions-Build und das Mobile-Gate laufen in GitHub
  Actions, bevor etwas nach main kommt (Audit D04).

### Changed

- **Edge Functions werden erst nach grünen Tests deployt.** Alle
  Funktions-Tests laufen unter Node und Deno, ein roter Test stoppt den Deploy.
- **Das Mobile-Gate läuft auch in Linux-Containern.** Es findet Playwrights
  Chromium, startet als root ohne Sandbox und zeigt bei einem Absturz Chromes
  letzte Meldungen.

## [0.104.2] - 2026-09-28

### Fixed

- **Der Routine-Schutz gegen offene Fragen läuft jetzt auch auf Linux und
  macOS.** Der Hook, der geplanten Sessions das Nachfragen verbietet, erkannte
  seinen eigenen Aufruf nur unter Windows; `npm run test:gate` ist damit auch
  in Linux-Umgebungen grün (Audit D19).

### Changed

- **Cloud-Sessions laden das devops-Plugin.** `.claude/settings.json` meldet
  den `dotclaude`-Marketplace an und aktiviert `devops@dotclaude`, damit
  claude.ai-Sessions `ship_release` und die Guards haben. Release-Tags setzt in
  der Cloud weiter der Owner (dotclaude#566).

## [0.104.1] - 2026-09-28

### Changed

- **Dependabot-Branches starten keinen Vercel-Build mehr.** Jede Abhängigkeits-
  Aktualisierung bekam eine eigene Vorschau, die oft scheiterte und eine
  Fehler-Mail auslöste. Die Updates prüft GitHub CI; `main` und alle anderen
  Branches bauen weiter wie bisher.

## [0.104.0] - 2026-09-27

### Added

- **Audit-Dossier für die ganze App.** Unter `.claude/audit/2026-09-26-full-app/`
  liegen Anforderungen, Live-Evidenz und alle Befunde mit Bewertung — 24
  statische Linsen, Karma-Suite, Mobile-Gate und ein Playwright-Rundgang über
  die öffentlichen Seiten; jeder Befund wurde von zwei unabhängigen Prüfern
  gegengelesen.

### Fixed

- **Share-Links verraten ihr Token nicht mehr an die Statistik.** Der Teil der
  Adresse, der einen geteilten Hangar oder ein geteiltes Loadout freischaltet,
  wird vor dem Zählen des Seitenaufrufs durch einen Platzhalter ersetzt.
- **Gesperrte Linsen auf der Set-Seite nennen im Tooltip den Grund**, nicht
  mehr den allgemeinen Hinweis. Die Einordnung nennt das bremsende Teil mit
  seinem Namen statt mit dem internen Klassennamen.
- **Die Patch-Übersicht bleibt stehen, wenn eine Aktualisierung im Hintergrund
  scheitert.** Bisher ersetzte die Fehlerkarte den ganzen Stapel. Feeds,
  Roadmap und Shop-Abfragen laufen jetzt in eine Zeitgrenze statt endlos zu
  laden; ein defekter Offline-Cache lädt die Seite einmal neu.
- **Tastatur und Vorlesen:** Escape schließt den Hangar-Teile-Wähler, Fehler im
  Login werden angesagt, Notiz-, Nutzername- und Suchfeld haben einen Namen,
  die Kacheln des Zeichenbretts sind wieder echte Links im Vorlesebaum.
- **Keine Browser-Tooltips mehr** auf Energie-Dock, Missionsleiste,
  Speichern-Leiste, Holotable-Pins und den Download-Panels; die Download-Panels
  zeigten den rohen Schlüssel `desktop.appTitle`.
- **Rot heißt weiter „erhöhter Zugriff“:** Rückfrage-Markierungen im
  Feedback-Panel, die Warnung im Composer, das Tech-Preview-Etikett und der
  Link-Hover auf der Download-Seite tragen jetzt Warn- oder Textfarbe.
- **Bewegung reduzieren** gilt jetzt auch für den Seitenwechsel im Rahmen, die
  Zeilen der Patch-Übersicht, das Scrollen im Dossier und die News-Thumbnails
  (kein Weichzeichner mehr, Hover-Zoom nur mit Maus). Das Dossier nutzt die
  echte Bildschirmhöhe auf dem Handy.
- **Schriftgrößen unter 12 px** auf Handys in Schiffs- und Waffendetails und im
  Spaltenmenü angehoben; das Alpha-Etikett im Kopf ist übersetzt.
- **Admin-Feedback:** ein fehlgeschlagener Ablehnungs-Hinweis wird gemeldet,
  große GIFs bekommen dieselbe Größenmeldung wie andere Dateien.

### Notes

- Toter Code entfernt (Holotable-Hangar-Reiter, Wisch-Direktive, ungenutzte
  Felder). `npm run test:gate` prüft jetzt auch den Build-Exit-Guard.
- Offene Punkte (Ask/Issue) stehen im Dossier; nichts davon wurde ohne
  Rückfrage angewendet.

## [0.103.1] - 2026-09-26

### Fixed

- **Die Einordnung auf der Set-Seite lädt schneller.** Die Datenbankfunktion
  dahinter brauchte 1,6 Sekunden, bei kaltem Cache noch länger, und konnte die
  Karte so leer lassen. Jetzt sind es rund 0,24 Sekunden, bei denselben Werten.

### Notes

- Migration `20260926150000` ersetzt `codex_armor_rating`.
- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.103.0] - 2026-09-26

### Added

- **Die Set-Seite ist eine Bühne.** Eine Figur in der Mitte, sechs Kacheln
  links und rechts, jede mit einer Linie zu ihrem Körperteil. Die Kachel zeigt
  das Teil-Icon und das ausgerüstete Teil, der Platzname steht im Tooltip.
  Überfahren oder Fokus hebt Kachel und Körperteil gemeinsam hervor, auch
  umgekehrt. Auf dem Handy werden die Kacheln zu einer Liste mit Icons. Die
  zweite Figur mit Name und Rolle darunter ist weg.
- **Einordnung und Einsatz für Rüstungs-Sets**, wie auf der Schiffsseite:
  Netzdiagramm und Balken gegen alle Rüstungsteile desselben Platzes, mit den
  Profilen „CIG-Raster“ und „Umwelt & Traglast“. Bremst ein Teil das Set, sagt
  die Karte, welches. Die Einsatz-Linsen Kampf, Pilot, Umwelt und Transport
  schreiben ihren Wert an jede Kachel und werden pro Set gemerkt. Tarnung, EVA
  und Scannen bleiben gesperrt, bis die Spieldaten sie hergeben.
- **Ein offener Platz führt mit einem Übergang ins Arsenal.** Die Kachel wächst
  zum Kopf des Arsenals („Beine für …“ mit Figur). Nach dem Ausrüsten eines
  Rüstungsteils geht es auf demselben Weg zurück. Mit „Bewegung reduzieren“
  läuft der Wechsel ohne Animation.
- **Teil-Icons** für Helm, Torso, Arme, Beine, Rucksack und Unteranzug, auch
  auf den Detailseiten und in den Listen.

### Changed

- **Aus „Archiv“ wird „Arsenal“**, in der ganzen App und in der Doku.
- **App-eigene Tooltips überall** statt der Browser-Tooltips. Tooltips, die nur
  den sichtbaren Text wiederholten, sind weg, und gesperrte Knöpfe sagen im
  Tooltip, warum.
- **Die Auswahllisten im Hangar** (Rolle, Pin, Vergleichsumfang der Einordnung)
  sind app-eigene Auswahllisten.
- **Ausrüsten nur im aktuellen Patch.** Auf einem älteren Patch sind die
  Ausrüsten-Knöpfe gesperrt, mit Hinweis und einem Sprung zum aktuellen Patch.
- **Die Blueprint-Liste steckt jetzt im Index.** `/codex/blueprint` führt zum
  Index mit Blueprint-Filter, die Detailseiten bleiben.
- **Codex-Details:** deutsche Bezeichnungen für Rüstung, Unteranzug, Schild,
  Quantenantrieb und 29 häufige Werte; Engine-Interna sind ausgeblendet.
- **Die Index-Filter** bieten alle Werte des Builds an, nicht nur die der
  geladenen Zeilen.
- **Die Waffenleiste eines Sets** ist nummeriert und hat eine feste Reihenfolge.
- **Die Rüstungsfigur zeigt ihren Rucksack.** Er ist etwas größer und hat zwei
  Finnen neben dem Helm; vorher verdeckte ihn die feste Kamera ganz.
- **Schwache Achsen der Schiffs-Einordnung sind gelb statt rot.** Rot bleibt
  Fehlern vorbehalten, wie schon auf der Set-Seite.

### Fixed

- **Der Teilen-Knopf der Set-Seite** zeigte beim Überfahren zwei Tooltips.
- **Set-Seite:** Teilenamen folgen der eingestellten Sprache.

### Notes

- Neue Datenbankfunktionen `codex_facet_values` und `codex_armor_rating`
  (Migrationen `20260926120000`, `20260926140000`).
- Codex-Review übersprungen (Usage-Limit bis 11.10.).
- Mobile-Gate: /about und /login grün; die angemeldeten Routen blieben
  ungeprüft (kein Test-Account eingerichtet).

## [0.102.1] - 2026-09-26

### Changed

- **Gemeinsames Designsystem StarUI 0.2.0.** Web-App und Data Uploader beziehen
  ihre Design-Tokens jetzt aus StarUI 0.2.0. Die gut lesbare Farbe für
  Nebentext, die die Web-App bisher selbst gesetzt hat, kommt jetzt direkt aus
  dem gemeinsamen StarOrga-Designsystem. Sichtbar ändert sich nichts.
- **Data Uploader 0.38.2.** Neu gebaut auf StarUI 0.2.0; Oberfläche und
  Funktionen bleiben gleich.

## [0.102.0] - 2026-09-26

### Added

- **Die Set-Seite zeigt auch Waffen und Werkzeuge.** Unter den sechs
  Rüstungsplätzen stehen jetzt die Plätze, die die Rolle trägt (Primär,
  Sekundär, Seitenwaffe, Multitool, Traktorstrahl …). Jeder Platz führt ins
  Archiv, das dann nur passende Teile anbietet und direkt ins Set ausrüstet.
- **FPS-Sets haben einen Nahkampf- und einen Wurfwaffenplatz** (Messer,
  Granaten). Die Bereitschafts-Symbole zeigen nur noch, was die Rolle
  überhaupt tragen kann.
- **Rückgängig nach dem Leeren.** Wer einen Platz leert, kann das fünf
  Sekunden lang zurücknehmen. Wurde der Platz inzwischen in einem anderen Tab
  geändert, löscht das Leeren nichts, und die Seite zeigt den aktuellen Stand.
- **Eigene Tooltips in den Archivansichten** statt der Browser-Tooltips:
  kurze Verzögerung bei reinen Symbol-Knöpfen, lange bei Zusatzinfos, per
  Tastatur-Fokus sofort, auf Touch per langem Drücken.

### Changed

- **Kategorie, Suche und Filter stehen in der Adresse.** *Zurück* von einer
  Detailseite landet wieder in derselben Liste, und Kategorien sind echte
  Links (Mittelklick, neuer Tab). Eine Suche nennt außerdem die anderen
  Kategorien mit Treffern („Auch gefunden in: …“).
- **FPS-Archiv aufgeräumt.** Lackierungen falten in ihr Grundmodell
  (*+n Skins*), `*` wirkt in der Suche als Platzhalter, die Filter sind
  app-eigene Auswahllisten, und Plätze, Gewichtsklassen und Waffentypen
  heißen deutsch. Namenlose Platzhalter-Einträge sowie Wracks, Sonden und
  Wachgeschütze stehen nicht mehr in den Listen.
- **Hersteller- und Kategorie-Badges sind neutral** statt rot — Rot bleibt
  Admin-Bereichen vorbehalten.

### Fixed

- **Ausrüsten aus zwei Tabs** überschreibt sich nicht mehr gegenseitig.
- **Set-Seite:** offene Plätze sind wieder sichtbar (blaugrau statt weiß bzw.
  unsichtbar), Set-Wechsler, „Zurück zum Set“ und die Hangar-Karte führen auf
  die Set-Seite statt auf die Codex-Startseite, und ein Ladefehler bietet
  *Erneut versuchen*.
- **Handy:** Tastenbelegung sowie Rüstungs- und Waffen-Detailseiten scrollen
  nicht mehr seitwärts.
- **Ein einzelner fehlgeschlagener Build-Abruf** ließ alle Archivansichten bis
  zum Neuladen leer erscheinen.

### Notes

- Doku (readme.io): Set-Seite, Archiv-Adresse und FPS-Archiv beschrieben.
- Codex-Review übersprungen (Usage-Limit bis 11.10.).
- Mobile-Gate: /about und /login grün; die angemeldeten Routen blieben
  ungeprüft (kein Test-Account eingerichtet).

## [0.101.0] - 2026-09-25

### Changed

- **Schiffshüllen und Lackierungs-Vorschaubilder kommen jetzt aus Cloudflare R2.**
  Sie laden über den eigenen Worker `sc-assets.sc-assets-worker.workers.dev`.
  Der Browser darf sie eine Stunde cachen, und bei R2 fallen keine
  Egress-Kosten an. Alle 445 vorhandenen Dateien (340 MB) liegen bereits dort. Was R2
  noch nicht hat, streamt der Worker aus dem Supabase-Bucket, sodass keine
  Hülle fehlt. Das entlastet die 1 GB Speicher und das Egress-Kontingent von
  Supabase Free.

### Notes

- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.100.2] - 2026-09-25

### Fixed

- **Der Set-Wechsler auf der Set-Seite wirkt wieder.** Er änderte zwar die
  Adresse, Titel, Rüstungsbrett und der Hinweis „Dieses Set wurde nicht
  gefunden“ blieben aber beim vorher gezeigten Set, und die Rüstungsteile des
  gewählten Sets wurden nicht nachgeladen. Dasselbe galt für Zurück/Vorwärts
  zwischen zwei Set-Seiten. Die Seite folgt jetzt jedem Wechsel, und eine
  verspätete Antwort für das vorige Set überschreibt das neue nicht mehr.
- **Die Blueprint-Seite ist genauso abgesichert.** Führt eine Navigation direkt
  von einem Blueprint zum nächsten, lädt die Seite den neuen Blueprint, statt
  Held, Zutaten und Ergebnis des vorigen stehen zu lassen.

### Notes

- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.100.1] - 2026-09-25

### Fixed

- **Die Testsuite läuft wieder stabil durch.** In vollen `npm test`-Läufen
  liefen bei jedem Durchlauf andere Specs in einen Timeout (Patch-Board,
  Patch-Dossier, Feedback-Animation), einzeln liefen sie grün. Ursache war
  keine CPU-Last: Zwei Hangar-Picker-Specs lösten einen echten Strg+Klick auf
  einen Link aus, Chrome öffnete dafür einen echten Tab, und die Karma-Seite
  lag danach im Hintergrund, wo sie keine Frames mehr bekommt. Die Specs fangen
  den Klick jetzt selbst ab, und ein Wächter lässt jede Spec scheitern, die
  künftig einen Tab öffnen würde. Specs, die auf einen Frame warten, steuern
  `requestAnimationFrame`, `ResizeObserver` und Web Animations jetzt selbst,
  mit unveränderten Prüfungen. Die App selbst ist unverändert.

### Notes

- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.100.0] - 2026-09-25

### Added

- **Kostenbremse für Cloudflare R2.** Bevor der Hüllen-Upload nach R2 geht,
  liest er die R2-Nutzung dieses Monats bei Cloudflare nach. Ab 80 % eines
  Gratis-Kontingents (Speicher, Schreib- oder Lesezugriffe) wird nichts mehr
  hochgeladen. Lässt sich die Nutzung nicht lesen, wird ebenfalls nichts
  hochgeladen. Cloudflare selbst bietet für R2 keine Obergrenze.

## [0.99.3] - 2026-09-25

### Fixed

- **Blueprint-Zutaten: Qualität auf der Skala des Spiels, Slots lesbar.** Die
  Mindestqualität einer Zutat wurde als Bruchteil von 1 gelesen, das Spiel
  bewertet Qualität aber von 0 bis 1000 — Titan im Collector-Material-Blueprint
  stand deshalb als „Min. Qualität: 90000 %“ da. Jetzt steht dort
  „900 / 1.000“, und nur noch dort, wo ein Slot wirklich eine Mindestqualität
  verlangt: das falsche „0 %“ an jeder FPS-Zutat und „100 %“ an jedem
  Schiffsteil-Slot entfällt. Diese seltene echte Anforderung ist jetzt die
  hervorgehobene Plakette. Die Slot-Plakette zeigt den Slot-Namen des Spiels
  lesbar („Substrate“, „Protective Sheathing“, „Barrel“) statt eines rohen
  Übersetzungsschlüssels wie „blueprint.role.SUBSTRATE“. Die Liste
  „Herstellungsmaterialien“ auf den Codex-Detailseiten zeigt beides genauso.

### Notes

- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.99.2] - 2026-09-25

### Fixed

- **Blueprint-Mengen ohne Rechenrauschen.** Zutaten und Ausgabe eines
  Blueprints zeigen „× 0,2“ statt „× 0.20000000298023224“, ganze Mengen
  bleiben ganz („× 1“, „× 15“), und die feinste Rezeptstufe von 0,015 SCU wird
  nicht mehr zu 0,01 gerundet. Dasselbe gilt für die SCU-Angaben unter
  „Herstellungsmaterialien“ auf den Codex-Detailseiten.

## [0.99.1] - 2026-09-25

### Added

- **Claudes Test-Browser starten eingeloggt — lokal und live.** Jeder
  Playwright-Browser einer Claude-Session meldet sich jetzt als eigener
  Test-Account an, bevor die App startet: auf lokalen Dev-Servern
  (127.0.0.1/localhost, Ports 4200–4399), auf `sc-companion.vercel.app` und
  auf Vercel-Previews. Bisher lief fast jede Browser-Prüfung auf `/login`
  auf, weil das Playwright-Profil pro Worktree neu und damit ausgeloggt war.
  Das Passwort liegt nur im Windows-Anmeldeinformationsspeicher
  (`sc-companion/test-account`) und läuft nie durch den Chat; jede
  Seite bekommt ihre eigene Session, damit sich parallele Browser nicht
  gegenseitig abmelden. `npm run test-account` prüft Anmeldung, Rolle und
  Freigabe; `gate:mobile:auth` nutzt denselben Account. Einrichtung und
  Regeln: `.claude/deep-knowledge/test-account.md`.

### Notes

- Wirksam ab der nächsten Session, sobald der Account angelegt und
  gespeichert ist — bis dahin bleibt alles wie bisher.
- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.99.0] - 2026-09-25

### Changed

- **Holotisch: die Ankunft ist eine abgestimmte Choreografie.** Das Render des
  Schiffs erscheint kurz auf dem Tisch und löst sich auf, während eine
  Scan-Front den Rumpf von oben nach unten aufbaut; danach tauchen die Pins im
  Uhrzeigersinn nacheinander auf, und Einordnung, Inspektor und die Werte
  darunter steigen versetzt ein. Lädt das Render nicht schnell genug, startet
  der Tisch ohne es. Ein Wiederbesuch in derselben Sitzung und „Bewegung
  reduzieren“ schneiden weiterhin direkt auf den fertigen Tisch.
- **Mehr Bewegung, überall gleich getaktet.** Die Einsatz-Leiste hat einen
  gleitenden Indikator unter dem aktiven Einsatz, der gewählte Pin pulsiert
  wie ein Kontakt auf dem Radar, Teilen- und Patch-Fenster klappen weich auf
  und zu, die Leiste unten entfaltet sich statt aufzuspringen, der
  Inspektor blendet beim Pin-Wechsel neu ein, Radar und Balken der Einordnung
  wachsen beim Laden, die Ringe der Perspektiven zeichnen sich, und ein
  langsamer Radar-Schwenk läuft über den Tisch. Beim Schiffswechsel rollen die
  Werte der Leiste vom alten zum neuen Schiff; ein Bauteiltausch lässt genau
  die Werte aufleuchten, die er ändert.
- **Der Inspektor ist nie mehr ein leerer Kasten.** Ohne gewählten Pin listet
  er alle Hardpoints nach Block, mit Nummer und Kurzwert – Hover leuchtet den
  Pin, Klick öffnet ihn. Die Nummern-Legende unter dem Tisch entfällt dann auf
  dem Desktop.
- **Der Schiffsname steht als Titel über dem Tisch** (Hersteller · Karriere ·
  Rolle darüber), statt abgeschnitten in der Tischkopfzeile; dort steht jetzt,
  was der Tisch zeigt („Draufsicht · 18 Hardpoints“, „3D-Modell · ziehen zum
  Drehen“).

### Fixed

- **Holotisch-Pins:** Raketen-Pins sind wieder gold, und der gewählte bzw.
  überfahrene Pin ist sichtbar hervorgehoben – die Darstellung „Position
  geschätzt“ hatte Farbe und Zustand komplett überschrieben. Auf langen Ringen
  (Idris, Polaris) liegen die Pins gleichmäßig verteilt statt an Bug und Heck
  übereinander; bei schlanken Rümpfen (X1) zeigen die Beschriftungen nach
  außen statt sich über dem Rumpf zu überlagern.
- **Großschiffe:** Die 40-Zeilen-Liste im Inspektor streckte den Tisch auf
  über 1.500 px, der Rumpf rutschte ganz nach unten – der Inspektor scrollt
  jetzt in seinem Panel.
- **Einsatz-Leiste** passt auf dem Desktop ohne Scrollbalken; nicht fliegbare
  Einsätze machen Platz, der Wert darunter kürzt sich statt die Leiste zu
  sprengen.
- **Teilen** öffnet ein echtes Fenster mit Hintergrund statt Text frei über
  dem Tisch; **Patch wählen** klappt nicht mehr aus dem Bildschirm, zeigt den
  aktuellen Build als „aktiv“ und unterscheidet gleichnamige Builds.
- **Portliste im Holotisch:** Blockzählung und Faltvorschau fehlten
  („0 aktiv · 0 passiv“, nur „zum Ändern aufklappen“); „1 Slot“ statt
  „1 Slots“; „Screen Right Top“ statt „Creen Right Top“; Rohnamen wie
  `Vehicle_Screen_MFD` erscheinen lesbar; der Platzhalter „TRANSLATION NOT
  FOUND …“ taucht nicht mehr als Bauteilname auf.
- **Leeres und Falsches:** Perspektiven-Kacheln ohne Rang zeigen keinen leeren
  Ring mehr, Teilwerte füllen die Zeile, die Signatur-Kachel zeigt IR und EM;
  eine Leisten-Kachel ohne Wert zeigt „—“ statt nichts; die Klassen-Pips
  erscheinen nur, wenn das Profil Signatur überhaupt bewertet; „Kühllast
  0 / 68“ war eine Datenlücke und steht jetzt als „—“ mit Grund; km-Werte
  im deutschen Zahlenformat; Masse großer Schiffe passt in ihre Kachel;
  „WENDIGKEIT“ im Radar ist nicht mehr abgeschnitten; die Top 3 nennen die
  echten Schiffsnamen.
- **Handy und Tablet:** der Feedback-Knopf verdeckt den Umschalter der Leiste
  nicht mehr, Suche und Patch stehen in einer Zeile ohne leere Reihe darüber,
  der Mobil-Schalter erscheint nur noch auf dem Handy, und der Leerraum unter
  der Leiste am Seitenende ist weg.

## [0.98.0] - 2026-09-25

### Changed

- **Alle Seiten haben dieselbe Breite.** Beim Wechsel zwischen den Menüpunkten
  springt der Inhaltsbereich nicht mehr: Codex, Telemetrie, Release Notes,
  Uploader, Detailseiten, Rechtstexte und geteilte Loadouts nutzen jetzt
  denselben Seitenrahmen wie Verse News, Starscape und alle übrigen Seiten —
  gleiche Kanten, gleiche Linie für die erste Überschrift.
- **Auf großen Bildschirmen wächst der Rahmen mit.** Bis Full HD bleibt er bei
  1280 px, auf QHD- und Ultrawide-Monitoren wächst er bis 1600 px. Lange Texte
  behalten eine angenehme Zeilenlänge: Release Notes laufen in Spalten,
  Rechtstexte und die Extension-Seite zeigen ihre Karten zweispaltig, das
  Blueprint-Detail stellt Zutaten und Ergebnis nebeneinander.

### Fixed

- **Kein Seitenversatz mehr durch die Scrollleiste.** Ihr Platz ist immer
  reserviert, lange und kurze Seiten stehen exakt an derselben Stelle.
- **Jede Seite passt auf Handy und Tablet.** Die Benutzer-Tabelle scrollt in
  ihrer Karte, statt die Seite zu verbreitern; die Codex-Brücke bricht ihre
  Links unter das Suchfeld um; lange Klassennamen und Code-Stellen brechen um,
  und „Datenschutzerklärung“ trennt sauber, statt über den Rand zu laufen.

## [0.97.1] - 2026-09-25

### Fixed

- **Die nächtliche Codex-Aufräumrunde lässt sich jetzt einspielen.** Die
  Migration aus 0.97.0 brach beim Anlegen der schon vorhandenen
  pg_cron-Erweiterung ab und wurde vollständig zurückgerollt.

## [0.97.0] - 2026-09-25

### Changed

- **Die Datenbank ist wieder unter dem Free-Limit.** Alte Codex-Builds (drei
  Prototypen vom Mai und 4.8.0) sind entfernt, die Datenbank schrumpft von
  952 MB auf 349 MB (Limit 500 MB). Eine nächtliche Aufräumrunde behält pro
  Kanal die zwei neuesten Builds, damit Patch-Auswahl und Patch-Vergleich
  weiter funktionieren.

### Added

- **Schiffs-Hüllen können aus Cloudflare R2 kommen.** Der Upload der Hüllen
  schreibt nach R2, sobald die R2-Zugangsdaten hinterlegt sind, und ein
  Worker liefert sie ohne Egress-Kosten aus. Solange nichts hinterlegt ist,
  bleibt alles bei Supabase.

## [0.96.1] - 2026-09-24

### Changed

- **Upload-Schritt im Data Uploader sieht aus wie der Auslesen-Schritt
  (0.38.1).** Titel mit Ziel-Kapsel rechts, darunter Schritt-Chips, Balken,
  Detailzeile und Kategorie-Balken. Pause und Fortsetzen stehen unter der
  Karte. Die Detailzeile nennt, was gerade hochgeladen wird („Komponenten
  hochladen — 1.560 / 2.177 (71 %)“), statt „Schritt 5 / 16 …
  codex_components“. Der Anmelde-Hinweis verschwindet nach dem Start,
  Erfolgsmeldungen sind eine ruhige ✓-Zeile, und der Vergleich mit dem
  letzten Bundle ist eine einklappbare Zeile mit übersetzter Tabelle.
- **Auslesen und Upload unterscheiden sich über ein Hintergrundmotiv.** In der
  rechten oberen Ecke der Karte fließen beim Auslesen Datenzeilen nach unten
  und steigen beim Upload Pfeile nach oben – nur solange gearbeitet wird.
- **Die Prozentangabe hinter „x / y“ gehört jetzt zu genau diesem Bruch**,
  nicht mehr zum Gesamtbalken.

## [0.96.0] - 2026-09-24

### Changed

- **Data Uploader arbeitet die Kategorien von links nach rechts ab (0.38.0).**
  Extraktion und Upload laufen jetzt in der Reihenfolge der Balken: Texte,
  Schiffe, Komponenten, Waffen, Gegenstände. Der Extraktor sortiert die
  Entitäten nach der Klassifizierung vor, statt sie in DataCore-Reihenfolge
  durcheinander abzuarbeiten, und der Katalog-Upload schickt die Texte zuerst.
  Der Upload-Schritt zeigt dieselben fünf Kategorie-Balken. Ein pausierter
  Upload aus einer älteren Version lässt sich weiter fortsetzen.
- **Neuer Fortschrittsbalken im Data Uploader.** Der Gesamtbalken ist höher und
  trägt beide Zeiten: die bisherige Laufzeit links im gefüllten Teil, die
  Restzeit rechts im leeren Teil. Der Durchsatz (`~124/s`) steht hinter der
  Prozentangabe. Stromlinien laufen über den Balken zur Spitze, aber nur solange
  wirklich gearbeitet wird: ein Zähler bewegt sich, der Extraktor meldet
  CPU-Last oder ein Upload ist unterwegs. Steht der Prozess, steht auch der
  Balken.

## [0.95.0] - 2026-09-24

### Changed

- **Angular 22 und TypeScript 6.** Framework, CLI, CDK und Material stehen auf
  22.2, TypeScript auf 6.0. Die Migrationen von `ng update` sind übernommen:
  Test-Stubs mit explizitem Change-Detection-Modus, `withXhr()` in
  HTTP-Tests und vier Template-Stellen, die das alte `null`-Verhalten von
  `?.` behalten. Lokal braucht die CLI jetzt Node ≥ 24.15 (bzw. ≥ 22.22.3).
  Das ungenutzte `lucide-angular` ist entfernt (#629).
- **Abhängigkeiten aktualisiert (#630).** `@ngx-translate` 18, dafür ist die
  App auf `TranslatePipe`, `provideTranslateService()`,
  `getCurrentLang()` und `getFallbackLang()` umgestellt. Außerdem neue
  Versionen von `@supabase/supabase-js`, `posthog-js`, `zone.js`,
  `supabase` und `@types/node` 26. `three` bleibt auf 0.183, weil
  `@google/model-viewer` nichts Neueres erlaubt; Dependabot ignoriert
  three-Minors, bis sich das ändert. `jasmine-core` bleibt auf 6.3, weil 7.x
  unter Karma 6.4 keinen Test startet.
- **Data Uploader 0.37.1 (#628).** Electron 44.4, Vitest 5.0.1,
  `@types/node` 26.6.

## [0.94.0] - 2026-09-23

### Changed

- **3D-Schiffe als Hologramm statt mit Original-Texturen (Uploader 0.37.0).**
  Der Holotisch zeigt die Schiffsform im Akzent-Cyan, ohne CIGs Textur-Art.
  Alles im öffentlichen `ship-skins`-Bucket ist frei herunterladbar, und die
  RSI Fankit & Fandom FAQ untersagt, ihre Inhalte zum Download durch andere
  hochzuladen. Der Uploader baut pro Schiff ein reines Geometrie-Modell
  (Stalker 157 KB, Cutlass 440 KB, ohne Bilder und UVs). Lackierungen gibt es
  als offizielle Store-Renders. `ingest-skins` ersetzt beim Commit den ganzen
  Schiffsstand, sodass alte texturierte Modelle mit dem nächsten Upload aus dem
  Bucket verschwinden. Uploader vor 0.37.0 dürfen keine Modelle mehr hochladen.

### Fixed

- **Krisseliges 3D-Modell** (z. B. Avenger Stalker): 57 % der Dreiecke trugen
  eine gekachelte 256-px-Greeble-Textur, 20 % gar kein Material. Das Hologramm
  entfernt beim Laden auch aus schon hochgeladenen Modellen jede Textur.

## [0.93.0] - 2026-09-22

### Changed

- **Data Uploader lädt nach der Extraktion immer hoch (0.36.0).** Die
  Laufoption „Automatisch hochladen“ entfällt: nach einer erfolgreichen
  Extraktion startet der Upload stets von selbst, sofern man angemeldet ist.
  Ein gespeicherter alter Wert wird beim Laden verworfen.

### Fixed

- **Data Uploader schreibt im Leerlauf nicht mehr ständig auf die Platte
  (0.36.0).** Beim Autostart (`--hidden`) wurde das nie gezeigte Fenster
  weiter gerendert – der pulsierende Verbindungspunkt hielt Renderer und
  GPU-Prozess im Austausch (~4.170 Schreiboperationen / 4,6 MB pro 30 s). Das
  Fenster wird jetzt ausdrücklich versteckt; gemessen bleiben 0,8
  Schreiboperationen pro 30 s und `main.log` wächst im Leerlauf nicht.
  `npm run test:idle-io` prüft das Budget gegen einen echten Build.
- **Fortschrittsanzeige des Uploaders** läuft nach einem abgebrochenen Start
  oder nach dem Upload nicht mehr im Hintergrund weiter.

## [0.92.1] - 2026-09-22

### Fixed

- **Data Uploader bleibt angemeldet (0.35.2).** Jeder Start – auch der normale
  im Vordergrund und der erste nach einem Update – nutzt die gespeicherte,
  still erneuerte Sitzung, genau wie Starscape. Neu anmelden muss man sich nur
  noch nach dem Abmelden oder wenn die Sitzung serverseitig ungültig wird.
- **Lesbare Tray- und Taskleisten-Icons (Data Uploader 0.35.2, Starscape
  0.9.2).** Im kleinen Icon-Tier füllt das Produktsymbol jetzt rund 80 % der
  Kachel (ohne Plakette, Halo und Bewegungsspur): der Upload-Pfeil in der
  Taskleiste ist groß, um den Tray-Pfeil liegen keine Streupunkte mehr, und der
  Starscape-Monitor ist im Tray erkennbar. Das Uploader-Fenster-Icon kommt aus
  diesem Tier, das Windows-Tray lädt ein Mehrgrößen-`tray.ico`.

## [0.92.0] - 2026-09-22

### Fixed

- **Holotisch: Link teilen.** „Link kopieren“ bestätigt jetzt auf dem Knopf
  („Kopiert“), das Popover schließt per Esc und Klick daneben. Die kopierte
  Adresse trägt, was der Tisch zeigt: die gespeicherte Holo-Voreinstellung wird
  in `?view=holo` gespiegelt, ein aus dem Browser-Speicher wiederhergestellter
  Entwurf in `?loadout=`, ein Schiffswechsel über den Hangar-Knopf bleibt im
  Holo. Der Hangar-Link wartet auf die Hangar-Liste (Deep-Link-Race), nimmt nach
  dem Speichern die frische Konfiguration und erklärt jeden Zustand
  (anmelden / zum Hangar / erst speichern / ungespeicherte Änderungen).
- **Holotisch: Überlappungen.** Hangar-Knopf, Schiffsname und Ansichts-Schalter
  stehen in einer Kopfzeile, die Legende darunter — nichts liegt mehr über den
  Pins. Die Pin-Fläche richtet sich nach dem Rahmen; ab neun Pins wandern die
  Beschriftungen in eine nummerierte Legende unter dem Tisch (Hover/Klick wie
  am Pin), obere und untere Ring-Pins stapeln ihr Label, der Ring schmiegt sich
  an die Silhouette und weitet sich bei 40+ Ports. Patch-Δ-Tabellen liegen in
  einem verankerten Panel statt in der Kopfleiste. Phone: die Tisch-Spalte war
  2 px breit (`:has()`-Regeln überstimmten die Phone-Regel).
- **Holotisch: Standard-Silhouette.** Ohne nachgezeichnete Silhouette zeigt der
  Tisch das Top-Down-Icon des Spiels (getönt, Nase oben), sonst das RSI-Render
  als Holo-Geist, zuletzt eine generische Hülle — nie zwei leere Ringe. Die
  Ankunftsanimation spielt wieder (ein Schiff galt schon vor dem Mount als
  „gesehen“). „3D“ nur mit Modell, „Schema“ ausgegraut mit Grund, leere
  Schiffe sagen es, der Inspector-Hinweis nennt maximal 10 Ziffern-Hotkeys.
- **Holotisch: Zustand pro Schiff.** Inspector, Teilen-Popover, Ansicht,
  Patch-Overlays und Energie-Leiste setzen sich beim Schiffswechsel zurück;
  ein Roh-Port ohne Ausrüstungs-Slot bietet keinen toten Tausch-Knopf; ein
  AudioContext statt einer pro Klick; Ziffern-Hotkeys ruhen in Dialogen;
  Touch-Ziele 48 px (Pins über einen Halo, Hangar-Knopf), Fokus folgt dem
  Δ-Panel.

### Notes

- Datenbefund 2026-09-22: 0 von 332 Schiffs-Silhouetten im LIVE-Build tragen
  `anchors` — jeder Pin sitzt auf dem Ring-Fallback (#643). Sechs
  Folge-Issues #642–#647 (`needs-review`) aus dem Red-Team-Bericht
  `docs/concepts/2026-09-20-codex-schiffsansicht-cinematisch-build/wave5-redteam-holodeck.md`.

## [0.91.0] - 2026-09-21

### Added

- **Codex-Landing: Split-Bühne mit Spot-Render.** `/codex` öffnet mit einer
  festen Bühne (Schiff ⅔ links, Person ⅓ rechts, 400 px; Phone gestapelt).
  Das RSI-Render (`slideshow_wide`, Fallback `wallpaper_1920x1080` →
  `background_blur` → `slideshow` → `store_large`) wird im Browser gesampelt
  (128×72-Canvas: Eckmedian → Bühnenfeld, Hüllbox, Textzonen-Luma), auf die
  Bühne gefittet und mit einer inhaltsfolgenden Ellipse maskiert — kein Scrim,
  kein Ghost, keine Hülle; ohne CORS fällt die Bühne auf ein zentriertes
  `contain` zurück. Text unten links (Hersteller · Rolle · Name), Archiv-Zeile
  als leise Fußzeile, das ganze Schiffsbild ist der Link zur Schiffsseite.
- **Hangar-Knopf im Bild.** Oben links in der Bühne: „⌂ Hangar“ (Schiff) bzw.
  „⛨ Sets“ (Person). Nach 300 ms Hover (Fokus/Tap sofort) fahren die drei
  zuletzt gewählten Schiffe/Sets aus, Klick auf einen Namen wechselt das Motiv,
  Klick auf den Knopf öffnet den Hangar; Esc / Verlassen fährt ein, Pfeiltasten
  laufen die Kette. Derselbe Knopf sitzt oben links im Hero der
  Schiffs-Einzelseite (klassisch + Holo) und ersetzt dort den Hangar-Tab-Dock —
  der Rest der Seite bleibt unverändert.
- **Set-Seite `/codex/set/:id`.** Person-Spot-Hero mit Sets-Knopf, darunter
  das Board-Panel mit sechs Slots, Rüstungsklasse, Readiness und Set-Wechsel;
  der Person-Textblock der Landing verlinkt dorthin.

### Changed

- Der ⌂-Hangar-Tab in der Codex-Suchleiste ist weg; der AN-BORD ⇄ IM-HANGAR-
  Umschalter der Landing ist durch die Bühne ersetzt. Der Hangar merkt sich
  die drei zuletzt gewählten Schiffe und Sets (localStorage).
- Konzeptseite der Codex-Landing (18 Runden) samt Entscheidungs-Ledger unter
  `docs/concepts/`; Concept-Skill-Regel 4 (LF-only Splices, Engine-Invarianten
  prüfen — dotclaude#430).

## [0.90.1] - 2026-09-21

### Fixed

- **Admin › Benutzer: „Zuletzt aktiv“ zählt jetzt Besuche, nicht nur Logins.**
  Die Spalte spiegelte `auth.users.last_sign_in_at`, das sich nur beim echten
  Login bewegt — nie beim Token-Refresh. Wer wochenlang eingeloggt blieb und
  die Seite täglich öffnete, stand auf dem Tag seines letzten Passwort-Logins.
  Jetzt: `profiles.last_seen_at`, nur über `touch_last_seen()` beschreibbar
  (auf `auth.uid()` gepinnt, 5-Minuten-Throttle serverseitig, Write-Guard
  friert die Spalte für Raw-Sessions ein); die Admin-Liste zeigt
  `greatest(Login, Besuch)`. Der Client meldet sich beim Start mit Session,
  wenn der Tab wieder sichtbar wird und alle 15 Minuten — immer für den
  echten Account, auch während einer „Ansehen als“-Vorschau.
  Migration `20260921220000_profile_last_seen.sql`; bis sie eingespielt ist,
  fällt die Tabelle auf den Login-Zeitpunkt zurück.

## [0.90.0] - 2026-09-21

### Changed

- **Holotable nach dem Konzept neu gebaut (Runden 4–10).** Die Holotisch-
  Ansicht der Schiffsseite war eine Funktionsverdrahtung ohne das Design —
  Wave 3 hatte die Route nie im Browser gesehen. Jetzt: Suche · goldener
  Hangar-Reiter über dem Tisch · Patch-Trigger mit aktivem Patch; drei
  Panels in einem Rahmen (Einordnung | Tisch | Inspector, einklappbar,
  Tablet startet eingeklappt); die Einsatz-Leiste ist der Tisch-Kopf mit
  einer Kennzahl je Einsatz; Ringe, nummerierte Pins aus den
  konfigurierbaren Blöcken in Listenreihenfolge (nie aus den Roh-Item-Ports),
  Raketen gold, Legende, Ziffern-Hotkeys 1–9/0, Esc; Inspector mit den
  Bauteilen im Mount (Waffe im Gimbal, Raketen im Rack), Änderungsprotokoll +
  Save-Bar; Ankunft Hero → Tisch (Reduced Motion / Wiederholung = Schnitt).
- **Unterhalb: ruhige Ports | vier Perspektiven.** `sc-codex-hardpoint-layout
  [calm]` (keine Boxen, Gruppenlinien, „Detail ▾“ je Gruppe) neben der neuen
  `sc-codex-holo-perspectives` (große Zahl, Lesesatz mit Perzentil-Band und
  stärkster/schwächster Achse, Ring-Gauge, Unterwerte, Patch-Δ-Ghosts,
  Count-up vom zuletzt gesehenen Schiff). Die Einordnung folgt dem Einsatz
  (`sc-codex-rank-card [holo]`, keine Doppelauswahl; Kohortenwort wechselt
  den Vergleichsrahmen).
- **Leiste (Runde 10).** Farbige Rails je Perspektive, P-Chips, Mono-Werte
  mit Einheit, Gelenk-Ring; aufgeklappt Modi | Pips | Kühl-Ring + Summe;
  Phone = ein Wert je Perspektive, wird nie geöffnet wiederhergestellt.

### Fixed

- Energie-Dock lag als zweites Sticky-Element über der Leiste — nur noch
  klassisch. Perspektiven lesen alle Sheet-Keys (`buildKpiStripForKeys`),
  Bewegung/Signatur waren im Kampf-Einsatz leer und zeigten Rohfloats.
- Ansichts-Umschalter versprach „Taste 1/2“, die nie gebunden waren (jetzt
  wählen Ziffern Pins); Inspector-Schließen hat einen Tooltip mit Esc.
- Codex-Landing nimmt `?q=` für die Terminal-Suche (Holotable-Suchfeld).

### Notes

- `codex_silhouettes` ist noch leer: der Uploader baut Silhouetten VOR der
  Katalog-Promotion (kein Stall-Watchdog) — Vorschlag in
  `docs/concepts/2026-09-20-codex-schiffsansicht-cinematisch-build/wave4-fidelity.md`.
- Codex-Review übersprungen (Usage-Limit bis 11.10.).

## [0.89.4] - 2026-09-21

### Changed

- **Tray-Icons = Taskbar-Icon (Starscape 0.9.1, Data Uploader 0.35.1).** Beide
  Apps zeigen im Tray jetzt dasselbe Artwork wie in der Taskbar — Nebel-Disc,
  Glow, Ring — statt der flachen Ring-Neuzeichnung, die daneben wie ein drittes
  Produkt aussah. Damit die zwei bei 16–24 px unterscheidbar bleiben, ist das
  Produkt-Badge (Monitor bzw. Pfeil) im Tray-Tier 40 % größer als in der
  Taskbar (`TRAY_SCALE` in `scripts/brand/marks.mjs`). Alle anderen Raster
  (Web, Extension, Taskbar-ICOs) sind byte-identisch geblieben.

## [0.89.3] - 2026-09-21

### Changed

- **Data Uploader 0.35.0 — ehrliche Kategorie-Balken mit echtem „x / y“.** Der
  Python-Sidecar klassifiziert alle Katalog-Entitäten in einem flachen Vorlauf
  (`plan_entity_totals`, Tiefe 4, derselbe `_classify_entity` wie die
  Projektionsschleife) und meldet je Zähler ein Soll (`expected` auf dem
  `count`-Event). Die fünf Balken (Schiffe · Komponenten · Waffen ·
  Gegenstände · Texte — „Fahrzeuge“ war immer 0) zeigen damit echten
  Fortschritt; ohne Soll laufen sie als Streifen, fertig werden sie grün, eine
  leere Kategorie endet als „—“. Die alten festen Füllungen (30 % / 60 %) sind
  weg.
- **Extract-Karte kompakter.** „Schritt n/m“ entfernt, die Phasenzeile nur
  noch, wenn sie mehr sagt als der aktive Chip, die doppelten Zähler-Kacheln
  raus; Esc = Lauf abbrechen (nach Fertigstellung „Zurück“), T = Tempo-Chip,
  die Randpfeile bleiben sichtbar und sind im Lauf ausgegraut statt versteckt.
  Pause/Fortsetzen/Verwerfen stehen als Buttons in der Upload-Karte (kein
  schwebender Kreis mehr).
- **Uploader-Shell: Fonts, Flächen, Kontraste, Bühne.** Orbitron/Inter/Share
  Tech Mono werden mitgeliefert — der Google-Fonts-`@import` der geteilten
  Tokens war von der Renderer-CSP blockiert, die Display-Schrift kam in der
  echten App nie an (der Build strippt den Import und bricht ab, wenn ein Rest
  bleibt). Neue Flächen-/Rahmen-Tokens, 15-px-Root mit Typo-Skala, gedimmter
  Text auf ≥ 6:1 (Canvas), Karten und Tracks sichtbar, die Bühne füllt ihre
  Höhe (Install/Setup/Fertig zentriert, Extract/Upload oben verankert),
  gestaffelte Aufbau-Animation je Ansicht, Verbindungs-Chip als Button (lag
  im Drag-Bereich), „Weiter“ erst mit gewählter Installation, ~220 Zeilen
  totes CSS entfernt. Red-Team-Review (R1–R10) eingearbeitet.

## [0.89.2] - 2026-09-21

### Fixed

- **`npm run build` hängt nicht mehr nach fertigem Output.** `ng build` blieb
  lokal nach „Application bundle generation complete" immer wieder stehen
  (unter Agent-Last und auch isoliert). Der Exit-Guard aus dem Vercel-Build ist
  jetzt ein eigenes Script `scripts/build-with-exit-guard.mjs`, das beide
  Pfade teilen: 30 s nach der Fertigmeldung (`NG_BUILD_EXIT_GRACE_MS`) wird ein
  hängender `ng`-Prozess samt Kindprozessen beendet, sobald `index.html` und
  `ngsw.json` im `dist` liegen; harte Obergrenze 300 s
  (`NG_BUILD_TIMEOUT_MS`); jeder andere Exit-Code bleibt erhalten. Drei
  `node --test`-Fälle, ein echter Lauf hat den Hang reproduziert und
  abgefangen. Follow-up aus dem Holotable-Concept-Close-out.

### Removed

- Concept-Seite `docs/concepts/2026-09-20-codex-schiffsansicht-cinematisch.html`
  + Decisions-Journal — abgeschlossen und auf Wunsch entfernt; das
  Bau-Protokoll unter `docs/concepts/2026-09-20-codex-schiffsansicht-cinematisch-build/`
  bleibt (Inventar, Vertrag, Redteam, QA).

## [0.89.1] - 2026-09-21

### Fixed

- **Data Uploader 0.34.1 — CI-Sidecar-Tests installieren numpy.** Der
  Tag-Build `data-uploader-v0.34.0` scheiterte im Job `python-sidecar-test`
  (`ModuleNotFoundError: numpy` in den neuen Silhouetten-Tests); der Job
  installiert jetzt `numpy==1.21.6` neben pytest. Keine Änderung an der App —
  der Uploader wird als 0.34.1 neu gebaut.

## [0.89.0] - 2026-09-21

### Added

- **Codex-Schiffsseite: Holotable — eine zweite, umschaltbare Ansicht.** Oben
  rechts schaltet ein Umschalter zwischen der klassischen Seite (unverändert)
  und der Holotable-Bühne (`?view=holo`, pro Nutzer gemerkt). Drei gleiche
  Panels 300 | Tisch | 300: links die **Einordnung** (Top-3 aus zuletzt
  angesehen ∪ Hangar, Wasserzeichen des Einsatzes, Radar mit der Schwäche als
  roter Achse, Kohorte als Link, Stärken/Schwächen), in der Mitte der **Tisch**
  mit der Silhouette des Schiffs, Pins je Port (Hover = Kurzwerte, Klick =
  Inspector mit Δ vs. Werk und Tausch-Liste), 3D / Schema / Teilen als
  Text-Toggles, rechts die **Ports** ruhig ohne Boxen mit „Detail ▾" je Gruppe.
  Die **Einsatz-Leiste** ist die Tisch-Kopfzeile mit einer Kennzahl je Einsatz,
  darunter vier feste **Perspektiven** (Offensive · Verteidigung · Bewegung ·
  Signatur & Kühlung) mit Perzentil-Gauge, Bedeutungssatz, drei Unterwerten
  und „Alle Werte" (der komplette bisherige Analyse-Inhalt). Änderungen landen
  in einem Journal mit Undo als Toast. Ankunft ohne Klick: Hero als Ladebild,
  ≈1,6 s Transformation, Count-Up vom zuletzt angesehenen Schiff; Reduced-Motion
  = Schnitt; Sounds opt-in. Alles, was die klassische Seite kann, ist auch hier
  erreichbar (Details-Drawer) — bewusst weggelassen nur Vergleichen und
  „Schiff wechseln". Mobile: gestapelt, „Tisch | Daten"-Tabs als Einstellung,
  Querformat Tisch | Inspector. Konzept:
  `docs/concepts/2026-09-20-codex-schiffsansicht-cinematisch.html`.
- **Sticky Leiste unter dem Tisch.** Einsatz → drei Mini-Perspektiven → Gelenk →
  Signatur & Kühlung (IR/EM/Querschnitt in km, Klassen-Rang-Pips, Kühllast) →
  Auf/Zu. Aufgeklappt: SCM/NAV, „Schleichen" als Preset, Pip-Stacks, Kühl-Gauge,
  Energie-Summary, Readiness — das gesamte Energie-Dock von heute, nur an
  einem Ort (die Dock-Positionswahl entfällt in dieser Ansicht).
- **Hangar-Reiter auf dem Tisch.** Goldener Reiter, Overlay fest 236 px ohne
  Scrollbalken, Suche immer da, ab 8 Schiffen nach Einsatz gruppiert,
  Loadout-Varianten nur mit „heute / gestern / Datum" oder „verwaltet von …",
  Hangar-Halle als Vollbild.
- **Loadouts teilen und folgen.** Ein Hangar-Teilen-Link trägt Schiff, Loadout
  und Patch; wer ihn übernimmt, folgt dem Eigentümer, bis er selbst etwas
  ändert — dann fragt die App einmal („Eigentümer werden?") und trennt das
  Loadout endgültig ab (serverseitig unumkehrbar). „Teilen beenden" stoppt nur
  neue Übernahmen. Neue Seite `/hangar/shared/<token>`: ohne Login ansehen, mit
  Login übernehmen. Der bisherige `?loadout=`-Link bleibt.
- **Patch-Wahl mit Δ-Ansicht.** Zweiten Build wählen → Ghost-Werte und
  Delta-Chips im KPI-Band, Pin-Badges je Port, Δ-Tabelle nach Perspektiven;
  Schema/Extract-Details nur für Admin/Collaborator.
- **Data Uploader 0.34.0: Silhouetten.** Neuer Schritt im geführten Ablauf: aus
  den rohen Rumpf-Modellen (`.cga/.cgam` via cgf-converter) entsteht je Schiff,
  Waffe, Komponente und Rüstungsteil eine normalisierte Draufsicht plus Anker
  je Port, konsolidiert und als `codex_silhouettes` hochgeladen — die Website
  rendert nur. Neue Migrationen `codex_silhouettes` und
  `hangar_loadout_sharing`; `ingest-catalog` mit den Ops `silhouettes` /
  `clear_silhouettes`.

### Notes

- Die Silhouetten-Pipeline ist gegen synthetische Fixtures getestet, noch nicht
  gegen ein LIVE-`Data.p4k` — der erste echte Lauf zeigt die Qualität; bis
  dahin zeigt der Tisch den neutralen Placeholder.

## [0.88.0] - 2026-09-20

### Changed

- **Data Uploader ist jetzt ein Bildschirm — geführt statt vier Ansichten.**
  Kopfstreifen mit Schritt-Schiene (Installation → Einrichtung → Extraktion →
  Upload → Fertig), Verbindungs-Chip mit Popover und ⚙-Dialog; Chevrons und
  ←/→ nur vor dem Start, während eines Laufs gibt es kein „Zurück" mehr, nur
  „Lauf abbrechen…" mit Rückfrage. Die Startrampe zeigt den Abgleich lokal ↔
  Server („neuer als Server — lohnt sich" / „Server hat … bereits") und ist
  Einzelauswahl (bisher waren alle Installationen vorgewählt, verarbeitet wurde
  nur die erste). Extraktion und Upload laufen durch; die Progress-Karte trägt
  fünf Kategorie-Balken (Schiffe, Fahrzeuge, Komponenten, Waffen, Texte) mit
  Datenpunkt-Tick, das Protokoll ist eine Lade (Ctrl+L), Tempo ein Chip; der
  Upload zeigt Ziel, MB/s und die Schritte „Bundle · Einträge in den Codex ·
  3D-Skins". Eigener Fertig-Screen mit Countdown. Wortschatz vereinheitlicht
  (Spielversion, Umfang, Tempo, Einträge, Vollständigkeit). Fünf Shortcuts:
  Enter, Space, Esc, Ctrl+, und Ctrl+L. Uploader-Version 0.33.0.
  Konzept: `docs/concepts/2026-09-20-data-uploader-one-screen.html`.
- **„PC herunterfahren" wird vor dem Start gewählt und nie gespeichert.** Die
  Laufoptionen (Upload danach — Standard AN, gemerkt — und „Wenn fertig":
  nichts / Programm beenden / PC herunterfahren) stehen als Sheet auf
  „Einrichtung"; ein scharfer Chip zeigt die Wahl während des Laufs und lässt
  sich abwählen. Ein gespeichertes `shutdownAfterUpload` aus älteren
  Versionen wird beim Laden verworfen (Settings-Schema 2) — bisher konnte ein
  einmal gesetzter Haken auch einen späteren Autostart-Lauf mit
  Herunterfahren beenden. Alles Dauerhafte (Unbeaufsichtigt-Hauptschalter mit
  Autostart / Auto-Lauf / Beenden-wenn-nichts-zu-tun, „Nach einem
  automatischen Lauf", Tray, Update-Ring, Sprache, Fehlerberichte) liegt im
  ⚙-Dialog. Der Lauf startet über ein explizites `startRun(plan)` aus
  `buildRunPlan()` (getestet, +16 Tests) — auch der Auto-Lauf, nicht mehr als
  Nebenwirkung des Renderns.

## [0.87.1] - 2026-09-20

### Changed

- **Routine-Aufräumen ohne Klick.** Der Scheduled Task `routine-janitor`
  (alle 4 h) zog bei jedem Lauf eine Zustimmungs-Karte für `archive_session`
  — sechs Klicks am Tag. Er ist jetzt deaktiviert (nicht gelöscht); das
  Archivieren der Routine-Sessions übernimmt die App-Einstellung „Archive
  inactive sessions" = 1 Tag, die ohne Karte arbeitet. Löschen alter Idle-Ticks
  bleibt `/routine-janitor` aus einer interaktiven Session.
  Doku: `.claude/deep-knowledge/scheduled-tasks.md`, `docs/routine/RESTORE.md`,
  `docs/feedback-routine/gate.md`, Skill `routine-janitor`.

## [0.87.0] - 2026-09-20

### Added

- **Uploader-Log-Warnungen erreichen die Telemetrie — und werden per Klick zum
  Feedback-Thema.** Der Data Uploader sammelt die `[warn]`-/`[err]`-Zeilen, die
  ein Lauf (P4K-Extraktion, Skin-Export) ins Run-View-Log schreibt, und meldet
  sie einmal am Ende als signiertes Telemetrie-Event `job-diagnostics`
  (Transkript, Zähler, Phase/Fortschritt/Dauer, Spiel-Channel + Patch; das
  Home-Verzeichnis des Operators wird maskiert, ein sauberer Lauf sendet
  nichts). `get_telemetry_stats` nimmt den Bucket wie `extract-aborted` aus
  allen Absturz-Aggregaten heraus und liefert einen `diagnostics`-Block mit
  Transkript (Migration `20260920120000`, bereits angewendet). Der
  Telemetrie-Tab zeigt die Läufe in der neuen Karte „Warnungen & Fehler aus
  Uploader-Logs“ — nach Ausgang, aufklappbar mit Protokoll — und
  „Als Thema melden“ öffnet das Feedback-Panel mit aufgeklapptem
  Neues-Thema-Composer: Prompt an die Routine mit Log-Auszug, Bereich
  „Desktop“ (gepinnt), das vollständige Log als `.log`-Anhang. Nichts wird
  gesendet, alles bleibt änderbar; ein vorhandener Entwurf bleibt unter dem
  Vorschlag erhalten. Neu dafür: `FeedbackComposerSeedService` (One-Shot-Seed
  pro Draft-Scope + Öffnen-Anfrage an FAB und Board) und ein `pinned`-Model am
  Bereichs-Picker, damit die Route den gesetzten Bereich nicht überschreibt.
  Data Uploader 0.32.0.

## [0.86.18] - 2026-09-18

### Changed

- **Janitor: 2-h-Altersgrenze wieder aus — die Karte ist eine pro Lauf.**
  Die zeitgemessene Probe (zwei Aufrufe nacheinander aus einer geplanten
  Bypass-Session) widerlegte die Hypothese aus 0.86.16: ein 64 min alter
  Tick zog die Consent-Karte (87 s bis zum Klick), ein 27 min alter lief
  8 s später ohne Karte durch. Muster: pro geplanter Session genau eine
  Karte beim ersten `archive_session`-Aufruf, unabhängig von Bypass-Modus
  und Alter der Ziel-Session; der Klick deckt alle Aufrufe desselben
  Batches und der restlichen Session ab; die Karte hat keine Merk-Option.
  `--min-age-min` bleibt (Default 0), der Task-Prompt schickt alle
  Archiv-Aufrufe in einem Batch (eine Karte pro Lauf), Skill, Snapshot und
  Deep-Knowledge beschreiben das Muster; beide Probe-Tasks gelöscht.
- **Vercel-Build seit #626 rot:** `docs/routine/RESTORE.md` nannte die SSH-Clone-URL
  (SSH-Form `git@…`), die der E-Mail-Guard im Prebuild als Adresse wertet —
  jetzt die HTTPS-URL.

## [0.86.17] - 2026-09-18

### Added

- **Routine-Backup im Repo + Restore-Anleitung.** Die drei Scheduled-Task-
  Prompts liegen jetzt 1:1 (inkl. Frontmatter) unter `docs/routine/tasks/`,
  `npm run sync:routine-prompts` hält sie synchron (Abend-Body → Day-Datei,
  Snapshots), `scripts/check-routine-prompts.mjs` prüft alle drei Kopien im
  Prebuild. `docs/routine/RESTORE.md` beschreibt das Neuaufsetzen nach
  Datenverlust: Tabelle mit Cron/Jitter/Titel, Plugin-Install, PAT über
  `scripts/set-supabase-env.ps1`, Task-Registrierung, Verifikation. Die Tasks
  selbst sind nur lokal — kein Cloud-Sync.

## [0.86.16] - 2026-09-18

### Fixed

- **Janitor: die Consent-Karte ist nicht weg — 2-h-Altersgrenze für Archiv-Kandidaten.**
  Die geplanten Janitor-Läufe (Bypass-Modus) bekamen am 18.09. um 14:05 und
  18:10 pro `archive_session`-Aufruf eine Karte; die Ergebnisse kamen erst
  nach den Klicks des Operators (3–4 min). Nur die 16:00-Probe auf einen
  14 h alten, nie fokussierten Tick lief in 6 s ohne Karte durch — die
  Karte hängt offenbar am Zustand der Ziel-Session, nicht am Modus der
  aufrufenden. `routine-janitor-scan` stellt Kandidaten mit letzter
  Aktivität < 2 h in eine neue `deferred`-Liste zurück
  (`--min-age-min`, 0 = aus); Task-Prompt, Snapshot, Skill und
  Deep-Knowledge korrigiert; Probe `janitor-consent-probe-2` (ein alter +
  ein frischer Tick, einzeln gemessen) einmalig um 23:52 vor dem
  00:09-Janitor.

## [0.86.15] - 2026-09-18

### Fixed

- **Zweite Quelle des falschen „TESTS ROT“: nodes eigene grüne Zeile.**
  `node --test` meldet `ℹ fail 0`; der devops-Hook liest das bare Wort „fail“
  als Fehlschlag, wenn die Tool-Antwort keinen Exit-Code trägt. Der Wrapper
  `scripts/run-gate-tests.mjs` (jetzt hinter `npm run test:gate`) schreibt
  genau diese Zeile in `ℹ failures 0` um; echte Fehler (`fail 2`, Exit ≠ 0)
  bleiben unverändert. Nachtrag in Jerry0022/dotclaude#409.

## [0.86.14] - 2026-09-18

### Changed

- **Ship-Regel 7: Test-Runner immer als eigener Bash-Aufruf.** Das
  devops-Plugin wertet einen verketteten Befehl, der vor dem Runner scheitert,
  als roten Testlauf und stempelt die Abschluss-Karte mit „TESTS ROT“, obwohl
  alle Tests grün waren (heute dreimal; Plugin-Issue Jerry0022/dotclaude#409).
  Projektseitig: Runner allein aufrufen, Rest im nächsten Befehl.

## [0.86.13] - 2026-09-18

### Added

- **Hook blockt Rückfragen in Scheduled-Sessions.**
  `.claude/hooks/pre.ask.unattended.mjs` (PreToolUse auf `AskUserQuestion`,
  verdrahtet in `.claude/settings.json`) erkennt über den Session-Record der
  App, ob die Session ein Scheduled Task ist, und blockt den Aufruf mit dem
  Hinweis, das Item stattdessen als `needs_input` im Feedback-Panel zu parken.
  Interaktive Sessions sind nicht betroffen. Hintergrund: eine offene Frage
  würde den Lauf und die nächsten Feuerungen des Tasks aufhängen; in 269
  Routine-Transkripten gab es genau einen solchen Aufruf (26.07.), seit dem
  Prompt-Verbot keinen — der Hook macht aus der Regel eine Garantie. Tests in
  `npm run test:gate`.

## [0.86.12] - 2026-09-18

### Changed

- **Routine-Runbook: vier Lehren aus dem Lauf vom 17.09. 22:07.** Vor jedem
  `git worktree remove` erst `dir /AL` (eine `node_modules`-Junction wird
  gelöst, egal wohin sie zeigt — der Lauf hat die Abhängigkeiten einer
  Nachbar-Worktree ausgeräumt) und ein hängender `ng build`, der das
  Verzeichnis als cwd hält, wird per PID beendet. Nach jedem `ship_release`
  wird das Ring-Tag geprüft (#613 war gemergt, aber ungetaggt). Ein Thema,
  dessen Fix gemergt ist und nur auf einen Upload mit dem neuen Extract
  wartet, wird als `needs_input` mit Upload-Bitte geparkt, nicht neu gebaut
  (#225, #233). Der Tick-Prompt beider Tasks trägt den Zeiger, Snapshot
  aktualisiert.
- **`/claude-learn`-Erweiterung:** Lehren für die Routine shippen sich selbst
  (die Tasks lesen `origin/main`, ein offener PR ändert nichts) und Prompt-
  Änderungen gehen immer an Abend-Task, Tag-Task und Snapshot zusammen.

## [0.86.11] - 2026-09-18

### Added

- **Gegenmaßnahmen zeigen die Werte ihrer Munition — und stehen wieder oben
  (Feedback #237).** Der Extract löst jetzt den Werfer → Munition-Link auf:
  er lag nie in `ammoContainerRecord` (bei allen 188 Werfern leer), sondern
  im `SAmmoContainerComponentParams`-Component des Werfers selbst
  (`ammoParamsRecord` + `maxAmmoCount`). Das Payload trägt neu
  `weaponParams.ammoClassName` / `ammoGuid` / `ammoCapacity`
  (Schema-Version 6, Uploader 0.31.0); 188/188 Werfer, 195/196 Schiffsgeschütze
  (50 davon ohne `<Klasse>_AMMO`-Konvention) und 390/395 FPS-Waffen sind
  verknüpft. Die Schiffsseite bevorzugt den expliziten Link vor der
  Namenskonvention, zeigt pro Werfer IR/EM/Querschnitt, Wolkenradius,
  Standzeit und neu den Vorrat, und der Gegenmaßnahmen-Block steht wieder
  über den Lackierungen. Werte erscheinen nach dem nächsten Upload mit
  Uploader 0.31.0.

## [0.86.10] - 2026-09-18

### Fixed

- **Janitor-Scan erkennt laufende Sessions am Transcript, nicht am
  Session-Record.** `lastActivityAt` im Record der App hinkt Minuten hinterher:
  der erste Janitor-Lauf (16:05) hielt den 16:02 gestarteten Arbeitslauf für
  einen stillen Leerlauf-Tick, und der Archiv-Aufruf blockierte 4 Minuten, bis
  die App ihn ablehnte („still has live work“). Der Scan nimmt jetzt das
  Neuere aus Record und CLI-Transcript (eigene Datei + Subagents, wie die
  Gate-Liveness).

## [0.86.9] - 2026-09-18

### Changed

- **Der Janitor läuft als dritter Scheduled Task, alle 4 h.** Eine Sonde um
  16:00 zeigte: `archive_session` aus einer Scheduled-Session (bypass)
  antwortet in 6 s ohne Consent-Karte — die Sperre vom 14.09. gilt in der
  aktuellen App nicht mehr. Der Task `routine-janitor` (Prompt-Snapshot
  `docs/routine/JANITOR.snapshot.md`) ruft `scripts/routine-janitor-scan.mjs`
  auf und archiviert Leerlauf-Ticks sofort und Arbeitsläufe jenseits der 3
  neuesten; seine eigenen Läufe räumt der nächste Lauf weg. Löschen bleibt
  interaktiv (`/routine-janitor` zeigt die Karte), weil `delete_session`
  unbeaufsichtigt nicht verfügbar ist. Kein gepinnter `/loop` mehr nötig.

## [0.86.8] - 2026-09-18

### Fixed

- **Lock-Liveness ignoriert das synthetische „Continue“-Paar der App.** Findet
  die Desktop-App nach einem Neustart eine Routine-Session wieder, hängt sie
  ohne Modell-Turn ein Paar an — „Continue from where you left off.“
  (`isMeta`) und „No response requested.“ (`model: <synthetic>`). Das galt
  als Aktivität: der 22:07-Lauf war seit 01:24 tot (PC aus), wurde um 15:36
  so „berührt“, hielt den Lock 17 h und ließ #237 als nacktes `in_progress`
  hängen. Die RESUME RULE kann auf diesem Pfad nie greifen (kein Turn); der
  Reaper ist die Erholung, sobald der Lock als tot gilt. Test ergänzt.
- **Janitor-Scan aus den Session-Records.** `scripts/routine-janitor-scan.mjs`
  klassifiziert die Routine-Sessions aus `%APPDATA%\Claude\claude-code-sessions`
  (archive / delete ≤ 25 / keep / running) — `list_task_runs` listet für den
  Day-Task gar nichts und kappt bei 50, der bisherige Sweep hat die
  Day-Ticks nie gesehen. Skill-Schritte 1–4 auf das Skript umgestellt;
  `npm run test:gate` deckt beide Skripte ab.

## [0.86.7] - 2026-09-18

### Changed

- **Gegenmaßnahmen, Zelle & feste Systeme unter den Lackierungen (Feedback #236).**
  Auf der Schiffsseite sitzen Gegenmaßnahmen, Zellen und feste Systeme jetzt
  in einer eigenen Karte unterhalb der Lackierungen; die Hauptkarte zählt nur
  noch die Module davor. Gegenmaßnahmen wandern zurück nach oben, sobald der
  Extractor den Werfer mit seiner Munition verknüpft (heute ist
  `ammoContainerRecord` bei allen 188 Werfern leer, die Signaturwerte der
  Täuschkörper liegen zwar in den Daten, erreichen aber keinen Hardpoint).

## [0.86.6] - 2026-09-17

### Changed

- **Raketen-Racks werden wie Waffen zusammengefasst (Feedback #235).** Gleiche
  Raketenwerfer mit gleicher Bestückung erscheinen im Codex-Loadout als eine
  Zeile mit „×N“; ein Wechsel in dieser Zeile gilt für alle Werfer der Gruppe.
  Ursache: Rack-Klassennamen tragen ein Seiten-Suffix (`_Left`/`_Right`), das
  den Gruppenschlüssel bisher auseinandergezogen hat - der Schlüssel nutzt
  jetzt die Positionsfamilie, der Grad bleibt getrennt.

## [0.86.5] - 2026-09-17

### Changed

- **Schiff-Hero im Codex (Feedback #234).** Die Aktions-Buttons (Vergleichen,
  Loadout verwerfen, Link kopieren, Schiff wechseln) sitzen jetzt in einer
  eigenen Zeile direkt unter dem Bild; nur der 2D/3D-Schalter bleibt im Bild.
  Die Slot-Zusammenfassung (Waffen, Raketen, ...) wandert unten rechts ins Bild
  und wird aus denselben Hardpoint-Daten abgeleitet wie die Modul-Liste
  darunter - Raketen nennen Gesamtzahl und Werfer („8 Raketen · 2 Werfer“).
  Das „3D“ trennt Ziffer und Buchstabe typografisch, damit das D nicht wie
  eine 0 liest; Name und Herstellerzeile stehen kräftiger auf einer
  halbtransparenten Textplatte.

## [0.86.4] - 2026-09-17

### Changed

- **Sweep-Check 5: unregistrierte Desktop-Releases.** Ein `data-uploader-v*`-
  oder `wallpaper-app-v*`-Tag bzw. Mirror-Release ohne `desktop_releases`-Zeile
  ist nicht live — kein Auto-Update, kein Ring. Der Lauf, der den Tag pusht,
  besitzt die Registrierung (Zeile + alpha-Zeiger, Version = Binary-Version,
  nicht der Tag) und meldet das Release bis dahin als „gebaut + gespiegelt,
  NICHT live“. Hintergrund: Uploader 0.30.0 (Feedback #233) stand zwei Stunden
  gespiegelt, aber unregistriert, weil der CI-Mirror-Publish zweimal am
  Asset-Upload scheiterte und der Lauf mitten in der Handarbeit unterbrochen
  wurde; von Hand nachregistriert, alpha zeigt auf 0.30.0.

## [0.86.3] - 2026-09-17

### Fixed

- **Ein unterbrochener Routine-Lauf nimmt seine Arbeit wieder auf.** Der
  20:07-Lauf wurde um 21:26 in einem Tool-Aufruf unterbrochen, antwortete auf
  „Continue from where you left off“ mit „No response requested“, ließ seinen
  Worker für #234 gestoppt liegen (Item blieb als nacktes `in_progress`) und
  hielt den Run-Lock, bis der Operator ihn von Hand freigab. Der Prompt hat
  jetzt eine RESUME RULE: Continue-Prompt, unterbrochenes Tool-Ergebnis oder
  gestoppter Worker heißen „du hältst den Lock noch“ — Zustand pro Item aus
  Worktree, PR-Liste und DB-Zeile neu lesen, Worker einmal neu starten oder
  das Item mit Notiz auf `open` zurückgeben, dann `end-run`.
- **Lock-Liveness liest den letzten echten Transcript-Eintrag statt der
  Datei-mtime.** Die App hängt beim bloßen Anfassen einer Session
  zeitstempellose Buchhaltungseinträge (Titel, letzter Prompt, Modus) an — die
  haben den toten Lauf 17 Minuten nach seinem Ende noch „lebendig“ aussehen
  lassen. `transcriptActivity` wertet die letzten 64 KB nach
  user/assistant/system/progress-Einträgen aus, mtime nur als Rückfall;
  Test in `routine-gate.liveness.test.mjs`.

## [0.86.2] - 2026-09-17

### Fixed

- **Data Uploader (0.30.2): Salvage-Wracks sind keine Schiffe mehr.**
  `SalvageableDebris_<Schiff>` (Avenger Titan, Ares Inferno, Redeemer, C2,
  890 Jump …) trägt `VehicleComponentParams` und die XML des echten Rumpfs
  und landete deshalb als Schiff im Katalog — mit sechs `hull mass`-Warnungen
  pro Lauf. `debris` ist jetzt ein Junk-Token wie `wreck` oder `derelict`:
  die Wrack-Brocken fallen aus `ships/`, `SCItem_Debris` und
  `VehicleItemDebris` aus `items/`. Regressionstest ergänzt.

## [0.86.1] - 2026-09-17

### Changed

- **Routine-Ticks wiederholen den Workspace-Check des devops-Plugins nicht
  mehr.** Der SessionStart-Hook meldet in jeder Orchestrator-Session „On main
  in repo root … call AskUserQuestion“, weil die Session konstruktionsbedingt
  im Primär-Checkout auf `main` startet (Gate, Heartbeat, Worktrees anlegen)
  und selbst nie Code anfasst — die Worker arbeiten in ihren `scfb-*`
  Worktrees. STEP 0 des Prompts benennt den Block jetzt als erwartetes
  Rauschen: keine Rückfrage, kein `DEVOPS_ALLOW_MAIN`, kein Worktree für den
  Orchestrator, höchstens eine Berichtszeile. Beide Task-Dateien und der
  Snapshot sind synchron (Parity-Check grün).

## [0.86.0] - 2026-09-17

### Added

- **Traktorstrahlen zeigen Reichweite und Zugkraft.** Ein Traktorstrahl-
  Hardpoint (z. B. der GRIN SureGrip der Nomad) zeigt jetzt seine Reichweite,
  die Reichweite bei voller Kraft und die maximale Zugkraft in kN — dazu
  Winkel, Reißzeit und Energiebedarf, im Stat-Sheet außerdem das Bewegungs-
  tempo. Eine „tragbare Masse" kennen die Spieldateien nicht: der Strahl ist
  über seine Kraft begrenzt (F = m·a — schwerer heißt langsamer, und das
  Halteseil reißt, wenn die nötige Kraft dauerhaft über der Zugkraft liegt);
  genau das sagt der Hinweis am Wert. Gleiche Strahlen in einer Reihe
  multiplizieren ihre Reichweite nicht mehr zu einem falschen „Gesamt".
  (Feedback #233)
- **Data Uploader (0.30.0): der Extractor liest die Traktorstrahl-Werte.**
  `SWeaponActionFireTractorBeamParams` (Distanzen, Kräfte, Volumen, Winkel,
  Reißzeit, Bewegungsband) landet flach als `weaponParams.tractorBeam.*`.
  Katalog-Schema 5; das Daten-Pill meldet „Re-Extract ausstehend", bis ein
  neuer Upload gelaufen ist — bis dahin steht am Strahl ein Hinweis, dass die
  Werte mit dem nächsten Re-Extract kommen.

## [0.85.13] - 2026-09-17

### Changed

- **`/routine-janitor` löscht Leerlauf-Ticks statt sie nur zu archivieren.**
  Ein Tick, der nur das Gate gefragt hat, wird sofort archiviert und nach einer
  Stunde gelöscht — pro Sweep eine Freigabe-Karte mit bis zu 25 Sessions, die
  der Operator klickt, wenn es passt; ohne Klick bleibt alles archiviert.
  Arbeitsläufe (Umsetzung) werden nie gelöscht: die drei neuesten bleiben
  offen, ältere werden archiviert. Für den Nachholbetrieb liest der Janitor
  die Session-Records der App statt der auf 50 begrenzten Run-Liste.

## [0.85.12] - 2026-09-17

### Fixed

- **Die Feedback-Routine bleibt nicht mehr an einem toten Lauf hängen.** Wird
  die Desktop-App mitten in einem Arbeitslauf beendet, hielt der Lauf seinen
  Lock bis zum 3-Stunden-Timeout und zwei Worktrees mit ungesicherter Arbeit
  blieben liegen (17.09., 19:41). Das Gate merkt sich jetzt beim `start-run`,
  welche Session den Lock hält, prüft bei jedem Tick deren Transkript-Aktivität
  (inklusive Worker) und gibt den Lock nach 30 Minuten Stille frei
  (`lockReaped`); Worker pushen sofort einen `wip:`-Commit; und wenn der
  Ship-MCP unter einer laufenden Session wegbricht (Plugin-Auto-Update),
  merged `scripts/ship-via-mcp.cjs` über denselben Server aus dem aktuellen
  Plugin-Cache. Tests: `node --test scripts/routine-gate.liveness.test.mjs`.

## [0.85.11] - 2026-09-17

### Added

- **`/routine-janitor` räumt die Sessions der Feedback-Routine nach Regel
  weg.** Leerlauf-Ticks nach einer Stunde, Arbeitsläufe bis auf die drei
  neuesten, laufende nie — entschieden anhand der Laufdauer aus den
  Run-Listen beider Tasks. Läuft als `/loop /routine-janitor` in einer
  gepinnten interaktiven Session, weil nur dort `archive_session` ohne
  Zustimmungskarte auskommt. Die globale App-Einstellung „Archive inactive
  sessions" bleibt aus (sie träfe alle Sessions). Runbook und Deep-Knowledge
  nachgezogen.

## [0.85.10] - 2026-09-15

### Changed

- **Die Feedback-Routine feuert nur noch auf ihren Arbeits-Slots.** Statt
  eines Crons alle 20 Minuten rund um die Uhr (72 Desktop-Sessions am Tag, 38
  davon Leerlauf) gibt es zwei Tasks mit identischem Prompt: abends
  `0,20,40 19-23,0`, tags und nachts `0 1,3,5,7-18` — 34 Sessions, exakt die
  Cadence-Tabelle des Gates, das weiterhin entscheidet.
  `scripts/check-routine-prompts.mjs` läuft im Prebuild und bricht jeden Build
  ab, sobald die beiden Prompt-Dateien oder der Repo-Snapshot auseinanderlaufen
  (`npm run verify:routine-prompts` zum Nachprüfen). Runbook und
  Deep-Knowledge beschreiben Split, Check und die Überlappungs-Bremse.

## [0.85.9] - 2026-09-14

### Changed

- **Konzeptseiten-Archiv vollständig.** Zwei Konzeptseiten, die bisher nur
  lokal lagen — Ladeanimationen/Seitenaufbau (27.08.) und der Patch-Board-Neubau
  (04.09.) — liegen jetzt samt ihrer Entscheidungen unter `docs/concepts/`; die
  Schiffsseiten-Konzepttreue-Seite trägt den Stand nach Iteration 1. Reine
  Doku, kein Code.

## [0.85.8] - 2026-09-14

### Changed

- **Session-Aufräumen der Feedback-Routine: der Weg über die App.** Claude
  Desktop bringt eine eigene Auto-Archivierung für inaktive Sessions mit
  (Settings → Local sessions → „Archive inactive sessions", 1/2/7/14/30 Tage).
  Sie läuft ohne Zustimmungsdialog und archiviert damit auch die Sessions der
  Scheduled-Task-Ticks — das, was der ausgesetzte Prompt-Schritt nicht konnte.
  Runbook und Deep-Knowledge beschreiben Einstellung, Haltegründe der Engine
  und die verbleibende Stellschraube (Cron nur auf Cadence-Slots).

## [0.85.7] - 2026-09-14

### Fixed

- **Der Aufräumschritt der Feedback-Routine hat die Routine selbst blockiert.**
  Aus einer Scheduled-Task-Session wartet jeder `archive_session`-Aufruf (ältere
  Sessions wie „self") auf einen Bestätigungsdialog, den nur der Nutzer klicken
  kann — trotz Bypass-Modus. Solange der Dialog offen ist, gilt die Session als
  laufend und der Scheduler feuert den Task nicht erneut: der 21:47-Tick hing
  81 Minuten, die Ticks 22:07, 22:27 und 22:47 fielen aus. Der Archivierschritt
  ist im Prompt ausgesetzt (Tick meldet nur noch die Gate-Zeile); Runbook und
  Deep-Knowledge halten Befund und Handlungsweg fest, die Sessions werden bis
  auf Weiteres aus einer interaktiven Session weggeräumt.

## [0.85.6] - 2026-09-14

### Changed

- **Abhängigkeiten: die vier grünen Dependabot-Bumps landen (#576, #578,
  #581, #582).** Die Dependabot-PRs sind aus dem Repo-Tooling heraus nicht
  mergebar, deshalb kommen die Versionen über den normalen Ship-Weg auf main;
  Dependabot schließt seine PRs daraufhin selbst. Web: `hono` 4.13.7
  (transitiv). Data Uploader 0.29.2: `sharp` 0.35.4, `js-yaml` 4.3.2,
  `@gltf-transform/cli` 4.5.0, `@types/node` 26.5.1, `electron` 44.3.0,
  `vitest` 5.0.0 — 287 Uploader-Tests unter vitest 5 grün, `tsc` sauber.
  Nicht gelandet, weil `npm install` auf der Vercel-Preview scheitert:
  #552 (Angular 22 verlangt TypeScript 6 — eine Migration, kein Bump),
  #586 (`@google/model-viewer` 4.3.1 will `three ^0.183`, wir sind auf
  0.186) und #577 (`@angular/compiler` 21.2.20 ohne `compiler-cli`).

## [0.85.5] - 2026-09-14

### Fixed

- **Die Feedback-Routine räumt ihre eigenen Desktop-Sessions weg.** Jeder
  Tick des Scheduled Tasks ist eine eigene Desktop-Session, und eine nicht
  archivierte Session wird beim nächsten Neustart als Tab wiederhergestellt —
  mit eigenem `claude.exe`, Node-Dienst und allen SessionStart-Hooks. Nach
  einem Bluescreen am 14.09. hingen so ~120 Routine-Sessions gleichzeitig am
  Start und hielten die NVMe 15 Minuten bei 100 %. Der Prompt endet jetzt bei
  jedem Tick (Idle wie Arbeitslauf) mit einem Aufräumschritt: ältere,
  nicht laufende Sessions mit dem Routine-Titel archivieren, dann die eigene.

## [0.85.4] - 2026-09-14

### Changed

- **Schiffsseite — Modulzeilen: Gesamt im Karteneintrag, Anzahl an jedem
  Wert.** Die Gesamtsumme einer zusammengefassten Zeile (z. B. 3× Panther,
  2× Kühler, alle Raketen) steht jetzt oben rechts im Karteneintrag unter
  „Gesamt", und jeder Einzelwert nennt die Anzahl („3× Alphaschaden"); nach
  „Einzeln" entfällt beides. Kühler werden wie Waffen zusammengefasst
  („2× UltraFlow") und zeigen die Kühlleistung als reine Zahl ohne „/s".
  Türen und andere Hüllen-Ausstattung erscheinen nicht mehr im
  Generator-Block (Nomad: ein Generator). Data Uploader 0.29.1 liefert die
  Item-Port-Flags (z. B. `invisible`) mit, die bisher leer ankamen; ein als
  unsichtbar markierter Schildplatz wird als „Passiv" ausgegraut — für die
  Nomad enthalten die Spieldateien kein solches Signal. (Feedback #232)

## [0.85.3] - 2026-09-14

### Fixed

- **Konzeptseiten: Abschicken landet im Thread.** Wer auf einer gehosteten
  Konzeptseite (`/konzept/<id>`) „Zur nächsten Iteration" oder „Mit Feedback
  implementieren" klickt, hinterlässt damit jetzt automatisch eine Antwort im
  Feedback-Thread — als eigene Nachricht mit Kurzfassung der Entscheidungen
  und Notizen. Die Routine sieht die Einreichung dadurch im nächsten Lauf,
  ohne dass zusätzlich etwas in den Thread getippt werden muss. Das
  Seiten-Ticket ist dafür an den anmeldenden Admin gebunden; Wiederholungen
  des Engine-Offline-Puffers erzeugen keine doppelte Nachricht.

## [0.85.2] - 2026-09-14

### Changed

- **Feedback-Board: Suche nicht mehr über die ganze Breite, Schnellfilter
  daneben.** Auf der Seite `/admin/feedback` und im maximierten Panel ist das
  Suchfeld jetzt nur noch so breit wie im kleinen angedockten Fenster; in den
  freigewordenen Platz rücken die Wer-Filter *Alle / Meine Themen /
  Nutzer-Feedback* als Chips direkt neben die Suche — dieselben Schalter wie
  im Filter-Blatt, dort weiterhin gedrückt und mitgezählt. *Andere*, die
  Autoren, *Wo* und *Bereich* bleiben unter „Filter". Das angedockte Fenster
  bleibt unverändert; wird die Zeile zu schmal (Tablet, Handy), falten sich
  die Chips wieder ins Blatt zurück. (Feedback a4f30011)

## [0.85.1] - 2026-09-14

### Changed

- **Energie-Dock: jeder Kühler ist eine eigene Spalte.** Kühler werden nicht
  mehr zu einer „Kühlung"-Spalte zusammengerechnet — jede verbaute Einheit
  erscheint als „Kühler 1", „Kühler 2" … in Hardpoint-Reihenfolge mit eigenem
  Bedarf, eigenem Gold-Minimum, eigenen Pips, eigenem Pin und eigenem
  Aus-Schalter, so wie das Energiemanagement im Spiel die Kühler behandelt.
  Ein Schiff ohne Kühler behält weiterhin eine leere Spalte, damit die Reihe
  nie verrutscht. Gespeicherte Entwürfe und geteilte Links mit dem alten
  Sammel-Pin werden beim Laden auf die Einheiten verteilt. Der Pip-Streifen
  bricht bei neun und mehr Spalten um, statt über den Dock-Rand zu laufen; auf
  dem Handy füllt das Raster so viele Spalten, wie Platz haben.

## [0.85.0] - 2026-09-14

### Added

- **Konzeptseiten laufen jetzt auf der Webseite.** Eine interaktive
  Konzeptseite (Auswahl, Notizen, „Zur nächsten Iteration" / „Mit Feedback
  implementieren") lässt sich unter `/konzept/<id>` öffnen — nur für Admins
  und nur über den Link, der im Feedback-Thread steht. Keine lokale Bridge
  mehr: die Seite wird von der neuen Edge Function `concept-page` hinter
  einem 12-Stunden-Ticket ausgeliefert, Entscheidungen und Notizen landen in
  `concept_pages`, und eine neue Iteration lädt die offene Seite von selbst
  nach. Erstes Konzept: „Layout Bewaffnung — Erstiteration" (Feedback #224).

## [0.84.7] - 2026-09-14

### Fixed

- **Der Supabase-MCP der Feedback-Routine braucht kein OAuth mehr.** Der
  Login-Lauf über `/mcp` endete für dieses Projekt mit „Unauthorized", und
  eine Scheduled-Task-Session kann ihn ohnehin nicht führen — jeder
  Arbeitslauf lief deshalb über den SQL-Fallback. Der Server in `.mcp.json`
  schickt jetzt den CLI-Token als `Authorization`-Header aus der
  Umgebungsvariable `SUPABASE_ACCESS_TOKEN` (ohne die Variable: „Failed to
  connect", der Fallback greift wie bisher). Prompt, Runbook und
  Deep-Knowledge nennen den Zusammenhang.

## [0.84.6] - 2026-09-13

### Fixed

- **Die Live-Prüfung nach einem Ship braucht keinen Such-String mehr und
  verschluckt keine Kurz-SHA.** `verify:ship-live` griff mit einer
  abgekürzten Merge-SHA ins Leere (die Deployments-API antwortet darauf mit
  einer leeren Liste, nicht mit einem Fehler) und pollte ein längst grünes
  Deployment bis zum Timeout; ohne passenden `--probe`-Needle prüfte es
  `i18n/de.json`, das sich bei den meisten Merges nicht ändert. Jetzt wird
  jede SHA auf die volle aufgelöst, ohne `--probe` sucht das Skript die
  Version des Commits in `release-notes.json`, und `--probe-url` nimmt auch
  einen Pfad ohne führenden Slash.
- **Routine-Merges tragen wieder das Alpha-Tag.** Der 15:07-Lauf hat #590
  ohne `tag` gemergt, `alpha/v0.84.5` fehlte und wurde von Hand gesetzt; der
  Prompt und das Runbook verlangen den Tag jetzt bei jedem `ship_release`.

## [0.84.5] - 2026-09-13

### Changed

- **Feedback-Board: die Abnahme führt zurück in die Übersicht, und das Thema
  animiert sich dort weg.** „Abgenommen" im geöffneten Thema schließt die
  Ansicht sofort; die Zeile unter „Du bist dran" wird ins Bild geholt und
  klappt zu, während der Schreibvorgang läuft — nach dem nächsten Abgleich
  landet sie mit einem einmaligen Leuchten unter „Geliefert". Dieselbe
  Bewegung nimmt das Löschen eines Themas. Eine Abnahme direkt auf der
  Geliefert-Karte bleibt an Ort und Stelle und setzt sich mit einem Ring.
- **Das Feedback-Board bewegt sich — dezent, einmalig, nie in Schleife.**
  Zeilen steigen gestaffelt ins Bild (gedeckelt bei acht), eine Zeile, die
  seit dem letzten Abgleich in ein anderes Band gewandert ist (Rückfrage
  eingetroffen, Ship gelandet, neues Thema), leuchtet dort einmal an der
  linken Kante auf und der Zähler des Bandes schlägt einmal; Themen-, Filter-
  und Ablehnen-Ansicht gleiten hoch, das ⋯-Menü klappt herunter, Nachrichten
  im Verlauf steigen ein, tippbare Kleinflächen heben sich unter dem Zeiger
  um einen Pixel. `prefers-reduced-motion` bekommt überall sofort den
  Endzustand.

## [0.84.4] - 2026-09-13

### Fixed

- **Das Gate-Skript der Feedback-Routine stürzt im Fehlerfall nicht mehr ab.**
  Ein fehlgeschlagener SQL-Aufruf (etwa eine falsche Spalte über
  `routine-gate.mjs sql`) endete unter Windows mit einer libuv-Assertion und
  Exit-Code 127 statt dem zugesagten Exit 2 — der sofortige `process.exit()`
  traf den noch schließenden Socket des Fehl-Requests. Das Skript setzt jetzt
  nur den Exit-Code und lässt Node sauber auslaufen; die JSON-Fehlerzeile und
  der `gate-error`-Vermerk bleiben wie gehabt.

## [0.84.3] - 2026-09-13

### Changed

- **Feedback-Board: keine Karte klappt mehr auf.** Die erste Karte unter
  „Du bist dran" öffnete ihr Antwortfeld, die Abnahme oder die Freigabe
  direkt in der Übersicht — die Liste las sich dadurch wie aufklappbar. Jede
  Zeile ist jetzt eine geschlossene Kopfzeile; ein Tipp führt in das Thema,
  und dort passiert die Handlung (Antwort, Optionen, Abnahme, Freigabe), wie
  bisher schon bei allen anderen Karten.

## [0.84.2] - 2026-09-13

### Fixed

- **Ein Arbeitslauf der Feedback-Routine hängt nicht mehr an einem
  ausgefallenen Supabase-MCP.** Der Tick um 13:27 meldete den MCP in seiner
  Session als nicht autorisiert; ein leerer Tick stört das nicht, ein
  arbeitender hätte Warteschlange, Claims und Antworten nicht schreiben
  können. `scripts/routine-gate.mjs sql --file <statement.sql>` führt jetzt
  eine Anweisung über denselben Management-API-Pfad aus, den das Gate schon
  nutzt; Prompt und Runbook nennen es als Ersatzweg für jede SQL der Schritte
  1 bis 6 — mit denselben Regeln (kein Token auf der Kommandozeile, nie
  `rejected`, Antworten nur in `admin_feedback_messages`).

## [0.84.1] - 2026-09-13

### Changed

- **Feedback-Board: „Rückfrage an dich" steht in Admin-Rot.** In der gedämpften
  Meta-Zeile einer Karte las sich die Frage, auf die die Routine wartet, wie
  jeder andere Stationsname und wurde überscrollt. Das Baton-Wort und der
  Schleifen-Pfeil auf dem Flugpfad tragen jetzt das Admin-Rot — nur für die
  Rückfrage an den Admin; eine Rückfrage an den Autor bleibt in der normalen
  Farbe, weil sie nicht auf diesen Leser wartet.

## [0.84.0] - 2026-09-13

### Added

- **Die Feedback-Routine hat ein Gate, und ein leerer Tick kostet nichts mehr.**
  `scripts/routine-gate.mjs` entscheidet ohne Modell, ob ein Tick überhaupt
  arbeitet: Lauf-Sperre („läuft noch ein anderer Durchlauf?"), Kadenz-Tabelle
  (abends alle 20 Minuten, tagsüber stündlich, nachts alle zwei Stunden),
  Reaper mit Liveness-Prüfung des Worktrees, die Warteschlangen-Zähler (a)–(f)
  inklusive der `triaged`-Sperre, und der Heartbeat mit dem nächsten geplanten
  Lauf. Ein Arbeitslauf nimmt die Sperre, liest den Kern des Runbooks, arbeitet
  die Warteschlange Welle für Welle leer und prüft die Nutzungsbremse nur
  zwischen den Wellen — ein begonnenes Thema wird immer fertig.
- **Ein geshipptes Thema merkt sich, dass seine Antwort noch aussteht.**
  `review_reply_pending` wird mit dem Ship gesetzt und beim Posten der
  ✅/⏳-Antwort gelöscht; die neue Warteschlange (f) trägt nach, was ein Lauf
  schuldig blieb, der während der Deploy-Prüfung am Limit starb.

### Changed

- **Der Titel des Feedback-Panels sagt die Wahrheit über den Dev-PC.** Statt
  einer 45-Minuten-Konstante, die nach dem Wechsel auf den Stundentakt ein
  Viertel jeder gesunden Stunde rot war, rechnet die Färbung mit dem
  angekündigten nächsten Lauf. Zwei neue Zustände: Akzent, während ein Lauf die
  Sperre hält, und Amber, während die Nutzungsbremse greift. Der Tooltip nennt
  das letzte Lebenszeichen, die übersetzte Notiz des letzten Laufs und sagt,
  dass die Routine nur läuft, solange der Dev-PC an ist.
- **Das Routine-Runbook ist ein 600-Zeilen-Kern plus Situations-Anhänge.**
  Gate, Reaper, Holds, Continuation, Rückfragen, Nutzer-Feedback, Sweep,
  Admin-Panel und eine Historie der Vorfälle liegen unter
  `docs/feedback-routine/`; ein Lauf liest nur, was seine Situation braucht.
  Widersprüche (`rejected`-Erlaubnis, „native Themen parken") sind gestrichen.

## [0.83.0] - 2026-09-13

### Added

- **Data Uploader (0.29.0): Radar, Lebenserhaltung und der Flugcontroller
  liefern ihren Energiebedarf.** Der Extractor hat die Energiewerte
  (`ItemResourceComponentParams`) bisher nur für Waffen (inkl. Tractor-Beams),
  Schilde, Kühler, Power Plant, Quantum und Triebwerke behalten — alles andere
  lief als „Item" ohne Stat-Block durch, und das Energie-Dock zeigte für
  Radar, Lebenserhaltung und Antriebe „—". Jedes Item, das im Spiel ein
  Energie-Netz trägt (Radar, LifeSupportGenerator, FlightController, EMP,
  Quantum-Interdiction, Batterie …), behält seinen Stat-Block jetzt.
  Katalog-Schema 4; das Daten-Pill meldet „Re-Extract ausstehend", bis ein
  neuer Upload gelaufen ist.
- **Das Energie-Dock rechnet die Antriebe über den Flugcontroller ab.** Gegen
  LIVE 4.9 geprüft: die Triebwerke selbst ziehen keine Energie, der
  `Controller_Flight_<Hull>` des Schiffs tut es (z. B. RAFT: 6 Segmente). Er
  landet jetzt in der Gruppe „Antriebe" statt unsichtbar in der Struktur.

## [0.82.9] - 2026-09-13

### Changed

- **Das Energie-Dock hat eine feste Reihenfolge, und die Punkte füllen sich
  von unten.** Die Gruppen stehen jetzt immer als Waffen · Antriebe · Schilde ·
  Quantum · Tractor · Radar · Lebenserhaltung · Kühlung; eine Gruppe, die das
  Schiff nicht hat, bleibt als leere Spalte mit „—" stehen, damit nichts
  verrutscht. Alle Symbole und Beschriftungen liegen auf einer Linie, jeder
  Stapel ist so hoch wie der höchste. Die Energiepunkte sind Buttons: Klick auf
  Punkt N setzt die Gruppe genau auf N, der oberste Punkt bei voller Belegung
  schaltet sie aus, ein Klick auf einen Punkt einer abgeschalteten Gruppe
  schaltet sie mit dieser Stufe wieder ein; Pfeiltasten laufen den Stapel. Der
  Bedarf je Gruppe wird aus den tatsächlich verbauten Modulen summiert (dieselben
  Werte wie in den Modulzeilen); ein Pin über dem Reaktor zeigt das Defizit im
  Kopf, ein Pin unter dem Minimum wird gelb markiert. Pins sind Teil des
  Entwurfs (localStorage + optionaler sechster Teil im `pw`-Parameter, alte
  Links bleiben gültig); Auto, Schleichen und Reset löschen sie.

### Fixed

- Der Entwurfs-Decoder verwarf die Dock-Position `inline` und damit den ganzen
  gespeicherten Entwurf.

## [0.82.8] - 2026-09-13

### Fixed

- **Data Uploader (0.28.1): der Liveries-Schritt zählt, was er wirklich
  hochgeladen hat.** Die Abschluss-Karte malte „251 / 276 (100 %)" — Schiffe,
  für die der Build kein Livery-Modell erzeugt hat (oder deren Upload
  fehlschlug), standen im Nenner, nicht im Zähler, und die Prozentzahl war
  fest verdrahtet. Der Nenner ist jetzt „versucht" (ohne modelllose Schiffe),
  die Prozentzahl wird aus demselben Bruch gerechnet, und darunter steht
  getrennt „N übersprungen (kein Livery-Modell)" bzw. „N fehlgeschlagen"; bei
  Verlust heißt die Überschrift „Liveries hochgeladen — N fehlgeschlagen" und
  die Warnung überlebt das abschließende „Upload OK". Das main.log nennt
  dieselben Zahlen samt Schiffs-IDs der Fehlschläge.

## [0.82.7] - 2026-09-07

### Changed

- **Die Feedback-Panels stapeln keine vier Rahmen mehr.** Im angedockten Panel
  lief die Kette Außenwand → Blatt → Antwortbox → Eingabefeld: vier Kästen
  ineinander, von denen nur der innerste etwas aussagte ("hier kannst du
  tippen"). Das Blatt für ein neues Thema trennt sich jetzt mit einer einzelnen
  Linie vom Stream ab statt sich einzurahmen, und jede Eingabebox auf einer
  Fläche, die ohnehin schon rahmt, wird rahmenlos eingebettet. Im Nutzer-Panel
  gilt dasselbe: die Compose-Box zeichnet keinen eigenen Kasten mehr, und die
  Antworten im Thread stehen an einer Randlinie statt in einer Box — deren
  Farbe sagt weiterhin, wer geschrieben hat. Damit bleiben es höchstens zwei
  Kästen innerhalb der Komponente, drei mit der Panelwand. Gemessen wird das
  jetzt: ein gemeinsamer Test-Helfer läuft den DOM ab, zählt nur vollständig
  gezeichnete Rahmen und nennt im Fehlerfall die tiefste gefundene Kette.

## [0.82.6] - 2026-09-06

### Fixed

- **Die Elemente der Schiffsseite sehen jetzt aus, wie Christoph sie gezeichnet
  hat.** Die Blockreihenfolge stimmte seit 0.82.5, die Bauteile darin nicht:
  Missionschips waren 48 Pixel hohe Pillen mit 13-Pixel-Gemischtschrift auf
  einer Leiste ganz ohne Rahmen — das Konzept zeichnet 3-Pixel-Rechtecke mit
  10-Pixel-Versalien in einem umrandeten Kasten. Die KPI-Leiste bestand aus
  sechs gerundeten Kacheln von rund 68 Pixeln Höhe mit dem Wert unter seinem
  Label; im Konzept ist sie ein durchgehendes Band aus etwa 25 Pixel hohen
  Grundlinienzeilen mit geteilten Haarlinien, der Wert rechts, das Delta als
  getönter Chip. Modulüberschriften waren zu gedämpftem Fließtext geworden,
  Faltvorschauen zu Pillen, und die Slot-Erhebung war invertiert — die Zeilen
  lagen *in* der Karte statt darauf. Die Analysetabellen waren vollständig
  linksbündig, sodass jede DPS-Spalte sich wie Prosa las. Der Bereichswähler des
  Tausch-Fensters bestand aus zwei massiven Akzentblöcken, und seine
  Prozentbalken übergossen die ganze Zelle, statt als 3-Pixel-Messstrich unter
  der Zahl zu stehen. Das Dock war 43 Pixel breiter als gezeichnet, zeigte acht
  dauerhaft umrandete Gruppenknöpfe, die das Konzept nur beim Überfahren
  hervorhebt, und sein minimierter Streifen schnitt auf einem 390 Pixel breiten
  Telefon die letzten beiden Werte ab. Zwei Regeln haben das davor bewahrt, eine
  Verschlechterung zu werden: Alle Werte stehen in absoluten Pixeln, umgerechnet
  aus der 13-Pixel-Grundschrift des Entwurfs, weil die App auf 15 läuft — die
  Grundschrift selbst bleibt unangetastet. Und jede Regel unterhalb von 48 Pixeln
  gilt nur für Mauszeiger, damit die Tippflächen auf Touch erhalten bleiben.
- **Die Perzentil-Balken der Einordnung waren auf jeder Bildschirmbreite 39
  Pixel lang.** Die Kette: die Shell deckelt bei 1280 Pixeln, die Masthead-Hälfte
  nimmt davon 604, die Karte zieht Polsterung und den 210 Pixel breiten Radar ab,
  die zweispaltige Liste halbiert den Rest, und Label plus Wert plus Spalten
  belegen 124 Pixel. Unterhalb von 1124 Pixeln Fensterbreite wurde der Rest
  negativ und die Zeile lief über. Die vorhandene Sicherung maß die Fensterbreite
  — die Karte wird aber nie so breit wie das Fenster, also griff sie nie. Die
  Karte ist jetzt ihr eigener Maßstab: eine Balkenspalte als Standard, zwei erst,
  wenn die Karte selbst breit genug dafür ist. Das ergibt 228 Pixel ablesbare
  Balkenlänge statt 39.

## [0.82.5] - 2026-09-06

### Fixed

- **Die Schiffsseite steht jetzt in der Blockreihenfolge des Konzepts.** Das
  Konzept zeichnet genau fünf Blöcke und schließt mit dem Dock — Krümelzeile,
  Masthead, KPI-Leiste, Missionsleiste, die beiden Spalten, dann das Dock. Die
  Seite hatte zehn, und die zusätzlichen waren keine Ergänzung obendrauf,
  sondern die ältere vertikale Seite, in die die Konzeptregionen einsortiert
  worden waren. Der 3D-Livery-Betrachter und die Beschreibungskarte standen
  zwischen Masthead und KPI-Leiste und schoben damit das einzige Element, das
  dauerhaft sichtbar bleiben muss, rund neunhundert Pixel nach unten: Die
  KPI-Leiste ist die Ausgabe der Konzept-Schleife — Linse wählen, Zahlen sich
  bewegen sehen — und sie beginnt erst an ihrer eigenen Position zu kleben. Sie
  ist jetzt der dritte Block. Das Energie-Dock stand zwischen Missionsleiste
  und Spalten; da es klebend positioniert ist, behält es seinen Platz im Fluss,
  wo immer es steht, und dieser Platz war dort ein dockhohes Loch mitten auf
  der Seite. Es schließt die Seite jetzt ab, wie im Konzept, und klebt dabei
  unverändert. Alles, was diese App über das Konzept hinaus zeigt, bleibt
  erhalten und behält seine Reihenfolge — es liegt nur unter dem Skelett statt
  darin. Gelöscht wurde nichts. Dazu die erste Zusicherung überhaupt auf die
  Blockreihenfolge: bisher konnte sie von fünf auf zehn wachsen, ohne dass ein
  einziger Test rot wurde.

## [0.82.4] - 2026-09-06

### Fixed

- **Die Starscape-Werbung lag auf dem Feedback-Knopf.** Beide beanspruchten
  dieselbe Ecke unten rechts: die 56px-Scheibe des Feedback-Knopfs deckte die
  Fußzeile der Werbekarte zu, und die Karte legte sich über den Knopf, den man
  genau dann braucht, wenn etwas komisch aussieht. Die Karte steht jetzt
  **links neben** dem Knopf, mit bündiger Unterkante, und der Knopf bleibt exakt
  dort, wo er war — er ist der Ankerpunkt, den alle kennen.
  Der Abstand ist keine geratene Zahl, sondern die tatsächliche Größe des
  Knopfs (`--sc-fab-lane` = Randabstand + Durchmesser, neu in `styles.scss`):
  Wird der Knopf größer oder rückt er weiter in die Ecke, rückt die Karte
  automatisch mit, statt die Überlappung still wieder herzustellen.

## [0.82.3] - 2026-09-06

### Changed

- **Die Roadmap-Bildchen auf der Patch-Uebersicht sind doppelt so gross.** Sie
  waren 48x30 Pixel und damit kleiner als jedes Tippziel auf der Seite; jetzt
  sind es 96x60 (Telefon 84x52), und der Streifen darf dafuer in eine zweite
  Reihe umbrechen. Wie viele hineinpassen, kommt weiterhin aus der gemessenen
  Breite — das "..." sitzt jetzt garantiert in der letzten Zeile und kann nicht
  mehr abgeschnitten werden. Klick, Mittelklick und Strg-Klick auf ein Bildchen
  oeffnen unveraendert genau diesen Roadmap-Eintrag.
- **Die Notiz-Zahl ist aus der Uebersicht verschwunden.** Sie stand als eigene
  Spalte samt Chip in jeder Zeile und kostete Platz, den jetzt die Bildchen
  bekommen; die Karte hat dadurch eine Spalte weniger.

## [0.82.2] - 2026-09-06

### Changed

- **Ein geöffnetes Thema im Feedback-Panel fängt jetzt beim Lesen an.** Über dem
  ersten Beitrag standen zwei Zeilen Rahmenwerk — Profil, Art, Zeitstempel, dann
  Flugbahn, Staffelstab und Chips —, die beide nur wiederholten, was auf der
  gerade angetippten Karte im Stream schon stand, und den ersten Satz des Themas
  unter die Falz geschoben haben. Beide Zeilen sind raus: erster Beitrag,
  letzter Beitrag, Eingabefeld. Das Einzige, was dort **nicht** doppelt war —
  der Link auf den PR bzw. das Issue —, ist ins „⋯"-Menü umgezogen und damit
  weiterhin erreichbar.
- **Das Antwortfeld eines Themas nennt das Thema.** Der Platzhalter heißt nicht
  mehr allgemein „Antwort schreiben…", sondern „Antwort zu #211 — ‚…'" mit
  Nummer und (gekürztem) Titel des offenen Themas, damit sichtbar bleibt, wo die
  Nachricht landet. Derselbe Text ist das `aria-label` des Feldes.
- **Die Eingabe kostet nur noch halb so viel Fläche.** Sie hatte drei Bänder für
  alles, was nicht Schreiben ist: eine Entwurfszeile **über** dem Feld, ein Band
  aus 72-px-Miniaturen darunter und eine Zeile, in der nur der Senden-Knopf
  stand. Jetzt ist es eine Zeile: Anhänge links, Entwurfsstand und Senden
  rechts. Die Anhänge-Chips sind dort halb so groß (36 px statt 72 — im Thread,
  im Autoren-Kanal und in der Workflow-Ansicht bleiben sie unverändert groß),
  der Kasten hat weniger Innenabstand, und in der klebenden Leiste des Themas
  sowie im „Neues Thema"-Blatt zeichnet er keinen zweiten Rahmen mehr — die
  Trennlinie der Leiste ist die Abgrenzung. Das Feld selbst öffnet unverändert
  mit drei Zeilen und wächst mit dem Text nach oben mit.

## [0.82.1] - 2026-09-06

### Fixed

- **Der Kopfbereich der Schiffsseite liest sich jetzt wie eine Codex-Kachel.**
  Hersteller und Rolle standen als gesperrte Grossbuchstaben oben ueber der
  Kunst, darunter der Name in drei Zeilen — waehrend dasselbe Schiff in der
  Codex-Uebersicht eine schmale Zeile "AEGIS DYNAMICS · ABFANGJÄGER" mit dem
  Namen kompakt darunter bekommt. Beides sitzt nun unten auf der Buehne, in
  derselben Typografie wie dort, und die Rolle wird nur noch einmal genannt.
- **Die Aktionsknoepfe fuellten den halben Kopfbereich.** Sie trugen die
  48-Pixel-Mindesthoehe fuer Fingertipps auch am Schreibtisch, wo vier deutsche
  Beschriftungen dadurch untereinander brachen. Mit Maus sind sie jetzt 30
  Pixel hoch und passen in eine Zeile; auf Touch-Geraeten bleibt das volle
  Ziel erhalten. Der Kopfbereich ist damit wieder rund 270 statt 550 Pixel hoch.
- **Chips und Knoepfe stehen wieder rechts, die Angaben am unteren Rand.**

## [0.82.0] - 2026-09-06

### Changed

- **Die Web-App trägt jetzt das Icon der Desktop-App — in jeder Größe.** Der
  SVG-Master war zwar schon identisch mit der App, aber für alles unter 64 px
  (Browser-Tab, Favicon, Header-Logo, Boot-Splash, Browser-Erweiterung, iOS-Kachel)
  wurde eine eigene „compact"-Variante mit harten Orbit-Ringen und einem Brain-Glyph
  gezeichnet. Im Tab sah die Web-App damit aus wie ein anderes Produkt als die App
  in der Taskleiste. Diese Neuzeichnung ist weg: Jede Größe wird direkt aus dem
  Original gerendert, so wie es die Desktop-App für ihr Taskleisten-Icon auch tut.
- **Data Uploader und Starscape sind jetzt das unveränderte Original plus ein
  Abzeichen.** Bisher wurden für die beiden Kern und Akkretionsscheibe ausgetauscht
  (Nova bzw. Datenstrom, aufgebrochene Orbits) — die Icons waren Cousins, keine
  Geschwister. Jetzt bleibt die Basis Pixel für Pixel das App-Icon, und über dem
  Kern liegt ein Abzeichen: ein nach oben zeigender Pfeil für den Uploader, ein
  Bildschirm für Starscape. Beide sind für 16–64 px in einer kräftigeren Fassung
  gezeichnet, damit sie in der Taskleiste lesbar bleiben; das Tray-Tier behält den
  hellen Rand, der auf dunklen Taskleisten die Silhouette trägt.
- `scc-mark-compact.svg`, `starscape-mark-compact.svg` und `uploader-mark-compact.svg`
  sind entfernt; `scc-mark.svg` (das Original) ersetzt sie überall. Der Generator
  kann mit `--sheet=<pfad>` nur das Referenzblatt rendern, ohne die Raster im Baum
  anzufassen — die Schleife zum Entwerfen eines Abzeichens.
- **Data Uploader 0.28.0 und Starscape 0.9.0** werden mit diesen Icons neu gebaut.
  Seit dem Icon-Umbau am 5. September gab es kein neues Starscape-Release — der
  Auto-Updater hatte schlicht nichts Neueres als 0.8.0 anzubieten. 0.28.0 nimmt
  außerdem den bislang nur im Quelltext gelandeten Uploader-Fix 0.27.1 mit (Livery-
  Manifest nur für Schiffe mit Material).

## [0.81.4] - 2026-09-06

### Changed

- **Die Patch-Karte hat ihren Platz an Text verschenkt, den niemand braucht.**
  Die Roadmap-Zahl stand zweimal auf derselben Karte — einmal in der leisen
  Faktenzeile, einmal als Chip rechts daneben — und neben den Roadmap-Bildchen
  lief eine Namensliste mit, die den Streifen abschnitt, bevor er anfangen
  konnte. Beide Doppelungen und die Namensliste sind raus; die Namen leben als
  `aria-label` der Links weiter, sind für Screenreader also unverändert da.
  Der frei gewordene Platz gehört jetzt den Bildchen: der Streifen füllt sich
  mit so vielen Roadmap-Icons, wie die **gemessene** Breite hergibt (Deckel bei
  12), und schließt mit einem „…" ab — auf dem Handy entsprechend weniger,
  ohne fest verdrahtete Zahl.

### Fixed

- **Ein Klick auf ein Roadmap-Bildchen landete nur irgendwo im Dossier.** Jedes
  Bildchen ist jetzt ein echter Anker auf genau seinen Eintrag
  (`/news/patches/<version>?focus=<id>`): das Dossier öffnet ihn aufgeklappt,
  scrollt hin und hebt ihn kurz hervor. Das abschließende „…" führt zum ersten
  Eintrag, der nicht mehr in den Streifen gepasst hat. Weil es Anker sind,
  funktionieren Mittelklick und Strg/⌘-Klick wie überall sonst im Browser.

## [0.81.3] - 2026-09-06

### Changed

- **Die Tür zur Fortschritt-Seite trug ein Emoji.** Der Einstieg in die
  Feedback-Statistik war ein 📊 aus der Systemschrift: eine fremde Farbpalette
  mitten in einer Leiste aus Strichglyphen, und weil ein Emoji seine eigenen
  Farben mitbringt, hat es Hover und Fokus des Buttons schlicht ignoriert. An
  seiner Stelle steht jetzt ein Pfad im Hausstil — dasselbe Idiom wie die
  Codex-Kategorien und die Flight-Path-Stationen (24×24, `fill: none`,
  `stroke: currentColor`, Strichstärke 2.2, runde Enden): eine Achse mit drei
  ansteigenden Balken, bei 18 px noch als Diagramm lesbar. Weil die Glyphe
  `currentColor` erbt, nimmt sie Hover- und Fokusfarbe des Buttons mit; die
  Fortschritt-Seite trägt dieselbe Marke im Kopf, damit Tür und Raum
  zusammenpassen. Label, Tooltip und Accessible Name sind unverändert, es
  kommen also keine neuen Übersetzungsschlüssel dazu.

## [0.81.2] - 2026-09-06

### Fixed

- **Auf der Schiffsseite lagen die Fakten-Chips hinter den Aktionsknöpfen.** Die
  beiden Reihen hingen an festen Abständen vom unteren Rand der Bühne — 56 px für
  die Chips, 10 px für die Knöpfe — während ein Knopf 48 px hoch ist. Schon
  einzeilig überlappte das um 2 px, und weil die vier Knöpfe auf breiten Bildschirmen
  in zwei Zeilen umbrechen, verschwand "Abfangjäger · 1 Crew · Kein Laderaum"
  komplett dahinter. Beide Reihen teilen sich jetzt einen Fußblock, der nach unten
  wächst, und die Bühne wächst mit, statt den Überhang abzuschneiden.
- **Das Energie-Dock klebte nie.** Es sollte beim Scrollen am unteren Rand stehen
  bleiben, aber der Kleber saß auf dem inneren Kasten — und der ist exakt so hoch
  wie das Dock selbst, hat also keinen Weg, auf dem er kleben könnte. Jetzt klebt
  die Hülle, die die ganze Seitenhöhe zur Verfügung hat.

### Added

- **Das Energie-Dock kann jetzt auch im Seitenfluss stehen.** Der Positionswähler
  im Dock-Kopf hatte drei Knöpfe, die nur die waagerechte Ausrichtung änderten. Er
  hat jetzt vier und sagt auch, was sie tun: unten links, unten mittig, unten rechts
  — oder im Seitenfluss, wo das Dock nicht mehr schwebt, sondern als normale Karte
  in voller Spaltenbreite mitläuft. Die Wahl wird weiterhin pro Nutzer gemerkt, und
  eine ältere gespeicherte Einstellung bleibt gültig.

## [0.81.1] - 2026-09-06

### Fixed

- **The mobile gate stops reporting GREEN for pages it never rendered.** The app
  is a login wall, but eight of the ten routes the gate walked without a session
  — the ship page, the codex, the hangar, the news and patch pages — sit behind
  that wall. They did not fail: they quietly became the login form, which passes
  every check. A full run printed "40 page audits · 0 blocking findings · GREEN"
  where 32 of those audits were four devices looking at the same login page, so
  a broken ship page could ship green. The gate now reads where it actually
  landed **before** measuring, refuses to file login-page findings under another
  route's name, and fails the run instead. The gated routes moved to the
  signed-in pass, which no longer skips tablets. A run without test credentials
  says so in the verdict — "GREEN for the 2 route(s) audited — 9 route(s) went
  UNCHECKED" — rather than reading as a clean bill of health.

## [0.81.0] - 2026-09-06

### Added

- **The feedback button can be switched off.** It sits in the bottom-right
  corner of every page and there was no way to move it out of the way.
  Settings → Eingabe now carries a "Feedback-Button anzeigen" switch. It is an
  opt-out: the default is on, an unreadable or cleared browser storage falls
  back to on, and the card that switches it off is also the way back — the
  launcher is how you tell us the app is broken, so it must not be able to
  disappear by accident. Switching it off also hides replies and questions from
  the team, and the setting says so.
- **The "Spielbar" chip hands out the Companion desktop app.** The header chip
  answers the question you open the app for, and the moment it says the verse is
  up is the moment you go and play — so its panel now also offers the Windows
  installer, always the newest build. It is not shown on a device that cannot
  install a desktop application at all.

## [0.80.5] - 2026-09-06

### Changed

- **Looking at a ship in 3D no longer talks to Google.** The viewer used to
  fetch its mesh decoder from Google's CDN on every model load, which meant no
  3D at all on networks that block `gstatic.com` — corporate proxies, AV web
  filters, privacy extensions — and a request to a third party for everyone
  else. Hulls have been exported in a format whose decoder ships with the app
  since July, so the exception is gone from the security policy, and a check
  now keeps it from creeping back. (#305)

## [0.80.4] - 2026-09-06

### Fixed

- **The 3D-livery build stops spending hours on ships that have no livery.**
  The build manifest admitted any entity with a hull mesh — wrecks, salvageable
  debris, test entities — because the flag it gated on was true for anything
  that resolved a hull at all. One whole-catalog run took 11 h 20 m over 309
  entries and produced models for 21 ships. A ship now has to resolve an actual
  material to enter the manifest, which is the same rule the exporter itself
  applies, and the run ends with a verdict: how many ships wrote a model, how
  many wrote none, and why — grouped, instead of one warning per skin scrolled
  off the top of an overnight run. (#512)

## [0.80.3] - 2026-09-06

### Changed

- **The ship page now reads the way Mollywator's concept draws it.** A pass
  over the live page against every screen of the concept turned up the places
  where the page had drifted: the Einordnung's radar spokes moved around as
  the ranking changed, so a shape could not be compared between two ships —
  each axis now keeps its own spoke and only the bar list sorts. The card
  itself is the concept's two columns, radar beside bars, with the profile
  chips over the bars and the note that the Einordnung keeps its own three
  profiles regardless of the mission lens.
- **A gun mounted through a gimbal is shown as the weapon it is.** It used to
  appear under the mount as a bare name with its port; it now carries its
  maker, grade, damage channel and its own numbers, with the group total
  beside it — three gimbals holding one gun each read as three guns.
- **Module rows lead with the group, not with one item.** The figure on the
  right of a row is what the whole run adds up to and matches the number the
  folded block shows; the per-item values stay on the line underneath. Weapons
  headline sustained DPS rather than a raw alpha sum, identical occupants fold
  together, and the module blocks are named the way the concept names them.
- **The mission lens no longer hides modules or blocks the travel profile.**
  Countermeasures and structure stay visible under every lens, and Reisen is
  selectable on ships without a quantum drive.

### Fixed

- **The change chip under a headline figure shows the change, not a
  percentage.** It reads "+81" or "−225" in the cell's own scale, with the
  percentage kept as the tooltip, and a change too small to show is no longer
  rounded up into a visible "+0".
- **Swapping a shield, cooler or thruster shows columns that have values.**
  The picker used to open on the weapon column set for every port, so a shield
  swap was a table of dashes; the column menu, the table and the footer now
  agree with each other, and picking one column no longer wipes the rest. On a
  phone the three columns shown are the ones that port actually has.

## [0.80.2] - 2026-09-06

### Changed

- **The mobile gate can now audit the feedback panels it used to be blind to.**
  It walked public routes only, so the admin feedback board and the viewer
  panel — both full-bleed sheets on a phone — were never measured and the gate
  could report GREEN without ever having seen them. An opt-in `--auth` pass
  signs a test account in through the app's own login form and audits the
  role-gated routes plus the panel itself. Credentials come from the
  environment, never from the repository. (#516)

## [0.80.1] - 2026-09-06

### Fixed

- **On a phone, "Ansehen" in the feedback panel now actually shows the page.**
  Both feedback panels are full-bleed sheets below 720px, so following a deep
  link routed the app underneath while the sheet kept covering it — nothing
  appeared to happen until you minimized by hand. The panel now steps aside by
  itself. Docked above 720px nothing changes, and a Ctrl/⌘/middle click still
  opens a new tab without disturbing this one. (#517)

## [0.80.0] - 2026-09-06

### Changed

- **A patch's stability now reads the way every chart reads: taller is better.**
  Every measurement behind the indicator counts bad news, so the tallest bars
  used to be the worst patches. Each patch now starts at 100 % and only bad news
  subtracts, and the colour is a traffic light — green, amber, red — instead of
  five shades nobody could tell apart. Every patch that has shipped carries the
  figure as a ring in the corner of its card and at the top of its dossier.
- **Searching the patch history returns what it found, not where it found it.**
  A query used to leave you with the same patch cards and a hit count, so you
  still had to open a patch and search again. It now shows the roadmap items and
  the release-note lines themselves, grouped by patch, pictures included — and a
  roadmap item links straight to RSI's own entry for it, already opened. The
  search also understands both spellings: `armour` finds `Armor`, `manoeuvre`
  finds `maneuver`. The field stays pinned to the top while you read the
  results, and the timeline and stability chart step aside while you search.
- **Every card in the patch list lines up.** The columns used to grow with a
  patch's importance, which moved the status word and the version number
  sideways from one row to the next. Status labels are all one width, version
  numbers all start in the same place, and the coming patch and the replaced one
  are the same height.
- **The patch cards, sections and search results arrive rather than appear**, and
  a placeholder holds their shape while the feed loads.
- **A feedback topic is titled by what it asks for**, not by its first 96
  characters, and the sign-off is three controls in the card instead of a box of
  four. The compose box opens at three rows and grows with the text.
- **The feedback progress view answers what changed since last week.**

### Fixed

- **"When is the next one" stopped writing over itself.** Every marker on the
  cycle axis was captioned at its own point on the line, so two events a few
  days apart overlapped — which, on a patch with a hotfix, they always were. At
  most three milestones are named now, in a row under the axis that cannot
  collide at any width; "today" keeps its name on the rail, and every other
  marker keeps its dot and is spelled out in the fact lines.
- **An unattended Data Uploader start closes itself again when there is nothing
  to do.**

- **4.9 shows a stability rating again — and so does every patch before it.**
  The daily sampler first saw 4.9 ten days after 4.10 had replaced it, and that
  single late reading was enough to make the app report "not enough data" for a
  patch it had complete figures for. A patch that has been replaced now always
  reads its final state. All twelve recorded patches resolve.
- **The build status on Verse News and the patch board agree.** The card dated
  the next patch from whatever build sat in the PTU — routinely a point release
  — while the board dated it from the live line, so the two pages named dates
  days apart for the same patch, one counting in days and the other in weeks.
  One place works the date out now, and every surface renders it.
- **"How do I prepare?" is always answerable.** The section only existed when
  RSI happened to publish a build-info block, so it was missing from exactly the
  patches where it was needed. Advice that holds for every patch now sits under
  whatever RSI wrote about the build in hand.
- **Jumping to a section in a patch dossier lands on it.** The last section
  could not reach the top of the panel, and a smooth scroll among four
  identical headings left you guessing which one had moved — there is room to
  scroll now, and the section you picked lights up as you arrive.
- **The explanation behind the (i) no longer covers what it explains.** It opens
  upwards and to the right, and only flips when it would otherwise be cut off.

## [0.79.2] - 2026-09-06

### Changed

- **Withdrawing the preferences consent now really clears what the app stored.**
  Four keys from the retired admin-feedback surface — the view switch, the
  run's tick-off map and its two lenses — stopped being read in the 2026-09-04
  rethink but were never registered as preference keys, so they survived a
  consent withdrawal and sat in the browser forever. The panel now drops them
  on load, regardless of consent, and a decline clears them for anyone who
  never opens the panel again. (#518)

## [0.79.1] - 2026-09-05

### Fixed

- **The ship page no longer freezes while it works out where a hull stands.**
  Scoring the whole fleet for the Einordnung ran as one uninterrupted pass and
  the tab stopped answering for about a minute on every visit. The scoring now
  hands the browser back control as it goes, starts only once the page itself
  has loaded, and stops trying to cache a result too large to store. What the
  card shows is unchanged.

## [0.79.0] - 2026-09-05

### Changed

- **The ship page is a loadout planner now, built to Mollywator's concept.**
  The page splits in two down the middle: the ship's portrait beside its
  standing in the fleet, and below that Loadout beside Analyse. Six headline
  figures stick under the header while you scroll and carry the difference your
  changes made, not just the value. A module you fold keeps a readable line of
  what is fitted and what it contributes, and loses only the controls. The
  mission lens sorts and folds, it never takes a module away, and a mission the
  hull cannot fly says why instead of disappearing.
- **A ship now knows where it stands.** The masthead's right half ranks the hull
  against the fleet on six axes per profile — combat, defence, transport — with
  the median drawn beside it. It describes a position; it never hands out a
  score to maximise. An axis the fleet cannot be ranked on is left out of the
  shape and named, rather than drawn at a number nobody has.
- **Swapping a component is a comparison, not a list.** The picker opens as a
  centred window with the page still visible around it, lists every value the
  files carry for each candidate, and sorts and filters from the column heads —
  the pattern every table in the app can now adopt. Values read against what is
  fitted, switchable to the factory part.
- **A dash means something specific.** A value the game files do not carry is
  disclosed as a gap and never filled with a zero or an estimate. The cargo chip
  says which kind of nothing it is: a hull with no hold, or a hold the files
  never size — the Nomad's open bed is the second, and saying "no cargo hold"
  about it was wrong.

### Added

- **An energy dock.** A small dock at the bottom edge — position and minimised
  state are yours — showing what the reactor funds, what each of the eight
  system groups draws, and what that costs in heat and signature. Cutting a
  group's power is one click on its icon, and every figure explains in a tooltip
  what moves it. Its numbers come from the game archive, so it stays honest
  about what it cannot know.
- **A weapon's full data sheet.** The ⓘ on a weapon opens every value the P4K
  actually carries, grouped by where it comes from, with the ones that genuinely
  do not exist marked as such.

### Fixed

- **The extractor reaches data it had been walking past.** Per-item power draw,
  cooling, EM and IR signatures, reactor output, hull hitpoints and mass, armour
  hitpoints and cargo capacity are all in the archive; the extract flattened one
  level and never descended into the lists that hold them. Verified against the
  live 4.9.0 archive: Nomad 9 800 hull HP and 2 200 armour, Gladius 6 110,
  Freelancer 34 900, Cutlass 46 SCU, Carrack 456, Hammerhead 25 740 armour.
  The catalogue serves these once a fresh upload lands.

## [0.78.0] - 2026-09-05

### Changed

- **The admin feedback panel is one stream now, ordered by whose turn it is.**
  Übersicht, Abarbeiten and Fortschritt were three views of one pile, and the
  difference between the first two was small enough that neither got used
  properly. They are gone. What is left is a single scroll in three bands —
  **Du bist dran** (every question the routine asked, every sign-off, every
  user topic still waiting for its release), **Läuft** (the routine's pile and
  the questions parked at a user), and **Geliefert** (finished work by day,
  the last day on top). The first card of the first band opens with its action
  already in reach: the answer box, ✓ Abnehmen, or Für die Routine freigeben.
  Acting on it collapses it and the next one rises.
- **Status reads as a place on a path, not as a pile of pills.** A topic's row
  carries a four-station flight path — Eingang · In Arbeit · Geliefert ·
  Abgenommen — with an endcap where it branched off (issue, nicht umgesetzt,
  verworfen), a loop mark for a topic that was sent back after shipping, and
  the baton in words next to it. All thirteen states the old pill row spelled
  out stay distinguishable; they are just readable at a glance now.
- **Opening a topic takes the whole panel.** Reading a conversation in an
  inline fold meant reading it through a slot. A topic now opens as a sheet
  over the panel: the poster's first message, the newest message, and between
  them one "…" that reveals one more message per tap. Messages longer than
  three lines fold behind "Mehr anzeigen" so a wall of text cannot push the
  answer box off screen. The composer is glued to the bottom edge, with room
  to write, 72-px thumbnails and the page-capture tile.
- **Two controls at rest instead of a wall.** The chip rows — status, author,
  source, the Aktiv/Erledigt tabs, the view switch, alles auf/zu, the totals
  line — are replaced by a search field and one Filter button that opens a
  full-height sheet (Wer? · Wo steht es? · Bereich, rows ≥ 48 px so a thumb
  can hit them). Fortschritt is unchanged and sits behind a 📊 glyph.
- **Red now means what the rest of the app means by it.** It marks the admin's
  own avatar and exactly one primary action per card or sheet — nothing else.
  Avatars are initials tinted by role: admin red, collaborator light blue,
  everyone else grey-blue, so who wrote what is legible before the name is
  read. A routine message carries a plain "AI" label and no avatar at all; a
  topic says whether it is an *Auftrag* or *Nutzer-Feedback*.

### Added

- **"Was ist neu?" — the Geliefert band answers it.** Finished topics are
  grouped by the day they landed, newest day first, each row with the PR or
  issue behind it and a "▸ Ansehen" link straight into the part of the app the
  topic was about. Everything that finished since the last look wears a "neu"
  marker, so the board can be read as a delivery log instead of reloading the
  page and guessing. The old ship-cheer banner is gone; the confetti stays.
- **One-tap answers to the routine's questions.** When the routine ends a
  Rückfrage with a marked option line (`[[Erhalten|Zurücksetzen]]`, documented
  in `docs/feedback-routine.md`), the panel renders one button per option and
  a tap sends that word as the answer. Without the marker nothing changes —
  the text box is always there underneath.
- **The viewer's panel links into the app too.** A topic that was implemented
  now offers "Im App ansehen", and the shared composer's page capture is
  available to viewers and collaborators as well.

### Removed

- **The Abarbeiten run.** With the band as the queue and its order as the
  walk, the carousel's own machinery had nothing left to do: skip-with-lap,
  the local "Erledigt" tick-off, the swipe gestures, the progress rail and the
  Meine/Andere and Rückfragen/Abnahmen lenses went with it. Its four
  localStorage keys are no longer read.

## [0.77.0] - 2026-09-05

### Added

- **Jeder LIVE-Patch sagt jetzt, wie rund er läuft.** Bisher stand auf dem
  Patch-Board, *was* in einem Patch ist und *wann* der nächste kommt — nicht
  aber, wie er sich anfühlt, sobald man ihn spielt. Neu ist ein fünfstufiger
  Stabilitäts-Befund in der Sprache des mobiGlas-Schiffsstatus: von „Alle
  Systeme nominal" über „Systeme beeinträchtigt" bis „Kritisch". Er steht als
  Chip an der LIVE-Zeile, als Block im aufgeklappten Patch mit Tagesverlauf
  und den lautesten Community-Tickets, und als Säulenvergleich über alle
  Patches oben auf dem Board.
- **Der Befund ist ehrlich benannt, weil die Datenlage es erzwingt.** Das
  Issue Council ist hinter Login und Backer-Status verriegelt, und Reddits
  JSON-Endpunkte sind seit Mai 2026 für Server dicht — echte Community-Upvotes
  pro Bug sind darüber nicht zu bekommen. Was geht, sind CIGs eigene Flächen:
  die Kommentare unter den beiden LIVE-Threads auf Spectrum (Antworten pro Tag,
  Anteil und Stimmengewicht der Beiträge mit Issue-Council-Ticket), die
  ungeplanten Störungsminuten der RSI-Statusseite und die Anzahl offener
  Einträge in CIGs Known-Issues-Artikel. Der Indikator sagt das im UI dazu,
  statt eine Zahl zu zeigen, die mehr zu wissen vorgibt, als sie kann.
- **Die schlechteste Komponente bestimmt den Befund.** Ein Patch mit acht Tagen
  gestörter Server ist instabil, egal wie ruhig das Forum ist — und umgekehrt.
  Deshalb zählt das Maximum stärker als der Mittelwert. Die Zahl der Hotfixes
  fließt bewusst *nicht* ein: sie kann nur steigen und ist doppeldeutig (viele
  Hotfixes heißen „war kaputt" oder „wird schnell repariert"). Hotfixes sind
  Marker im Tagesverlauf, keine Punkte.
- **Ein junger Patch wird als solcher markiert.** In den ersten 14 Tagen — dort
  enden die Hotfix-Salven der letzten Patches — ist der Befund gestrichelt
  umrandet und der Verlauf schraffiert, mit „Tag X von 14" im Tooltip. Unter
  zwei Messpunkten oder zehn Antworten zeigt das Board gar keine Einstufung
  statt einer geratenen.
- Gefüttert wird das von einer täglichen Edge Function (`patch-stability-sample`,
  06:00 UTC via pg_cron), die ausschließlich öffentliche Daten spiegelt. Ihr
  Tagespfad ist ungeschützt und selbstgedrosselt; Backfill und erzwungener Lauf
  verlangen den Service-Role-Schlüssel.

## [0.76.0] - 2026-09-05

### Changed

- **Every SC Companion product now has its own icon, and all of them are
  visibly the same family.** Until now the web app, the Data Uploader and
  Starscape shipped the *identical* SCC monogram, so a taskbar full of SCC
  windows gave you no way to tell which one you were about to click — while
  the PWA install icon, the Safari pinned-tab icon and the entire browser
  extension were still on a third, long-retired mark ("Verse Compass"). The
  desktop app's brain-nebula artwork is now the master for all of them:
  `public/icons/brand/scc-mark.svg`, vendored byte-for-byte from that repo.
  Starscape and the Data Uploader are the *same drawing* with two surgical
  swaps — Starscape's core becomes a four-point nova and its accretion disk a
  single wide planetary ring; the Uploader's core becomes an ascending data
  stream and its orbits break open where that stream exits. Same palette, same
  nebula, same star field.
- **Colour is deliberately not what tells the products apart.** The desktop
  app's tray already uses hue to encode *state* — active, notification, error
  — so a red icon there has to mean "something is wrong", never "this is the
  uploader". Identity is carried by shape alone. That constraint drove the
  glyph choice: measured at 16 px against the master's soft core, a
  crescent-lit planet collapsed into the same blob and a framed "vista"
  rectangle turned to mush, so both were dropped in favour of the nova, which
  stays unambiguous down to a 16 px tray slot.
- **Each mark now has three size tiers instead of one drawing stretched
  across all of them.** The full artwork keeps its Gaussian blur above 128 px;
  a redrawn compact tier (no blur — it dissolves — with a bolder ring and a
  larger glyph) serves 16–64 px; and a tray tier keeps the dark disc but adds
  a bright rim, so the disc carries the silhouette on a light taskbar and the
  rim carries it on a dark one. That last one matters: a bare `#0d2635` disc on
  a dark Windows taskbar is invisible, which is exactly why a tray icon can read
  as missing. The tray geometry is the desktop app's own, so all four products'
  tray icons are built the same way — with the nova and the data stream drawn
  larger than the master's core, which at 16 px would otherwise collapse all
  three into the same dot.

### Added

- **One generator for every brand raster** (`npm run gen:brand-icons`). The
  repo previously had a single generator — the Data Uploader's — and nine
  orphaned binaries with no source and no reproducible build:
  `public/favicon.ico`, both PWA PNGs, all four browser-extension PNGs and
  Starscape's `.ico`. All of them now derive from the master SVG.
  `npm run check:brand-icons` runs in `prebuild`, so a hand-edited or stale
  artifact fails the build instead of shipping — including the two places
  that need the mark as literal markup (the boot splash and the uploader's
  header), which used to be hand-copied duplicates that nothing kept in sync.

### Fixed

- **The site had no working link preview and no working iOS home-screen
  icon.** `og:image`, `twitter:image` and `apple-touch-icon` all pointed at an
  SVG; X, Facebook and iOS Safari silently ignore SVG in all three positions.
  They now point at a generated 1200×630 PNG card and a 180×180 opaque
  raster, and the Twitter card is `summary_large_image`.
- **Brand assets under `/icons/` were cached forever.** The `ngsw-config.json`
  glob `/*.(svg|png|…)` matches root-level files only, so nothing under
  `/icons/` belonged to any asset group: the files are copied unhashed, so an
  overwritten icon could be served stale by the CDN and every browser cache
  indefinitely. `/icons/**` is now in the assets group, and the replacement
  marks were given new filenames rather than overwriting the old ones.
- **`manifest.webmanifest` declared ICO sizes the file did not have** (it
  claimed 64/32/24/16 while the ICO held 16/32/48). The generated ICO now
  really carries all seven Windows sizes, and the manifest says so.

## [0.75.1] - 2026-09-05

### Fixed

- **Data Uploader: der 3D-Livery-Cache überlebt das Aufräumen**
  (data-uploader 0.25.3). Nach einem bestätigten Upload löschte der Purge
  jeden Ordner unter `.sc-companion-extracts` — auch `skins-<Version>`, den
  Cache mit den gebauten glbs. Das ist aber kein wiederherstellbares
  Nebenprodukt wie das Extrakt: neu extrahieren dauert Minuten, alle Schiffe
  neu bauen elf Stunden, und der Cache ist das Einzige, woran `--skip-existing`
  anknüpfen kann. Weil er außerdem per Design keinen `_uploaded.json`-Marker
  trägt (der Upload-Zustand liegt pro Schiff in `<Schiff>/.uploaded`), hätte
  ihn einen Tag später ohnehin die Alters-Regel des Startup-Sweeps geholt —
  dieselbe Regel, die in 0.74.1 schon das pausierte Extrakt gefressen hat. Der
  Cache wird jetzt nur noch beim Patch-Wechsel freigegeben, und nur von der
  einen Stelle, die weiß, welcher Patch aktuell ist.
- **Data Uploader: Schiffe ohne baubare Livery sind kein Fehler mehr.** Ein
  Katalog-Lauf endete mit „21 / 309" — gelesen als 288 fehlgeschlagene
  Schiffe. Tatsächlich hatten die 288 schlicht kein einziges glb: das
  Build-Manifest nimmt jedes Schiff auf, bei dem irgendein Paint ein Material
  hat, was viel weiter greift als „am Ende kommt ein Modell heraus", weshalb
  auch Trümmer-Entitäten darin landen. Für so ein Schiff ist die Objektliste
  leer, und eine leere Liste beantwortet `ingest-skins` mit einem 400 — jedes
  Mal als gescheitertes Schiff verbucht. Solche Schiffe werden jetzt als
  erledigt gezählt und markiert, statt eine Anfrage zu stellen, die nur
  scheitern kann.
- **Data Uploader: die Upload-Phase zeigt Fortschritt, endet sichtbar und
  protokolliert ihre Fehler.** Sie war ein einziges undurchsichtiges Warten:
  die Karte behielt die Zahlen der Bau-Phase, der Balken stand, und am Ende
  fror sie auf genau diesem Bild ein — inklusive einer Restzeit, die aus zwei
  Messpunkten über die ganze Phase entstanden war. Eine fertige Ausführung war
  von einer hängenden nicht zu unterscheiden. Jetzt meldet jedes Schiff seinen
  Fortschritt, und die Karte wird auf einen Endzustand gemalt, bevor die Uhr
  stehen bleibt. Die Fehlerpfade sagten außerdem nirgends etwas — die
  Statuszeile verwies auf ein Protokoll, in das nie jemand schrieb. Sie melden
  jetzt an die Oberfläche und in `main.log`, mit einer Zusammenfassung pro
  Lauf.

## [0.75.0] - 2026-09-05

### Added

- **Verse News: die Patch-Notes-Seite ist ein Zeitstapel mit Dossier.** Statt
  gestapelter Bänder führt `/news/patches` jetzt eine strikt monotone Achse:
  der nächste Patch, der laufende als Hero, der abgelöste, ältere gefaltet.
  Jede Karte öffnet ein Dossier mit Inhaltsverzeichnis und vier Abschnitten,
  die nach ihrer Frage benannt sind — wie bereite ich mich vor, was steckt
  drin, haben sie … gefixt, wann kommt der nächste. Deren Reihenfolge folgt
  dem Zustand des Patches: solange er nicht draußen ist, führen die Fragen
  nach vorn (wann kommt er, wie bereite ich mich vor); sobald er gelandet ist,
  führen Inhalt und Fix-Suche, und die Vorbereitung rutscht ans Ende. Zwei
  Überschriften wechseln mit der Zeitform mit: ein noch nicht erschienener
  Patch fragt „Wann kommt dieser Patch?", ein abgelöster „Was kam danach?".
  Eine Suche vom Board trägt ihre Anfrage ins Dossier und stellt die
  Trefferliste voran. Die Zyklus-Achse misst die reale Lage gegen den üblichen
  Takt vom selben Anker aus — gedämpfter Balken für den Takt, aktiver für das,
  was wirklich geschah, bernstein für den Überstand. Ein nur angekündigter
  Patch hat nichts zu zeichnen und antwortet stattdessen in Worten: geplantes
  Quartal, der aus dem Takt projizierte Live-Termin, und die zwei Mediane,
  auf denen das ruht.
- **Feedback: Seite aufnehmen und markieren, was man meint.** Ein Bericht kann
  die aktuelle Ansicht als Bild mitschicken, samt Markierungen darauf.
- **Feedback: Nutzer-Feedback wird im Abarbeiten-Lauf mit abgearbeitet** statt
  nur gesammelt.
- **Social: Kontosperre, geteilte Loadouts und ablaufende Freundschaftsanfragen**
  (Phase 1 des sozialen Ausbaus).
- **Auth: Rollenauswahl im Seitenthema, und eingeladene Nutzer vergeben ihr
  Passwort selbst.**
- **Codex: der Zonen-Held bleibt auch in der eingeklappten Leiste sichtbar.**
- **Rechtliches: die öffentlichen Seiten haben einen Weg zurück zur Startseite.**

### Changed

- **Hangar: der eigenständige Loadout-Editor entfällt, Sets werden im Codex
  bearbeitet** — ein Ort statt zwei für dieselbe Arbeit.
- **Codex: das „Live"-Abzeichen entfällt**; neuere Patches erscheinen ausgegraut,
  und die Umschaltung zeigt höchstens drei.
- **Starscape: Roadmap Roundup ist aus der Galerie und der App entfernt.**
- **Desktop-Downloads werden auf dem Telefon nicht mehr angeboten** — sie sind
  Windows-only und dort nutzlos.
- **Shell: die Rollenvorschau ist als erhöhter Zugriff gekennzeichnet.**
- **Feedback: eine Nachricht endet bei 2.000 Zeichen**, und ein überlanges Wort
  bricht die Ansicht nicht mehr auf.

### Fixed

- **Codex: Schiffs- und Komponentenseiten scrollen auf dem Telefon nicht mehr
  seitwärts.**
- **Codex: die AN-BORD-Figur bleibt auf der Leiste sichtbar, auch wenn das Set
  leer ist.**
- **Feedback: die Bildschirmaufnahme verliert die Artwork-Ebene nicht mehr.**
- **Datenbank: `is_suspended` wird definiert, bevor der erste Migrationsteil es
  benutzt.**
- **Data Uploader: der eingebettete Python-Download wird im Tag-Build
  wiederholt** statt beim ersten Fehlversuch aufzugeben (data-uploader 0.25.2).

## [0.74.1] - 2026-09-03

### Fixed

- **Data Uploader: "Upload fortsetzen" works again after the app was closed,
  updated or killed** (data-uploader 0.25.1). On the newest build the button
  did nothing: the log showed five `resume requested` lines within fifteen
  minutes and not one line after any of them. The resume path went through
  the same start routine as a fresh upload, and that routine returns silently
  without an extraction result in memory — a value only a *finished
  extraction* ever sets, so every restart wiped it. The durable job file
  already knows the extract's directory and channel/version, and the extract's
  own `manifest.json` knows the rest, so a resume now rebuilds the result from
  those two sources. When the extract itself is gone, the operator is told so
  in words ("verwerfen und neu extrahieren") instead of being left with a
  button that appears to hang. The tray's *Resume* takes the same path.
- **Data Uploader: the startup sweep no longer deletes the extract a paused
  upload is waiting to resume from.** The sweep reclaims marker-less extract
  dirs older than 24 h, and a paused job's dir goes untouched for exactly that
  long while the operator waits — on the next launch it was swept
  (`orphan scan: removed 2 … LIVE-4.9.0, skins-4.9.0`), which is why the
  interrupted 4.9.0 upload above could not have continued even with a working
  button. The sweep now honours the same keep-list the pre-extraction purge
  already did. Users with a job in that state today must discard it and
  extract once more; new jobs keep their data.

## [0.74.0] - 2026-09-03

### Changed

- **The Codex start page ends with the switcher — the "Im Versum" band is
  gone.** The third plane under "An Bord" and "Im Hangar" was a row of seven
  small pills, each in its own colour, sitting under a plain gap: it read as a
  filter bar that did not belong to the two planes above it, and four rounds of
  reshuffling the same seven entries never gave it an identity. Instead of a
  fourth attempt, the archive access moved to where its subject already is.
  "An Bord" now ends with one quiet line — *Archiv › Rüstung · Waffen ·
  Baupläne* — and "Im Hangar" with *Archiv › Schiffe · Komponenten · Waffen ·
  Baupläne*, each entry a real link that opens the archive pre-filtered to that
  family. Counts stay only where the archive already has an honest one (ships,
  components); the weapon and blueprint families are split between on-foot and
  ship, so a combined total would have lied. One accent per plane, no
  per-family colours, no glyph sample sheet.
- **Blueprints open pre-sorted by where they belong.** From "An Bord" the
  blueprint list shows FPS armour and FPS weapons; from "Im Hangar" it shows
  vehicle components and vehicle weapons. A small switch — *Alle · Zu Fuß ·
  Fahrzeug* — widens or narrows it, and the single-category filter still works
  inside the chosen group.
- **Keybindings moved into the terminal row** at the top of the page (next to
  the app download menu) — a reference tool, not an archive entry, so it no
  longer hangs off a content plane.

### Removed

- The "Auf dem Reißbrett" rail of announced ships on the Codex start page. The
  announced ships keep their own view (`/codex/upcoming`) and their own pages;
  whether a quiet strip returns under the fleet is an open follow-up.

## [0.73.0] - 2026-09-02

### Changed

- **"An Bord" on the Codex start page is a tool now, not a display case.** The
  zone that shows what your character is wearing could be looked at and nothing
  else: the whole area was a single link, and the six positions on the figure —
  helmet, torso, arms, legs, undersuit, backpack — were drawing, not controls.
  Changing a helmet meant leaving the page, opening a different part of the app,
  and searching a list that offered every item in the game at once with no way
  to narrow it to helmets. Seven releases in a row had reworked how this looked
  and never once what it did. Every position is now its own link: click the
  helmet and you land in a list that *cannot* contain anything but helmets, with
  a way back. The set name stays the way into the full on-foot section.
- **The numbers under the figure answer a question instead of proving we have
  data.** They used to read "Occupied slots 0 / 6", six raw archive counts, and
  two blanks where an armour value and a weapon value should have been. The
  counts moved to the empty positions themselves, where they read as a promise
  ("460 in the archive") rather than trivia. In their place each position now
  carries its **armour class** — light through super-heavy — drawn as the height
  of a bar rather than as a colour, so a set has a shape you recognise at a
  glance and colour is free to mean one single thing: worn, or open. Next to the
  figure, six small marks say what the set actually carries — primary weapon,
  sidearm, melee, throwables, gadget, medical — lighting up only for what is
  really there.
- **What we do not know is now said out loud rather than shown as a dash.** The
  game files carry no protection value for personal armour at all: the field is
  empty in every one of the 9,539 pieces, and the resistance entry is a
  reference that was never resolved. So the old "Armour value —" was not a gap
  waiting to be filled, it was a number that does not exist. It is gone. What
  the files *do* carry is the armour class, and that is what you see. A piece the
  archive knows no class for — every backpack — shows a hatched marker instead
  of a guessed bar. There are deliberately no "mining ready" or "tractor ready"
  marks either: nothing of that kind exists as personal equipment in this build,
  only as ship parts, so claiming it would have been an invention.

## [0.72.0] - 2026-09-01

### Added

- **Starscape now reports how it is doing.** The wallpaper app was the one
  desktop client that never said a word: if it crashed on your machine, or if a
  released build never started for anybody, nothing about that reached us. It
  now sends the same anonymous diagnostics the other two clients already send —
  the same signed endpoint, the same rules, no separate channel. Exactly two
  things go out: that it started, together with how it is set up (background,
  screensaver or both, interval, crossfade), and, after a crash, the panic and
  the source line — reported on the *next* start, never from inside the dying
  process. There is no account, no address and no file of yours in any of it,
  and the install and session identifiers are random values the server only
  ever keeps as one-way hashes. It is on by default and off in one click, under
  **Send anonymous diagnostics** in the tray menu; switching it off also
  deletes the crash record still waiting on disk rather than merely silencing
  it. Release rings are finally reported truthfully too — an alpha install used
  to be filed under "dev", so the ring that most needs watching was the one
  nobody could see.
- **The telemetry page compares the products instead of switching between
  them.** It used to ask "which one product do you want to look at?" and answer
  everything else in that light — a question that stops working the moment
  there is a third client. The page now opens on every product side by side:
  one card each, with installs, sessions and usage, whether it has crashed, its
  share of all traffic and when it was last heard from. A product that has
  reported *nothing* gets a card too, which is the whole point — "did the build
  we shipped yesterday ever check in?" is answered by a zero, not by an absent
  tile. Picking a card scopes the whole page below it to that product, and the
  choice lives in the address bar, so a view can be bookmarked, shared, or
  middle-clicked into its own tab. Two things that were previously invisible
  come with it: which release ring the events came from, and what the usage
  events actually *are* rather than just how many. The page grows with the next
  product without another rewrite.

## [0.71.4] - 2026-08-30

### Fixed

- **Signing in with Google could leave you on an empty window.** The app came
  back from Google to a blank screen — no message, no way on, and only Ctrl+R
  got it back. What happens first after a sign-in is a read of your profile
  row, to learn whether your account is approved; that very first read raced
  the freshly minted token and came back 401, while the next one a second
  later came back fine. A failed read is not a fact about who you are, so the
  access gate refuses to grant on it — correct — but it refused by cancelling
  the navigation outright, and cancelling the FIRST navigation of a page load
  leaves no route at all: an empty document with the session still perfectly
  intact and nothing on screen. The profile read is now retried briefly
  (twice, about a second) before any verdict is recorded, which is exactly the
  window that race lives in. And when an identity genuinely cannot be
  resolved — the service is down, not just blinking — the refusal now lands on
  a page that says so and offers a retry, instead of on nothing at all.

## [0.71.3] - 2026-08-30

### Fixed

- **A fully promoted build could not reach the installs that needed it most.**
  Starscape refuses to install a release the server handed back on a different
  ring than the one a copy is locked to — the guard that stops a beta build
  landing on a stable machine. It compared ring *names*, never versions. So once
  0.4.3 was promoted all the way to stable and every ring pointed at the same
  build, a signed-out beta or alpha install still saw "a stable payload, not
  mine" and refused it — a build the server was at that moment handing out to
  anyone, unauthenticated. The copy most likely to be signed out (an alpha
  install whose stored session had broken) was exactly the one that could not
  take the fix for it. A clamp is now treated as nominal when the ring we asked
  for is on the very same version as the one served: there is no gap to cross,
  the payload *is* our build, and the asset picked is still `win-x64-<our ring>`
  so the file keeps its ring-marked name and the install stays on its ring. The
  moment the versions differ in either direction the response is refused exactly
  as before — a viewer asking for alpha while alpha leads stable still gets
  nothing.

## [0.71.2] - 2026-08-30

### Fixed

- **Starscape could not tell you whether it was up to date without signing in.**
  The update feed resolves the release ring server-side from your role — anyone
  signed out gets stable. An alpha-locked install therefore only ever learned
  what *stable* serves, and since alpha runs ahead of stable by definition, the
  app's "even stable is newer than me" hint could never fire. The tray had
  exactly one thing to say, forever: *sign in for alpha updates* — whether an
  update was waiting or the install was already current. The resolver now also
  reports the version your own ring is on, resolved without the role clamp. That
  is a version string and nothing else: the download payload stays clamped, so
  this cannot install across rings, and Starscape's binaries are assets of a
  public GitHub mirror anyway, so the number was never a secret. A current
  install now simply reads `◈ Aktuell · v0.4.3 · Alpha`, and the sign-in entry
  appears only when the ring is genuinely ahead — naming the version to install.
- **A moment without internet signed you out of Starscape for the day.** The
  session refresh returned the same "no" for *offline*, *DNS not ready*, *server
  error* and *your token is dead*, and the caller discarded the stored login on
  any of them. The first update check runs 20 seconds after start, which on a
  cold boot routinely lands before Wi-Fi, VPN or DNS are up. A verdict from the
  auth server (4xx) is now distinguished from a failure to reach it; only a
  verdict discards the login. Note what this was *not*: the project sets no
  session timebox and no inactivity timeout, so a Supabase session never expires
  on its own — there was never a lifetime to extend.
- **The same code path failed silently, which is why this took so long to
  find.** Loading the stored session returned "nothing" without a word when the
  file was unreadable, the OS could not unseal it, or its contents were corrupt,
  and a refresh that never left the machine logged nothing at all. A month of
  logs from a real install contained not one line about the session while the
  user re-authenticated almost daily. Every one of those paths now says what
  happened and why.

### Changed

- **Desktop sign-ins hand the app its own session instead of the browser's.**
  Both hand-offs (Starscape, Data Uploader) used to pass along the browser's own
  refresh token, putting two independent clients on a single rotation chain
  where whoever refreshes second presents a spent token. Measured against this
  project that is not currently what signs anyone out — a spent token was still
  accepted well past the reuse window — so this is hardening rather than a fix,
  and the code says so plainly. It removes a race that a single dashboard toggle
  would otherwise turn into a daily sign-out. If minting a session fails, the
  hand-off falls back to the previous behaviour rather than becoming the one
  thing standing between you and a connected app.

## [0.71.1] - 2026-08-30

### Fixed

- **Verse News cards that stayed empty no matter how long you waited.** Two
  unrelated causes, one symptom.
  - **A card threw away its own picture.** A tile measures each image and drops
    "furniture" — divider rules, spacers, ornaments — using a minimum pixel
    height calibrated against *original* sizes. What it actually measured was
    whichever responsive variant the browser had picked, which on a regular card
    is the 400px rung, shrunk once more by the density correction the browser
    applies to `srcset` candidates. The 1140×228 banner of *"Improving the Live
    Experience"* arrived as 320×64, fell under the floor, was filed as a divider
    rule, and — being the card's only image — left the empty gradient behind.
    The same card on a high-density phone loaded the 800px rung and showed the
    picture, so the verdict tracked the display rather than the image.
    Measurements are now read back at the width where the picture exists in
    full. Sources whose full width cannot be known keep their raw measurement;
    inventing a reference there would promote a small site logo into artwork.
  - **YouTube thumbnails were blocked outright.** Video artwork is mirrored into
    our own bucket only a few images per run, so a freshly published video
    reaches the browser as a raw `ytimg.com` url until the mirror catches up —
    and that host was in no Content-Security-Policy directive, so the browser
    refused it. This is why waiting never helped. Granted now in both `img-src`
    and `connect-src`, since the service worker re-issues every subresource
    under the latter.

## [0.71.0] - 2026-08-29

### Changed

- **One loading animation instead of two competing ones.** The app ran two
  skeleton systems at different tempos — a local shimmer at 1.4s copied into 11
  component files, and the global phosphor sweep at 1.6s used by 3 more. Verse
  News shipped both in the same file. The two tempos share no common multiple in
  the seconds range, so they drifted apart permanently and never resynchronised;
  that mismatch is what read as restless. There is now a single system, split
  strictly by what the surface is about:
  - **Content tiles** (Codex thumbnails, the Verse News stage and cards,
    Starscape tiles) get a **neural field**: soft blobs drift and pulse, a
    near-invisible mesh links the close ones, and every second or two a jagged
    discharge builds, holds and fades between two of them. It reproduces the
    mechanic of the desktop app's setup wizard, because a placeholder for an
    unknown image should look like something working, not like a swept bar.
  - **Structure and chrome** (header, navigation, avatar, KPI boxes, table rows)
    get an **inference layer** that resolves in four hard steps. Steps read as a
    state; a soft fade can be at any point and says nothing.
  - **Text lines** enter in seven blocks, like arriving packets.
- **The stagger no longer breaks in the middle of a grid.** It was wired to
  `nth-child(2..4)`, so from the fifth card on every tile animated in lockstep.
  It now derives from the tile's position in the grid and is capped at six
  steps — the 24th Starscape tile never waits 1.4s to start.
- **Loading placeholders keep the shape of what is coming.** The Codex fleet
  panel showed a single grey box, so the layout jumped once data landed.

### Fixed

- **Dropped the most expensive property from both reveals.** `filter: blur()`
  animated on the Starscape image reveal across up to 24 tiles at once, and on
  the shared content reveal. Opacity and a small translate carry it now.
- **Removed dead motion code.** `.sc-hud-frame` was fully defined, documented
  and used by exactly zero components.

### Notes

- The reading-order cascade and the 200/400 ms skeleton thresholds are designed
  and decided but **not** in this release — regions still resolve in the order
  their requests return. Both are tracked as follow-ups.
- Design decided over four rounds in
  `docs/concepts/2026-08-27-ladeanimationen-seitenaufbau.html`.

## [0.70.0] - 2026-08-27

### Fixed

- **Verse News cards show the article's real artwork again.** "Letter From The
  Chairman" rendered as a blank navy panel while the RSI page showed a banner.
  The upstream API returns an article's media in document order rather than as
  an editorial pick, so the first image is the hero only by luck — here it was a
  3671×956 lower third (the portrait sits in the left fifth, the rest is flat
  background) followed by two 3840×114 divider rules. All three passed the old
  "wide enough ⇒ title image" test, which had no upper bound, and the tile
  cover-cropped the empty middle of the first one. Two independent fixes: the
  feed now promotes the page's own `og:image` — RSI's editorial pick, present on
  every comm-link — to the front of the media list, and the tile rejects strips
  and decorative rules outright, measuring candidates one at a time until it
  finds real artwork.

### Added

- **A patch that just landed says so.** For its first three days, a main patch
  reaching LIVE (green) or a new line entering the PTU (orange) takes over the
  build-status card: the heading names the event, the version is set larger, and
  the card carries how long it has been up. On day four it returns to the
  standard read with nothing left over. Dated off the main line, so a point
  release does not re-open the window.

### Changed

- **The days to the next patch are stated once, not twice.** The estimate is
  "last release plus the median cadence", so right after a patch the card read
  "in 48 Tagen" directly above "Median 49 T" — the same number twice. The basis
  line now names what it is rather than the arithmetic behind it; the median
  itself stays on the patch board, where the numbers are the subject.
- **The stream section is called "News Feed".** In German "Strom" reads as
  electricity before it reads as a feed. The name is now identical in both
  languages.

## [0.69.1] - 2026-08-24

### Fixed

- **"Ansehen als" works.** Picking Collaborator, Viewer or Abgemeldeter
  Besucher reloaded the page and changed nothing — the admin nav entries stayed
  right where they were. `RoleService`'s constructor effect fired before the
  Supabase session was restored, reported that momentary "no user" as a settled
  fact, and the preview's self-heal read it as a genuine sign-out and wiped the
  target that had just been written. Every target was affected, every time.
  Auth readiness is now the discriminator between "not signed in" and "haven't
  found out yet".
- **A preview that cannot be stored says so.** Entering one reloaded
  unconditionally, even when the write had been swallowed (private mode, full
  quota) — landing the user on a byte-identical page with no explanation, the
  exact symptom the bug above produced. The write is now read back and the
  reload only happens once it verifiably stuck.
- **Signing in while previewing as a visitor no longer loops in silence.** The
  shadowed session bounced every route to `/login`, the sign-in succeeded
  against the real client, and the guard bounced it straight back. Both
  credential paths now refuse with an explanation and an exit control; the
  login page still renders exactly as a visitor sees it.
- **Leaving a preview returns you where you started.** Exit landed on Verse
  News regardless of origin, because `publicOnlyGuard` ignored the `redirect`
  param it was standing on. It now honours it, through a shared same-origin
  check that rejects protocol-relative, absolute-URL and backslash payloads.
- **A momentary profile-read failure no longer ends the session.** A 401 during
  token rotation or an RLS hiccup pinned the role to `viewer` and `approved` to
  false, which wiped any active preview and made the next guarded navigation
  sign the real admin out. An unresolved identity is now distinct from a
  confirmed `is_approved = false`: the first blocks a navigation, only the
  second ends a session. A thrown read also settles instead of leaving every
  guarded navigation waiting forever.
- **Preview blocks hold during the load window.** Privileged write paths and
  the desktop token handoffs read "is a preview active", which was false for
  the whole profile round trip on a viewer/collaborator preview. They were safe
  only because their routes happened to carry a guard that serialised it — a
  property of the routing table, not of the code. They now fail closed on their
  own.
- **The impersonation banner stays out of the way.** It sat above every
  full-screen dialog and swallowed clicks meant for them, and it claimed
  "Deine echte Rolle: Viewer" while the real role was still loading. Both
  sticky bars on the Codex keybinds page now clear it as well.

## [0.69.0] - 2026-08-24

### Changed

- **The hangar zone leads with the ship, not with its name.** The flagship was
  a text link whose only illustrated company were the three small fleet
  thumbnails beneath it — the eye landed on the satellites, not on the subject.
  It is now a 16:9 bleed crop of the ship's artwork, with manufacturer, role,
  name and the four leading KPIs on a scrim **inside** the frame; the KPI card
  row under the ship is gone. Each chip carries its category glyph from
  `codex-category-icon`, so the numbers read as shield / weapon / quantum /
  fill instead of four identical boxes.
- **The fleet is a strip of art tiles**, the same tile the concept-ship rail
  uses, grouped by manufacturer, role, or hangar order through a sort bar. The
  flagship sits in the strip with a star rather than being excluded from it —
  a grouping that omits its most important member reads wrong. Roles for every
  owned hull now resolve in one batch, so a group heading can never show a raw
  `@`-locale token.
- **The Versum band is a horizontal chip strip.** The "Domänen" headline is
  gone (the eyebrow is the heading), the keybindings entry moved onto that same
  line, and each chip leads with its category glyph and name while the count
  became side information. All seven domains now open the **same** subview with
  their facet preselected — Baupläne used to jump to `/codex/blueprint`, a
  separate page with different controls.
- **The empty bay is drawn, not greyed out** — an inline SVG scene (perspective
  floor grid, two service light cones, an empty docking ring) that costs no
  request and follows the accent token.

### Removed

- **"Andere Konfigurationen" on the landing page** — a `<details>` whose body
  was a single link. Choosing between saved loadouts belongs in the hangar, not
  on the front door.

## [0.68.1] - 2026-08-23

### Fixed

- **The Verse News stage showed artwork and nothing else.** `sc-news-thumb` is
  positioned but had `z-index: auto`, so it never opened a stacking context and
  its internal ladder (image layer 1, channel pill 2) competed directly with the
  host page — painting over the overline, the headline and the deck, which sit at
  the default level. `isolation: isolate` confines it. The same leak had silently
  blanked the stage scrim; both are back.
- **The stage buttons only answered a click *below* themselves.** The "Lesen"
  CTA was a `<span>` with `pointer-events: none`, so a click on it fell through
  to the `<p>` wrapping the row, which has no handler — only the padding strip
  underneath, still covered by the stretched stage link, ever responded. The CTA
  is a real anchor to the source now, the row is transparent to the pointer, and
  every control takes its own hits. Pinned by hit-tests.
- **Every channel glyph rendered as nothing.** Angular's HTML sanitizer strips
  `<svg>` out of an `[innerHTML]` binding, so the icons beside COMM-LINK /
  SPECTRUM / YOUTUBE never existed on screen. The markup is a compile-time
  constant in both components, so it is passed through `bypassSecurityTrustHtml`
  and cached by source string to keep binding identity.
- **The detail overlay had no styles at all** — its whole `.nd-*` block was lost
  in the 0.66.0 rewrite, so it opened as a full-bleed image with its actions cut
  off below the fold. It is sized to the viewport again: the art is the only
  elastic row, so headline, summary and all three actions are on screen at every
  window size without a scrollbar.

### Changed

- **One wording, one glyph for saving and sharing.** "Merken", "Gemerkt" and
  "Favoriten" were three names for one state, and sharing was a bare `⤴` on the
  stage but a text button in the detail view. The stage, every stream tile and
  the detail view now carry the same star and the same share mark, with the same
  label — dropped only on a tile, where the foot row has no room for it.
- **The stream header is one segmented toggle.** "42 Beiträge" (a count pill) and
  "★ Favoriten (0)" (a starred text button) named the same kind of thing in two
  unrelated shapes, with the number in brackets. Both halves are now label plus
  count badge, no parentheses, and both counts read from the same unfiltered
  stream — a saved *staged* article can no longer promise an item the list cannot
  show.
- **The detail view closes through a "← Zurück" text link**, the same idiom as
  the patch board's back link, instead of a floating ✕ disc.
- **`n = 5` is gone** from the build verdict and the forecast basis. The sample
  count stays where the numbers are the subject rather than a footnote: the patch
  board's KPI panel still says "Basis: 5 Messwerte".
- **The hero is larger and starts on the same line as every other page.** The
  stage grew from a flat 340px to `clamp(380px, 34vw, 480px)`, cropping into the
  artwork rather than letterboxing it. Every other top-level page opens on an
  `<h1>`, whose glyphs start ~11px below its box, while Verse News opens on a card
  border that lands exactly on the padding line — which is why it read as sitting
  tighter under the nav bar. The new `--sc-page-lead` token closes that gap:
  measured, not guessed, the Starscape heading's cap line sits 37.0px below the
  content box and the stage now sits at 37px.

## [0.68.0] - 2026-08-23

### Fixed

- **A cancelled Postgres statement no longer throws away a whole catalog
  upload** (data-uploader 0.25.0). A LIVE 4.9.0 run died at
  `upsert → HTTP 500 ingest_failed canceling statement due to statement
  timeout`: the catalog bridge had no retry at all, so one over-heavy batch
  ended a multi-hour stage. There are two causes and now two separate
  recoveries — a flaky or momentarily busy server is retried with exponential
  backoff, while a batch the database refuses to finish in time is **halved**
  and re-sent, because retrying that one unchanged would time out forever. The
  reduced batch size carries through the rest of the phase, so the remaining
  chunks don't each rediscover the limit. Every op is an idempotent upsert, so
  splitting costs nothing. `ingest-catalog` now returns `503 ingest_timeout`
  for a cancelled statement instead of burying it in a generic
  `ingest_failed`; the uploader also matches the raw wording, so the fix works
  before the function redeploys.
- **A failed Codex stage deleted the extract it needed to retry.** The stage is
  deliberately non-fatal, so the run continued to `uploadJob.finish()` (job file
  dropped) and `cleanup.extractDir()` (out_dir purged) — a transient timeout
  therefore destroyed both the resume point and the extracted data, turning a
  30-second retry into a full re-extraction. The job now stays resumable, and
  the Codex error is re-asserted after the skin stage instead of being
  overwritten by "3D-Skins fertig".
- **The error message rendered on top of the running progress card.**
  `.upload-actions` is a flex container whose children could shrink below their
  own content; at a tight window height the progress card was handed 26 px for
  118 px of content and the overflow painted straight through the message box.
  Children now hold their natural height and the card scrolls instead. The
  status itself became three separable things — what happened, what to do about
  it, and the technical text, collapsed — replacing the raw one-line dump.
- **Pause did nothing during the 3D-skin build.** The cooperative signal is
  only checked between our own work units, but the skin build is a Python child
  that runs for hours without asking; the button flipped the job state and the
  machine kept grinding. Pause and cancel now kill that child, which is safe
  because `skin_export_app` writes a ship's `skins.json` only once that ship is
  fully exported and `--skip-existing` keys on exactly that file — a resume
  rebuilds only the ship that was in flight. The kill reports as `paused`, not
  as a build failure, and the button acknowledges the click immediately.

## [0.67.0] - 2026-08-23

### Changed

- **"Was ist neu" is now "Auf dem Reißbrett".** The rail under the Codex domain
  tiles never held news. It holds RSI ship-matrix entries our extracted game data
  has no match for — announced concept hulls meant to be built some day, newest
  announcement first. The old title promised a recency the list does not carry
  (owner feedback, 2026-08-23).
- **Its tiles are the artwork now.** Each entry was a boxed thumbnail with the
  name and manufacturer stacked underneath; it is a 16:9 bleed crop with both
  riding a bottom scrim, the art-first treatment the ship pages already use.
  `sc-fallback-image` gained a `--sc-img-fit` / `--sc-img-w` / `--sc-img-h`
  contract so a host can ask for a cover crop — the default stays the
  letterboxed `contain` fit every other caller relies on.

### Removed

- **The Showroom.** Route, page, landing entry, Bridge billboard and nav link,
  i18n block and mobile-gate route are gone. A livery-first ship gallery was
  never a destination of its own: skins and the interactive 3D model already
  live on the ship detail page, reachable through the hangar. `ShowroomService`
  stays — the Holo-Ready badge reads the same discovery plane.
## [0.66.0] - 2026-08-22

### Changed

- **Verse News opens on a stage instead of a toolbar.** Measured in production
  on 2026-08-20 the page ran 7,327 px (7.7 screens) and began with a filter bar
  above a 297 px band holding a single video; its one composed element, the hero
  tile, was defined as "first item of the *Today* bucket" and that bucket did not
  exist that day, so no hero rendered at all. The entry is now three objects:
  a **stage** picked by score over the whole editorial pool — so it resolves on
  any day the feed holds one image-carrying item — a **verdict** card that
  reduces the entire patch apparatus above the fold to one sentence plus its
  basis (median interval and sample count, never dropped), and a flat,
  reverse-chronological **stream**. Videos are ordinary stream items and the
  highest-weighted stage candidates; the video rail, the channel filter chips and
  the Heute / Diese Woche / Älter bands are gone. Chosen by the owner from three
  code-blind design directions (`.claude/rethink/2026-08-20-verse-news-entry/`,
  concept page `docs/concepts/2026-08-20-verse-news-einstieg.html`).
- **The patch depth moved to `/news/patches`.** The rotating cadence carousel,
  both filter axes and the full history are unchanged in substance — they took
  2,019 px *above the first news article* and now have a page of their own.
  Deliberately not a nav entry: Patches is a subview of Verse News, the same
  reasoning that keeps Hangar out of the top level (feedback f0363cef).
- **Build waves fold.** RSI publishes one note per internal build wave, so a
  single announcement arrived as a run of near-identical rows — twenty of them,
  1,215 px, for the open 4.10 line alone. A run of same-version, same-facet notes
  now collapses into one expandable row that says how many waves it holds.

### Fixed

- The README version badge tracked 0.64.2 while `package.json` was 0.65.0, which
  failed the ship pre-flight's version-consistency check on every branch cut
  afterwards.

## [0.65.0] - 2026-08-21

### Added

- **The ship detail page is now a full loadout screen** (#405, #406, #408 —
  the V2 loadout migration, closing #402). Every fitting on
  `/codex/ship/:className` can be swapped through the picker ("Übernehmen" /
  "Slot leeren"), drafts track emptied-vs-unchanged per slot, per-row revert
  and an explicit save bar persist top-level, port-joinable changes into the
  ship's active hangar config via read-merge-write — hangar-authored entries
  survive. A six-cell KPI band (mission-chosen metrics with stock-vs-draft
  delta chips; `±0` renders nothing), a one-row mission bar
  (Alles · Kampf · Transport · Reisen · Schleichen · Bergbau · Bergung, each
  disabled with its reason when the hull can't fly it) and an
  Offensive / Verteidigung / Schiff analysis column replace the old
  Kampfübersicht. Drafts mirror to a build-aware URL param + localStorage.
  Where the extract carries no value, the page shows the named gap notice —
  never an invented number.
- **The extractor closes four confirmed catalog gaps** (`schema_version` 2,
  data-uploader 0.24.0): real weapon fire rate from `SWeaponActionFire*`
  actions (DPS returns automatically), ship flight data resolved from the
  `Controller_Flight_<Ship>` item's `IFCSParams`, ship cross-section
  (Vec3 axes) and per-hull `ARMR_*` armor stats (damage multipliers,
  penetration, deflection). Ship-level IR/EM turned out to be genuinely
  absent from the game files (no scalar fields; the emission model hangs on
  the missing per-item power data) — the UI says so instead of implying a
  pending upload. New values appear after the next catalog upload.

### Fixed

- **Vercel deploys no longer die on ng build's intermittent no-exit hang**
  (#410). The builder occasionally never exits after writing a complete
  artifact, which froze production for 45-minute `BUILD_EXCEEDED_MAXIMUM_TIME`
  cycles per deploy. `scripts/vercel-build.sh` kills the build 300s in and
  accepts a timeout kill only when `index.html` and `ngsw.json` verifiably
  exist; real compile errors still fail. Local builds untouched.

## [0.64.2] - 2026-08-18

### Added

- **The deployed page now proves which version it serves — and /ship checks it.**
  The built `index.html` carries `<meta name="app-version" content="vX.Y.Z">`,
  stamped in postbuild by the new `scripts/stamp-index-version.mjs`, which also
  re-hashes `/index.html` in `ngsw.json` so the service worker's integrity
  check keeps passing (the index is prefetch-hashed; an unpatched rewrite would
  degrade every SW client to network-only). `.claude/skills/ship/reference.md`
  declares the Vercel surface for /ship's live browser check plus the flat
  `verify:` block for the headless post-merge watcher — both probing with
  `?ngsw-bypass=true` so stale service-worker shells cannot fake the result.
  Until now the app exposed no version marker at all, so a green merge could
  leave a stale deploy live unnoticed. Also re-ships `public/release-notes.json`
  for v0.64.1, whose changelog entry landed without rerunning the generator.

## [0.64.1] - 2026-08-17

### Changed

- **Claude skill extensions realigned with the renamed devops plugin skills.**
  The plugin dropped its `devops-` skill prefix a while ago, which silently
  detached two of this repo's project extensions. `devops-ship`'s five
  battle-tested rules (downstream deploy surfaces, deploy-target enumeration on
  the completion card, tag-retry policy, monorepo version bumps, uploader binary
  release) now live in `.claude/skills/ship/SKILL.md` behind the mobile-gate
  rule; `devops-concept` shrank to a new `concept/` extension carrying only the
  CSP `connect-src` rule (its other two rules are enforced upstream by the
  plugin's validation gate + `post.concept.gate` hook since dotclaude#165);
  `devops-test-plan/` keeps its name deliberately — it is the plugin's stable
  consumer-contract path — but its SKILL.md no longer claims to extend a skill
  that does not exist. Living docs (`docs/mobile-gate.md`,
  `docs/feedback-routine.md`, deep-knowledge, `.gitignore` comments) reference
  the current `/ship`, `/concept`, `/promote`, `/setup-cleanup`, `/tune-rethink`
  and `/run-burn` names; historical records (CHANGELOG, release notes, shipped
  concept pages, migration comments) were left untouched.

## [0.64.0] - 2026-08-16

### Changed

- **The Hangar is a Codex subview again, not a nav entry.** v0.63.0 restored it as
  a fourth top-level link because the Bridge — its former home — had been demoted.
  The better answer is the one the landing already implies: **clicking anywhere in
  the "Im Hangar" zone enters the Hangar**, and clicking anywhere in "An Bord"
  enters the on-foot view (an existing FPS set if there is one, else the FPS
  catalog). The nav is back to three entries, and a spec now pins that count so the
  regression cannot return unnoticed.
  Both zone entrances are real `<a [routerLink]>` anchors — middle-click and
  Ctrl/⌘-click work — implemented as a stretched `::after` overlay rather than a
  wrapping anchor, because the zones contain their own controls and nested anchors
  are invalid HTML. The focus ring spans the whole zone, not just its heading.
- **The upper surface is one floating box.** "An Bord" and "Im Hangar" keep sharing
  a single undivided container (the scale break stays the located eyebrow plus the
  amber→cyan shift), but it now reads as a raised panel via `--shadow-elevated` —
  a border glow, never a positive-Y drop shadow.
- **"Im Versum" is frameless until you touch it.** The domain tiles carry no
  resting border at all; border and glow appear on hover and `:focus-visible`.
- **"Kommende Schiffe" is no longer its own destination.** It became a horizontally
  scrollable "Was ist neu" rail next to the ship domain, with the count of hulls
  that appeared since your last visit as a badge. The rail scrolls inside its own
  container so the page body never scrolls sideways. Every tile links out to RSI —
  by construction the upcoming feed only carries hulls with no match in our game
  data, so there is no internal Codex entry to link to.

### Fixed

- **The in-app release notes never showed v0.63.0.** `prebuild` generates
  `public/release-notes.json` from the changelog, but the v0.63.0 ship committed
  the changelog entry without the regenerated artefact — so users ran a version
  whose notes the app could not display.

## [0.63.0] - 2026-08-16

### Changed

- **The Codex front door is now a scale ladder: person → ship → verse.** "An Bord"
  and "Im Hangar" no longer sit in two bordered panels — they share **one
  continuous surface** whose only break is the located eyebrow and the amber→cyan
  scope shift, because a pilot and their ship are one subject at two scales, not
  two cards. "An Bord" leads with a **schematic figure** carrying the six armour
  slots at their anatomical positions instead of a decorative helmet icon over
  manufactured whitespace (`min-height: 260px` is gone — it was what created the
  emptiness the icon then had to fill).
- **"Im Hangar" leads with identity, not inventory:** Hersteller · Rolle · Name of
  the selected ship (defaulting to the flagship), followed by up to six KPIs
  derived from the mount structure — Schildsumme, **unbestückte Aufhängungen**
  (the most actionable number the catalog offers), Waffenaufhängungen,
  Raketenkapazität, Quantum-Antrieb, Bestückungsgrad. The full component list
  stays on the detail pages. Both scales gained a native `<details>` list of the
  three most recently changed saved configurations.
- **"Welt / Was willst du tun?" became "Im Versum".** The old row of four
  one-liner links was navigation wearing the costume of content — structurally
  the same chip strip it had replaced, only larger. It is now a frameless state
  surface with domain entries carrying real `entity_counts`; keybinds moved
  behind a quiet rail icon (a keybind query pages ~1.1k rows).
- **StarUI's own rules are now honoured on this page:** 2–4px radii and border
  glows replace the 16px/12px/999px radii and `0 6px 18px` drop shadows that made
  a deliberately sharp-edged design system read as generic web cards. The
  remaining Unicode stand-ins (`⌕ × ☆ ★ Δ`) are stroke SVG icons.

### Fixed

- **The Hangar was reachable only by typing its URL.** It was deliberately kept
  out of the nav because it "lived under the Codex Bridge" — but the Bridge was
  demoted to `/codex/bridge` by an earlier landing redesign, and the rationale
  went with it while the decision stayed. Restored as a top-level nav entry.
- **The "Zyklus-Report" line claimed a global patch statistic and counted only
  your own ships** (`fleetDeltas().size`), two centimetres above the very Δ chips
  it was double-reporting. Removed; patch/build provenance now lives inside the
  patch-badge disclosure, where it is a question you ask rather than a label you
  read past.

### Notes

- Ship KPIs are derived exclusively from fitted components and hardpoint
  structure. `crew`, `cargoCapacity`, `mass` and the entire `flight` object are
  **null for every ship** in the current extraction, so no hull number is
  rendered anywhere. Likewise, personal armour carries no protection values and
  FPS weapons carry no `stats` object at all — "Stealth/Rüstung/Waffengewalt"
  render as honest gap markers with an explanatory `aria-label` instead of
  fabricated figures. Closing those gaps is extraction-pipeline work.
- "Die drei zuletzt geöffneten Konfigurationen" currently sorts by `updated_at`;
  no `last_opened_at` column exists yet. The ordering is isolated behind
  `sortByRecency()` so a later migration can swap it without touching the view.

## [0.62.2] - 2026-08-13

### Fixed

- **Starscape images (and RSI-hosted news thumbs) were dead for every returning
  visitor.** The Angular service worker re-fetches every subresource inside the
  worker, where only the worker script's CSP `connect-src` applies — and that
  list was missing the RSI image CDN, the signed `/i/` proxy host and the
  Google-Fonts pair. ngsw answered each request with a synthesized
  `504 Gateway Timeout`, while curl and first visits saw 200 (the real cause
  behind admin feedback 4e54ad2c). The missing hosts are now granted in
  `connect-src`; `theverse.robertsspaceindustries.com` joins `img-src` for
  Spectrum-hosted screenshots.

### Added

- **Prebuild guard `check-csp-connect-src.mjs`:** every https host granted in
  `script/style/font/img-src` must also be in `connect-src`, and duplicated
  CSP directives fail the build — this bug class cannot ship again.
- **Postbuild stamp `stamp-ngsw-worker.mjs`:** `ngsw-worker.js` is byte-stamped
  with the app version plus a hash of the response-header config. A
  byte-identical worker script never adopts new response headers (the service
  worker update algorithm discards the fresh fetch), so without the stamp,
  header-only fixes like this one would never reach existing installs.

## [0.62.1] - 2026-08-12

### Security

- **All 9 production npm vulnerabilities cleared (8 high).** Includes the
  DOMPurify XSS advisory (GHSA-55q2-fjhq-7xh7) — the sanitizer that cleans
  Verse-News HTML. `npm audit --omit=dev` is back to 0.

### Changed

- **Dependency refresh across the whole repo**, consolidating the 16 open
  Dependabot PRs: Angular 21.2.19, supabase-js 2.112, zone.js 0.16,
  posthog-js 1.413 (web) · gltf-transform 4.4.2, electron 43.3, vitest 4.1.10,
  cryptography 50 (data-uploader 0.23.1) · GitHub-Actions pins (checkout v7,
  setup-node v7, setup-python v7, upload-artifact v7, gh-release v3,
  setup-cli v3).
- data-uploader stays on vite 7 (electron-vite 5 caps its peer range at 7);
  Angular 22, TypeScript 7 (web) and ngx-translate 18 majors deliberately
  deferred, scdatatools-pinned Python bumps await a scdatatools update.

## [0.62.0] - 2026-08-11

### Added

- **A composed Codex landing page — one search over everything, your fleet and
  character up front.** The `/codex` front door is now a depth-field landing
  instead of a link strip. An "Archive Terminal" search spans *every* kind
  (ships, components, weapons, items, ammunition, manufacturers, blueprints) —
  no more ships-only search — with cross-entity, scope-tinted results. Your
  hangar renders as a fleet field with inline, build-scoped patch deltas (green
  = better, red = worse) on the ships you own; an on-foot "Ich" panel; and World
  use-case lanes (look up, craft, news, discover). "Compare" is a contextual pin
  wherever ships are shown, feeding the existing compare tray. Missing data stays
  an honest empty state — no invented stats. The previous Bridge is preserved at
  `/codex/bridge`.
- **Loadout mounts you can actually manage.** In the Codex loadout editor a
  pilot can now split a group of identical mounts to equip them individually,
  and hardpoints that cannot be changed are dropped from the editable list
  instead of pretending to be configurable. (#385)
- **News cadence dots that say something.** The publishing-cadence dots on the
  news page are larger, readable, and fill up as the week progresses instead of
  rendering as uniform decoration. (#380)
- **Admin feedback: one run instead of two.** The separate Abnahme step is
  folded into Abarbeiten, and working through open items got a skip carousel —
  items that need a decision can be deferred without leaving the run. (#381)

### Fixed

- **URSA & co. regained their RSI artwork.** The `codex_ships` name query is now
  paged, so ships beyond the first page of results resolve their RSI images
  again. (#378)
- **"Älter" stays open when it holds the filter's only matches.** Filtering the
  news feed no longer collapses the older-items group when every match lives
  inside it. (#379)
- **Starscape & shell polish.** The green status dots are quieter, the search
  icon lost its box, and the wallpaper gallery no longer ends on a placeholder
  tile. (#384)

### Security

- **No personal e-mail addresses in the public repo any more.** The
  founder-protection and bootstrap-admin migrations pinned two real addresses
  as plain text; this repo is public, so those were published and scrapeable.
  They are now matched by the SHA-256 of the lowercased address
  (`encode(sha256(convert_to(lower(email),'UTF8')),'hex')` — core PostgreSQL, no
  pgcrypto), which selects exactly the same accounts. Verified against
  production: the protected set is unchanged. Docs, changelog and release notes
  were scrubbed alongside. No schema or data change — nothing to deploy.
- **A build gate keeps them out.** `npm run check:emails` (new, also wired into
  `prebuild`) fails the build when a personal address is added to a tracked
  file, so the Vercel preview build catches it on the PR. It knows the
  difference between an address and an npm scope, a CSS at-rule, a URL's
  userinfo or a reserved `.test`/`.example` domain; `--selftest` covers 15 cases.
  Note this cannot un-publish anything: earlier commits keep the addresses in
  the git history.

## [0.61.1] - 2026-08-06

### Fixed

- **"View as" preview: a reliable way back from the account menu.** v0.61.0
  moved the exit out of the profile dropdown onto the top banner alone; a user
  who opened the account menu looking for the way back found nothing and felt
  trapped. A redundant "Zurück zu meiner Rolle" item now shows in the dropdown
  whenever a preview is active — the role switcher itself stays hidden (a real
  target role never sees it), so preview fidelity is unchanged. The banner exit
  remains for routes rendered outside the shell (the signed-out preview).

## [0.61.0] - 2026-08-06

### Added

- **The app is now members-only — every page lives behind sign-in.** Signed-out
  visitors only ever reach the login screen and the legally required public pages
  (About, Privacy, Imprint); news, codex, starscape, hangar and everything else
  now require an approved account. Routing is default-deny, so a newly added page
  is gated automatically rather than public by accident.
- **Admins register who may join, from the Benutzer page.** A new "Registrieren"
  form adds an email to an allowlist (with a pre-assigned role); that person can
  then sign in themselves and becomes a Viewer on first login, optionally after an
  invite mail. A share button copies an access link (with campaign tracking) to
  send them. Existing users keep their access unchanged.

### Changed

- **"Ansehen als" now shows only what the selected role sees.** While previewing a
  lower role the role switcher is hidden, so the UI matches that role exactly; you
  return to your own role from the preview banner (your real permissions are
  unchanged in the background). "Abmelden" is now separated from the preview menu.

### Fixed

- **Closed several ways an unapproved account could still reach data via the API.**
  Signing up without an allowlist entry no longer grants any working access — the
  hangar, loadouts, data uploads and the feedback channel are gated on approval at
  the database level, not just in the UI.

## [0.60.1] - 2026-08-05

### Fixed

- **The Codex Bridge hero's ship-name link is now a full mobile tap target.** On
  phone and tablet the ship-name heading link only offered a ~27 px tall touch
  area, below the 44 px minimum, so the responsive gate flagged it. It now
  reserves ≥48 px of vertical hit area (name stays centered and free to wrap),
  clearing the tap-target check on iPhone, Pixel, iPad and Galaxy Tab emulation.

## [0.60.0] - 2026-08-05

### Added

- **The patch-performance panel gained a six-month/all-time toggle and a release
  forecast.** The rotating cadence charts (PTU → Live, main-line cadence,
  sub-patch cadence) now default to the last six months and switch to all-time
  from a control that stays visible on every slide. The window is strict — it
  drives both the bars and the median with no minimum-sample fallback — so a rare
  measurement like the major-line cadence can thin out inside six months and
  return on all-time rather than quietly averaging in year-old releases.

  A fourth slide reads the median cadences forward: the next PTU, the next LIVE
  patch, the next sub-patch, and — only while a build is actually in the PTU — the
  next PTU sub-patch. Each is an estimate ("the last such event plus the median
  gap"), never a promise, and a date the median has already passed is shown as
  overdue rather than hidden. The next-LIVE estimate is anchored on the lowest
  test build above the shipped LIVE frontier, so a historical version whose LIVE
  note never parsed cannot date the forecast off a stale build. The forecast
  honours the same window toggle as the charts.

## [0.59.0] - 2026-08-05

### Added

- **The feedback sign-off view gained the same scope filter as the processing
  mode.** The Abnahme view now carries the Meine / Andere / Alle author-scope
  switch — the finished topics you raised are the ones you can judge "done"
  without guessing — and it opens on "Meine", mirroring the processing mode's
  default. It keeps its own remembered choice (`sc.adminFeedback.reviewScope`),
  deliberately apart from the processing mode's, so switching the scope in one
  view never moves it in the other. The view's tab badge now counts the active
  scope, and an empty scope points at the sign-offs waiting in another scope
  instead of showing the all-clear.

## [0.58.0] - 2026-08-03

### Added

- **Admins and collaborators can preview the app as a weaker role.** The account
  menu gained a "View as" group: an admin can look at the app as a collaborator,
  as a viewer, or as a signed-out visitor; a collaborator can do the same minus
  the collaborator entry. Viewers and anonymous visitors get no such control —
  there is nothing below them to preview.

  The whole thing is a downgrade-only presentation overlay, and the security
  rests on that being literally true rather than merely intended. One allow-list
  (`impersonationTargets`) answers "what may this role preview", and the storage
  validator is implemented in terms of that same list rather than a rank
  comparison, so `'admin'` is not a reachable target from any starting point. The
  ceiling — the real role — always comes from the live profile lookup and is
  never persisted, so hand-editing the stored value can only ever lower what you
  see. Nothing about this reaches the server: no new column, no RPC, no minted
  token. The Supabase JWT is untouched and row-level security keeps enforcing the
  real role, which is what makes the client-side overlay safe to have at all.

  Because every consumer reads `role()` / `isAdmin()` / `user()`, switching those
  projections to the effective view was enough to make roughly thirty call sites
  correct at once — there is no list of places someone could forget to update.

  The signed-out preview goes one step further and swaps in a genuinely
  session-less Supabase client, so the app really is anonymous and RLS returns
  exactly what a visitor would get. The viewer and collaborator previews cannot
  do that — the JWT is still yours, so data is unchanged and only the interface
  and routing follow the previewed role. The banner says so per mode rather than
  letting the preview be trusted for something it cannot show.

  A preview survives a reload but not a new tab, entering or leaving one reloads
  the page (so nothing fetched with the real privileges leaks into the previewed
  view), and the banner that says which role you are wearing is mounted globally
  — including on the login page, which is where the signed-out preview sends you.
  Sending feedback is refused while previewing: the panel is part of what the
  preview shows, but a submission would file real feedback under your own account.

### Fixed

- **Three headings on Verse News rendered below the readable minimum on tablets.**
  The sub-patch cadence work set raw `rem` sizes instead of the readable-font
  floor the rest of the app uses, so a Galaxy Tab S9 measured 10.5–11.7px.

## [0.57.0] - 2026-08-03

### Changed

- **"Maximum Throughput" in the data uploader was a no-op — it now actually
  parallelises the extraction.** Picking it changed nothing measurable: the
  profile resolved to the same CPU affinity as Standard and differed only in
  process priority class. Windows does not propagate a raised priority to child
  processes (measured on Win11: only `Idle` and `BelowNormal` are inherited,
  `AboveNormal` and `High` leave children at `Normal`), so the one knob meant to
  give the run more resources could not reach a single process doing work. The
  extraction was fully serial on top of that, so a saturated run showed 1/N of
  the machine in Task Manager and looked idle at ~0.6 % CPU.

  The levels now differ where it counts — worker processes. The exhaustive
  record dump (the full ~115k-record corpus) runs in a process pool: Minimal
  stays on the single serial path, Standard uses half the cores, Maximum uses
  every core but one. The remaining core is deliberate — saturating all of them
  starves the app's own UI, including the cancel button that stops a run that is
  too aggressive.

  Workers cannot be handed the parsed DataCore (it holds a `memoryview`, and the
  archive handle sits on ~157 GB), so the parent publishes the raw blob in a
  shared-memory segment and each worker re-parses it locally. Event output is
  funnelled through the parent as the single stdout writer: two processes on one
  pipe tear each other's JSON lines apart, and a torn completion line would have
  turned a successful multi-hour extraction into a reported failure. If the pool
  cannot run at all, the serial dump takes over rather than shipping an empty
  result as a success.

- **The performance profiles no longer advertise settings that were never
  applied.** `diskThrottleMbps` was read by nothing while the Minimal profile
  promised "throttled disk reads"; it is gone. The memory budget is documented
  and wired as what it can actually be — an advisory clamp on the worker count,
  not a ceiling, since Windows CPython cannot enforce one without Job Objects.
  The "Smart (Auto)" profile is no longer offered: its only real effect was
  `BelowNormal`, so choosing the smart-sounding option made the run slower than
  Standard with nothing in the UI admitting it.

### Fixed

- **On a machine with 64 or more logical processors, the uploader could never
  restore full CPU affinity after a throttled run.** The mask was emitted
  unsigned, and `[IntPtr]18446744073709551615` cannot be converted at all —
  PowerShell rejects it as out of range for an `Int64`. The error was swallowed
  by the affinity try/catch, so a 32C/64T machine stayed pinned to core 0 for
  the rest of the job while the UI reported the mode switch as applied. The mask
  is now emitted in two's-complement form, which is the same bits and parses.
  The previous unit test asserted the exact value PowerShell rejects.

- **Switching the performance mode mid-run only reached the coordinating
  process.** The sidecar is rarely the one burning CPU — the record dump runs in
  workers, and the ship-skin pipeline shells out to `cgf-converter` and
  `gltf-transform`. Throttling down to play a game left those at full speed. The
  switch now walks the whole process tree (bounded and cycle-guarded).

## [0.56.4] - 2026-07-31

### Fixed

- **`/codex/keybinds` showed 1000 of the build's 1103 keybindings, with nothing
  to indicate the other 103 were missing.** `listKeybinds()` issued a plain
  select, and PostgREST answers with at most 1000 rows — reporting the real
  total only in the `content-range` header. A capped response is indistinguishable
  from a complete one: no error, no warning, just a list that quietly ends early.
  Measured against build `b77f1586` (patch 4.9.0), a `count=exact` probe reports
  1103 rows where the page rendered 1000.

  The query is now paged in 1000-row batches until a page comes back short, the
  same way the blueprint-category facet scan in the same file already works.

  The page's document order is unchanged: rows still come back ordered by the
  extractor's global `sort` counter, which is what lets the view group
  consecutive rows into their actionmap sections. Because that column carries no
  unique constraint in the schema, `action_name` is now applied as a secondary
  sort — paging over a non-total order is what lets rows repeat or vanish across
  a page boundary. Verified against the live build: `sort` unique and monotonic,
  every actionmap group contiguous.

## [0.56.3] - 2026-07-31

### Fixed

- **Every keybinding on `/codex/keybinds` was labelled with a raw `@`-key,
  because the query that resolves those labels returned HTTP 400 on every single
  load.** The lookup filters with PostgREST's `key=in.(…)`, which rides in the
  URL — and the keybindings page asks for ~1250 keys at once, a 35 919-character
  request line. The Supabase edge rejects it with a bare `400 Bad Request` and no
  PostgREST error body, so nothing distinguished it from an empty result;
  measured against the live project, 819 keys (25 264 chars) still return 200 and
  820 (25 303) do not. It fired twice per load, once per language, and surfaced
  as three `network-error` warnings per device in the mobile gate.

  The key list is now split into batches of at most 7000 encoded characters —
  below the 8000-char mark postgrest-js itself flags as "may exceed server
  limits" — and the batches are issued concurrently, so on HTTP/2 the page still
  pays roughly one round-trip. A batch is additionally capped at 500 keys so a
  reply can never hit PostgREST's 1000-row cap and come back silently truncated.
  Six batches per language cover the keybindings page; every other caller
  (ship roles, hardpoint labels) still fits in a single request.

  A failing batch now leaves only its own keys unresolved instead of discarding
  the entire translation map — localization stays a nice-to-have that never
  blocks the view.

  `npm run gate:mobile`: `/codex/keybinds` drops from 3 network warnings per
  device to 0, 44 page audits, 0 blocking findings.

## [0.56.2] - 2026-07-30

### Fixed

- **The app was designed for a mouse at desk distance, and phones inherited it
  unchanged.** The mobile/tablet gate had been red since #307 with 704 blocking
  findings across all 4 devices × 11 public routes — not a login-page defect but
  a system-wide one: a 15 px root with a label scale bottoming out at 0.58 rem
  (8.7 px), and controls built to mouse precision (form fields 41 px, buttons
  38 px, footer and trust links 16 px, icon buttons down to 14 × 16 px).

  Both floors are now expressed once, as tokens, and applied only where they are
  actually required — `@media (pointer: coarse)`, which matches every touch
  device and never a mouse:

  - `--sc-fs-floor` — consumed as `font-size: max(<design size>, var(--sc-fs-floor))`
    by all 389 sub-12 px declarations. On touch the smallest rendered text on
    any route is exactly 12 px; on a fine pointer the token is `0px`, so the
    design size wins and the desktop composition is unchanged (verified: the
    footer badge label still computes to 8.7 px there).
  - `--sc-tap-min` — a 48 px minimum hit area on every interactive primitive.
    48 rather than the bare 44 px minimum because the app animates both the
    route change and each card reveal from `scale(0.994)`; while those overlap a
    control sized at exactly 44 px measures 43.5 px mid-flight, below its own
    minimum. Native checkboxes and radios cannot carry a hit area larger than
    their own box, so they are redrawn as a 22 px control centred in the target.

  No threshold was relaxed and no waiver was added — `scripts/mobile-gate.config.json`
  is untouched. `npm run gate:mobile`: 44 page audits, 0 blocking findings.

## [0.56.1] - 2026-07-29

### Changed

- **Ship hulls will be compressed with meshopt instead of Draco, so the 3D view
  stops depending on a Google CDN.** Both formats keep the mesh compressed on
  disk and both need a decoder in the browser — the difference is where that
  decoder comes from. model-viewer hardcodes Draco's to `www.gstatic.com` and
  resets any override while loading, so a Draco hull simply cannot be decoded
  without reaching Google; anyone behind a corporate proxy, AV filter or privacy
  blocker sees no 3D at all. Its meshopt decoder is bundled and only needs to be
  pointed at a same-origin copy, which is now shipped in `public/meshopt/`.

  Measured on the Cutlass hull through the real export pipeline: 1.97 MB → 3.09 MB
  (1.56×) for a model that renders dimensionally identically (18.88 × 9.82 ×
  23.78 m, delta under 1 mm). The per-model size budget is deliberately unchanged
  — textures are ~70 % of a glb, so the end-to-end effect is far smaller than
  1.56×, and the existing quality ladder already handles an over-budget model.

  The viewer reads **both** formats as of this release, which is what makes the
  switch safe: the Draco hulls currently in the bucket keep working, and
  `www.gstatic.com` stays in the CSP until they have all been re-exported.

### Added

- The 3D guard now also fails the build when the self-hosted meshopt decoder is
  missing — that would otherwise surface only at runtime, on one route, with a
  green build and green tests.

## [0.56.0] - 2026-07-29

### Added

- **Unsent feedback input is kept on your account — everywhere, including
  screenshots.** Somebody wrote a long topic about the Verse News overhaul, never
  pressed send, closed the tab, and it was gone. The only safety net had been a
  single `localStorage` key for the new-topic box: text only, no attachments, no
  reply boxes, and gated behind the opt-in *preferences* consent — so anyone who
  declined had no draft at all, and no draft ever survived switching device.

  Drafts now live in `public.feedback_drafts`, one row per (account, composer).
  Every composer in the feedback surface has its own scope, so the three boxes a
  single thread can show never overwrite each other. Attachments upload into the
  existing `feedback-images` bucket the moment they are attached, so the row
  holds a URL instead of megabytes of base64 — and sending a restored draft
  reuses that object instead of storing it twice.

  A draft is removed by exactly two events: a successful send, or the user
  pressing discard (two-step, so one stray click cannot destroy minutes of
  writing). Not by a reload, not by closing the panel, not by a failed write — a
  failed write keeps the value, says so in the composer, and retries. `pagehide`
  flushes with `fetch(keepalive)`, the one path that still completes while the
  tab is being torn down, which is exactly the case that lost the original
  report. Pre-existing `localStorage` drafts are imported once, then removed.

- **A review gate: shipping no longer ends a topic — signing it off does.**
  `shipped` / `issue_created` used to drop a topic straight into the archive, so
  nobody ever looked at the result on the live app. Those outcomes now stay on
  the active board in an *Abnahme* bucket with two ways out: sign it off (→
  Erledigt) or resume the conversation, which returns the topic to the routine's
  queue. Backed by `admin_feedback.reviewed_at`, deliberately not a new status
  value — the autonomous routine's contract is status-only and unchanged. Topics
  that ended before the gate existed are backfilled as reviewed.

### Changed

- **The lifecycle map now has the shape of the machine it describes.** Rückfragen
  and the terminal states were listed under the diagram as an "Abzweigungen &
  Endstationen" footer, which is not what they are. A Rückfrage is now drawn
  inside the stage it detours from and loops back into, and the path ends in a
  visible fork: either geshipped or handed to an issue — after the sign-off.

- **One word per bucket across the whole admin panel.** The charts drop from a
  bar-per-bucket to the four that carry information, in the order a topic walks
  them: ToDo · Offen (in Arbeit, Rückfragen, Abnahme) · Geshipped · Issue
  erstellt — all labelled from the same source the filter chips use, so they
  cannot drift apart. The archive tab is now "Erledigt", and the totals line —
  the quick analytical read — is shown in the docked FAB panel too instead of
  being dropped there.

### Known debt

- The mobile/tablet gate from #307 is red on `main` (704 findings, all on
  `/login` and the shared topbar: 41–38 px form controls, 16 px trust links,
  sub-12 px labels). Verified identical on `origin/main` and on this branch, so
  this release neither causes nor worsens it. Needs its own pass.
  *Resolved in 0.56.2 — the cause was app-wide, not login-specific.*

## [0.55.4] - 2026-07-29

### Fixed

- **A stale Starscape install was invisible and sticky — the tray never said
  which build was running, and a manually downloaded newer build never took
  over.** Ships wallpaper-app **0.4.2**. Three gaps, one story: (1) several
  tray states (sign-in required, checking, downloading, failed) showed no
  version at all, so a signed-out alpha install could not tell a fresh build
  from a months-old one — every label now names the running version. (2) A
  clamped update-feed response (signed out on a locked ring) still names the
  lower ring's version; when even that beats the running build the tray now
  flags "outdated" — proof that needs no sign-in, display-only, never
  installed from. (3) The autostart `Run` value kept the path it was first
  written with, so a manually downloaded newer exe — the documented way out
  of the 0.4.0 sign-in deadlock — lost the singleton race to the old build on
  every boot, forever. Startup now re-points an enabled `Run` entry at the exe
  that actually holds the mutex. 45 wallpaper-app tests green (3 new).

## [0.55.3] - 2026-07-29

### Fixed

- **Starscape's weekly Verse-News wallpaper was blank ("No Verse News this
  week") while the feed itself was perfectly healthy.** The Comm-Link Wiki
  API's `images` include also lists a post's embedded clips
  (`source.mp4`/`source.webm`), and the image cache collapsed every asset of a
  media id onto one cache key — so it picked the .mp4 as its download sample
  and re-fetched ~390 MB of undecodable video on every single request, without
  ever recording a failure. That pushed `fetch-verse-news` from ~2 s to
  15–22 s, past the budget `starscape-summary` allows it, and the summary's
  empty-card fallback rendered as a legitimate 200. Video urls are now filtered
  out of the image path (deny-list with tests), guarded again at the cache
  boundary, and the cache refuses video/audio content-types, >12 MB payloads
  and >16 MP sources up front; cache warm-up is capped at 6 s per request.
  Measured: 2.6 s per call, wallpaper renders real news again.
- **The summary then hit the edge worker's memory limit (HTTP 546) the moment
  it had real images to draw.** Five full-resolution sources inlined as base64
  and decoded in the resvg heap at once was over budget at any render width
  above ~1280 px. The renderer now requests the smallest stored variant each
  role actually paints (w400 for the ~120 px strip thumbnails, w800 for the
  full-bleed hero) and caps accepted bytes per role — an oversized source is
  skipped in favor of the next candidate instead of taking the render down.
  Verified at 1920×1080, 2560×1440 and 3840×2160 against production.
- **The `news-images` bucket sat at 856 MB of its 1 GB quota** because the
  #295 compaction backfill had shipped but never been executed. Ran it:
  244 sources rewritten to the variant ladder, 0 failures, bucket now
  ~58 MB. The feed serves ladder urls exclusively (no legacy `cover.*` left).

## [0.55.2] - 2026-07-28

### Fixed

- **The 3D ship view was dead in production — for every visitor, since the CSP
  landed.** Not just the new hardpoint markers: the always-on 3D view and the
  Showroom too. Everyone got "3D-Modell konnte nicht geladen werden". The
  Content-Security-Policy from #200 denied four things `<model-viewer>` needs to
  render a Draco-compressed hull: `blob:` in `img-src` (three.js decodes glb
  textures into blob URLs), in `connect-src` (it fetches them back) and in
  `worker-src` (the Draco decoder runs in a blob worker), plus
  `'wasm-unsafe-eval'` in `script-src` for the decoder's WebAssembly module —
  deliberately not `'unsafe-eval'`, which would also permit `eval()`. The
  decoder itself is fetched from Google's CDN, so `https://www.gstatic.com` is
  allowed in `connect-src` as well.

  Nothing caught this because nothing could: the build was green, the tests were
  green, and the app degraded politely instead of failing. Reproduced by serving
  the production build locally under the exact deployed policy, then confirmed
  fixed the same way — model loads, all 96 markers visible, clickable and
  placed.

### Added

- **A build-time guard so the 3D view cannot be switched off unnoticed again.**
  `npm run check:csp-3d` (wired into `prebuild`) fails the build if the policy
  in `vercel.json` loses any source the renderer depends on, and says which one
  and why.

## [0.55.1] - 2026-07-28

### Fixed

- **The hardpoint markers on the 3D ship were invisible and unclickable.**
  `data-visibility-attribute` belongs on each hotspot, not on `<model-viewer>`,
  so model-viewer never marked any marker as visible — and the stylesheet used
  that missing flag to fade markers to 25% *and* strip their pointer events.
  Every one of the 96 markers shipped in 0.55.0 was therefore dead on arrival.
  The attribute now sits where model-viewer reads it, and the occlusion rule
  only dims: a marker behind the hull recedes but stays clickable, so a wiring
  slip can never again turn the whole feature off. Found by driving the real
  rendered model in a browser — a DOM-only check cannot see this, because the
  markup was correct and only the rendered result was wrong.

## [0.55.0] - 2026-07-28

### Added

- **Hovering a component now shows where it sits on the 3D ship.** The loadout
  list, the orthographic hull map and the 3D model are three views of one
  selection: point at a component row and its marker lights up on the model,
  point at a marker and its row lights up. The marker positions are read out of
  the ship's own `.glb` — CryEngine's `hardpoint_*` / `helper_*` locator nodes
  survive the export pipeline and are named exactly like the codex port names,
  so nothing has to be re-extracted and no coordinate convention has to be
  guessed. 96 of the Cutlass Black's 100 ports resolve to a marker; the rest are
  abstract ports with no physical presence on the hull. Ships whose model
  carries no locators are unchanged.

## [0.54.0] - 2026-07-27

### Changed

- **Both desktop apps now present themselves through one download panel.**
  Starscape and the Data Uploader had grown separate download blocks — a tinted
  CTA card in the Starscape header vs. a full-width release table on the Data
  Upload page — so the two never read as parts of the same product family. Both
  (and the viewer-facing `/download` page) now render the same minimal
  `sc-app-download-panel`: icon, name, version and the download button(s) are all
  that stays visible, while size and hash move into each button's tooltip and the
  platform caveats, ring-lock warning and release notes move behind a single ⓘ
  toggle.
- **The Data Uploader gave up its top-level nav entry.** A permanent menu slot
  for a tool only collaborators and admins can open was too much room. Its
  everyday entrance is now a single collapsed line on the Codex Bridge — the
  Codex is what the uploader feeds — which expands into the shared download panel
  for exactly those roles, and renders nothing at all for everyone else. The
  bundle history opens from there as a popup instead of stretching the page, and
  `/uploader` remains reachable as the full-size surface behind it.

### Added

- **A Starscape download pitch that shows the product instead of describing it.**
  Three seconds after landing on Starscape, a small poster slides in whose mock
  desktop crossfades through real gallery wallpapers — which is precisely what
  the tray app does. It appears at most once per browser session and only on a
  desktop-sized viewport (a Windows tray app cannot be installed from a phone);
  the ✕ opts out permanently, while any other dismissal simply lets it return on
  the next visit. The Data Uploader deliberately gets no such pitch.

## [0.53.0] - 2026-07-27

### Added

- **Codex Showroom — 3D ship liveries are now a first-class destination.** A new
  public gallery at `/codex/showroom` surfaces the interactive 3D liveries
  datamined from the current game build: a spotlight for the newest covered ship
  plus a grid of every ship that has liveries, each linking into its existing
  ship detail (where the 3D viewer already lives). The Codex Bridge gains a
  self-hiding billboard and a nav link into the Showroom, and a "Holo-Ready"
  badge now marks ships that have interactive 3D liveries on their cards.
  Everything is derived at read time from a new `ship_skins_index` view — the
  livery and ship counts are dynamic and track whatever the data-uploader has
  ingested for the current build, so the Showroom stays version-accurate patch
  over patch with no manual seeding. Discovery-only surface: no multi-MB `.glb`
  and no 3D library load on the Showroom route itself. (P1 of the Showroom
  rethink; viewer elevation, photo/share mode, and uploader-side quality follow
  in later phases.)

_Note: the deep-knowledge `supabase.md` schema doc does not yet enumerate the
`ship_skins` / `ship-skins` / `ship_skins_index` layer (pre-existing gap);
tracked for a docs pass._

## [0.52.0] - 2026-07-27

### Added

- **Replying to an archived feedback topic reopens it.** Answering in the thread
  of an archived topic now brings it back onto the active board as ToDo, so the
  autonomous routine picks it up again — the natural "let's keep going here"
  gesture that already worked for shipped topics now works for the whole Archive.
  `issue_created`, `declined` and legacy `rejected` are flipped straight back to
  `open` by a database trigger the moment an admin replies (clearing the issue
  link and the decline reason); `shipped` keeps its existing post-ship
  continuation. A hint above the composer on archived topics says as much before
  you type.

## [0.51.0] - 2026-07-27

### Added

- **Every feedback topic now has a number you can refer to.** The admin board
  shows a quiet `#42` ahead of each topic title — in the Übersicht rows (compact
  panel and full page) and on the Abarbeiten card — so a topic can be named in a
  conversation instead of quoted or identified by its uuid. The number is a
  database column fed by a sequence, **not** a position in the list: it is
  assigned once at creation and never moves, however the board is filtered,
  searched, re-sorted or pruned. Existing topics were numbered by age, so `#1` is
  the oldest entry on the board. The board search takes it too — typing `42` or
  `#42` jumps to that topic, matched exactly (`#4` is not `#42`) and ranked above
  topics that merely mention the digits. Admin-only: the number is not shown to
  the author of a user-submitted topic. Feedback 21587480.

## [0.50.0] - 2026-07-27

### Added

- **Codex — hardpoint positions on the hull (#137 part 3).** A ship's loadout
  list can now be *located*: pointing at a hardpoint row highlights a marker in
  a top-down and a side schematic of the hull, and pointing at a marker
  highlights its row. Collapsed rows ("3× S3") light up all three of their
  mounts. The coordinates come from the ship's own `.cga` mesh in `Data.p4k` —
  the desktop uploader now reads the mesh's helper-node transforms and joins
  them to the item ports and default-loadout mounts by exact node name, so a
  marker is either the real mount point or absent. Additive migration
  (`codex_item_ports.helper_name/position/rotation`) plus a ship-level map in
  the payload; ingest accepts both the new and the old shape.
  _Ships already in the catalog show no positions until the admin re-runs the
  uploader — the previous category-grouped list is exactly what they keep.
  The deck / interior view (#137 part 4) is not part of this._

## [0.49.2] - 2026-07-27

### Changed

- **Feedback board — the docked panel now shows the threads, not the chrome.** In
  the small (docked) FAB panel the control rows and the new-topic composer used to
  stack ahead of the list and squeeze it down to barely one visible thread. The
  compact panel is reorganised so the thread list owns the space: the new-topic
  composer collapses to a slim **＋ Neues Thema** bar that opens the full composer
  on demand (and folds back once the topic is sent); search and the status/author
  chips fold behind a **⌕ / ⚲ Filter** cluster on a single filter row next to the
  Aktiv/Archiv tabs, with a marker when a hidden filter is active; and the
  motivating "shipped" totals line is dropped in compact (the numbers live in the
  Fortschritt tab). The processing mode ("Abarbeiten") gets a matching tighter
  vertical rhythm. The full-page board is unchanged. Feedback 3133f9.

## [0.49.1] - 2026-07-27

### Changed

- **Codex "Where to buy" — matches far more items now (#254).** Purchase lookup
  now matches against the item's English name (UEX is English-only, so German
  display names like "A03-Snipergewehr" previously never matched "A03 Sniper
  Rifle"), tolerates livery/paint variants via token-subset matching, and
  searches both the "Personal Weapons" and "Gadgets" UEX categories for FPS
  gear. Verified against the live API — e.g. A03 Sniper Rifle, P4-AR, S-38
  Pistol and multi-tools now resolve dozens of purchase locations that used to
  show "no data".

## [0.49.0] - 2026-07-26

### Added

- **"Enter sendet" is now a per-user setting** (Einstellungen → Eingabe). Which
  key sends a message is a matter of taste, so each user picks their own mapping
  instead of living with a fixed one. On (the default) keeps the chat convention:
  Enter sends, Shift+Enter breaks the line. Off mirrors it: Enter breaks the
  line and only **Ctrl/Cmd+Enter** (or the send button) sends. Ctrl/Cmd+Enter
  sends in both mappings, whichever key inserts the newline also continues a
  bullet/numbered list, and the hint under the field names the mapping that is
  actually active. The choice applies to every composer — new topic, thread
  reply, the answer box in the processing mode and the user feedback panel — and
  is remembered per browser (`sc.composer.sendOnEnter`, essential category like
  the language choice, so a deliberately chosen mapping is never silently lost).

## [0.48.2] - 2026-07-26

### Added

- **Codex — "Where to buy" panel (#254 / #255, part of #187).** Item and weapon
  detail pages now show where to purchase the item and at what price, sourced
  from the UEX Corp API via a new server-side proxy (`uex-proxy` edge function;
  the UEX token stays a server secret, never in the client). Buy options list
  price (aUEC), terminal, and physical location, sorted cheapest first, with a
  community-data caveat + attribution. Items whose UEX name differs from ours
  (skin/livery variants) fall back to a graceful "no purchase data" state.
  _Matching is by name within a UEX category; base-name/token-subset matching is
  a planned follow-up to also cover variants._

## [0.48.1] - 2026-07-26

### Fixed

- **Enter sends again in the feedback chat.** The formatting-toolbar release had
  moved sending to Ctrl/Cmd+Enter and given plain Enter to list continuation, so
  pressing Enter simply swallowed the message. Enter is the send key again in
  every composer (new topic, thread reply, processing answer); **Shift+Enter**
  inserts the newline and continues a bullet/numbered list; **Ctrl/Cmd+Enter**
  keeps sending as well. Empty drafts are still never sent, and Enter mid-IME
  composition commits the candidate instead of sending. Feedback aa8d5b18.

## [0.48.0] - 2026-07-26

### Added

- **Feedback for everyone — viewers and collaborators get their own feedback
  panel.** Non-admins deliberately never see the admin board, which also meant
  they had no way to send feedback at all. They now have their own FAB: write
  feedback (markdown + screenshots, same composer as the admin board) and follow
  what became of it under "Mein Feedback". Each submission lands as a normal
  topic on the admins' board, attributed to its author, so the existing workflow
  handles it unchanged. The author sees a deliberately coarse state — *In
  Bearbeitung*, *Rückfrage an dich*, *Umgesetzt*, *Nicht umgesetzt* — and never
  anything from the internal admin conversation, which stays admin-only in the
  database. An admin can reply to the author directly (optionally as a question,
  which parks the topic until they answer) and, instead of plainly deleting a
  topic, can decline it with a mandatory explanation the author gets to read.

## [0.47.7] - 2026-07-26

### Changed

- **Admin feedback — the processing mode only holds what waits on you.** The
  "Abarbeiten" queue used to list untouched ToDo topics after the Rückfragen,
  which read as a backlog to work off. But a ToDo is a topic *you* wrote that now
  waits on the routine — there is nothing to answer there. The queue is now the
  open Rückfragen alone, oldest first; a topic enters it the moment the routine
  asks something back and leaves it when you answer. ToDos stay fully visible in
  the Übersicht list and in the dashboard's ToDo counter. The view-switch badge
  and the scope counts follow the narrowed queue, so they promise what the mode
  shows. Feedback b0cc6efc.

## [0.47.6] - 2026-07-26

### Fixed

- **Crafting data was empty for every blueprint (part of #187).** A
  `CraftingBlueprintRecord` nests everything under a `blueprint` node, but the
  extractor only ever read the record's top level — so category, crafted item and
  ingredient list came back empty for **all 1595** blueprints in the live build.
  Reading the nested node resolves **1588 crafted items and 1594 ingredient
  lists** (916 of them FPS armour, 210 FPS weapons), including per-material
  quantities, recipe slot names and craft times.

### Added

- **Codex — "crafting materials" on item detail.** Items now show what it costs
  to manufacture them (materials, quantities, minimum quality, craft time). The
  existing panel only showed the inverse — what an item can be used to build.

### Notes

- **"Where can I buy it" is not datamineable.** Audited against the live archive:
  item records carry no price, and the shop-inventory files that do carry prices
  use a pre-4.0 id space where **none of the 6317 ids** resolve against current
  game data. The codex omits purchase locations rather than showing something
  wrong; see `docs/concepts/codex-extraction-output.md` §0b.
- The new crafting panel fills in once a catalog is re-extracted and ingested with
  the updated uploader.

## [0.47.5] - 2026-07-26

### Added

- **Codex — FPS armor stat block (#253, part of #187).** Personal-armor items
  (`Char_Armor_*` slots) now carry a stat block: the extractor routes them
  through the same generic component-stat dump ship components use, so
  `SCItemSuitArmorParams` / `SCItemClothingParams` values (resistances,
  temperature ratings, capacity) surface on the item detail. Renders when
  present, graceful empty otherwise. *Note:* the values light up in the live app
  only after a new uploader-binary release carrying this extractor and a fresh
  P4K re-extract + upload — the current build predates the change.

## [0.47.4] - 2026-07-26

### Added

- **Admin feedback — the Fortschritt view now maps the lifecycle and shows the
  routine's pace.** A live **Lebenszyklus** map draws the status machine from
  `docs/feedback-routine.md`: every stage a topic can be in (ToDo → In Arbeit →
  Geshipped, plus the Rückfrage branch and the terminal issue/legacy stages) and
  every branch it can take — the routine's question and the answer back, the
  reaper reopening a stale claim, the review hold, the post-ship continuation
  loop — each annotated with how many topics sit there right now. Next to it:
  a **Durchsatz** sparkline (ships per week over the last 12 weeks) and, per
  window, the **median time-to-ship** and the **Rückfrage rate**. Everything is
  always-on and read-only — the view deliberately has no filters or toggles.

## [0.47.3] - 2026-07-26

### Added

- **Admin feedback — post-ship continuations surface on the active board.** The
  20-min routine now posts a review reply after every ship and reopens a shipped
  topic when the admin replies to it (review & continue loop). The panel now
  recognises that reply immediately: a shipped topic whose newest thread message
  is the admin's — posted after the ship — reads as **ToDo** on the Active tab
  (with a small "Fortgesetzt/Continued" pill), instead of sitting unnoticed in
  the Archive until the routine picks it up. Purely derived from `shipped_at` +
  message timestamps; no schema change.

## [0.47.2] - 2026-07-26

### Added

- **Codex — dedicated FPS equipment section (#251, part of #187).** A new
  `codex/fps` section curates on-foot gear analogous to the ship/blueprint
  codex: FPS weapons (with sub-type, manufacturer, size and grade facets) and
  personal armor (filtered by equip slot — Helmet / Torso / Arms / Legs /
  Undersuit / Backpack). Each item links to the existing detail view, which
  already renders the weapon stat block and crafting usage. Armor has no rich
  stat block in the current extract yet (tracked as #253); those cards degrade
  gracefully to name / grade / size / slot / manufacturer.

### Fixed

- **Codex — untranslated item names no longer leak Star Citizen's raw
  placeholder.** Entities whose localized name ships as the game's
  "! … TRANSLATION NOT FOUND FOR LOCID … !" marker now fall back to the English
  name (or a humanized class name) across the whole codex, instead of printing
  the marker.

## [0.47.1] - 2026-07-26

### Changed

- **Codex ship detail — always-on 3D view at hero level (#252, part of #137).**
  The interactive 3D livery/skin viewer now renders directly beneath the hero
  instead of near the bottom of the page below the spec sheet, so the ship's 3D
  model stays on-screen (closer to the RSI site's layout). It keeps its
  deliberate lazy-load: expanded by default on desktop (the ~3 MB glb loads
  immediately), collapsed by default on mobile (opened on demand to spare
  cellular data). Ship comparison stays on the existing floating compare tray —
  no duplicate comparison surface was added.

## [0.47.0] - 2026-07-26

### Fixed

- **Data Uploader — no more hourly sign-out during multi-hour uploads.** A full
  extract can take up to ~8h to upload, but the catalog and skin upload stages
  captured one access token at stage start and reused it for the entire run.
  Past the ~1h Supabase JWT lifetime every remaining request returned 401, so a
  long upload "logged itself out every hour". The upload stages now resolve a
  **fresh token per request** (wired to the session refresh that rotates the
  token silently near expiry), so a run stays authorised from start to finish
  regardless of the token TTL.
- **Data Uploader — tray icon was invisible/transparent in the installed app.**
  The tray (and window) icon file was never bundled into the package, so
  `nativeImage` fell back to an empty image — a blank tray slot. On top of that
  the near-black brand icon vanished against the dark Windows taskbar. Ships a
  dedicated bright, transparent-background tray icon, bundled as an app resource
  and loaded from the packaged resources path.

### Added

- **Data Uploader — sign in on every launch.** Opening the app now requires a
  fresh login instead of silently reusing the stored session, giving each run a
  token that lasts the whole upload. The unattended auto-start path keeps using
  the saved session so scheduled auto-runs are unaffected.
- **Data Uploader — "back" now warns before discarding progress.** Pressing back
  during a running extraction or an in-flight/resumable upload opens an
  SCC-styled confirmation overlay; only on confirm is the extraction aborted or
  the upload paused (it stays resumable), so a stray click can't throw away
  hours of work.

## [0.46.6] - 2026-07-24

### Fixed

- **Codex ship detail — redundant, over-tall ship render under Standard Loadout
  (481fc015).** The read-only hardpoint layout drew the ship art a second time
  in a center column between the slot clusters. That figure was
  `align-self: stretch`, so on ships with many hardpoints its frame grew to the
  full height of the tallest cluster column — a very tall, mostly empty panel
  showing exactly the image the detail hero already shows top-left. No hardpoint
  markers were positioned on it (clusters dock in their own grid columns,
  grouped by functional category, because the extract carries no positional port
  data), so the render was purely decorative. Removed it and collapsed the
  layout to two cluster columns.

## [0.46.5] - 2026-07-24

### Fixed

- **Data Upload — correct release shown on first open (e892e715).** Opening the
  Data Upload page for the first time showed the picked channel (alpha for
  admins) but not its version, until you toggled channels and back. The parent
  started at `stable` and fired a load before the channel-picker re-defaulted to
  the role's top ring, so two channel loads raced and a late `stable` response
  clobbered the freshly-loaded `alpha` release. Added a latest-wins guard that
  drops a channel load whose response arrives after a newer channel was picked.

## [0.46.4] - 2026-07-24

### Fixed

- **Feedback panel — visible per-card boxing in the FAB panel (cfa46ac2).** In
  the embedded feedback panel each topic card shared the exact same
  `bg-2 → bg-1` gradient as the panel behind it, so the individual feedbacks
  blended together and the separation was hard to read. Embedded cards now sit
  on the more prominent `--sc-bg-3` surface with a clearer border + subtle
  shadow, so every feedback reads as its own boxed area again. Full-page board
  unchanged.

## [0.46.3] - 2026-07-24

### Fixed

- **PWA — silent update on a fresh open, reload prompt only while active
  (4f9fcff8).** A newer build that is already ready when the site opens is now
  activated and loaded silently, so a returning visitor simply gets the newest
  version with no reload button. A build that lands later — while you are already
  on the page — still raises the deliberate reload prompt so you don't lose your
  view. A once-per-session guard caps silent reloads at one, so a persistent
  "ready" state can never loop the page.

## [0.46.2] - 2026-07-24

### Changed

- **Feedback panel — filter bar decluttered (Phase 1 of 605d317d).** Status and
  author quick-filters now share one compact row; the horizontal jump-TOC strip
  and the per-chip counts are gone. A single motivating totals line replaces
  them — open Rückfragen + shipped so far for the current filtering, with "In
  Arbeit" deliberately omitted. Phases 2 (Abarbeitungsmodus view toggle) and 3
  (progress dashboard + confetti) follow.

## [0.46.1] - 2026-07-24

### Changed

- **Data Upload / download page: release notes are always inline.** The release
  notes no longer sit behind an aufklappbar `<details>` toggle — they render
  inline by default and quieter (subtle label + muted body, no boxed `<pre>`).
  Applied to both `/uploader` and the minimal `/download` surface. (2ebe600e)

## [0.46.0] - 2026-07-24

### Added

- **Verse News: recent-videos rail with hover-dwell "watched" tracking.** A
  dedicated "Recent Videos" row surfaces the ~5 newest YouTube clips at the top
  of Verse News. Resting the pointer on a clip for ~1.5 s — or opening it — marks
  it "watched"; watched clips drop out of the rail on the next load so it stays
  fresh with newer content, while the current view stays stable (a watched
  snapshot keeps cards from reshuffling under the cursor). Watched state persists
  per user in localStorage under the existing preference consent (#130). Videos
  are removed from the default "Alle" stream to avoid showing each clip twice;
  selecting the YouTube channel still lists them all. (news, #146)

## [0.45.0] - 2026-07-24

### Added

- **Starscape desktop builds are now tracked in `desktop_releases`.** The
  wallpaper-app (Starscape) registers alongside the data-uploader via a new
  `product` discriminator, and the Starscape gallery page shows the current build
  version + a hash-verified download resolved through the public
  `starscape_latest_release()` RPC — falling back to the never-stale
  `wallpaper-app-latest` alias so the button always works. The CI prints the
  register SQL on a tagged release for a reproducible flow. Ships wallpaper-app
  0.3.2 (the low-resolution-source skip, #199). (starscape)

## [0.44.3] - 2026-07-24

### Changed

- **Feedback panel: guided one-at-a-time answer flow.** In the embedded feedback
  panel the overview now opens only the first still-unanswered Rückfrage instead
  of expanding every open question at once. Answering a question folds it away
  (animated height/opacity collapse), lets it bubble to the top, and opens the
  next unanswered question, scrolling it into view — so working through the
  admin's open questions reads as a guided flow rather than a wall of open
  threads. The full-screen board is unchanged (every card stays open there).
  (admin-feedback)

## [0.44.2] - 2026-07-24

### Changed

- **Feedback panel: topics collapse to dated one-liners.** In the embedded
  feedback panel each topic now reads as a single clickable row — chevron ·
  generated title · author · status — instead of a two-line head plus preview.
  Active topics are grouped under non-interactive day headings (Today /
  Yesterday / date), and the per-row timestamp is dropped in the panel since the
  heading already carries the date; the full-screen board keeps its author and
  timestamp. The title is derived from the topic body so it is always available.
  (admin-feedback)

## [0.44.1] - 2026-07-24

### Removed

- **Data Upload / p4k history: redundant bundle summary strip.** The aggregate
  overview above the patch-version list (total bundles, channel count, and the
  latest-bundle-per-channel chips) duplicated information already shown per patch
  version below it, so it was removed — the screen now leads straight into the
  per-patch entries. The section header and the admin "show disabled" toggle are
  unchanged. (p4k)

## [0.44.0] - 2026-07-24

### Added

- **Codex: Upcoming Ships.** A new public view under the Codex lists ships
  announced on the public RSI ship-matrix that aren't in our datamined game data
  yet — the difference between what RSI lists and what the live build holds. A
  periodic edge function (`rsi-upcoming-ships`) scrapes the matrix and diffs it
  against the uploader-ingested ships (`codex_ships`), splitting the result into
  "In concept" and "Flight-ready on RSI" blocks; cards deep-link to RSI. (codex)

## [0.43.0] - 2026-07-23

### Added

- **Feedback board: status filter + quick-access TOC.** The admin feedback board
  gained a status quick-filter (Rückfragen / open / in progress, with live
  counts) alongside the existing author filter, and a horizontal quick-access
  table of contents that jumps straight to a topic — leading with and
  highlighting the Rückfragen still awaiting the admin's answer. In the embedded
  panel an "expand/collapse all" toggle closes every topic to just its heading so
  the board stays scannable. (admin-feedback)

### Fixed

- **Feedback chat: screenshot attachments work again.** Pasting, dropping, or
  picking an image failed with "Bild konnte nicht verarbeitet werden" because the
  hardened Content-Security-Policy (`img-src` without `blob:`) blocked the `blob:`
  object URL the composer used to decode images. The composer now decodes via
  `createImageBitmap`, which needs no URL and is CSP-independent. (admin-feedback)

## [0.42.0] - 2026-07-23

### Changed

- **Desktop-release promotion moved inline into the Data Upload page.** Admins
  now roll a version forward through the alpha → beta → stable rings from a
  compact, admin-only row right under the current release — where builds are
  already downloaded with a channel picker — instead of a separate
  `admin/desktop-releases` page. The old admin route and its nav link are
  removed; collaborators and viewers never see the control. The underlying
  `promote_desktop_channel` RPC (admin + monotonicity enforced server-side) is
  unchanged.

## [0.41.11] - 2026-07-23

### Fixed

- **Verse News: promo/ad "comm-links" no longer open a broken RSI page.** The
  star-citizen.wiki API occasionally surfaces storefront ad promos as comm-links
  (e.g. "Fly with D-Box" → `/promotions/<code>`, which 404s), and entries with no
  permalink fell back to the bare `/comm-link` index — both gave a card whose
  "open on RSI" link dead-ended on a 404 or a redirecting RSI error screen. The
  feed now keeps only real article permalinks (`/comm-link/<category>/<id>-<slug>`),
  so every news link opens an actual article. Ship-promo transmissions that RSI
  redirects client-side (e.g. "Grey's Market Basher") return 200 and are kept —
  they are indistinguishable from a normal article server-side. (news)

## [0.41.10] - 2026-07-23

### Fixed

- **Weekly Verse-News summary wallpaper no longer fails at 1440p/4K.** The
  transparent-thumbnail fix in 0.41.7 measured PNG alpha by fully decoding each
  image, which pushed the `starscape-summary` edge function over its memory
  limit (HTTP 546) for every request ≥1920×1080 — so the desktop app's boot
  summary always fell back to a gallery image. Image selection now reads only the
  file header (dimensions + alpha flag, no pixel decode) and the render width is
  capped at 1920 px (the wallpaper is scaled to the screen anyway). Verified live
  at 1080p, 1440p, 4K and ultrawide.
## [0.41.9] - 2026-07-23

### Security

- **P4K extractor hardened against zip-slip / path traversal.** The hull-geometry
  writer trusted archive-entry names and `.mtl` texture references verbatim, so a
  crafted or corrupt `Data.p4k` could write outside the work directory. Every
  write is now containment-checked against its base dir. The Windows dev-only
  `npx` fallback additionally refuses shell metacharacters, and the Python
  dependency set is fully version-pinned (AES/crypto libraries included).

### Fixed

- **Accessibility (WCAG 2.1 AA).** Muted/secondary text now meets the 4.5:1
  contrast minimum on every screen (was ~3.45:1). The admin user table's sortable
  columns are keyboard-operable and announce their sort state to assistive tech.
  Placeholder-only inputs across hangar, admin and loadout editors gained
  accessible names, and the Codex landing page always exposes a page heading.
- **Codex build date now follows the app language** (de/en) instead of the
  browser locale.

### Changed

- **Tightened web security headers.** The Content-Security-Policy no longer allows
  inline scripts and constrains images to the actual CDN/storage hosts; a
  Cross-Origin-Opener-Policy header was added. Installable PWA icons (192/512 PNG)
  are now shipped.
- **Desktop auto-updater** orders pre-release rings (alpha/beta) by real SemVer
  precedence and only hands genuine http(s) links to the OS browser.
- **`desktop-latest` edge function** sets an explicit (private) `Cache-Control`
  and an `Allow` header on 405 responses (RFC 9110/9111). *Requires an
  edge-function deploy to take effect.*

## [0.41.8] - 2026-07-22

### Fixed

- **Product analytics: pageviews now reach PostHog Web Analytics.**
  Route-change pageviews sent a relative `$current_url` (e.g. `/codex/ships`), so
  PostHog parsed an empty `$host` from it — and Web Analytics, which groups
  pageviews by host, silently dropped every one ("No pageview events detected").
  The `$current_url` is now absolute (origin + path, with the query string and
  fragment still stripped for privacy), restoring a real `$host`/`$pathname`. The
  page already open when statistics consent is granted is now captured too,
  instead of only future navigations — so the landing page, the most common
  pageview, is no longer lost. (analytics)

## [0.41.7] - 2026-07-22

### Fixed

- **Starscape desktop app now shows the real SCC brand icon.** The bundled tray
  icon was placeholder artwork (a purple "A" glyph); regenerated from the
  canonical SCC favicon.
- **Task Manager now lists the process as "Starscape" with its icon.** The
  binary carried no Windows resource, so it appeared as the raw
  `starscape-wallpaper.exe` with a generic icon. A version/icon resource is now
  embedded (`FileDescription = "Starscape"`), and CI hard-fails a release that
  doesn't embed it.
- **Tray menu entry renamed "Open Starscape" → "Open Starscape website"** to make
  clear it opens the web gallery.
- **Weekly Verse-News summary no longer renders an empty thumbnail.** When a news
  item's primary image was a mostly-transparent title-card overlay (e.g. "Alpha
  4.9 Frontier Tensions"), the summary wallpaper showed a blank box. It now picks
  an opaque, landscape image from the item's other images — mirroring the
  website's news thumbnails.

## [0.41.6] - 2026-07-21

### Fixed

- **"Playable" status no longer shown when the game is under maintenance.** The
  Verse News status chip took RSI's overall indicator at face value, which stays
  "operational" during a scheduled Persistent Universe maintenance — so it read
  "Playable" while the PU was actually down. The headline now reflects the
  Persistent Universe component's state, so a PU maintenance/outage shows as such
  at the top; the per-service drill-down is unchanged. (admin feedback)

## [0.41.5] - 2026-07-21

### Fixed

- **Desktop uploader: uploads no longer fail with "unknown release token".**
  The desktop-channels migration dropped `desktop_releases.is_current`, but four
  edge functions (`ingest-bundle`, `ingest-skins`, `ingest-catalog`,
  `verify-release-token`) still validated the release token against that column.
  PostgREST erroring on the missing column left every upload rejected —
  regardless of a valid, registered token — even while the app's connection pill
  showed "connected" (the pill only checks the session, not the release token).
  Release-token validity now keys on `token_revoked` (mirroring `desktop-latest`),
  and a schema/query error surfaces as an honest `server_misconfigured` (500)
  instead of a misleading token error. In-progress extractions resume without
  re-extracting.

## [0.41.4] - 2026-07-21

### Changed

- **Admin feedback board: topics you've answered are now marked "Answered".**
  When you reply to a routine's follow-up question, the topic shows a distinct
  "Answered" pill (instead of the generic "Needs input") so you can tell at a
  glance which questions are waiting on you versus already handed back to the
  routine. (admin feedback)

## [0.41.3] - 2026-07-21

### Changed

- **"What's New" page now shows only the last 3 months by default.** Older
  releases are collapsed behind a "Show N older releases" button (and can be
  folded away again), so the changelog opens focused on recent changes instead
  of the full history. (admin feedback)

## [0.41.2] - 2026-07-21

### Changed

- **Ship 3D livery viewer is now collapsible and remembers your choice.** The
  viewer can be folded away via its header; the open/closed state is saved and
  reused across ships and pages. First-time default adapts to the device —
  expanded on desktop, collapsed on mobile so the 3D stage doesn't dominate a
  phone screen. While collapsed the ~3 MB 3D model is not downloaded at all.
  (admin feedback, part of #137)

## [0.41.1] - 2026-07-21

### Changed

- **Codex ship detail: the "View on RSI" button now opens the name-sorted RSI
  ships listing** (`sortField=name`) instead of the unsorted store landing, so
  you can scan alphabetically to your ship. (admin feedback)

## [0.41.0] - 2026-07-19

### Added

- **Loading & transition animations across the app.** Switching views or waiting
  for content used to feel frozen — Verse News showed almost no motion before
  content appeared, and Starscape's grid was just thin empty stripes while
  images loaded. A shared "sensor sweep" motion system now makes every wait read
  as the ship scanning: a navigation scan bar spans the top on slow switches
  (and stays hidden on fast/cached ones, with a "weak signal" note if a load
  really drags), Verse News skeletons pulse with a visible cyan phosphor sweep
  and HUD corner brackets, and Starscape tiles reserve their space — no more
  collapsed stripes — and "power on" out of a blur as each image decodes. Routed
  views develop in on arrival, tab taps give instant feedback, and the whole
  system stays GPU-light on mobile and honours the OS "reduce motion" setting.

## [0.40.0] - 2026-07-19

### Fixed

- **Starscape wallpaper app: corrupt ("grainy") wallpapers.** A truncated image
  download (a mid-stream network hiccup) could still pass the size check and be
  set as the desktop background, producing heavy grain/scanline artifacts. The
  native app now rejects short reads (Content-Length mismatch) and incomplete
  JPEG/PNG data (magic bytes + EOI/IEND trailer), so a partial image can never
  become a wallpaper.
- **Starscape wallpaper app: silent startup failures.** The windowless tray app
  ran with `panic = "abort"` and no logging, so any startup problem vanished
  without a trace ("it just doesn't start"). It now writes a diagnostics log to
  `%APPDATA%\StarscapeWallpaper\starscape.log` (panic hook + startup milestones +
  GDI+/decode failures) and always shows a tray icon (system fallback when the
  bundled icon can't load), so it never runs invisibly.

### Changed

- **Never-stale desktop-app download.** The Starscape "Download for Windows"
  button now points at a stable `wallpaper-app-latest` alias release (a
  version-less asset the CI republishes on every `wallpaper-app-v*` tag) instead
  of a hardcoded version, so it always resolves to the newest build.

## [0.39.0] - 2026-07-18

### Added

- **Anonymous usage statistics (opt-in).** A new `statistics` consent category
  wires up PostHog (EU region) so we can see which areas of the app get used.
  It is off by default and collects nothing until you allow it in the consent
  banner or under Settings → Browser storage & privacy. No cookies, no user
  identification, no session recording; the analytics library is lazy-loaded
  only after consent, and revoking consent purges its local state. The project
  key is a public, write-only ingest key (same class as the Supabase
  publishable key), not a secret. (#139)

## [0.38.0] - 2026-07-17

### Added
- Public trust pages `/about`, `/legal/privacy`, `/legal/imprint` (DE/EN), linked from the footer and the login card — a credential form without reachable self-description/privacy/imprint pages is a classic phishing-heuristic trigger for AV URL-reputation scanners (Kaspersky "danger of data loss" block on the shared `*.vercel.app` origin).
- Real static `robots.txt`, `sitemap.xml` and `humans.txt` (previously the SPA rewrite answered them with HTML 200 — a soft-404/cloaking signal to scanners).
- JSON-LD `WebApplication`/`Organization` structured data and `application-name` meta in `index.html`; enriched web manifest (`id`, `lang`, `description`, `categories`).

### Changed
- CSP `frame-ancestors` hardened from `'self'` to `'none'` — now consistent with `X-Frame-Options: DENY`.
- Privacy policy and about page disclose PostHog product analytics (EU cloud, first-party proxy) introduced in 0.37.0.

### Fixed
- App crashed at boot (white screen) and every Karma spec errored since the PostHog integration: `import.meta.env` is undefined at runtime because no env-substituting builder is wired — accesses are now optional-chained; PostHog stays dormant until a token-injection mechanism exists.

## [0.37.0] - 2026-07-17

### Added

- **Starscape filters out broken and blank wallpapers automatically.** Corrupted
  or truncated comm-link images (glitch stripes, large blown-out fill blocks)
  and near-empty "pattern" backgrounds with no actual artwork no longer reach
  the gallery. The news crawl now decodes every wallpaper candidate's pixels and
  scores them on entropy, color dominance, uniform bands, bright-fill share and
  edge density before accepting the image — calibrated against the full live
  dataset with zero false positives (genuinely dark space scenes are kept). Six
  existing broken/blank entries were purged from the gallery.

## [0.36.0] - 2026-07-17

### Added

- **Ship detail shows each component's key stats right on its row.** In the
  hangar ship detail view, a component's headline figures now appear directly on
  its hardpoint (and standard-components) row — the quantum drive's **jump range**
  and **drive speed**, and a shield's **HP** and **regen** — instead of only in
  the aggregate "Loadout stats" card. So the jump range stands next to the
  Quantum drive itself. Values come from the existing extracted catalog data (no
  new data source); components without curated headline stats simply show none.

## [0.35.2] - 2026-07-14

### Fixed

- **Connecting the SC Database from the desktop app no longer shows a callback
  error.** The desktop sign-in page (`/desktop/connect`) validated the app's
  local callback against a fixed port range (46800–46899), but the app binds an
  OS-assigned port — so the page rejected every real callback and displayed an
  error instead of signing in. Callback validation now accepts any port on
  `http://127.0.0.1`, matching the desktop connect contract. The security
  boundary is unchanged: the callback must still be a local `127.0.0.1` HTTP
  address, the one-time `state` anti-forgery token must match, and the app only
  accepts the handoff from the official web origin. This retroactively fixes the
  Connect flow for already-installed app versions.

## [0.35.1] - 2026-07-14

### Changed

- **Data Uploader checks for updates automatically — no more manual button.** The
  header's "check for updates" button is gone; the uploader now checks silently at
  every natural moment (launch, and each step/navigation), throttled so rapid moves
  don't hammer the feed and skipped while a download is already in flight. Unlike the
  old button, these background checks never raise an error banner on a feed outage.
  The startup check and 6-hour periodic re-check are unchanged. (data-uploader v0.15.0)

## [0.35.0] - 2026-07-13

### Added

- **Starscape desktop wallpaper app.** A tiny (~0.3 MB) native Windows tray app,
  downloadable from the Starscape page, rotates your desktop background through the
  Starscape gallery in original resolution. It prefetches the next few images (no
  on-desktop loading), offers an optional crossfade, a one-click "Start with
  Windows" toggle, and runs from the system tray with minimal memory. Built in Rust
  (pure Win32, no runtime); published to the public binaries mirror on a
  `wallpaper-app-v*` tag. (feedback b5e070df)

### Changed

- **Tighter Starscape junk filter.** Captured wallpapers now must clear a minimum
  pixel size and a landscape aspect ratio (≥ 1280×720, aspect 1.2–2.6), read from
  the image header before capture, so stray icons, patterns and off-shape grabs no
  longer reach the gallery. Additive only — an unreadable size never rejects.
  (feedback b5e070df)

## [0.34.3] - 2026-07-13

### Added

- **Instant boot splash on first visit.** A cold visit used to show a blank page
  while the app bundle downloaded and started. The page now paints a branded SCC
  splash (compass ring, spinner, wordmark) immediately and swaps it for the app
  the moment it is ready — so the first impression is never an empty screen. The
  page background is set inline too, killing the pre-stylesheet white flash.
  Respects the reduced-motion preference.

### Changed

- **Footer disclaimer is now collapsible.** The footer's trademark/legal
  disclaimer shows only its first clause plus a "…" toggle; the full disclaimer
  and the Cloud Imperium trademark line expand on click. The footer stays compact
  without dropping the required attribution.

### Fixed

- **Browser tab icon shows the SCC logo.** The `favicon.ico` fallback was still
  Angular's stock default, which some browsers preferred over the SVG icon. It is
  now a proper multi-size (16/32/48) SCC-branded icon.

## [0.34.2] - 2026-07-13

### Fixed

- **Feedback screenshots attach again.** Adding an image to a feedback topic or
  reply failed with a database check-constraint error: the composer inlined each
  picture as a base64 `data:` URI into the message body, and a single compressed
  screenshot blew past the body's 20 000-character limit, so the insert was
  rejected and the image stayed stuck in the box. Attachments now upload to a new
  public `feedback-images` storage bucket and the message keeps only the small
  image URL.

## [0.34.1] - 2026-07-12

### Fixed

- **Starscape shows only real wallpapers again.** The image crawler treated
  every picture embedded in a Comm-Link — including tiny inline icons, section
  patterns and even trailer videos — as a wallpaper, so they cluttered the
  gallery next to the actual artwork. Capture now keeps only raster images of
  wallpaper size (≥ 100 KB, JPEG/PNG/WebP) and drops icons, patterns and videos
  at the source. Existing junk entries need a one-time cleanup of the
  `verse_wallpapers` table. (#133 follow-up)

## [0.34.0] - 2026-07-12

### Added

- **Keybindings reference in the Codex.** A new page lists every default key
  binding from the current game build — grouped by category, searchable, with a
  device switch for keyboard, mouse, gamepad and joystick. Reach it from the
  subtle "Keybinds" chip next to the Codex scanner. Bindings and their labels are
  datamined straight from the game's `Data.p4k` (its default action profile plus
  every language's translations) and uploaded by the Data Uploader like the rest
  of the catalog. Public — no login required.

## [0.33.1] - 2026-07-12

### Changed

- **Admin feedback board — newest first, filter by author, roomier popup.**
  Active topics now sort by recency (their own timestamps and the last reply),
  so a freshly-answered thread rises to the top. A quick-access chip row filters
  the board to a single creator (with per-author counts), and the docked (non-
  maximized) feedback popup is larger so more expanded threads stay visible.
  (feedback fc5373d5)

## [0.33.0] - 2026-07-11

### Added

- **Browse without an account.** Verse News, the Codex, release notes and the
  new info pages are public now — no login required. The hangar stays
  members-only and greets signed-out visitors with a benefits teaser (save
  your ships · fleet overview · test loadouts · compare) and a sign-in CTA.
  (#131)
- **Starscape — a wallpaper gallery from RSI imagery.** High-resolution
  Comm-Link artwork collected during the news crawl, browsable as a masonry
  wall with series filter and lightbox. Every image links straight to the
  original full-resolution file on the RSI CDN with attribution to its source
  Comm-Link — the app stores metadata only, never image bytes. (#133)
- **Import your hangar from an export file.** Drop a Hangar Transfer Format
  JSON (e.g. from the HangarXPLOR browser extension) into the new import panel:
  entries are matched against the codex (exact ship code first, name search as
  flagged best guess), previewed with their match state, and only confirmed
  rows are added — nicknames become custom names. No RSI credentials, ever.
  (#136)
- **Concept-ship wishlist.** Track unreleased ships that have no codex entry
  yet — name, manufacturer, pledge link — with a permanent "Concept —
  preliminary" badge. (#135)
- **Quantum & fuel facts on ship pages.** The codex ship detail now derives
  quantum range, quantum speed and hydrogen/quantum fuel capacities from the
  stock loadout, and the quantum drive slot shows its jump range as a chip.
  (#137)
- **Browser-storage consent.** A first-visit notice explains what the app
  stores (no cookies — login session and language are essential; news filters,
  saved articles and similar preferences are opt-in). A new Settings card
  makes the choice revisitable; declining purges stored preferences. (#130)
- **3D-printing guide.** `/tools/3d-print` documents the community workflow
  (own-files extraction → conversion → Blender print-prep) and the vetted
  external tools — the app hosts no game geometry by design (EULA). (#79)

### Changed

- **Codex content follows your language reactively.** Card titles, compare
  columns and manufacturer names switch between DE/EN immediately and only use
  German when a genuine translation exists (English fallback otherwise). (#50)
- **Language switcher offers DE/EN only** — the stub locales (FR/ES/PT/RU/ZH)
  that silently fell back to English are gone; legacy stored choices are
  normalized. (#23)

### Fixed

- **Status drill-down keeps components during incidents.** The RSI status page
  marks degraded/partial/major/maintenance components with short status values
  the scraper didn't know — affected services vanished from the panel exactly
  when they mattered. (#20)

## [0.32.0] - 2026-07-10

### Added

- **Per-topic chat threads on the admin feedback board.** Every feedback topic
  now carries a thread of follow-up replies (`admin_feedback_messages`): an admin
  can answer directly under a topic, and the automated routine posts system
  replies. A new `needs_input` status lets the routine park an item it can't
  auto-ship and ask a question instead of terminally rejecting it — the admin's
  answer resumes the work on the next run. `needs_input` topics auto-expand in
  the embedded panel so the question and reply box are immediately visible.
- **Maximize the feedback panel to near-fullscreen.** The floating feedback
  panel gained a maximize/restore button (Escape steps down: fullscreen → docked
  → minimized), so long threads are readable without leaving the current page.
- **"View on RSI" button on the ship detail page.** Opens the ship's official
  RSI store/pledge page in a new tab.

## [0.31.0] - 2026-07-09

### Added

- **Attach images to admin feedback.** The feedback composer accepts images via
  a toolbar picker, pasting (Ctrl+V), or drag & drop — multiple at once, shown
  as removable thumbnails before sending. Each image is downscaled (longest edge
  ≤ 1600px) and re-encoded to a size-bounded JPEG client-side, then inlined into
  the message as markdown so it renders inline in the board. The feedback
  markdown renderer gained image support, restricted to `https` and
  self-generated raster `data:` URIs (never SVG) and hardened against markup
  injection.

## [0.30.0] - 2026-07-08

### Added

- **Verse News shows a live "updated X min ago" indicator at the top.** The
  overall refresh time moved from a stale footer hint to the header, with a
  pulsing freshness dot and an exact minute count. A 30-second clock keeps it —
  and every card timestamp — updating between the 5-minute feed refreshes; the
  indicator turns amber once the feed is stale (> 7 min).

### Changed

- **Richer Verse News loading skeletons.** The initial-load placeholder now
  mirrors the real card layout (thumbnail + text lines across the Today and
  This-week buckets, with a staggered shimmer) instead of a few empty boxes, so
  first paint reads as content loading. Respects `prefers-reduced-motion`.

## [0.29.1] - 2026-07-08

### Fixed

- **Data-uploader auto-update no longer locks itself out.** The update feed
  (`desktop-latest`) validated the build's release token against `is_current`,
  but registering any newer release flips older rows off `is_current` — so every
  already-installed older build got `401 invalid_or_revoked_release_token` and
  could never update. Token validity is now an explicit `token_revoked` kill-switch
  (leaked tokens still revocable), decoupled from `is_current`; the feed continues
  to serve the current release. **Requires deploying the `desktop-latest` function
  and applying the `token_revoked` migration.**
- **Update failures now reach crash telemetry.** Uploader update errors (401s, feed
  outages) were only shown in the in-app banner and never reported, so they were
  invisible in the dashboard. They are now sent to `ingest-telemetry`
  (`errorType: 'update'`, deduped against poll spam).

### Added

- **Data-uploader re-checks for updates periodically** (every 6 h) so a long-open
  session notices releases published after launch, plus a discoverable
  "check for updates" button in the header.

## [0.29.0] - 2026-07-07

### Fixed

- **Bundle history now shows every upload, not just the active one.** A re-upload
  with a newer tool version supersedes the prior bundle for its
  (channel, patch, build); those superseded rows were marked `disabled` and hidden
  behind the admin-only "disabled" toggle, so past uploads looked lost. Supersession
  now has its own marker (`superseded_at`, distinct from a moderation disable): the
  history view surfaces superseded uploads for any collaborator (History toggle now
  defaults on), tagged with a neutral "Superseded" badge, while genuine moderation
  disables stay admin-gated. The single-active-per-key invariant is unchanged.
- **Clearer data-uploader error when the bundled Python is missing.** A packaged
  install whose embedded interpreter is absent (e.g. an interrupted or partial
  auto-update) previously died with a cryptic `spawn python ENOENT`. It now fails
  fast with an actionable message telling the user to reinstall; dev builds get a
  message pointing at `SC_EXTRACT_PYTHON` / a PATH Python.

## [0.28.0] - 2026-07-07

### Changed

- **3D ship skins ride along the normal upload (data uploader).** Skins are no
  longer a separate "3D-Skins" button / view with manual ship input — they are a
  sub-property of every ship, built and uploaded automatically as part of the
  normal extract → upload flow. The metadata extract writes a build manifest
  (`skins/_build_manifest.json`) of every ship with a buildable livery; the
  upload step then ensures `cgf-converter`, builds each ship's glbs from the
  manifest, and uploads them right after the bundle + Codex promote — one click,
  no separate step.
- **Two-level per-patch skin cache.** A build cache (a ship with an existing
  `skins.json` skips the ~2–3 min/livery rebuild) plus an upload cache (a
  `.uploaded` marker skips re-PUTing the multi-GB assets). The first upload of a
  patch version builds everything; every re-run finishes in seconds. Skin
  failures are non-fatal — the metadata bundle upload is never blocked.

### Added

- **`skins` entity counter** surfaces in the extract run + bundle summary.

## [0.27.0] - 2026-07-07

### Added

- **Ship liveries as a ship sub-property (data uploader, phase 1).** The extractor
  now emits each ship's paint skins inline with its metadata — every ship record
  carries a `skins` list (id, name, description, icon, source, `has_material`)
  instead of skins living in a disconnected, manually-driven pipeline. Ship
  manufacturer / folder / series are derived generically from the resolved hull
  `.cga` path (`ref_from_hull`), so skins are discovered for *all* ships
  automatically — no hard-coded ship registry. A pre-built index keeps the
  per-ship catalog lookup `O(paints)` instead of scanning the whole archive, and
  a new `skins` counter runs through to the bundle summary. Follow-up phases wire
  the integrated 3D-glb build, auto-upload, and remove the separate uploader
  "3D-Skins" view.

## [0.26.2] - 2026-07-07

### Added

- **What's New page.** A user-facing release-notes page at `/release-notes`,
  reachable from a "What's New" link + version in the site footer. It renders
  every release as a timeline with color-coded category tags (Added / Changed /
  Fixed / …). The content is generated at build time from `CHANGELOG.md` by a
  `prebuild` step (`scripts/gen-release-notes.js` → `public/release-notes.json`),
  so it refreshes automatically on every deploy — no separate content step. (admin feedback)

## [0.26.1] - 2026-07-07

### Changed

- **Telemetry time-range selector.** Replaced the off-style white `<select>`
  dropdown on `/admin/telemetry` with a segmented control (`7d / 30d / 90d`)
  that matches the adjacent product-filter control, for one consistent,
  in-theme header. (admin feedback)

## [0.26.0] - 2026-07-07

### Added

- **Admin feedback board.** A new admins-only channel at `/admin/feedback` where
  any admin can post free-text suggestions ("what could be better"), multiple
  messages in a row. Shared board — every admin sees every message — with a
  status per item (`open → in_progress → shipped → rejected`). Backed by the
  RLS-guarded `admin_feedback` table.
- **Composer conveniences.** The input persists its draft in `localStorage`
  (survives an accidental window close), auto-continues bullet/numbered lists on
  Enter (empty marker exits the list), sends on **Ctrl/Cmd+Enter** (plain Enter =
  newline), and offers a bold/bullet/numbered/code toolbar. Messages render via a
  dependency-free, HTML-escaping Markdown subset (links limited to http/mailto).
- **Nightly auto-ship routine (runbook).** `docs/feedback-routine.md` specifies
  the 19:00 cloud routine that consumes open feedback, implements each item on a
  branch, and ships on green build+tests via PR + auto-merge (never force-push),
  writing the status + `ship_ref` back to the board.

## [0.25.0] - 2026-07-06

### Added

- **Data Uploader crash telemetry + logging.** The uploader now initializes
  logging eagerly and installs main + renderer crash handlers, so a startup
  failure lands in `logs/main.log` instead of vanishing (the v0.8.2 symptom).
  Uncaught errors are reported (opt-out, via a status-bar toggle) to the shared
  `ingest-telemetry` function as `product = data-uploader`.
- **Admin telemetry product switcher.** The `/admin/telemetry` page gains an
  **SCC-App / Data Uploader / All** segmented control (default remembered in
  `localStorage`); the `telemetry_events` table + `get_telemetry_stats` gained a
  `product` dimension (legacy `NULL` counts as SCC-App).

## [0.24.0] - 2026-07-06

### Added

- **Codex freshness hint.** The Codex quality/provenance banner now warns
  *"requires a data upload — a newer game version is live than this catalog
  reflects"* when the current build is behind the newest uploaded LIVE patch
  (read from the viewer-safe `p4k_bundles_public_stats` view via a tolerant
  patch comparison). An **"Open Data Uploader"** link is shown **only** to
  collaborators/admins — the same gate as the nav tab.
- **Desktop upload now feeds the public Codex.** After a successful bundle
  upload the Data Uploader drives the `ingest-catalog` pipeline from the same
  extract, so a desktop upload refreshes `codex_builds`/`codex_ships` (which the
  public `/codex` reads) instead of only `p4k_bundles`. Runs before cleanup and
  is non-fatal — a catalog failure never blocks the confirmed bundle upload.

### Hardened

- Catalog promotion refuses to flip `is_current` onto an empty/partial extract
  (no ships **and** no manufacturers), so a broken upload can never blank the
  live Codex — the last good build stays live.

## [0.23.0] - 2026-07-06

### Added

- **Account settings page (`/settings`).** The standalone Profile menu item is
  gone — a profile avatar dropdown (top-right) now offers Settings and Sign out.
  Settings bundles read-only account info, a **unique username** (validated
  `a–z 0–9 _`, 3–20 chars, case-insensitive uniqueness), the **language
  switcher** (moved from the topbar; persists to the profile and applies on the
  next login), and a **delete-my-account** danger zone.
- **Admin user list: filtering & sorting.** Search across name/username/email,
  a role filter, an X-of-Y result count with clear-all, and click-to-sort
  columns (user, email, role, joined, last-seen; nulls sort last). The new
  `username` is shown as an `@handle` and is searchable/sortable.
- **Public API OpenAPI export (`docs/api/openapi.json`)** for upload to the
  readme.io documentation site, plus an "API documentation" link on the API
  Tokens admin page.

### Changed

- **Ctrl+K quick search — full keyboard operation.** The whole page now blurs
  behind the palette; the caret stays in the input while ↑/↓ move a highlighted
  result (scrolled into view) and Enter opens the active one. Listbox/option
  a11y added.
- **Comprehensive mobile-responsive pass** across shell, feature pages, admin,
  settings and uploader — no horizontal page scroll at phone widths, wide tables
  become scroll-containers, grids/inputs stack, long ids/emails/tokens wrap.

### Database

- Migration `20260706120000_profile_username_lang.sql`: adds `profiles.username`
  (citext, unique) and `profiles.preferred_lang` (CHECK de/en/fr/es/pt/ru/zh),
  RPCs `set_username()` / `set_preferred_lang()` (SECURITY DEFINER), and extends
  `list_users_for_admin()` with `username`. **Not yet applied to the cloud
  project** — `db:push` is blocked by a pre-existing migration-history desync;
  username/language/settings-save features error at runtime until it is applied.

## [0.22.1] - 2026-07-05

### Security

- **npm audit cleared for the web app (25 → 0).** Angular 21.2.13 → 21.2.17 via
  `ng update` (fixes the published Angular advisories: DoS via `formatDate`/`digitsInfo`,
  `HttpTransferCache` information leak & weak cache-key hashing, hydration DOM
  clobbering, template/attribute namespace sanitization bypass) plus patched
  transitive tooling (undici, vite, ws, piscina, esbuild; `@babel/core` override).
- **data-uploader dev tooling hardened (20 → 1).** vitest 2 → 4 (critical advisory),
  electron-vite 2 → 5, vite 5 → 7, electron-builder 25 → 26; esbuild override.
  Remaining: the Electron 33 → 43 major is deliberately deferred to a dedicated
  desktop release pass (runtime of the shipped binary, needs embedded-Python
  compat testing).
- **GitHub security features enabled** (repo settings, no code): Dependabot alerts +
  automated security updates, secret scanning + push protection, CodeQL default setup.

## [0.22.0] - 2026-07-05

### Added

- **Object view: decision stats grouped by purpose (P1 Slice 3).** Component and weapon
  detail pages no longer render a flat stat dump — rows are bucketed into Offense /
  Defense & Durability / Mobility / Power & Thermal / Capacity & Range / Handling /
  General (keyword + unit heuristics, DE/EN section labels).
- **Read-only hardpoint layout (loadout ladder Rung 1).** Ship detail renders the stock
  loadout as labelled slot clusters docked around the ship silhouette (no positional
  port data exists — an honest schematic). Every filled slot deep-links to the
  installed item; reduced-motion-safe scanline, mobile collapses to one column.
- **Full spec sheet (Manifest).** A collapsed, readable full-spec table (every
  meaningful payload value, sectioned by struct, with provenance line) next to the raw
  JSON toggle.
- **Compare surface deepened.** Rows grouped by the same purpose buckets (identity
  first), per-cell delta bars, a "differences only" toggle, like-for-like enforcement
  (mixed-kind pins are refused with an explanatory hint) and FIFO bumping when a 5th
  entry is pinned.
- **Swap-preview dock (loadout ladder Rung 2 — The Bay begins).** Every filled loadout
  slot gets a ⇄ affordance: lists what else fits (compatibility RPC on the installed
  item's attach type + size) and previews the stat delta a swap would cause — nothing
  is persisted.
- **Bay-scene ship hero.** The ship identity render sits in a dim hangar frame with rim
  glow and a gentle drift (≤3 px, `prefers-reduced-motion` safe).

### Changed

- **Flagship persistence promoted localStorage → DB.** New `profiles.flagship_ship_class`
  column (additive migration); the profile is now the source of truth (cross-device),
  localStorage remains the offline cache. A pre-column local pin is promoted to the DB
  exactly once per device. Cloud `db:push` required before the next deploy.

## [0.21.0] - 2026-07-05

### Changed

- **Codex reimagined as "The Bridge" (rethink).** The `/codex` front door is no longer a
  filter-list. It opens as a Bridge: an always-present scanner search, one focal hero
  (your pinned flagship → first hangar ship → featured ship), and horizontal lanes
  (Your Hangar · Fresh this patch · Popular to compare · Explore by role). The full
  facet grid survives verbatim as an opt-in Index mode at `/codex/index`. Compare tray,
  add-to-hangar, provenance banner and the auth gate are unchanged. 2D-only,
  reduced-motion-safe.

### Added

- **Pin-a-flagship.** Designate one hangar ship as your flagship (★) from the Bridge hero
  or the hangar cards; it drives the Bridge hero and eyebrow ("Dein Flaggschiff").
  Persisted per user in `localStorage` (promotion to a DB column tracked as a follow-up).

### Fixed

- **Index-mode kind tabs rendered raw i18n keys** (`codex.kinds.ship`) — added the missing
  DE/EN plural labels for ship/weapon/component/item/ammunition/manufacturer.

## [0.20.1] - 2026-06-22

### Fixed

- **Production build / Vercel deploy broke after #84.** The blueprint-catalog PR was
  branched from a pre-#58 base and re-added blueprint interfaces (`BlueprintPayload`,
  `BlueprintIngredientPayload`, `BlueprintOutputPayload`, `CodexBlueprint`,
  `CodexBlueprintIngredient`) that #58/#83 already shipped — with mismatched
  nullability. TypeScript interface declaration-merging then failed
  (`TS2717`/`TS2741`), breaking `ng build --configuration production`. Restored
  `codex.types.ts` to the #83 state; removed the duplicate declarations and the
  unused #84-only additions (`CodexBlueprintRow`, `CodexBlueprintIngredientRow`,
  `BlueprintQualityRefs`).

## [0.20.0] - 2026-06-21

### Added

- **Codex category fallback icons (UC-01).** Every catalog entity now has a guaranteed
  visual anchor — a stroke category glyph (ship / weapon / component-by-kind / item /
  ammo / manufacturer) coloured per category — wherever datamined artwork is missing
  (~94% of entities; components & ammunition have none). List cards and the detail hero
  fall back to the icon, with broken-image recovery for dead storage links.
- **Catalog content in the app language (UC-08).** Names, descriptions, manufacturer and
  role render in DE/EN following the app language with English as the guaranteed fallback,
  instead of always English. The compare tray follows the same rule.
- **Bidirectional hangar integration (UC-02, UC-07).** Ship list cards show an "in your
  hangar" badge or an inline add button (no navigation); add-to-hangar on the detail page
  now deep-links straight into the configurator, and owned ships get a "configure loadout"
  shortcut.
- **Viewer-visible data provenance banner (UC-12).** An expandable status banner surfaces
  the catalog build, patch, extraction date and per-kind coverage to any signed-in viewer.
- **Visual stat encoding (UC-10).** List cards show a size S1–S12 bar and colour-coded
  grade (A–D) for at-a-glance scanning.
- **Compare best/worst highlighting (UC-05).** The compare tray highlights the highest
  (best) and lowest (worst) value in every numerically comparable stat row.

### Changed

- The empty Blueprint catalog kind is shown disabled with a "coming soon" hint instead of
  leading into an empty list (UC-13).

## [0.19.1] - 2026-06-21

### Fixed

- **RSI service status always read "unbekannt".** The scrape targeted
  `data-component-status` / `component-inner-container` / `page-status` selectors
  that no longer exist. RSI's status site is a static S3/CloudFront export (its
  `/api/v2/*.json` endpoints 403), and its current markup is
  `<div class="component"> NAME </a> <span class="component-status" data-status="X">`
  with overall state on `<body class="status-homepage status-ok">`. `fetchStatus`
  now reads those selectors and the `data-status` enum, so the chip reports the
  real overall + per-component status (verified live: operational across Platform,
  Persistent Universe, Arena Commander).

## [0.19.0] - 2026-06-21

### Added

- **Real Spectrum thumbnails.** Spectrum cards previously had no image at all.
  `fetch-verse-news` now reads each thread's inline `media_preview.thumbnail.url`
  (RSI's own preview of the first post's media) — no per-thread content fetch, so
  zero extra requests. Small `tavern_upload_mini` previews are upgraded to the
  card-sized `tavern_upload_large` variant, and `/imager/` proxy urls are
  unwrapped to their inner media-CDN source so the post/cover variant pipeline can
  size them. Host-allowlisted to `robertsspaceindustries.com` (untrusted content).
  Threads without a preview fall through to the new channel default below.
- **Channel-branded default thumbnails.** Cards with no usable image (every
  image-less Spectrum thread, the occasional og-less Comm-Link) now render a
  branded SVG placeholder instead of a flat gradient.

### Fixed

- **Thumbnails vanished after switching tabs / on silent refresh.** The per-image
  decode/ratio state was keyed off the `images` array *identity*; every poll handed
  a new array with the same urls, wiping that state while the reused `<img>`
  elements never re-fired `load` — leaving tiles stuck under the shimmer. State is
  now keyed by url *content*, the skeleton sits behind the image (a painted image
  is never hidden), and a cache-hit recovery path covers images that complete
  before the `load` listener attaches.
- **og:image backfill made more robust** — decodes HTML entities, resolves
  protocol-relative/relative urls, and also accepts `og:image:secure_url`/`:url`,
  `twitter:image:src`, and `<link rel="image_src">`.
- **A single absurd Spectrum `time_created` could blank the whole feed** — a
  finite-but-out-of-range timestamp threw `RangeError` in `toISOString()`, caught
  at the function level and dropping *all* Spectrum items; such rows are now skipped
  individually.

### Changed

- **News thumbnails fade in with a blur-up reveal** instead of popping in
  (respects `prefers-reduced-motion`).

## [0.18.3] - 2026-06-18

### Fixed

- **Verse-News cards from some Comm-Links had no thumbnail.** The
  `star-citizen.wiki` API returns `images: []` / `images_count: 0` for certain
  Comm-Links — the "Roadmap Roundup" Transmission series being the recurring
  offender — even with `?include=images`. Because the thumbnail was sourced
  solely from that array, those cards rendered image-less. `fetch-verse-news`
  now falls back to scraping the `og:image` (then `twitter:image`) meta tag from
  the RSI permalink for any entry without images; the resulting media-CDN url
  flows through the existing variant-swap + cache pipeline unchanged. Hardened:
  only `robertsspaceindustries.com` hosts accepted (page is untrusted), 6 s
  timeout, bounded to 10 entries per request.

## [0.18.2] - 2026-06-18

### Fixed

- **Uploader login opened only the start page, never signed in.** Uploader
  binaries built before the `/desktop`→`/uploader` rename (0.18.0) — the shipped
  v0.4.x–v0.6.1 — open `/desktop/auth?cb=…&state=…`. The `pathMatch: 'full'`
  `/desktop` redirect does NOT cover that sub-path, so the URL fell through to
  the `**` wildcard and silently landed on `/news`. The 0.18.0 changelog assumed
  "the uploader binary is unreleased, so a clean rename was safe" — that was
  wrong (v0.4.3 ships and points exactly there). Restored a `/desktop/auth`
  alias that renders the same `DesktopAuthComponent`, so pre-rename binaries keep
  working without a reinstall. (Binaries ≤ v0.4.5 also predate the form-POST /
  Private-Network handoff fix and still need a reinstall of the current build.)

## [0.18.1] - 2026-06-14

### Fixed

- **Bundle supersede was still blocked by a surviving unique constraint.** The
  0.18.0 migration keyed supersede on `(channel, patch, build, uploaded_by)` and
  dropped the wrong (already-replaced) constraint, leaving 00006's non-partial
  `p4k_bundles_channel_patch_build_key` UNIQUE (channel, patch_version,
  build_number) in place. The supersede insert therefore collided (23505) — a
  higher-version re-upload still returned 409 instead of replacing. Re-keyed
  supersede, the partial-unique-on-active index, and per-build retention to
  `(channel, patch_version, build_number)` (the app's real identity — `check-bundle`
  and `list_p4k_bundles_for_collaborator` both key the same way) and dropped the
  blocking constraint. Verified end-to-end on the cloud DB. Migration
  `20260614010000_fix_bundle_supersede_keying`.

## [0.18.0] - 2026-06-14

### Added

- **Bundle supersede on higher uploader version.** A re-upload of the same
  channel/patch/build by the same operator is no longer a hard duplicate: a
  strictly-higher semver uploader `tool_version` now SUPERSEDES the active
  bundle (the old row is retired to history with reason `superseded by tool X`
  and stays visible under the history toggle for admin rollback). Equal/lower
  versions still return HTTP 409. Implemented in `ingest_bundle_atomic`; the old
  UNIQUE constraint is replaced by a partial-unique-on-active index so
  superseded history can coexist (migration
  `20260614000000_bundle_supersede_retention`).
- **Bundle retention caps.** The ingest RPC now keeps at most the newest 3
  tool-versions per build and at most 20 bundles globally, pruning
  disabled/superseded rows first, then the oldest. A gray retention hint under
  the P4K bundle-history table explains the policy.

### Changed

- **Web route `/desktop` → `/uploader`.** The Data Uploader page and the Electron
  OAuth loopback callback moved to `/uploader` + `/uploader/auth` (the uploader
  binary is unreleased, so a clean rename was safe). A legacy `/desktop` →
  `/uploader` redirect preserves bookmarks. The local Supabase redirect-url
  allowlist was updated; the **production** dashboard still needs `/uploader/auth`
  added manually (Auth → URL Configuration).

### Deploy

- Migration `20260614000000` and `ingest-bundle` edge function v7 are already
  applied/deployed to the cloud project (`hcnqhvzlavdycidqyaai`).
- Data-uploader **source** changed (OAuth callback URL, i18n) but **no binary was
  built** — the uploader stays unreleased until a `data-uploader-v*` tag ships.

## [0.17.1] - 2026-06-13

### Fixed

- **Data uploader: "Invalid JWT" upload failure.** The `ingest-bundle` edge
  function had no `[functions.ingest-bundle]` block in `config.toml`, so
  `verify_jwt` defaulted to `true` and the platform gateway rejected the desktop
  uploader's user-session token as `Invalid JWT` before the function ran — the
  Tool surfaced this as a misleading "Netzwerkfehler". The gateway verifies
  against the legacy JWT secret, but live session tokens are signed with the
  project's asymmetric signing keys (static anon-key calls like `fetch-verse-news`
  still pass). Added `verify_jwt = false` to match the sibling `desktop-latest` /
  `api` functions; the function already self-authenticates via `getUser` +
  admin/collaborator role gate + release-token, so no security is lost. Live
  function redeployed to v6.

## [0.17.0] - 2026-06-13

### Added — Web Hangar: the Codex becomes a personal hub

- **My Hangar (`/hangar`).** First user-owned data layer on top of the read-only
  codex catalog: add ships (owned/wishlist), pet names, notes, top-3 flagship
  pins with hero cards, and per-ship 3D skin viewer reuse. Three new RLS
  self-only tables (`hangar_ships`, `hangar_ship_configs`,
  `hangar_role_loadouts`, migration `20260613000000_hangar`).
- **Ship configurator.** Named, role-tagged loadout configs per hangar ship
  (one active each): hardpoints grouped by category, per-port component swap
  via the `codex_compatible_items` resolver, stock/override merge, and
  aggregate loadout stats (shield pool, quantum figures, weapons by size)
  computed from the extracted component data.
- **Role loadouts.** Ship-independent FPS / mining / salvage / medical /
  engineering equipment sets with suggested role slots and free custom slots.
- **Global quick search (Ctrl+K / `/`).** Fuzzy lookup across ships, weapons
  and components with inline stat chips; ships add straight to the hangar;
  codex ship pages gained an add-to-hangar action.
- **i18n.** Full `hangar.*` + `quickSearch.*` sections and completed
  `codex.kindSingular.*` in all 7 locales.

### Added — Data Uploader 0.7.0: dynamic language discovery

- **All P4K languages.** `Data/Localization/<x>/global.ini` folders are now
  discovered at runtime instead of a hardcoded en/de map — the live archive
  yields 11 languages (en, de, es, es-419, fr, it, ja, ko, pt-BR, zh-Hans,
  zh-Hant), each dumped as `localization/<code>.json` and ingested into
  `codex_locale_strings` by the existing seed path. English stays the
  canonical original; the `{de, en, key}` entity payload contract is
  unchanged. The bundle manifest now carries a `languages` list.

## [0.16.0] - 2026-06-06

### Added — Data Uploader: persistent login + auto-sync connection tile

- **One-time login.** The desktop tool now persists the Supabase session
  (access + refresh token) encrypted at rest via Electron `safeStorage` (DPAPI on
  Windows). It auto-connects on launch and silently refreshes the access token, so
  the operator signs in once instead of on every launch. When no OS keyring is
  available it falls back to in-memory (re-auth per launch) — tokens are never
  written in plaintext.
- **Connection tile.** A persistent tile shows the session state and syncs the
  server bundle catalog (RPC `list_p4k_bundles_for_collaborator`) per channel —
  the channels build up as they arrive, only the latest snapshot is cached, and
  progress is remembered across launches. Uploads and skin exports reuse the
  persisted session (no re-login).
- **Web handoff.** `/desktop/auth` additionally posts `refresh_token` +
  `expires_at` in the form-POST body (never in the URL); older tool builds simply
  ignore the extra fields.

> The Data Uploader **binary** is not re-released in this version — the tool
> version bump + `data-uploader-v*` build are a separate follow-up (deploy order:
> web first, then tool).

## [0.15.2] - 2026-06-06

### Changed — Design system: StarUI v0.1.1 tokens (web + data-uploader)

- **Token migration.** The remaining hardcoded `#00d4ff` / `#ff5722` color
  literals in the web app and the Data Uploader were replaced with StarUI
  token channels (`--accent-primary-rgb`, `--accent-hot`, `--status-success-rgb`,
  …). Colors now resolve to the canonical StarUI palette (softer teal, official
  orange) instead of un-migrated pre-StarUI values. Bumped `@starorga/star-ui`
  to `v0.1.1`.

### Fixed — Data Uploader: extractor no longer aborts mid-run

- **MAX_PATH crash.** The exhaustive record dump wrote each JSON outside the
  per-record guard, so a DialogueContext record whose path exceeded Windows'
  260-char limit aborted the entire run (no manifest, nothing uploaded). The
  write is now guarded and over-long names are capped; systemic write failures
  are counted and surfaced.
- **Catalog noise.** A shared token-based filter (`_is_catalog_entity`) now
  excludes dev/test scaffolding and NPC/derelict/world variants from every
  typed catalog (ships, weapons, components, items, ammunition, blueprints) —
  e.g. ships 920→306, items 21033→19771. Raw records are still captured by the
  generic dump.
- **Stale output.** The per-run projection dirs are wiped at extraction start
  so counts/diffs reflect only the current patch (`--skip-generic` and asset
  caches are preserved).

## [0.15.1] - 2026-06-06

### Fixed — News: YouTube & Spectrum feeds restored

- **YouTube feed.** The hardcoded channel ID was stale and returned HTTP 404,
  so the YouTube filter always showed 0. Switched to the live "Star Citizen"
  channel (`UCTeLqJq1mXUX5WWoNXLmOIA`).
- **Spectrum feed.** The HTML scrape relied on a `__INITIAL_STATE__` blob RSI
  no longer inlines (page returned 200 with zero threads), so the Spectrum
  filter always showed 0. Replaced with the forum's internal JSON API
  (`/api/spectrum/forum/channel/threads`, no auth token) reading the SC
  Announcements channel; malformed entries are skipped rather than backfilled
  with synthetic ids/dates.
- **Note.** The channel filters themselves were never broken — they correctly
  reflected the empty upstream feeds.

## [0.15.0] - 2026-06-05

### Added — PWA: prompt to reload when a new version is ready

- **Service-worker update prompt.** A new `SwUpdateService` listens for ngsw
  `VERSION_READY` and polls every 30 min, so a freshly deployed build is
  detected even in long-open tabs. A localized banner ("Neue Version
  verfügbar" / "Neu laden" / "Später") appears above all routes; "Neu laden"
  calls `activateUpdate()` and hard-reloads into the new version.
- **Why.** Without an explicit `SwUpdate` flow, ngsw downloads a new deploy in
  the background but never activates it while a tab stays open — returning
  users kept seeing a stale shell (missing Codex nav link, deep-link bounces
  to `/news` from chunk-hash mismatches). The prompt closes that gap.
- **i18n.** `update.*` keys added in all 7 languages (de, en, es, fr, pt, ru, zh).

## [0.14.0] - 2026-06-04

### Added — Codex: crafting blueprints, extracted from Data.p4k

- **New codex entity type — crafting blueprints.** `CraftingBlueprintRecord`
  (1561 in the live DataCore) is projected by the desktop extractor
  (`sc_extract`) into typed `blueprints/<className>.json`: ingredients (with
  className joins, quantity, min-quality, role), outputs, category, craft &
  dismantle time (normalized from `TimeValue_Partitioned`), quality refs, and
  tags — name-agnostic candidate-field resolution with graceful nulls (raw
  DataForge field names are confirmed against the live build at extraction).
- **DB layer.** New `codex_blueprints` + `codex_blueprint_ingredients` tables
  (migration `00010`) with the standard codex RLS (authenticated read,
  service-role write). The ingredients child table is indexed both forward
  (blueprint → ingredients) and reverse (ingredient → blueprints).
- **Browse + detail UI.** `/codex/blueprint` list (category facet, fuzzy
  search, craft-time sort) and `/codex/blueprint/:className` detail
  (ingredients deep-link to their codex pages; static quality summary). de/en.
- **"Used in blueprints" reverse panel** on item / component / weapon detail
  pages — the "what can I craft with this?" lookup.
- **Full-catalog seeding.** The seeder + `ingest-catalog` now write blueprints,
  and the per-kind 400-row caps are lifted so the whole catalog goes online.

> Activation: the `codex_blueprints` tables ship **empty** — run the extractor
> against a live `Data.p4k`, then seed, to populate them.

## [0.13.0] - 2026-06-04

### Added — Ship skins: build & upload from the desktop uploader (was CLI-only)

- **3D ship-skin export is now a GUI flow** in the `data-uploader` (v0.5.0).
  A new "3D-Skins" view lets you pick ships, build a web-ready glb per livery
  from `Data.p4k`, and upload — no command line. Live progress streams from the
  Python pipeline; the official store-icon + Localization name ride along.
- **No secret in the binary.** New `ingest-skins` edge function authenticates
  exactly like `ingest-bundle` (user JWT + release-token + admin/collaborator)
  and hands the tool short-lived **signed upload URLs** — assets PUT straight
  into the public `ship-skins` bucket, never through the function — then
  commits the `ship_skins` rows server-side (paths re-derived from validated
  ids, so no path traversal). The service role lives only in the function.
- **Node-free optimizer.** The glTF optimizer (`@gltf-transform/cli`, bundled)
  now runs through Electron's own Node, so the packaged app needs no global
  `npx`/Node. `sharp`'s native binary is `asarUnpack`ed for runtime loading.
- **First Cutlass Black skins are live** (7 liveries) — uploaded via this
  pipeline and visible on the codex ship detail page for signed-in users.

## [0.12.0] - 2026-06-04

### Fixed — Verse News: thumbnails no longer vanish (server-side image cache)

- **News images are now cached server-side** instead of hot-linked from RSI's
  CDN. `fetch-verse-news` downloads each Comm-Link / YouTube thumbnail once
  (service-role, with an RSI `Referer`), stores aspect-preserving `post`/`cover`
  variants in the new public `news-images` bucket, and returns our own durable
  public URLs. Fixes cards that fell back to the empty gradient placeholder when
  RSI's signed `/i/<sha1>/…` proxy URLs expired or cross-origin hotlinking was
  referer/rate-limited.
- **Bounded & resilient.** A `verse_image_cache` index avoids re-downloading;
  work is capped at ≤16 new images per request and any miss/failure gracefully
  falls back to the raw RSI URL (cached next cycle). No-op when the bucket/index
  is absent, so deploy order is safe.
- **Responsive srcset preserved.** `rsiVariant()` now also rewrites the cached
  `…/<hash>/{post,cover}.<ext>` URLs, so the existing 500w/1140w `srcset` keeps
  working on the cached copies.
- **Schema.** New public `news-images` storage bucket + `verse_image_cache`
  table (service-role-write; RLS-on; idempotent migration).

## [0.11.0] - 2026-06-04

### Added — Ship liveries: 3D skin selector from Data.p4k

- **Per-ship 3D livery selector** on the codex ship detail page. Selecting a
  paint loads that skin's web-ready textured glTF (real hull mesh + real
  textures, ~3 MB, lazy-loaded `<model-viewer>` — stays out of the initial
  bundle). Skins without a 3D model fall back to the official CIG store-icon.
  Loading / error / empty states, a catalog-retry affordance, and full keyboard
  a11y (listbox/option, focus ring, reduced-motion).
- **Data pipeline (`data-uploader` Python `sc_extract`).** `hull3d` turns a
  ship's CryEngine `.cga` + paint `.mtl` + textures into web glbs via
  cgf-converter v2.0.0 + gltf-transform; `ship_discovery` / `ship_export`
  generalise it to any ship; `upload_skins` ingests to Supabase. 100% from the
  P4K, no external data sources. Input ids are validated against path-traversal
  / shell-injection before they reach storage paths or the converter.
- **Schema.** New public `ship-skins` storage bucket + `ship_skins` table
  (viewer-read, service-role-write; idempotent migration).

## [0.10.2] - 2026-06-01

### Changed — Verse News: faster thumbnails, no more black tiles

- **Tile-sized images.** News thumbnails previously loaded the multi-MB RSI
  `/source/` image into small cards. A new `rsiVariant()` helper rewrites
  `media.robertsspaceindustries.com` source URLs to the aspect-preserving
  `post` (≤500w) / `cover` (≤1140w) CDN variants, served via responsive
  `srcset` + per-tile `sizes` — the featured card stays crisp at `cover`,
  regular cards drop to `post`. Signed `/i/` proxy URLs and any non-matching
  URL pass through untouched, so the change is safe across both RSI media hosts.
- **Hero loads first.** The above-the-fold first image now loads `eager` with
  `fetchpriority="high"`; remaining slideshow layers stay lazy.
- **No black tile while loading.** An animated skeleton shimmer fills the card
  until the active image decodes (respects `prefers-reduced-motion`), replacing
  the bare black background.
- **Preconnect** to `media.robertsspaceindustries.com` and
  `robertsspaceindustries.com` so the image handshake starts earlier.

## [0.10.1] - 2026-05-31

### Changed — UI polish & hardening pass (accessibility, i18n, loading states)

- **Accessibility**: a global `:focus-visible` ring (accent outline) now covers
  every interactive element for keyboard users, and a global
  `prefers-reduced-motion` reset neutralises all looping animations (skeleton
  shimmers, pulses, the news slideshow). Codex hardpoint rows and the
  data-uploader profile pill are now keyboard-operable (Enter/Space).
- **Localization**: hardcoded German `confirm`/`prompt` dialogs (admin user
  delete, p4k bundle disable/re-enable/delete), invite/delete toasts and several
  untranslated `aria-label`s now go through ngx-translate (de + en keys added).
- **Loading states**: admin, API-tokens, P4K history and desktop-download render
  a localized loading hint instead of a blank area on first load; the sign-out
  button is guarded against double-click during the async sign-out.

### Fixed

- Replaced the non-existent `var(--sc-fg)` token (data-uploader update banner)
  with `var(--sc-fg-1)`; mapped a hand-written accent glow shadow in API-tokens
  to the `--sc-glow` token.

## [0.10.0] - 2026-05-31

### Added — Verse News: multi-image thumbnails with auto-fade slideshow

- **`fetch-verse-news`** now emits every comm-link image as `images[]`
  (deduped, capped at 10); `thumbnail` stays = `images[0]` for backward
  compatibility. (Edge function deployed.)
- **New `<sc-news-thumb>` component** picks the card image by measuring each
  image's aspect ratio client-side:
  - a landscape first image → static hero (unchanged common case);
  - a portrait/square first image with more images available → an
    auto-advancing crossfade slideshow through the landscape images,
    looping (≈5 s dwell, position dots);
  - broken images drop out of rotation automatically;
  - respects `prefers-reduced-motion`.
- **Fixes blank/garbled thumbnails** for articles whose lead asset is a tall
  poster (e.g. *DefenseCon 2956 | Farewell*, whose `images[0]` is a
  3840×7389 schedule poster) — the usable landscape art further down the
  list is now surfaced instead.

## [0.9.2] - 2026-05-31

### Changed — Compact footer

- Footer height reduced from ~180px to 136px: badge 64→44px, vertical padding
  24→12px, disclaimer line-height 1.5→1.4. User feedback: footer was too tall.

## [0.9.1] - 2026-05-31

### Fixed — Bundle ingest "forbidden" for collaborators

- **`ingest-bundle`** now calls the `ingest_bundle_atomic` RPC via `userClient`
  instead of `adminClient`. The RPC is `security definer` and re-checks
  `is_collaborator()` as defense-in-depth, which reads `auth.uid()`. Service-role
  calls carry no JWT context, so `auth.uid()` was `NULL`, the role coalesced to
  `viewer`, and the RPC raised `forbidden` for legitimate collaborators. RLS is
  already bypassed by `security definer`, so `userClient` is the correct caller
  for the INSERT side. (Recovered from an abandoned worktree during repo-health.)

## [0.9.0] - 2026-05-31

### Added — Codex: full catalog, slot compatibility, previews, dimensions & localization

- **Full catalog (no caps)**: every extracted entity is now seeded — 920 ships,
  1326 weapons, 2145 components, 21033 items, 16437 hardpoints (previously
  capped at 400 per kind). Build `live-preview`.
- **Slot compatibility**: hardpoint rows in the detail view are expandable and
  resolve which buyable weapons/components/items fit (accepted `types[]` + size
  range matched against each item's `attach_type` + size), via the new
  `codex_compatible_items(build_id, types[], min, max)` RPC. Weapons now carry
  `attach_type` (AttachDef.Type) so they can be matched.
- **Preview images**: per-chassis ship silhouettes + FPS-weapon icons are
  converted DDS→WebP during extraction (Pillow) and uploaded — deduped, used
  files only — to the public `codex-previews` storage bucket. Shown as
  thumbnails in the list and a large preview in the detail view.
- **Ship dimensions**: real L/W/H (metres) parsed from the `.cga` mesh bounding
  box (913/920 ships), shown as an overlay on the preview.
- **Full localization**: the complete `global.ini` (≈112k strings, en+de) is
  stored in `codex_locale_strings`; ship role, component kind and weapon class
  are localized, and unresolved `@`-keys now fall back to the class name instead
  of being shown raw.

### Added — Data Uploader: extract-folder cleanup

- Extracted files are deleted after a successful upload, and leftover folders
  from previous failed runs are detected and cleaned on app start (with a
  path-safety guard confined to `.sc-companion-extracts`).

### Migrations / infra

- `20260530_codex_slots_locale` — `codex_weapons.attach_type`,
  `codex_locale_strings` table, `codex_compatible_items` RPC.
- `ingest-catalog` edge function: `locale_strings` + `preview` ops.
- New public storage bucket `codex-previews`.

## [0.8.0] - 2026-05-30

### Added — Invite-only access + site-wide footer

The app is now invite-only: only accounts an admin invited (or the bootstrap
admin) can get past the login page.

- **`profiles.is_approved`** column. `handle_new_user` sets it `true` only when
  the account was created via admin invite (`auth.users.invited_at` is stamped
  by `inviteUserByEmail`) or is the bootstrap admin. Self-registrations
  (open sign-up / first-time Google) land `false`. Existing roster backfilled
  to `true` (alpha — trusted set, no lock-outs).
- **`approvedGuard`** on the shell route: an un-approved session is signed out
  and bounced to `/login?denied=invite` with an explanatory notice.
- **Login** drops the self-signup toggle (sign-in + Google only), shows an
  invite-only hint and the denied notice. `AuthService.signUp` removed.
- **`invite-user`** edge function re-asserts `is_approved: true` on the invited
  profile (redeployed).
- **Site-wide footer** (`FooterComponent`) on both the login page and the
  authenticated shell: "Made by the Community" fan badge + the trademark
  disclaimer required for a Star Citizen fan site. New keys in all 7 locales.

> Full server-side hardening still requires disabling "Allow new users to sign
> up" in Supabase Auth settings (not toggleable via MCP).

## [0.7.1] - 2026-05-30

### Changed — Desktop tool renamed to "Star Citizen Companion - Data Uploader"

The downloadable desktop tool was named `sc-companion`, colliding with the main
app's name. It is now branded **Star Citizen Companion - Data Uploader** to make
its role (local P4K extraction & upload) unambiguous and distinct from the web app.

- **Source dir** `desktop-tool/` → `data-uploader/`; workflow
  `desktop-tool-build.yml` → `data-uploader-build.yml`.
- **Artefacts** `sc-companion-setup/-portable-*` → `data-uploader-setup/-portable-*`;
  electron-builder `productName`, `appId` (`com.sc-companion.data-uploader`),
  shortcut, window title, OAuth window titles, `unpackDirName` updated.
- **Release tag prefix** for the binaries project: `desktop-v*` →
  `data-uploader-v*` (workflow trigger, filename parsing, ship/test-plan docs).
- **User-facing web labels** in all 7 locales (`Desktop Tool` → `Data Uploader`):
  nav entry, download page, auth page, bundle-history references.
- **Web project reference** updated to its new name: auto-domain
  `star-citizen-companion-website.vercel.app` → `star-citizen-companion-web.vercel.app`
  and GitHub repo `Star-Citizen-Companion-Website` → `Star-Citizen-Companion-Web`
  in CSP, docs and release links. The primary alias `sc-companion.vercel.app`
  and the main app's name ("Star Citizen Companion") are unchanged.

> Unchanged (compiled into shipped binaries / backend infra): the `/desktop/auth`
> OAuth route, the `desktop_releases` table, and the `desktop-latest` edge function.

## [0.7.0] - 2026-05-30

### Added — P4K bundle delete + per-channel summary card

- **Delete bundles**: admins can now permanently delete a bundle, not just
  deactivate it. New admin-only `delete_p4k_bundle(uuid)` RPC
  (migration `20260530_p4k_bundle_delete`); a "Delete" action sits next to
  Deactivate / Re-enable with a confirm dialog. Deactivation remains the normal
  "hide from listings" flow — delete is for mistaken / garbage uploads.
- **Per-channel summary card**: the top card is split into general info
  (total bundles, channel count) and one row per channel. Each row points at
  that channel's patch-latest bundle — quality score and entities reference the
  highest patch version (semantic compare, **not** upload date), with the patch
  version shown in every row. Rows are ordered `live` first, then by patch
  version descending.

## [0.6.0] - 2026-05-30

### Added — Codex: browse every ship, weapon & component (viewer-accessible)

A new **Codex** tab (reachable by every signed-in user from role `viewer` up,
like News) lists all Star Citizen ships, weapons, components, items, ammunition
and manufacturers — searchable (fuzzy, over localized names **and** classNames),
filterable by manufacturer/size/grade/kind, with a detail view (properties,
hardpoints/item-ports, stock loadout), a side-by-side **compare tray**, stable
deep-links (`/codex/:kind/:className`) and a data-provenance badge. Fully DE/EN
localized.

The data is extracted from the **real game files** — not a third-party API:

- **Real P4K extraction**: a self-contained pure-Python **DataForge v8** reader
  (`desktop-tool/python/sc_extract/`) — scdatatools 1.0.4 cannot parse the live
  `Data/Game2.dcb` (v8, record stride grew 32→36 B) and cannot even open the
  SC 4.x `Data.p4k` (ZIP64 extra-field `ln=18`). Both are now handled. The
  extractor does an exhaustive per-type record dump ("alle Werte von allen
  Spielelementen", ~115k records) plus typed projections. Verified against the
  live 147 GB `LIVE/Data.p4k`: 920 ships, 1326 weapons, 2145 components, 21033
  items, 1124 manufacturers, 235 ammunition.
- **Catalog data layer**: new `codex_*` tables (migrations `00008`/`00009`) with
  **viewer-read RLS** (any authenticated user reads; writes service-role only),
  `pg_trgm` fuzzy search over names + classNames, the `ingest-catalog` edge
  function, and seed tooling. A current LIVE build is seeded in the cloud
  project (all ships/manufacturers/ammo + a representative subset of
  weapons/components/items; full re-seed documented).

> Note: the cloud catalog is currently a representative subset for the capped
> kinds (weapons/components/items: 400 each). Run the documented full seed for
> 100 % coverage. The desktop extractor changes ship in a future `desktop-v*`
> binary — this release delivers the web Codex tab + data layer.

## [desktop-0.4.9] - 2026-05-29

### Fixed — Upload "ingest_failed", slow portable startup, unclean window close

> Note: the `desktop-v0.4.8` tag never produced a binary — its
> `electron-builder.yml` carried a duplicated `unpackDirName` key, so the
> Windows `electron-builder` packaging step failed with a YAML parse error
> (typecheck/tests were green; only packaging parses the YAML).
> `desktop-v0.4.9` is the first actual delivery of these fixes.

- **Upload `ingest_failed`** (server-side, already live): `ingest_bundle_atomic`
  rejected the edge function's service-role call via its `is_collaborator()`
  defense-in-depth guard — under the service-role key `auth.uid()` is NULL, so
  the role resolved to `viewer` and the guard always raised `forbidden`
  (confirmed via Postgres logs). The guard now lets the service-role caller
  through while still blocking direct authenticated RPC calls.
  (migration `00007_fix_ingest_rpc_service_role`)
- **Slow portable startup**: the `portable` build re-extracted the whole bundle
  (incl. the embedded ~100-200 MB Python) into a random `%TEMP%` dir on every
  launch. A fixed `portable.unpackDirName` makes it extract once and reuse.
- **Window not closing cleanly**: pressing X could leave the process in Task
  Manager. In-flight extraction children are now killed on quit (Windows
  tree-kill via `taskkill /T`) and the loopback OAuth server force-closes
  keep-alive sockets.

### Changed — Friendly upload errors + faster Python spawn

Upload errors now show localized (DE/EN) user-facing messages with the technical
detail, instead of a raw server code. The Python sidecar spawns with `-E -s -B`.

## [0.5.2] - 2026-05-29

### Fixed — Verse News: comm-link cards link to the real article and show thumbnails

Every Verse-News comm-link card linked to the `/comm-link` index page instead of
the article, and no card had a thumbnail. The `fetch-verse-news` edge function
read fields the star-citizen.wiki API does not return: the permalink is `rsi_url`
(not `url`), there is no `slug`, so each URL fell back to the index; thumbnails
only arrive with `?include=images` and live under `images[].rsi_url` (there is no
top-level `image_url`). Summaries are now derived from `translations` (no
`summary` field exists). Verified end-to-end against a local Supabase stack.

- [supabase/functions/fetch-verse-news/index.ts](supabase/functions/fetch-verse-news/index.ts):
  use `rsi_url`, add `?include=images` + `firstImageUrl()`, `summarizeTranslations()`.
- [.claude/deep-knowledge/verse-news-sources.md](.claude/deep-knowledge/verse-news-sources.md):
  corrected field names + the `include=images` requirement.
- [.claude/deep-knowledge/local-dev.md](.claude/deep-knowledge/local-dev.md):
  reproducible recipe for testing auth-gated pages on a local stack.

## [desktop-0.4.7] - 2026-05-29

### Added — Extraction log: copy button + per-line color coding

The Run view's extraction log was a plain monochrome text blob with no way to
grab it for a bug report. Each line is now rendered as its own element, colored
by level — green for the success/"done" summary, yellow for warnings, red for
errors — and a **Copy** button hands the full transcript to the clipboard,
flashing green on success / red on failure.

Clipboard access is routed through the main process (Electron's `clipboard`
module via a new `sc:clipboard:write` IPC handler), because the sandboxed
`file://` renderer can't reach `navigator.clipboard` reliably.

- [desktop-tool/src/renderer/main.ts](desktop-tool/src/renderer/main.ts):
  colored `<div>` log lines, plain-text mirror buffer, `copyLog()` with
  green/red button feedback.
- [desktop-tool/src/main/index.ts](desktop-tool/src/main/index.ts) +
  [src/preload/index.ts](desktop-tool/src/preload/index.ts): `sc:clipboard:write`
  bridge over `clipboard.writeText`.
- New i18n keys `run.logTitle / copyLog / copied / copyFailed` in all 7 locales.

## [0.5.1] - 2026-05-29

### Fixed — Desktop-Tool sign-in: token hand-off now survives Chrome Local Network Access

The CSP fix in 0.4.3 unblocked the `connect-src` preflight, but the JWT hand-off
still failed: Chrome's Private/Local Network Access blocks a **background
`fetch()`** from the public HTTPS origin to the `127.0.0.1` loopback — the
preflight reaches the loopback, but Chrome then suppresses the actual POST, even
with `Access-Control-Allow-Private-Network: true`. Confirmed with a mock
loopback: `OPTIONS /cb` arrived, the POST never followed.

The fix swaps the background fetch for a **top-level form-POST navigation**,
which is exempt from PNA/LNA (this is how Google's own loopback OAuth works).
The token rides in the request body, so it still never lands in the URL or
browser history. Paired with **desktop-0.4.6** below.

- [src/app/desktop/desktop-auth.component.ts](src/app/desktop/desktop-auth.component.ts):
  submit a hidden `<form method="POST">` to the loopback instead of `fetch()`;
  the loopback renders its success page straight into the navigated tab.
- **`vercel.json` `form-action`** now lists `http://127.0.0.1:*` (otherwise the
  CSP blocks the form submit, just as `connect-src` blocked the fetch).

Requires Desktop-Tool **v0.4.6+** (older loopbacks only parse a JSON fetch body).

## [desktop-0.4.6] - 2026-05-29

### Fixed — Loopback accepts the top-level form-POST hand-off

- [desktop-tool/src/lib/oauth.ts](desktop-tool/src/lib/oauth.ts): the `POST /cb`
  handler now parses `application/x-www-form-urlencoded` (the top-level
  navigation from the web app) in addition to JSON, validates `state`, and
  renders the "you can close this window" page directly from the POST response.
  The obsolete `GET /cb?ack=1` round-trip is gone.
- **Why:** the previous fetch()+ack design (≤ 0.4.5) is blocked by Chrome's
  Local Network Access on modern Chrome — see web 0.5.1 above. Any browser now
  works once both sides are updated.

## [0.5.0] - 2026-05-29

### Added — Public REST API + Admin Token Management

Erste öffentliche API unter `/v1/...` mit Bearer-Token-Auth, Postgres sliding-window
Rate-Limiting (60 req/min default), und Resource-Level Scopes
(`news:read`, `patch:read`, `ships:read`, `components:read`, `*:read`, `admin:tokens`).

**Admin-UI** unter `/admin/api-tokens` (lazy + `roleGuard('admin')`):
- Token-CRUD mit `scc_live_<32 char>` Prefix + SHA-256-Hash, plaintext-Token
  einmalig nach Erstellung sichtbar
- Tabelle mit Name / Prefix / Scopes / last_used / Created / Revoke
- ngx-translate i18n für DE + EN

**Edge Function** `supabase/functions/api/` mit internem Router:
- `_router.ts` zero-dep chainable mit `:param`-Matching
- `_auth.ts` Bearer + sha256-Hash-Lookup + scope-check + last_used_at-touch
- `_rate-limit.ts` Postgres sliding-window (`api_request_log` table)
- `_cors.ts` Origin-Allowlist für POST/DELETE

**Endpoints** (alle mit `X-RateLimit-*` + `X-Cache` + `X-Patch-Version` Headern):
- `GET /v1/news` aus `news_cache` (90d-Fenster, optionaler `?source=` Filter)
- `GET /v1/patch` aus `patch_versions` (live/ptu/eptu)
- `GET /v1/ships?patch=`, `GET /v1/components?patch=` — STUBS (Data-Ingestion follow-up)
- `POST/GET/DELETE /v1/tokens` (session-JWT + admin)
- `GET /openapi.json` (public, OpenAPI 3.1 Spec mit Bearer-Scheme + Scope-Defs)
- `GET /docs` (public, Scalar-UI + Embed-Snippet zur Integration in andere Tools)

**Migrations** (`20260529_public_api_tokens.sql`):
- `api_tokens` (mit RLS "admins manage own tokens")
- `api_request_log` (sliding-window storage)
- `patch_versions`, `news_cache`
- `public.is_admin(uuid)` Overload

**Known limits / Follow-ups** (siehe Concept-Page Open-Questions F1–F6):
- Ship + Component Daten-Ingestion noch nicht implementiert (Stubs)
- `news_cache` braucht `pg_cron` Refresh-Job
- `patch_versions` braucht Comm-Link Polling
- Migration nur als File — `npm run db:push` nach Review nötig

## [0.4.3] - 2026-05-29

### Fixed — Desktop-Tool sign-in: the *real* "Failed to fetch" cause was our own CSP

The 0.4.2 / desktop-0.4.5 work misdiagnosed the blocker as Chrome's
Private-Network-Access and an outdated tool binary. It was neither — verified
live: Supabase project healthy, redirect allowlist correct, the Google-OAuth
leg works, and a mock loopback **with** the PNA header was *still* blocked.

The actual blocker is the web app's own Content-Security-Policy. `connect-src`
never listed the `127.0.0.1` loopback, so the browser refused the JWT POST from
`/desktop/auth` before it left the page:

> Refused to connect to 'http://127.0.0.1:46800/cb' because it violates the
> document's Content Security Policy.

- **`vercel.json` `connect-src` now includes `http://127.0.0.1:*`** — matches
  `isLoopback`, which only accepts 127.0.0.1 in port range 46800–46899.
- **Error message corrected** in [src/app/desktop/desktop-auth.component.ts](src/app/desktop/desktop-auth.component.ts):
  the misleading "update to v0.4.5+ (Chrome PNA)" advice is replaced with an
  accurate "loopback unreachable — CSP or tool closed" hint. Any
  Desktop-Tool version works once the deployed CSP allows the loopback.

Takes effect after the Vercel deploy serves the new header.

## [0.4.2] - 2026-05-28

### Fixed — Desktop-Tool sign-in no longer dies at "Failed to fetch" / "not valid"

Coordinated fix paired with **desktop-0.4.5** below. The web-side changes:

- **Google-OAuth redirect URL is now query-string-free.** Supabase's URL
  allowlist matches the full redirect URL — entries without explicit `?**`
  wildcards rejected `/desktop/auth?cb=…&state=…` as "Invalid redirect URL"
  on the Google callback. [src/app/auth/login.component.ts](src/app/auth/login.component.ts)
  now stashes any query string in `sessionStorage` and passes a path-only
  `redirectTo`; [src/app/desktop/desktop-auth.component.ts](src/app/desktop/desktop-auth.component.ts)
  reads cb/state back from the stash on landing.
- **Diagnostic error message** now points users at the version requirement:
  a "Failed to fetch" renders "Bitte das Desktop-Tool auf v0.4.5+
  aktualisieren — ältere Versionen werden von Chrome's Private-Network-
  Access blockiert".
- **`supabase/config.toml` now lists `?**` wildcard variants** for
  `/desktop/auth` as belt-and-suspenders. Production dashboard
  (Auth → URL Configuration) needs the same allowlist entries added by hand.

## [desktop-0.4.5] - 2026-05-28

### Fixed — Loopback unreachable on Chrome (Private Network Access)

- **Loopback now ships `Access-Control-Allow-Private-Network: true`.**
  Chrome blocks cross-origin fetches from a public (HTTPS) origin to a
  private network (127.0.0.1) unless the preflight response carries that
  header. [desktop-tool/src/lib/oauth.ts](desktop-tool/src/lib/oauth.ts)
  now sends it. Without this header the upload flow died at "Loopback
  unreachable — ist das Desktop-Tool noch offen?" right after a successful
  sign-in.
- **End-user note:** older Desktop-Tool versions (≤ 0.4.4) still bake the
  pre-PNA loopback into the binary. Affected users must update to v0.4.5+
  via the in-app auto-updater (or re-download from the website) — the
  web-side `0.4.2` fix alone cannot rescue them.

## [desktop-0.4.4] - 2026-05-27

### Changed — desktop upload UX (one-click auth + upload)

- **Single "Upload starten" button** replaces the previous two-step
  flow (separate "Im Browser anmelden" → "Bundle hochladen"). Clicking
  starts the browser OAuth flow and, on success, uploads the bundle
  automatically — no second click needed.
- **Loopback server lifetime cut to seconds.** The previous flow left
  the loopback OAuth server idle between the two clicks, so users who
  paused (or hit the 5-min server timeout) saw "Loopback unreachable —
  Failed to fetch" when the web fetch eventually fired. With one
  combined action, the server is only up while the browser tab is
  actively transferring the token.
- **i18n** — new status keys (`upload.start`, `upload.signingIn`,
  `upload.signedIn`, `upload.signInFailed`, `upload.uploading`,
  `upload.uploadOk`, `upload.uploadFailed`) across all 7 locales (de,
  en, es, fr, pt, ru, zh); old `upload.auth` / `upload.send` removed.

## [0.4.1] - 2026-05-24

### Fixed — portable download button on /desktop

- **Root cause:** [desktop-download.component.ts](src/app/desktop/desktop-download.component.ts) typed
  `PlatformAsset.sha256` as a required string and rendered
  `entry.value.sha256.slice(0, 12)` inline. The commit that moved
  electron-updater verification to SHA-512 (`fix(release): real SHA-512`,
  [#10](https://github.com/Jerry0022/Star-Citizen-Companion-Website/pull/10))
  also switched the release-build workflow to write only `sha512` into
  `desktop_releases.platforms[*]`, leaving `sha256 = null` on every row
  registered from v0.4.0 onward. `null.slice()` then threw inside
  Angular's `@for` for each platform asset — visible symptom on
  `/desktop`: portable button missing / hash chip broken.
- **Fix:** treat both `sha512` and `sha256` as optional, add a
  null-safe `hashFingerprint()` helper preferring sha512, and render
  the hash chip conditionally.

## [desktop-0.4.3] - 2026-05-24

### Fixed — desktop auto-updater (401 unauthorized loop)

- **Root cause:** electron-updater 6.8.3 silently drops the `requestHeaders`
  field when passed inside `setFeedURL({...})` — it only honors them when
  loaded from `app-update.yml` via the internal `updateConfigPath` setter
  (AppUpdater.js L218-224). The Tool was therefore sending no
  `X-SC-Release-Token` header, so the `desktop-latest` Edge Function fell
  through to its JWT auth branch and returned HTTP 401 on every check.
- **Fix:** assign `autoUpdater.requestHeaders` directly before
  `setFeedURL()`. Inline comment now warns the next reader.
- **Impact:** v0.4.2-and-earlier users cannot auto-update *to* this fix
  (the bug is in the updater itself) — manual install of the v0.4.3
  installer is required. All later releases will auto-update normally.

## [0.4.0] - 2026-05-24

### Added — Verse-Live-Hub redesign

- **Compact status chip in news header** — replaces the misleading "Plattform-Status".
  Click expands a service drill-down (live components from the RSI Statuspage).
  Localised labels: "Spielbar / Eingeschränkt / Teilausfall / Offline / Wartung".
- **Time-bucketed news stream** — items grouped into Heute / Diese Woche / Älter
  inside a shared "stream" container that visually connects sticky channel-filter
  chips with the buckets. "Älter" collapsible.
- **Featured-card treatment** for the newest item in Today (2× height, 21:9 cover,
  Orbitron headline).
- **Silent auto-refresh + "X neue Posts ↑" pill** every 5 min, visibility-aware
  (pauses when tab hidden). Refresh button removed.
- **Channel filter chips** (Comm-Link / Spectrum / YouTube / Patch-Notes) —
  multi-select, localStorage-persisted, with per-channel counts.
- **Polish** — skeleton loading, hover-glow + scale, inline channel SVG icons,
  relative time ("vor 3 Std"), per-card source footer with host attribution.

### Changed — Edge function `fetch-verse-news`

- Real status via Statuspage HTML scrape (fixes hardcoded `'operational'` bug).
- YouTube videos via channel RSS feed (`RSI_YOUTUBE_CHANNEL_ID` env override).
- Spectrum threads via `__INITIAL_STATE__` scrape (best-effort, graceful empty).
- Patch-Notes classified as its own channel (series === "Patch Notes").
- All URLs normalised to canonical `robertsspaceindustries.com` host (E1/E2).

### Removed

- `news.refresh` and `news.platformStatus` i18n keys (replaced by silent
  refresh + named status chip).

### Subpackage sync

- `desktop-tool/package.json` 0.3.6 → 0.4.0 to keep root + subpackage aligned
  per the project rule. No desktop-side functional changes in this release.

## [0.3.3] - 2026-05-24

### Fixed

- **desktop-tool subpackage version bump**: `desktop-tool/package.json` was
  left at `0.1.3-dev` through the v0.3.0 ship because
  `mcp__plugin_devops_dotclaude-ship__ship_version_bump` only updates the
  root-level `package.json`. Result: the v0.3.0/v0.3.1/v0.3.2-tagged
  Windows binaries (those that built at all) would have reported
  `0.1.3-dev` internally via `__SC_TOOL_VERSION__`, even though the
  GitHub tag said otherwise. Bumped to 0.3.3 here so the next
  `desktop-v0.3.3` build produces a binary that matches its tag.
- **`.claude/skills/devops-ship/SKILL.md`**: added a fourth project rule
  ("monorepo subpackage version bumps") requiring the operator to bump
  ALL `package.json` files whose versions are baked into shipped
  artefacts, not just the source-file the plugin tool detected.

## [0.3.0] - 2026-05-24

### Added — Phase 2 Domain Logic

- **Python sidecar (`desktop-tool/python/sc_extract/`)** — scdatatools wrapper
  scaffold + Pure-Counter validator (5 entity thresholds: ships 180/150/100,
  weapons 250/200/150, components 600/500/350, items 1500/1200/800,
  strings 50000/40000/25000) + minimal per-entity heuristic. JSON-line
  streaming protocol so the Electron main process can show real-time
  progress. Real scdatatools API wiring is TODO-scaffolded; the stub
  fallback emits the same event sequence so the IPC contract is
  end-to-end testable without a real Data.p4k.
- **Embedded Python bootstrap** — `scripts/fetch-embedded-python.js`
  downloads python-build-standalone (cpython 3.13.0, x86_64-windows-msvc),
  pip-installs the sidecar requirements, copies `sc_extract/` next to the
  interpreter. electron-builder bundles the whole `resources/python/` tree
  into the packaged app.
- **`sc:extract` IPC** — `src/main/python-bridge.ts` spawns the embedded
  Python with the configured arg vector and line-parses JSON events into
  per-job webContents.send broadcasts. Preload exposes
  `window.sc.extract.{env, start, cancel, onEvent}`. Renderer Run view
  uses it directly (Phase-1 fake-tick loop retired).
- **electron-updater** — `src/main/updater.ts` configures the "generic"
  provider against `$API_BASE/functions/v1/desktop-latest`, auth via
  `X-SC-Release-Token` header. autoDownload + autoInstallOnAppQuit;
  renderer banner paints checking / available / progress / downloaded /
  error from the live event stream.
- **`ingest-bundle` Edge Function uploader integration** — `uploader.ts`
  now POSTs `buildNumber`, reads `manifest.json` from disk (so large
  manifests don't round-trip through IPC), surfaces the server-computed
  `diff_summary` (vs. the previous bundle of the same channel/patch
  family) in the renderer as a per-entity prev/new/delta table.
- **Bundle-history UI** (web) — `p4k-history.component` adds Build
  column, mini-diff (+N / −M) summary, expandable per-bundle drill-down
  showing the full diff table per entity. Admin disable/re-enable with
  reason prompt; history-toggle + disabled-toggle (admin-only).
- **Supabase migration 00005** — `build_number` + `disabled` +
  `disabled_reason` + `disabled_by` + `disabled_at` + `diff_summary`
  columns on `p4k_bundles`, `set_bundle_disabled` RPC,
  `diff_bundle(prev_id, new_id)` SQL function, rewrite of
  `list_p4k_bundles_for_collaborator` with default-latest + history-mode.
- **3 new Edge Functions** — `check-bundle` (existence + uploader email
  pre-upload check), `ingest-bundle` (JWT + release-token gate, atomic
  insert + diff), `desktop-latest` (electron-updater YAML metadata,
  release-token OR JWT auth).
- **CI synthetic P4K fixture** — `scripts/build-synthetic-fixture.py`
  generates a 4 KB MIT-clean fixture (5 fake ships + 10 fake items).
  New `python-sidecar-test` job on ubuntu-latest regenerates + pytests.
  `build-windows` depends on both `typecheck-and-test` and the new
  python job — a broken validator now blocks the binary publish.

### Fixed — Pre-ship security hardening (Codex review)

- **desktop-latest revoked-token bypass** (HIGH) — release-token lookup
  now also requires `is_current = true`, restoring rotation semantics.
- **GH-Action token leak in release notes** (HIGH) — full UUID is masked
  from logs via `::add-mask::` and uploaded as a separate `release-token`
  workflow artefact (retention 7d, collaborator-only via `gh run download`).
  Release notes show the 8-char fingerprint, not the secret.
- **history RPC admin-only flag bypass** (MED-HIGH, migration 00006) —
  `list_p4k_bundles_for_collaborator(include_disabled)` now AND-s with
  `public.is_admin()`. Non-admin collaborators see only non-disabled
  rows regardless of the flag they pass.
- **UNIQUE constraint too loose** (MED, migration 00006) — drops the
  per-uploader uniqueness, tightens to `(channel, patch, build)`.
  First upload wins; second attempt gets HTTP 409. Admin disable
  required to replace.
- **diff baseline race on concurrent uploads** (MED, migration 00006) —
  new SQL function `ingest_bundle_atomic()` does prev_id lookup +
  INSERT + diff under a single advisory lock keyed by
  `hash(channel || patch_version)`. ingest-bundle Edge Function calls
  the RPC instead of the previous three-step JS flow.
- **OAuth JWT in URL → browser-history leak** (MED) — loopback `/cb`
  refactored: GET is ack-only (no token), POST receives JSON
  `{state, token, email}` body. Web component fetches the POST
  cross-origin (loopback echoes `Access-Control-Allow-Origin =
  apiBase origin`), then navigates the browser to the clean ack URL
  only after the POST succeeds. JWT never lands in browser history.
- **diff_summary shape mismatch** (Codex residual) — desktop uploader
  + renderer aligned to the server's
  `{count_diffs, summary: {entities_added, entities_removed}}` shape.

### Fixed — concept HTML generation

- **Issues-erstellen button silently broken** — concept HTML for
  `2026-05-23-p4k-phase-2-domain-logic.html` was generated without the
  `submitCreateIssues` function and the click handler. Fixed by patching
  the rendered HTML with a self-contained handler that builds a
  copy-paste `/devops-new-issue` prompt inline (the concept-bridge
  server is no longer running after autonomous completion). Persisted
  as a project-level skill extension at
  `.claude/skills/devops-concept/SKILL.md` + reported upstream as
  [Jerry0022/dotclaude#165](https://github.com/Jerry0022/dotclaude/issues/165).

## [0.2.0] - 2026-05-23

### Added — Phase 1 Polish

- **Window-Icon**: ICO mit 7 Größen (16/24/32/48/64/128/256) aus `verse-compass.svg`
  via `@resvg/resvg-js` + `png-to-ico`. Generator: `desktop-tool/scripts/build-icon.js`,
  Pre-Hook via `npm run package:win`. Damit verschwindet das Default-Electron-Atom in
  Taskbar/Explorer.
- **NSIS + Portable getrennt**: per-target `artifactName` in `electron-builder.yml` →
  `sc-companion-setup-<v>-x64.exe` (Installer) und `sc-companion-portable-<v>-x64.exe`
  (Standalone) statt beide auf denselben Filename zu kollidieren.
- **Single-Instance-Lock**: zweiter Klick auf die `.exe` fokussiert das bestehende
  Fenster statt eine zweite App zu starten.
- **i18n bundled**: Locale-JSONs werden zur Build-Zeit ins Renderer-Bundle ge-`import`et
  statt zur Laufzeit per `fetch('./i18n/…')` geladen. Behebt Blank-UI-Bug in
  packaged Builds (CSP + `file://` blockierten die Fetches).
- **Echte SC-Schiffsnamen** im Extractor-Stub-Log: 32 Ships + 12 Items (AEGS_Avenger_Titan,
  DRAK_Cutlass_Black, MISC_Freelancer, …) statt nur Counter.
- **Locales FR/ES/PT/RU/ZH** ausgefüllt (vorher nur `_meta`-Stubs mit en-Fallback).
  Web + Desktop-Tool. Sprach-Switcher in Shell-Topbar jetzt 7-Sprachen-Dropdown
  statt DE/EN-Toggle.
- **OAuth-Callback** funktioniert: neue Angular-Route `/desktop/auth` empfängt
  `?cb=…&state=…`, gibt nach Auth den Supabase-Access-Token an den Loopback-Server
  der Electron-App. `login.component` ehrt jetzt `?redirect=…` (vorher
  hardcoded `/news` nach Login → Loopback ging in Timeout).
- **Admin-Last-Admin-Schutz**: UI + DB-Constraint verhindern Demote/Delete des
  letzten Admins. Gilt für `set_user_role` (Rolle ändern) und `delete-user`
  (Account löschen / Self-Leave).
- **User-Invite** via Supabase magic-link (Edge-Function `invite-user`, service_role
  → `auth.admin.inviteUserByEmail` + Profile-Role-Upsert).
- **User-Delete + Self-Leave** via Edge-Function `delete-user` (cascade auf
  profiles/uploads/bundles via FK).
- **Cloud-Migrationen applied**: `00003` (Rollen + Tabellen + RPCs + RLS) und
  `00004` (Bundle-History-RPC) sind auf Supabase-Projekt
  `hcnqhvzlavdycidqyaai` deployed. Jeremy ist seeded admin.
- **Drei Edge-Functions deployed**: `verify-release-token`, `invite-user`, `delete-user`.
- **Vier Dev-Releases** in GitHub veröffentlicht: `desktop-v0.1.0-dev` bis
  `desktop-v0.1.3-dev`. Aktiv: 0.1.3-dev.

### Added — P4K Companion Desktop Tool · Phase 1 (Foundation)

- **Monorepo** `desktop-tool/` — Electron 33 + Vite + TypeScript, builds Windows
  x64 NSIS + portable. Root `package.json` exposes `tool:dev` / `tool:build` /
  `tool:test` / `tool:typecheck` / `tool:package` aliases.
- **Discovery cascade** — Stage 1 RSI-Launcher config, Stage 2 filesystem scan
  of common install roots, Stage 3 user folder pick. Vitest specs cover the
  cascade with synthetic fixtures.
- **Performance profiles** — 4 (Minimal · Standard-default · Maximum · Smart/Auto-Phase-2)
  with per-GB ETA estimates.
- **Loopback-OAuth** + **release-token header** — concept § B2 security model:
  ephemeral 127.0.0.1:46800-46899 callback server, `X-SC-Release-Token` injected
  at build time via Vite `define`.
- **Renderer shell** — 4-view state machine (Discover → Configure → Run →
  Auth+Upload) with SC theme tokens, live phase/file progress UI, log stream
  pane, counters. Run-phase is currently a fake-tick demo; real extractor in
  Phase 2.
- **i18n** — DE + EN (full) plus FR / ES / PT / RU / ZH stubs (English
  fallback). Loader reads `/i18n/<lang>.json`, persists locale to localStorage.
- **CI** — `.github/workflows/desktop-tool-build.yml`: typecheck + test on PR,
  full Windows build + publish to GitHub Release on `desktop-v*` tag push.
  Generates a fresh release token per build.

### Added — Web side: Roles, Admin, Desktop-Download

- **Migration** `00003_roles_releases_bundles.sql` — adds `role` (admin /
  collaborator / viewer) to `profiles`, `is_admin()` + `is_collaborator()`
  helpers (security definer), admin RPCs `list_users_for_admin` and
  `set_user_role` (last-admin demote-guard). New tables `desktop_releases`
  (with `release_token`) and `p4k_bundles` (digested JSON, replacing raw
  uploads for the future flow). Existing `p4k_uploads` and `p4k-uploads`
  storage bucket policies tightened to collaborator+. The bootstrap
  founder account is seeded as the standard admin (idempotent — handles
  existing profile rows + augments `handle_new_user` for future signups).
- **`RoleService`** signals + **`roleGuard(...allowed)`** factory.
- **`AdminComponent`** — user-list with role pills, promote/demote actions,
  guarded behind `roleGuard('admin')`.
- **`DesktopDownloadComponent`** — fetches the current `desktop_releases` row,
  shows platform asset list with size + SHA-256, guarded behind
  `roleGuard('admin', 'collaborator')`.
- **Shell nav** — admin + desktop links rendered conditionally on role.
- **Profile** — adds role badge to the user info card.
- **i18n** — DE + EN keys added for admin / desktop / role labels.

### Added — Branding

- **Verse-Compass** logo set: `verse-compass.svg` (master 256), `…-favicon.svg`
  (32), `…-mono.svg` (currentColor toolbar), `…-wordmark.svg` (logo + SC
  COMPANION wordmark).
- `index.html` favicon links updated, `manifest.webmanifest` icons array
  refreshed.
- Shell brand swapped from the "SC" placeholder to the favicon SVG with
  drop-shadow glow.

### Added — Edge Functions

- **`verify-release-token`** — Supabase edge function that checks
  `X-SC-Release-Token` against `desktop_releases.release_token`. Returns
  403 with `unknown_token` or `revoked` on mismatch. To be called by the
  `ingest-bundle` function (Phase 2).

### Deferred to Phase 2 (open questions)

- Real P4K extractor (yauzl-stream vs. native sidecar — see `lib/extractor.ts`)
- Render-PNG generation architecture (server-side worker vs. local headless three.js)
- Schema-Score validator with real per-entity JSON schemas
- Server-side diff against last-known-good extract
- Auto-update flow (`electron-updater` + Force-Update header)
- Synthetic P4K fixture for end-to-end extractor tests
- Code-signing (self-signed vs. EV-cert decision)
- Telemetry opt-in, conflict handling on duplicate uploads, license choice

## [0.1.0] - 2026-05-17

### Added

- Initial Angular 21 PWA scaffold (standalone components, signals, OnPush, lazy routes).
- Supabase backend (`hcnqhvzlavdycidqyaai`, `eu-central-1`):
  - `profiles` table with auto-creation trigger on `auth.users` insert.
  - `p4k_uploads` table with channel/version enums and per-user RLS.
  - Storage bucket `p4k-uploads` with auth-scoped policies.
  - Edge functions: `fetch-verse-news` (Comm-Link + RSI status proxy), `process-p4k` (header heuristic + ZIP entry estimate).
- Auth flow: email/password + Google OAuth (PKCE), `authGuard` + `publicOnlyGuard`.
- Verse News feature: live Comm-Link feed via Star-Citizen-Wiki API proxy + RSI status RSS.
- P4K Analyzer feature: drag-drop upload, regex-based channel detection (live/ptu/eptu/tech-preview), upload history.
- i18n via ngx-translate v17 (en + de).
- Service Worker + manifest.
- Strict CSP, security headers, SPA rewrites in `vercel.json`.
- Claude-Code-fit: `CLAUDE.md` (root + `.claude/`), `deep-knowledge/` for Supabase, Verse-News, P4K-Format, `.mcp.json` with Supabase MCP.

### Notes

- Alpha phase: schema rewrites may drop legacy tables except `auth.users` and `profiles`.
- Vercel auto-deploys `main` once the project is connected.
- P4K parsing currently heuristic (first 64 KB scan). Phase 2 will add central-directory parsing and Manifest.xml extraction.

[0.1.0]: https://github.com/Jerry0022/Star-Citizen-Companion-Website/releases/tag/v0.1.0
