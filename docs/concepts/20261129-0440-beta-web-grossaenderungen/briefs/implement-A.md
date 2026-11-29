# Implement brief — Etappe A (HQ-Redesign), submission 1 (2026-11-29)

Decisions: `../../20261129-0440-beta-web-grossaenderungen-decisions.json` (round 1, submission `sub-mx1mw54v-clcakdar`).
Work happens on branch `concept/hq-redesign` (prototype, not shipped). Write-up: `docs/concepts/hq-redesign-prototype.md`.
The ship detail page (classic and beta) stays untouched.

## Checklist (each line with the owner's choice, word for word as shown on the page)

1. **d-hq-go → "Noch eine Prototyp-Runde"** — quote: „Deine Notizen fließen erst in den Prototyp, ausgeliefert wird später.“
   → Iteration 3 of the prototype on `concept/hq-redesign`; nothing ships. Update the write-up and retake screenshots.
2. **d-hq-routes → "Englisch: /hq/storage, /hq/plan …"** — quote: „Einheitlich mit Hangar/Locker; alle Weiterleitungen werden umgeschrieben.“
   → Routes `/hq/storage`, `/hq/plan`, `/hq/now`, `/hq/stats` (Spots see 4). Every redirect (old `/hq#…` hashes, `/hq/ops`,
   `/hq/hangar`, `/hq/locker`, and the German prototype slugs `/hq/lager`, `/hq/planen`, `/hq/jetzt`, `/hq/statistik`)
   and every link that named a German slug points at the English route. UI labels stay German/translated (only slugs change).
3. **d-hq-tabs → "Lager · Planen · Jetzt · Statistik"** — quote: „Hotkeys 2 und 3 tauschen; die Start-Kacheln zeigen die neuen Ziffern.“
   Owner note, verbatim: „iwr müssen aber auch überdenken ob jetzt tatstächlich ein thema dort ist oder irgendwie ein immer
   erreichbares side thema und nicht ienfach in die reihe davon eingereiht!“
   → Keep the order Lager · Planen · Statistik in the row, and build **Jetzt as an always-reachable side element** outside
   the tab sequence (e.g. a separate live pill at the strip's end, lit while an Einsatz runs, reachable from every HQ page;
   on phones it must stay reachable too). Hotkeys and Start tiles follow. This is one proposal for the owner's question —
   screenshot it so the next round can decide „side element vs. tab“.
4. **d-hq-spots → "Gleich in die Ortsauswahl des Lagers"** — quote: „Ein Tab weniger, braucht aber das gemeinsame Ortsmodell zuerst.“
   → Spots leaves the tab strip; saved places are reached inside Lager (its place/location selection). `/hq/spots`
   redirects there. If the shared place model is missing, build the smallest honest version (Spots listed as a place
   group in Lager) and name the gap in the write-up.
5. **d-hq-lane → "Ja, als eigener Schritt"** — quote: „≈ 1 Tag, ein eigener PR für die ganze Shell.“
   → NOT in this prototype. Recorded as its own follow-up (shell-wide phone bottom lane).
6. **d-hq-eyebrow → "Weglassen"** — quote: „Ruhigerer Kopf, am Handy fehlt aber die Zuordnung.“
   → Drop the "HQ" eyebrow from the HQ page headers; the crumb carries the area. Check phones still show where you are
   (crumb or tab strip visible); if not, say so in the write-up.

## Acceptance

Per line: done / partial / not done with evidence (file:line, test, screenshot). Screenshots (desktop 1440×900 + phone
390×844, beta shell, signed in) of Start, Storage, Plan, Now (side element), Stats and the Spots-in-Lager view.
