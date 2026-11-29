# Parity checklist — Etappe A (HQ-Redesign)

The checklist is the one in `briefs/implement-A.md` (lines A1–A2, B1–B9, C1–C4, D1–D4), each with its source quote.
This file names, per visible line, the mock it is compared against. Reference viewports: 1440×900 and 390×844.

| Line | Mock (frozen round · screen) | Readable source |
|---|---|---|
| A1 banner = intelligent statistics | `rounds/05.html` · `r5-d2-s1`, `r5-d2-s3` (frame, place and width of the banner; its content changes to statistics) | `assets/05/round.tpl.html`, `.v2-` rules in `assets/05/design.css` |
| A2 no news on Start | same screens | — |
| B1 rail | `r5-d2-s1`, `r5-d1-s3` · live reference `assets/05/shots/live-hq-desktop.png`, `live-hq-desktop-rail-hover.png` | `assets/05/snap/rail-desktop.html`, `assets/05/extra.css` |
| B2 no tab row, no Now pill | every round-5 screen | — |
| B3 phone bottom bar | `r5-d2-s3`, `r5-d1-s5` · live reference `assets/05/shots/live-hq-phone.png` | `assets/05/snap/bar-phone.html` |
| B4 live dot on the Now stop | `r5-d2-s2` | `assets/05/design.css` |
| B5 quiet banner, no Now band | `r5-d2-s1` | `assets/05/design.css` |
| B6 two columns Storage · Plan | `r5-d2-s1`, `r5-d2-s3` | `assets/05/round.tpl.html` |
| B7 Next-step card, Now first | `r5-d2-s1` (app off), `r5-d2-s2` (app running, sample data) | `assets/05/round.tpl.html` |
| B8 no floating app pill | every round-5 screen | — |
| B9 Lager, two control rows | `r5-d1-s3`, `r5-d1-s5` | `assets/04/round.tpl.html` (`r4-d2-s2`, `r4-d2-s4`), `assets/04/design-b.css` |

Geometry (fixed by the last approved mock, measured in the live capture `assets/05/extra-meta.json`):
- Rail: the `nav.rail` box sits at x 24, y 352, 36 × 196 px in a 1440 × 900 viewport (five 36px stops, 4px gap), outside the
  content column. It is main's own component: reuse it, do not rebuild it.
- Phone bar: full width (390), 58px high, its top edge 138px above the viewport bottom in the live capture (y 706 of 844).

Not compared against a mock (no visible mock exists): C1 move action, C2 migration check, C3 tests, D1–D4.
