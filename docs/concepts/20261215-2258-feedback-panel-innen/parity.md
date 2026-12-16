# Parity check: feedback panel inside ("Kartei", g1)

Evidence: `<scratchpad>/live/desktop-*.png`, `phone-*.png`, `desktop.txt`, `phone.txt` (fixture board, admin session, writes refused). Mock: `v/c-g1.png`.
Not re-run: no new state was shot. L5 (absence of "Nadeln") is judged from code only, because every shot is on a page with pins.

| id | requirement | observed | verdict |
|---|---|---|---|
| L1 | no "Entwürfe N, hier N" in the bar | bar holds only logo, Melden/Zeigen, view switch, launcher (desktop-03-stack) | met |
| L2 | round icon with heartbeat dot instead of wordmark | bubble icon + dot at 840,845 (desktop-03-stack); phone has none by design | met |
| L3 | "Melden / Zeigen" same weight | one pill, two equal text buttons, divider (desktop-03-stack) | met |
| L4 | Nadeln/Themen/Seiten, 36px, active click closes, tooltips | groups h=36 (desktop.txt 03); `toggleView` closes on the shown view (feedback-dock.service.ts:204-207), tooltip swaps to "close" (feedback-dock.component.ts:93-94). Tooltip not shot | met |
| L5 | "Nadeln" only with pins on the page | `views()` adds pins only when `hasPins()` (feedback-dock.component.ts:225-229); `shownView` falls back to null (feedback-dock.service.ts:135). No shot of a pin-free page | met (code only) |
| L6 | badge on Themen only closed / in pins view | "5" in desktop-01-pins and desktop-13, absent in desktop-03/12 (`waiting()` feedback-dock.component.ts:232-235) | met |
| L7 | phone: 44px groups, icons, no logo | groups 44 high (phone.txt 03), icon switch, no logo (phone-03-stack) | met |
| P1 | as wide as bar, docked, one surface | panel 594 = bar 594, x=812 both (desktop.txt) | met |
| P2 | constant height | 480 (desktop) / 528 (phone) in stack, decline, question, review, received, progress, live, pages (desktop.txt/phone.txt). Pins view 49 and large view 796 are by spec | met |
| P3 | folder tabs, clickable, active merges | desktop-08/10/11: active tab joins the sheet; all four are buttons (feedback-panel.component.ts:51) | met |
| P4 | own drops in "Du bist dran", current ringed, click jumps | desktop-03-stack, 05-review: ringed drop moves with the card; buttons (feedback-panel.component.ts:60) | met |
| P5 | board link, hot, admin | orange columns icon at tab-line end, `<a routerLink>` (feedback-panel.component.ts:72), 40x47 | met |
| P6 | no drafts in panel or bar | none in panel or bar. But draft pins are still drawn on the page whenever the panel is open (feedback-dock.service.ts:157-161) and styled (feedback-pins-layer.component.ts:107) | partial |
| K1 | card stack, peeks lift on hover, phone two | pitch 34 = 42-8 (desktop-03); hover lifts the 2nd peek (desktop-03b-hover); phone shows two (phone-03) | met |
| K2 | before/after slider / picture cut to spot with drop | slider works (desktop-05, 05b, 05c). In 05/05b the clipped "Vorher" label shows a round shape (the page's own phone launcher is in the screenshot) and the strip under the picture shows stray tab fragments; picture reads busy at 146px | partial |
| K3 | "Passt" 36px | primary 36 high (desktop.txt 05) | met |
| K4 | page link top right, real anchor | "News ↗" right of the kind line, `<a [routerLink]>` with `isPlainLeftClick` (topic-card.component.ts:75, 289) | met |
| K5 | large view | desktop-04 / 05c: tabs stay, picture left 1028 wide, details right, panel 796 high, Escape steps back (service :261) | met |
| K6 | Freigeben/Ablehnen reasons, Rückfrage, Passt/Nachbessern, Später | desktop-03, 05, 06, 07 all present. Phone decline reasons are a hidden-scrollbar single row: only one and a half chips are visible (phone-06-decline; topic-card.component.ts:232-233) | partial |
| S1 | 88px cards, flush picture, drop, title, page, time, chevron | rows 88 high (desktop.txt 08/10/11); picture + drop on rows that have a shot (desktop-08), icon placeholder on rows without. Last row is cut by the bar while the list scrolls (desktop-11) | met |
| S2 | hint lines | "Noch nicht angefangen." (desktop-08), "Wird meist innerhalb eines Tages bearbeitet." (desktop-10), none on Live | met |
| S3 | row opens topic | desktop-09-received-card | met |
| G1 | tiles, 3 columns, phone 2 | desktop-12 (3 cols), phone-12 (2 cols), name + "diese Seite"/"N Themen", drops | met |
| G2 | click goes to page, switches to pins | tile is `<a routerLink>` (feedback-panel.component.ts:94); desktop-13 on /verse/explorer in pins view, with pending-spot list | met |
| G3 | "Ohne Stelle" tile leads to a list | tile is a `<button>` that calls `openStation(p.topics[0].station)` (feedback-panel.component.ts:96): it opens the station of the first topic, which is not necessarily a list of the pin-less topics. Not clicked in any shot | partial |
| N1 | only bar + 48px filter line, chips filter | panel 49 high (desktop.txt 01); chips are toggle buttons (feedback-panel.component.ts:43) | met |
| N2 | pin opens card | desktop-14-pin-card; focus goes to the panel (feedback-dock.component.ts:333-338); Escape closes (desktop-15) | met |
| N3 | 36px pins, page dimmed | pins ~36 (`.is-big`, pins-layer:93); page visibly dimmer in desktop-01 / phone-01 | met |

Counts: 24 met, 4 partial, 0 missed.

## Findings (by severity)

1. **Draft pins survive (P6).** `feedback-dock.service.ts:157-161` always returns draft pins, `feedback-pins-layer.component.ts:107-111` still styles the dashed "Entwurf" bubble. The owner threw drafts out in round 2. Fix: drop the `p.kind === 'draft'` early return from `shownPins`, or confirm with the owner that a saved text must stay reachable.
2. **"Ohne Stelle" tile target (G3).** `feedback-panel.component.ts:96` opens the first topic's station. Fix: when `p.topics` have no route, open a list filtered to those topics (or give the tile its own `detail` state), and shot it.
3. **Phone decline chips hidden (K6).** `topic-card.component.ts:232-233` turns the wrapping row into a clipped scroller with no scrollbar. Fix: keep `flex-wrap: wrap` on the phone (the card has the height, 528 px) or show a fade at the right edge as scroll hint.
4. **Review picture noise (K2).** desktop-05 / 05b: the "Vorher" label sits on a round shape and fragments show under the picture at y≈545. Check that the before-layer is cropped to the same box as the after-layer (`topic-picture.component.ts`) and that the page's own launcher is hidden in body screenshots.
5. **Live list bottom (S1).** desktop-11: a row is cut by the bar. Normal scrolling, but add a bottom fade or padding so it does not read as clipped text.
6. **Untested here:** L5 on a pin-free page, tooltips, middle click on `<a>` tiles/links (anchors by code), keyboard focus after opening a pin beyond the code path, hover state on phone. Run a copy of `shoot.cjs` on `/verse/codex` to close L5.
7. **ds marks:** every new block carries `ds-new` / `ds-ok` (17 marks in am-ort); no unmarked off-scale value found in the files read. Tabs at 40px and bar groups at 36px are on the 4px step.

## After the check (build session, same day)

| finding | outcome |
|---|---|
| 1 draft pins | right, and already being built: PR #1410 (feedback #480) removes the draft bubbles from the page and carries unsent text along instead. It is merged into this branch: the panel draws no draft pins, unsent text follows the writer and comes back through the undo toast. |
| 2 "Ohne Stelle" | fixed: `openTile()` opens the one topic itself, a waiting topic as the front card, otherwise the list of its step. Clicked in the real app, spec added. |
| 3 phone decline chips | kept: two and a half chips show, the cut one is the hint to swipe. Wrapped, they pushed the text box and the button out of the card. |
| 4 review picture | no defect: the round shape and the fragments are the test page's own launcher and filter chips inside the fixture screenshot; both layers use one crop. |
| 5 live list | kept: normal scrolling, the next row looks out on purpose. |
| 6 not shot | closed: "Nadeln" is absent on /changelog, /codex/fps, /verse/events and /settings; a middle click on a page tile opens a new tab and leaves the page as it is; Escape closes the card a pin opened. |
