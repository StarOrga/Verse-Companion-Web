# Implement brief — Feedback-Panel „Am Ort“

Generated from the submission payloads of rounds 1–4 (artifact https://claude.ai/artifact/XDgm1am1gvvTgDF6q696dR). Decisions summary: [../../20261128-1255-feedback-panel-neu-decisions.json](../../20261128-1255-feedback-panel-neu-decisions.json). Spec: rounds/03.html § r3-spec. Visual target: rounds/04.html (Live-Treue).

## Every user remark, verbatim

### Round 1 (iterate, favourite d2)

- anno-r1-d2-s1-a1: „finde ich eigentlich recht raffiniert“
- r1-status-note: „nächsten sschub verstehe ich nicht, aber sonst gern“
- annotation r1-d2-s1-a1 (Q: Hier gibt es kein Panel mehr zum Schreiben, nur die Blase an der Stelle. Fehlt dir Platz für lange Meldungen mit mehreren Punkten?): „finde ich eigentlich recht raffiniert“
- pin r1-d2-s1 on span.mock-fb-chip "Wunsch": „braucht man duie auswahl hier? denn das kann claude doch selbst sich überlegen !?“
- pin r1-d2-s1 on button.mock-fb-btn.pri "Anheften": „Kann ich nicht nooch weitere atafchements hinzufügen?“
- pin r1-d2-s1 on small "Hängt an: Loadout › Waffen · Bild und Se": „Was ist wenn ich woander shinklicke / absende. Ich will das ja nicht alles verlorgen sehen, aber auch auf dem screen, vllt. wie bei devops concept als feedback speech bubble?!“
- pin r1-d2-s2 on div "vorher": „Raffiniert!“
- pin r1-d2-s3 on div.mock-fb-act "C8 PiscesC8XBeide": „Wie blendet man feedbacks aus und ein, bzw. wo kann man alle einsehen und verwalten ?!“
- decision r1-audience = "both" (deviates from rec admin)
- decision r1-desktop = {"alt":"überlege dir mal wie man sinnvoll wie man in der desktop app als nutzer feedback geben kann und ees gleichförmig aussieht wie in web, aber als admin will ich in der desktop app nicht aktiv entwickeln wie in web, das ist einfahc unpraktikabel (also der teil is tweb only)","answer":"alt"} (deviates from rec yes)
- decision r1-ctx = ["route","view","device","version","spot"]
- decision r1-kind = {"alt":"","answer":"no"} (deviates from rec yes)
- decision r1-ask = "approve"
- decision r1-release = "collab"
- decision r1-review = "batch"
- decision r1-status = {"alt":"","answer":"yes"} · note „nächsten sschub verstehe ich nicht, aber sonst gern“

### Round 2 (iterate)

- anno-r2-s1-a1: „ja“
- annotation r2-s1-a1 (Q: Das Bildschirmfoto der Seite kommt erst mit einem Klick auf „Seite“ dazu. Soll es bei jeder Meldung von selbst dranhängen?): „ja“
- decision r2-pins = "dock"
- decision r2-gone = "top"
- decision r2-drafts = "account" (deviates from rec device)
- decision r2-wait = "day"
- decision r2-desktop = "native"
- decision r2-notify = "dock"

### Round 3 (iterate)

- general: „bitte als nächsten schritt erstmal visuell einen vorhsclag machen ! design!“
- decision r3-order = "all" (deviates from rec ab-c)
- decision r3-board = "page"

### Round 4 (implement)

- pin r4-s5 on path: „sieht das von dericokonografie nicht sehr anders aus als bei III auf desktop? gefällt mir hier auch gut, aber die beiden sollten schon sehr ähllich sein, hier die kurzform gern etc.“

### Thread, 2026-11-29 01:02 (verbatim)

- „Außerdem merke dir für die implementierung das ein neuer beta bereich aufgemacht wirdc womit wir das so einschalten, damit können nämlich die dmins undd collaboroatuers sich sentshceiden ob sie den neuen feedback mechanisums und visualliseieurng nutzen o0der den allten weitehin“

## Acceptance checklist (every accepted item)

Scope rule: everything in one go (r3-order = all), behind a NEW beta area switch „Feedback am Ort“; old panel stays fully working when the switch is off. Each agent returns item → done / partial / not done → evidence.

### Beta switch
- [ ] B1 New beta area „Feedback am Ort“ in the existing beta panel (collab copper accent per CLAUDE.md, no visible „Nur Admin“ text), per person, default off; admins and collaborators can toggle it
- [ ] B2 Switch off → today's panels unchanged (admin board + user panel); switch on → new system for that person

### Web — Melden „Am Ort“ (A)
- [ ] A1 Feedback dock (replaces the FAB panel while beta on) with „Melden“ → crosshair mode (hint bar, Esc cancels) → click on an element → bubble anchored at the element
- [ ] A2 Bubble: text field (existing draft/limit/dictation/keyboard behaviour reused), attachment row: several images, paste, drag & drop, admin also files; voice
- [ ] A3 Page screenshot attached automatically on open, removable (round 2 annotation „ja“)
- [ ] A4 No kind chips (Fehler/Wunsch/Frage) anywhere (r1-kind = no; pin „braucht man die auswahl hier?“)
- [ ] A5 Collapsed context line „Hängt an: <spot> · Seite, Gerät, Version gehen mit“, expandable
- [ ] A6 Context stored as own fields: route (+query), view, device (browser, viewport, phone yes/no), app version + commit, spot (r1-ctx); migration adds columns, RLS unchanged, view-marker trailer no longer needed for new topics
- [ ] A7 Click away → bubble collapses into a draft pin (speech bubble) at the spot; several drafts possible; drafts stored in the account across devices (r2-drafts = account)
- [ ] A8 Pins visible only while the dock is open (r2-pins = dock); colours: Rückfrage = --sc-warning, Abnahme = accent, Freigabe = --sc-accent-hot (admin only), in Arbeit = grey, Entwurf = speech bubble
- [ ] A9 Spot gone → pin at page top with „Stelle nicht mehr da“ (r2-gone = top)
- [ ] A10 „Alle Themen“ sheet from the dock: „Nadeln zeigen“ switch, Diese Seite | Überall, filter by state, groups Wartet auf dich / Eingegangen / In Arbeit / Live / Entwürfe, actions Zur Stelle ↗ (real anchor), Zurückziehen (where can_delete), Verwerfen (draft)
- [ ] A11 Phone: bubble as bottom sheet; status path same iconography as desktop, short form (round 4 pin, verbatim above)

### Routine and return path (B)
- [ ] R1 Admin „Du bist dran“: Rückfrage drafted by the routine with answer buttons, admin sends with one click „An Nutzer senden“ (r1-ask = approve); the author's answer goes back to the routine without a second release
- [ ] R2 Collaborator topics skip the triage gate; plain users still need release, shown with the routine's assessment (r1-release = collab)
- [ ] R3 Abnahme: Vorher/Nachher image captured after deploy, „✓ Passt“ / „↩ Nachbessern“, „Nächste Abnahme ›“ through several (r1-review = batch)
- [ ] R4 User path Eingegangen → In Arbeit → Wartet auf dich → Live (+ Nicht umgesetzt), wording „Wird meist innerhalb eines Tages bearbeitet“ (r1-status, r2-wait = day)
- [ ] R5 A waiting question reaches the user via dock counter + yellow pin on next visit (r2-notify = dock)
- [ ] R6 Old dashboard / lifecycle / heartbeat move to an admin page „Feedback-Board“; dock shows only the heartbeat dot (r3-board = page)
- [ ] R7 docs/feedback-routine + routine prompt updated for R1–R3 (project override: routine doc changes ship themselves)

### Desktop app (C) — repo P:/Projects/Verse-Companion-App, own PR
- [ ] C1 Same bubble + pins (shared look via StarUI), user side only, no admin surfaces (r1-desktop alt, verbatim above)
- [ ] C2 Writes with the app login into the same table (r2-desktop = native); context: app version, OS, window/view, screenshot of the app window

### Analytics (project rule 7)
- [ ] E1 Events in src/app/core/analytics/events.ts: feedback:pin_open, feedback:draft_restore, feedback:overview_open, feedback:question_answer, feedback:review_accept, feedback:review_reopen, feedback:item_submit {surface}; PostHog tile „Feedback-Fluss“

### Rules
- i18n de/en for every string; scAction; anchors for navigations; no native dialogs; --sc-float-bottom / fab lanes on phones; design-system pragmas named in the PR
