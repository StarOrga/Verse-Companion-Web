# Data age

One rule and one line for every price and every value that depends on a patch, on Verse Companion Web and in the
Karolinger app. Both build it in their own style; the rule is the same (app: `docs/features/data-age.md` in
StarOrga/Verse-Companion-App).

```
Game 5.0 · 3 hr. ago · UEX
Game 5.0 · 2 days ago · UEX          [older]
Game 4.10 · 41 days ago · UEX        [old] [unverified]
Game – · 41 days ago · UEX           [old]
```

## What is shown

Always these three, always in this order, always all three:

| # | Part | Meaning | Unknown |
|---|---|---|---|
| 1 | Game version | The patch the value was seen in, written x.y | "Game –" |
| 2 | Age | Time since the **source last confirmed** the value | "–" |
| 3 | Source | Who says so: `UEX`, `VC Web`, `SC Wiki`, `Community data` | never unknown |

Behind the three stand words, never colour alone:

| Word | DE | When |
|---|---|---|
| older | älter | the age is one day or more |
| old | alt | the age is seven days or more (replaces "older") |
| unverified | ungeprüft | a newer patch is live than the one in part 1 |

An unknown version or age adds no word. A value made of several (a trade route has two prices) shows the stand of its
**oldest** part; if one part has no date, the whole has none.

## What counts as "last confirmed"

| Value | Age counts from | Game version |
|---|---|---|
| UEX commodity price | the player's report (`date_modified`) | the patch live at that moment, see below |
| UEX shop price of an item or ship | the player's report | `game_version` of the report, else as above |
| Distance between two orbits (UEX) | the last confirmation of the leg | `game_version` of the leg |
| Game data of the Codex | the last check that this build is still the current one | patch of the Codex build |
| Maintained lists (`work-order-reference.ts`, `wikelo-contracts.ts`) | the day the list was checked against its source | the patch it was checked in |

Never the moment this browser loaded the value: a price loaded a minute ago can be six weeks old. Where a page also says
when a list was loaded, that is a second, different statement and stays beside it.

### The patch of a commodity price

UEX does not say in which patch a commodity price was reported. `gameVersionAt()` works it out from the dates of the LIVE
patches (`patch_stability_patches`), and only where they leave no doubt:

- reported after the newest LIVE release: the current patch
- reported before it: the patch before, as long as the next patch started with its x.y.0 release. The table keeps one
  date per patch line, the one of its newest release. For a line that already had point releases the start is unknown, so
  the version stays "–".

## Where it lives

- Rule: `src/app/shared/data-age/data-age.ts` (pure, tested)
- Live patches: `src/app/shared/data-age/patch-timeline.service.ts`, one read for the whole app
- Line: `<sc-data-age>` in `src/app/shared/data-age/data-age.component.ts`

```html
<sc-data-age [at]="price.updatedAt" source="uex" />                                  <!-- the patch follows from the date -->
<sc-data-age [version]="offer.gameVersion" [at]="offer.updatedAt" source="uex" />
<sc-data-age [version]="build.patchVersion" [at]="svc.buildCheckedAt()" source="scc-web" explain />
```

`version` left out (`undefined`) = work it out from `at`; `null` = nobody recorded it. Which patch is live is not an
input, so no place can forget it. `explain` makes the line a tab stop, so the keyboard reaches its explanation: for a
single line (a header, a detail), never for every row of a table.

A spec that renders the line provides `providePatchDates()` (`src/app/testing/patch-dates.ts`): the real service asks the
cloud project, which no spec may do.

New source: add it to `DataSource` and give it `dataAge.source.<id>` and `dataAge.tip.<id>` in de and en.

## Used by

Trade routes (prices and distance), commodity prices, shop pages, "Where to buy" of every Codex page (Holotable file,
classic view), Wikelo guide, material pages, refinery reference, crew work orders, spec sheet and status banner of the
Codex.

Not used for a player's own data (hangar, storage, work orders): no patch changes it.
