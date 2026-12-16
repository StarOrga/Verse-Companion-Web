# Implement brief: feedback panel inside ("Kartei")

Approved on 2026-12-16 with `action: implement`, favourite `g1`. Visual target: `rounds/04.html`, design g1.
Everything stays behind the existing beta switch "Feedback am Ort" (`FeedbackDockGate`); switch off = old launchers unchanged.

## Every user remark, verbatim

### Request
- "Ich finde Entwürfe und hier 0 kann unten aus de rleiste raus, die info ist implizit eh da auf der seite durch die bubbles. Dann das panel darüber was man mit alle themen aufmachtsollte die breite des unteren panels einnehmen und komplett redesigned werdedn und angedockt an darunter. Wie könnte es "drinnen" in dem ausgeklappt3en panel aussehen?!"

### Round 1 (favourite d1)
- d1: "Das sollte das leading sein"
- comment on d2-s1: "Hiervon finde ich die leiste oben gut an ddem konzept, wobei es zu veritkal plumpig groß ist ! Aber genr das zum ersten variante adaptieren"
- pin on the picture: "Gern zum bild auch ein fullscreenlogo bzw. zu der gewsamten karte"
- pin on "Eingegangen 2": "Das hier unten kann auch oben drin sein, siehe anderen kommentar"
- pin on d3 tile: "Das finde ich als übersicht gar nicht sooo doof"

### Round 2 (favourite e1)
- pin on "Entwurf": "das konzept von entwürfen haben wir komplett rausgeschmissen (siehe parallelhttread)"
- "mich nervt, das das üpanel immer unterschiedliche höhe hat, sollte immer gleiche höhe haben !"
- "könnte man sieten nicht als toggle option von alle themen machen?drückt man mehrfach drauf, dann springt der zu seiten"
- "nadeln anzeigen oder nicht kann gern unten einfach in die leiste mit tooltip, dann soltle aber auch das ganze feedback panel nutzen für die anzeige dessenn, also keine karten oben, die leiste kann bleiebnn wenn sinnvoll als filter z. B."
- "der pointer dafür was er ist wirkt hier etwas verloren, ggf. wie melden auf gleiche wertigkeit visuell bringen"
- pin on step "Eingang": "io guess das kann man anklicken"

### Round 3 (favourite f2)
- "Die titelleiste wirkt nicht wirklich sexy, darunter die karten zeigen auch nicht so ihren effekt..."
- pin on "Passt": "ist das hier nicht ien ticken zu groß?"
- pin on the page link: "super, dass man auch dort hin kommt"
- "nadeln nur anzeigen, wenn auch auf dieser seite wirklich nadeln sind"
- "irgendnwie ist das feedback mit dem grünen punkt visuell zu den beiden buttons zu den toggle links zu den zwei strichen nicht 100 % stimmig"
- pin on a page tile: "Das finde ich geil"
- pin on a list row: "diese ansicht finde ich zu 80% sexy, gern hier nochmal variieren. also auch die andderen filter eingegangen und live gleichermaßen"
- annotation f2-s4-a1: "gern dort hin springen und die nadelansicht wehcslen"

### Round 4 (favourite g1, implement)
- no remarks

## Checklist

### Bar
- [ ] L1 no "Entwürfe N · hier N" in the bar (request)
- [ ] L2 round feedback icon with the green heartbeat dot replaces the "Feedback" wordmark (round 3: "nicht 100 % stimmig")
- [ ] L3 group "Melden | Zeigen", both the same weight (round 2: "auf gleiche wertigkeit visuell bringen")
- [ ] L4 group "Nadeln · Themen · Seiten" of the same build, 36px; the click on the active one closes; tooltips (round 2, 3)
- [ ] L5 "Nadeln" only exists when this page has pins (round 3)
- [ ] L6 badge with the number that waits on you on "Themen", only while closed or in the pins view
- [ ] L7 phone: 44px groups, switch as icons, no logo

### Panel
- [ ] P1 as wide as the bar and docked on it, one surface (request)
- [ ] P2 constant height in every view: 536px desktop / 584px phone incl. bar (round 2)
- [ ] P3 title line = folder tabs Eingegangen / In Arbeit / Du bist dran / Live, clickable, the active one merges into the surface (round 2 "kann man anklicken", round 3 "nicht sexy")
- [ ] P4 own topics as coloured drops in "Du bist dran", current one ringed, click jumps
- [ ] P5 board link at the end of the title line, hot, admin only
- [ ] P6 no drafts anywhere in panel or bar (round 2)

### Cards
- [ ] K1 card stack: current card, the next three peek out below with drop, title, kind; click brings one forward; hover lifts (round 3 "ihren effekt"); phone two, one under a question
- [ ] K2 before/after as one slider, hover wipes; otherwise the picture cut to the reported spot with the drop on it
- [ ] K3 "Passt" small: 36px high (round 3)
- [ ] K4 page link top right of the text, real anchor (round 3 "super, dass man auch dort hin kommt")
- [ ] K5 full-size view from the picture: panel grows, big slider left, details right (round 1)
- [ ] K6 Freigeben / Ablehnen with reasons, Rückfrage senden / verwerfen, Passt / Nachbessern with note, Später

### Lists
- [ ] S1 Eingegangen, In Arbeit, Live look the same: 88px cards, flush picture cut to the spot with drop, title, page, time, chevron (round 3)
- [ ] S2 hint line "Noch nicht angefangen." / "Wird meist innerhalb eines Tages bearbeitet."
- [ ] S3 a row opens its topic

### Pages
- [ ] G1 tiles with page picture, drops, name, "diese Seite" / "N Themen" (round 1 "nicht sooo doof", round 3 "geil"); 3 columns, phone 2
- [ ] G2 click goes to that page and switches to the pins view (annotation)
- [ ] G3 "Ohne Stelle" tile leads to the list

### Pins view
- [ ] N1 no cards, only the bar and a 48px filter line; chips filter the pins by step (round 2)
- [ ] N2 a pin opens its topic card
- [ ] N3 pins drawn at 36px, page dimmed behind them

## Geometry (measured in the mock)

Panel 594px wide incl. border, 480 high desktop, 528 phone (366 wide); bar 56; pins view 48 + 1 + 56 = 105; large view fills the height.
Head 48, tab padding 0 14, radius 8 8 0 0, 8px feet. Deck padding 12; picture min 96 (question 64); body 12 16 16, gap 8; title 18/600.
Peek 42, margin-top -8, colour falls 22% per step. List gap 8, padding 12, row 88, picture 164 (phone 104). Pages grid gap 16 12, padding 16.
Bar groups 36, inner buttons 30, text 14; phone 44/40. Pins 36.

## Runtime facts checked on 2026-12-16

- Board rows come from `AdminTurnService` (already polled by the dock). About 340 finished topics: the Live list needs paging. Most of them carry neither route, spot nor picture.
- A spot can be the whole page (rect taller than the viewport, partly above it): no crop then.
- Body screenshots are viewport shots, so a crop is only valid when the picture's aspect equals `spot.viewport`.
- Routes of admin pages are refused by `splitRoute` on purpose; the fixed page `/admin/feedback` is the one exception allowed here.

## Analytics

`feedback:overview_open` → `feedback:panel_view_select {view, station}`; `feedback:pin_open` stays. Tile on the PostHog dashboard "Wird es genutzt?".

## Rules

Tokens and catalog per `.claude/deep-knowledge/design-system.md`, `ds-new` / `ds-ok` at every deviation; anchors for navigation; i18n de + en; no writes on production while testing.
