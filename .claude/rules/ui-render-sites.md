---
paths:
  - "src/app/**"
---

# One data set, several render sites

- **Before moving, restyling or removing a UI block, list every place that renders its data, and change or deliberately keep each one.** Grep the signal, input and i18n key (`tailModuleSections`, `allSections`, `codex.detail.columnFixed`), not only the component you are editing. The PR names the sites that were left alone and why.
- **The Holotable renders ship data twice.** `codex-holo-stage` draws its own zones (the area columns via `allSections()` / `partAreas()`), and `codex-detail.component.ts` projects classic-view templates into the stage's Details drawer (`<ng-content>`: `#tailLoadout`, the recipe card, the hardpoint port list). A Holotable change is checked in the rendered page **with the Details drawer open**; the specs of one component never show a second site.

**Why:** feedback #411 (PR #1287, 2026-11-28) spread the fixed systems over the four area columns but left `#tailLoadout` in the drawer. The old folded "Zelle & feste Systeme" block with its "nicht konfigurierbar" tag stayed on the page, and the owner read it as a change lost by the ship. The PR was verified by specs only and said itself that `codex-detail.component.ts` was not touched.
