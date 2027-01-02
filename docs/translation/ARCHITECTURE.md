# Game-string translation (global.ini) — architecture

AI translation of Star Citizen's `global.ini` strings that CIG ships untranslated.
Decided in the concept `docs/concepts/2026-10-29-ki-spieluebersetzung.html`
(rounds 1–2). This file is the contract every part builds against.

## Ground rules (decided)

- **Off by default.** `translation_settings.enabled = false`. Only an admin turns the
  Claude API on; it then applies from the **next** finished data upload. Rationale: an
  initial translation may come in another way, after which only deltas run.
- **Languages need admin approval.** Seed: `de` approved, every other CIG language
  listed but not approved. Only approved languages are translated.
- **Trigger = content diff, never build novelty.** After `ingest-catalog` has verified
  the R2 locale publish of a build, it enqueues a job per approved language. The job
  translates only `(key, sha256(english))` pairs that the translation memory (TM) does
  not hold yet, deduplicated by English text. A re-upload costs nothing.
- **Deltas only — no initial full translation (user decision 2026-10-29, cost).**
  Every automatic job has `mode = 'delta'`: its candidates are only the keys whose
  English value is **new or changed against the previous build of the same channel**
  (`base_build_id`, read from its R2 locale shards), minus what the TM already holds
  and minus valid CIG translations. The untranslated back catalogue is never picked up
  by a delta. With no previous build to compare against, the job is `skipped`. A
  `mode = 'full'` job (the whole gap) exists only through the admin op `start_full`.
  It estimates itself (free, also while the pipeline is switched off) and then always
  parks as `awaiting_approval` with its estimate, whatever the caps say; the admin UI
  states the cost when it is approved.
- **Budget.** `upload_cap_usd` (default **20**) per upload, summed over all its
  languages; `monthly_cap_usd` (default **190**, the Max-20x monthly API credit minus a
  reserve) as a hard ledger per calendar month. An estimate above either cap parks the
  job as `awaiting_approval`; an admin approves or cancels it. While a job runs, its real
  spend is held against its budget (estimate plus a quarter) and the month's ledger: a
  large job reads its first batch group before it sends the rest and waits again when
  that group cost more than estimated, and the judge sample and second attempts are
  left out once the money is spent (OPERATIONS.md, "What a job may spend"). Translation runs on its
  own secret `TRANSLATE_ANTHROPIC_API_KEY` (own Console workspace with a spend limit,
  auto-reload off), never the key `sc-events-sync` uses.
- **Models (tiered).** Lore / missions / dialogue keys (prefix regex
  `^(pu|dlg|mission|headhunters|covalex|hurston|shubin|foxwell|cfp|mg|human|dxsh|dxsm|ph)_`,
  case-insensitive) → `claude-opus-5-6`, `output_config.effort: "medium"`, thinking
  omitted (cannot be disabled on the 5.6 models). Everything else → `claude-sonnet-5-6`,
  `effort: "low"`, no `thinking` field either (`between_tools` is a 400 on Sonnet 5.6). Message Batches API only.
  Treat `stop_reason: "max_tokens"` and `"refusal"` as failed items.
- **Cost levers (all on).** Compact output schema (a JSON array of strings in input
  order, not `{i,s}` objects); requests grouped by key family (mission id / prefix) so
  the shared key prefix is sent once per group; system prompt (style guide + glossary)
  cached with `cache_control: {type: "ephemeral", ttl: "1h"}`; dedupe by English text;
  a **post-edit** pass (second batch) only for items that failed QA or the judge,
  never a higher effort.
- **Context sources, in priority order:** CIG's own translation of the language (TM +
  glossary + few-shot: the most similar CIG pairs per request) > key name + sibling
  strings of the same family > curated glossary > (later) starcitizen.tools snippets.
  **Community packs are ingested since the decision of 2026-11-08** (concept
  `docs/concepts/20261108-1130-spieluebersetzung-community-seed.html`, replacing the earlier
  "never ingested" rule): only from sources with a licence or a recorded permission, see
  § Community seed. An **admin** correction beats everything, including CIG.
- **Style (verified on CIG German):** informal "du"; proper names (manufacturers,
  ships, places, corporations, people) stay English; local number formatting
  (`40 %`, `26 800 REM`, decimal comma for de).
- **Short UI texts, German (decided 2026-12-10):** several in-game fonts have no glyph for ä, ö, ü, ß
  (a box, or the letter is gone) and the label boxes are narrow. A **label** — a button, menu entry,
  item or component name, HUD/MFD readout; English of at most 40 characters, one line, not a spoken
  line (`dlg_`, `ph_`, … keys) and not a sentence — takes a natural German word without those letters
  ("Entfernen" for "Löschen"), the English game term players use anyway ("Cooler", "Turret") or a known
  abbreviation ("Gr."), and stays within 1.4× the English (a one-word label may take up to 12
  characters: "Save" stays "Speichern", measured the tight way the first run turned it into "Merken").
  **Never a transliteration** ("Kuehler"), and
  where no natural alternative exists the umlaut stays. Running text (descriptions, mission and lore
  text, subtitles) is normal German with umlauts. The rule is part of the house style every prompt
  carries (`STYLE.de` in `_prompt.ts`: translate, post-edit, judge, arbiter). CIG's own German stays
  as it is, except where a label of theirs breaks the rule: then an admin entry shadows it.
- **QA gates before publish:** placeholder tokens masked as `⟦n⟧` and restored, exact
  multiset match required (`~word(...)`, `<EMn>`, `<…>`, `%s/%ls/%d/%i/%f/%S`, literal
  `\n`, `[...]`); no real CR/LF in a value; glossary adherence; length ratio flag per
  prefix (short strings > 1.4× and longer than 12 characters → post-edit with a "shorter" hint); no URL/markup the
  source lacks; letter case follows the English by default (prompt rule for every language; an
  ALL-CAPS source with at least three letters is upper-cased deterministically, unless an enforced
  label row for the whole string sets its own case); a 5 % sample through an LLM judge (Opus 5.6) with back-translation.
  CIG's own value wins only when it is a real translation of the **current** English
  (skip `! … TRANSLATION NOT FOUND` markers and values identical to English).
- **Delivery = overlay, never CIG text.** We publish only our translations as
  `{key: {h: <sha256 of english>, t: <text>}}`. The VC desktop app builds the
  `global.ini` locally: the user's own English file, then CIG's official table, then
  our overlay where `h` matches the local English. Download only for signed-in users,
  labelled "unofficial AI translation". The app lives in the separate repo
  `Verse-Companion-App`.

## Precedence (decided 2026-11-08, per key)

1. **Admin correction** — TM `o:'admin'` or a locked/admin glossary row. Always first, even over CIG
   (an admin text for a CIG-valid key is the one case where an overlay entry shadows CIG).
2. **CIG's own translation** of the current English (`isCigValid`) — taken blindly, unchecked. It is
   never part of the overlay; the app applies CIG's table itself.
3. **Every other key: community pack vs our AI**, decided per key by the guarded arbiter (below).
   The seed never overwrites a different non-admin TM entry; it reports it as a conflict.
4. **CIG changes the original text or its own translation of a key that carries an admin correction** →
   an admin alert with the diff (`translation_override_alerts`): English old/new, CIG old/new and the
   admin text; the admin keeps, adopts CIG or edits.

`_diff.ts` implements 1–2 for the overlay (`diffStrings`); `TmEntry.o` is `ai | cig | admin | community`,
community entries also carry `src` (source id) and `lic` (licence). An entry a revision run rewrote
carries `rv` (the run) and, when it was a community line, `rb`: the short hash of the pack line the
revision was made from (`revisionBase`, `_seed.ts`).

## Community seed (sources, import, sync)

- **Sources** are rows of `translation_sources` (licence kind `permissive | nc_sa | none`, status
  `licensed | awaiting_permission | permitted | refused`, `raw_url` or `resolver`, `game_folder`,
  `use_cig_table`, `last_seen_commit`, `coverage`). Only `licensed` / `permitted` and `enabled`
  sources are ever read; fr, zh-Hans and es stay `awaiting_permission` until an admin records
  `granted` on their outreach draft (status → `permitted`). Until then those languages show only CIG.
- **Resolvers:** plain `raw_url` · `github-release:<owner>/<repo>:<asset>` (GitHub
  `releases/latest` → asset) · `zip-entry:<path>` (zip from `raw_url`, only that entry inflated).
- **`op: import_seed`** parses the pack (`_pack.ts`: UTF-8/BOM/UTF-16, keys lower-cased, trailing `,P`
  stripped, `Frontend_PU_Version` captured as the pack header and not imported), filters it against the
  current LIVE build (`_seed.ts`: skip CIG-valid keys, blank / identical-to-English / `NOT FOUND` values,
  and values whose placeholder multiset differs from English — the QA gate of `_qa.ts`/`_mask.ts`),
  writes TM entries keyed by the sha256 of the CURRENT English (one per English text; most frequent
  translation wins), stores coverage on the source, calls the arbiter for conflicts, then asks for the
  overlay rebuild (`translation-overlay/<lang>/latest.json`) and the learning step. Idempotent. For a source
  with `use_cig_table = false` (ru) no key is skipped as CIG-valid. A line a revision run rewrote
  (`rb`) is left alone as long as the pack still holds the line the revision started from; a pack line
  that changed since goes to the arbiter as a conflict, never over the revision as a refresh. The op only starts a background pass
  (`translation_passes`, kind `seed`); the work runs in slices on later ticks, because the whole table, the
  whole pack and the whole TM do not fit one edge request (OPERATIONS.md § Background passes).
- **CIG's own translation of a language** is the table published under the language code
  (`codex-locale/<build>/<lang>/`), not under `cig_folder` (the folder name inside the game, which only the
  uploader and the overlay's `game_folder` use). `cigTableFor` is the one place that names it.
- **Sync = "both"** (decision d-sync): AI deltas keep running right after each upload as before; a daily
  pg_cron call `op: sync_sources` compares each usable source's upstream marker (GitHub commit of the
  file / latest release tag + asset time / zip ETag) with `last_seen_commit` and starts an import pass for
  each change. A
  later community value for a hash the TM already holds goes through the arbiter, never overwrites blindly.

## Consistency, arbiter, revision, learning, cards (contract level)

- **Arbiter (guarded)** per conflicting key, in order: admin wins; CIG valid → CIG wins; equal modulo
  whitespace/punctuation → keep the incumbent; the side failing QA/placeholders, whose hash is stale or
  that violates the glossary loses; otherwise a pairwise LLM comparison in **both orders** (position bias)
  with glossary and style consistency as a hard criterion. Both orders agree with confidence → winner;
  otherwise an admin card. Batch API, model `translation_settings.arbiter_model`, same ledger and caps.
- **Revision (hysteresis):** a challenger replaces an incumbent TM entry or glossary row only if it wins
  in both orders, the evidence margin (`revise_margin`, start 3) is met, the row is not admin/locked and
  the language's change budget (`revise_budget_pct`, start 2 % of its strings) is not exhausted. A
  glossary change propagates to every string with the term via `needs_retranslate`. CIG lines and admin
  rows never move.
- **Consistency by terms:** CIG term pairs are authoritative; community/AI lines whose English contains a
  CIG source term but whose target lacks the CIG target term are rewritten (one align batch). CIG lines
  never change.
- **Learning step** (a background pass, `_learn_pass.ts`; asked for by `publish | seed | sync | backfill`): mine term
  candidates, do-not-translate names, per-language style statistics, few-shot from the whole TM, judge
  term corrections, Haiku pre-decisions, capped web research for open cards. A term becomes binding
  (origin `mined`) at ≥ 5 occurrences and ≥ 90 % agreement; below that or contradicting → card.
- **Cards** (`translation_cards`, v2 since migration `20261121170000`): the last resort when the arbiter or
  the learning step cannot decide. Pre-filters bundle spelling patterns into one convention card for all
  languages, cut foreign bracket notes and let a clear majority win; languages no admin judges (P7,
  `translation_admin_langs`, default German) are decided by the KI and only offered for a veto. Cards store
  kind + parameters, never question prose. Answers, „Nicht meine Entscheidung“, veto and undo go through the
  card RPCs and take effect at the next learn pass.
- **Karteikarten tab** (`/admin/translations?tab=cards`, `src/app/admin/translations/translation-cards.component.ts`
  + `cards/`): the deck as a game — box „Tagesziel & Sprachen“ (goal ring, one row per language, the KI row
  last; `&lang=<code>` opens that deck or veto list), the Duell-Karte in the middle, box „Statistik“ (place,
  named weekly leaderboard, streak). Tap / ←→ / swipe answers, E own text, ↑ not mine, A exception for one
  language, Enter turns the deck, ? key sheet, Ctrl+Z or the app undo toast undoes. Events
  `admin:translation_*` (deck start → finish is a funnel tile on „Wird es genutzt?“).
- **Alerts** (`translation_override_alerts`, `_alerts.ts`): detected when a delta's base→current diff
  touches a key with an admin entry (TM `admin` for the OLD English hash or an admin glossary term in the
  string). One open alert per `(lang, key)`; a repeat keeps the original `en_old`/`cig_old`.
- **Outreach** (`translation_outreach`, `_outreach.ts`): deterministic drafts, no LLM, **no send code**.
  Approval only by a protected admin; sending is manual. Plan: [PUBLIC-RELEASE.md](PUBLIC-RELEASE.md).

## Licences and credit

Credit is given **always in the same form for every source**, whatever the licence asks, as long as it is
licence-compliant: `Community-Übersetzung: <names> (<licences>) · KI-Ergänzung: SC Companion` (German text
for `de`, English text otherwise). The **NC-SA languages (de, ru) are published under CC-BY-NC-SA 4.0**
(`sources[].license` says so, including the AI supplement of such an overlay) and **VC stays free for
them**. MIT sources (it, pt-BR, ja) keep the copyright and licence notice in `sources[]`.

## Data (Postgres — small rows only; the DB budget is tight)

| Table | Purpose |
|---|---|
| `translation_settings` (singleton, `id = 1`) | `enabled bool default false`, `upload_cap_usd numeric default 20`, `monthly_cap_usd numeric default 190`, `lore_model text`, `rest_model text`, `updated_at`, `updated_by` |
| `translation_languages` | `lang text pk` (short code as in `localization.py`), `cig_folder text`, `approved bool default false`, `approved_at`, `approved_by` |
| `translation_jobs` | `id uuid pk`, `build_id uuid → codex_builds`, `lang`, `mode text default 'delta'` (`delta · full`), `base_build_id uuid → codex_builds` (previous build of the channel, null for full), `status` (`estimating · awaiting_approval · queued · submitted · validating · post_editing · publishing · published · failed · cancelled · skipped`), `string_count int`, `estimate_usd numeric`, `spent_usd numeric default 0`, `batch_ids jsonb default '[]'`, `stats jsonb` (qa counts, judge score, and the position of the step that is under way: `est`, `phase`, `pos`, `plan`, `pub`, `run_at` / `dead`, `submit`, `sweep`, `run`), `error text`, `created_at`, `updated_at`, `approved_by` |
| `translation_ledger` | `id`, `job_id → translation_jobs` (null for learning rows), `kind` (`job`, `learn`, `arbiter`, `align`, `haiku`, `web`), `lang` (job-less rows), `month date` (first of month, UTC), `usd numeric`, `ref text` (idempotency key, unique per job / per job-less row: `main:<group>`, `judge`, `postedit:<group>` for a job, a batch id for learning), `created_at` — sum per month = spend, all kinds |
| `translation_passes` | background passes that run in slices: `id uuid pk`, `kind` (`learn · seed · overlay`), `lang`, `source_id → translation_sources` (seed), `build_id` (pinned at the start), `reason`, `status` (`open · done · failed`), `phase`, `pos`, `total`, `state jsonb`, `run_at` / `dead` / `attempts` (dead-run and error bookkeeping), `again bool` + `next_state jsonb` (asked for again while running), `token text` (who asked), `error`, `created_at`, `updated_at`; one open pass per kind, language and source (OPERATIONS.md § Background passes) |
| `translation_glossary` | `id uuid pk`, `lang`, `source_term text`, `target_term text`, `category` (`term · label · unit · dnt`), `origin` (`cig · ai · admin`), `locked bool default false`, `needs_retranslate bool default false`, `updated_by`, `updated_at`; `unique (lang, lower(source_term))` |
| `translation_glossary_history` | `id`, `glossary_id`, `before jsonb`, `after jsonb`, `actor uuid`, `at` — written by trigger |
| `translation_sources` | community packs: licence, status, resolver, `last_seen_commit`, `coverage` (see § Community seed) |
| `translation_override_alerts` | B4 alerts, `open · kept · adopted · edited` |
| `translation_cards` | admin flash cards (last-resort questions) |
| `translation_outreach` | maintainer message drafts and their answers |

Exact columns, RLS and RPCs of the community tables: migration `20261108160000_translation_community_seed.sql`.

RLS: every table readable and writable by admins only (existing role helper);
service role for the edge functions. Nothing public.

## Data (R2, through the existing assets Worker / bucket helpers)

| Key | Content |
|---|---|
| `translation-tm/<lang>/index.json` + shards | translation memory: `{ "<sha256(en)>": { "t": "…", "o": "ai\|cig\|admin\|community", "m": "<model>", "at": "<iso>", "src": "<source id>", "lic": "<licence>" } }` (`src`/`lic` only for community entries), sharded by the first two hex chars of the hash; the index carries the entry count per shard and a revision (`rev`, +1 per write). `translation-tm/<lang>/admin.json` holds the admin entries alone (the override alerts need only them). Revised entries also carry `rv` / `rb` (§ Precedence) |
| `translation-backup/<lang>/tm-pre-apply-<stamp>.json` | the whole TM (`index`, `admin`, `tm`) as it was right before a revision run wrote (OPERATIONS.md § Revision run); the source of `7-rollback.mjs` |
| `translation-work/<job id>/` | what a job leaves between its slices: `plan.json` + `plan-<n>.json` (the requests, 15 per part), `e/` (estimate), `r/` (results per batch group), `p/` (publish); deleted when the job has ended |
| `translation-work/learn-<lang>/p-<pass id>/`, `…/seed-<pass id>/`, `…/ovl-<pass id>/` | work files of a background pass; deleted when it ends |
| `translation-overlay/<lang>/<build_id>.json` | delivery overlay for one build: `{ "v": 1, "lang", "build_id", "generated_at", "count", "entries": { "<key>": { "h": "<sha256(en)>", "t": "…" } }, "sources": [{ "id", "name", "url", "license", "attribution" }], "attribution": "<one line>", "game_folder": "<Data/Localization folder or null>", "use_cig_table": true }` — community + AI + admin entries only, CIG keys excluded. The last four fields are the additive v1 extension (older clients ignore them); `ru` ships in `korean_(south_korea)` with `use_cig_table: false`. |
| `translation-overlay/<lang>/latest.json` | same shape, newest published build of that language |
| `translation-overlay/<lang>/rooms.json`, `…/descriptions.json` | the two slices the website reads, written with every `latest.json` (§ Room labels, § Ship descriptions) |

R2 objects are written only by edge functions (service role); the overlay is served
to clients only through the `translation-overlay` function (sign-in required), never
as a public Worker path.

## Edge functions

| Function | Contract |
|---|---|
| `ingest-catalog` (changed) | keeps **all** languages in staging and the R2 locale publish (drop the de/en-only filter); after a **verified** publish, if `translation_settings.enabled`, inserts one `translation_jobs` row per approved language with status `estimating` (idempotent per `(build_id, lang)`), then fire-and-forget calls `translate-orchestrator` `{op:"tick"}` |
| `translate-orchestrator` (new, service role / admin JWT) | `op: "tick"` (pg_cron every 10 min; every 10 s as `{fast: true}` while work is pending): asks every job that waits for a batch, then runs slices of ONE job or background pass behind a lock — `estimating` (diff vs TM, dedupe, chunk, cost estimate with measured ratios: input ≈ 0.90 tok/char incl. keys, German output ≈ 1.74× English tokens, Opus +30 % thinking) → `queued` or `awaiting_approval` → `submitted` (one batch per group of ≤ 30 requests) → `validating` (results, QA, 5 % judge) → `post_editing` (one retry batch per group for failures) → `publishing` (TM, then the overlay of the build from the whole TM) → `published`. Every step is a walk in slices whose size does not depend on the size of the job (OPERATIONS.md § A job runs in slices); resumable and repeatable at every slice (compare-and-set on `status` + `updated_at`, ledger refs, batch intents). `op: "approve" \| "cancel"` `{job_id}` (admin). `op: "start_full"` `{build_id, lang}` (admin) creates (or restarts) the `full` job of a build and language; it estimates itself and then waits in `awaiting_approval`. |
| `translate-orchestrator` community ops (admin JWT / service role) | `op: "import_seed"` `{source_id}` (refuses `translate.source_not_permitted`) → `{source_id, lang, queued, pass_id}` (the counts land in `translation_sources.coverage` when the pass is done); `op: "sync_sources"` (daily cron with the publishable key, or admin) → `{checked, changed, errors}` (`changed` = import passes started); `op: "learn"` `{lang}` → `{lang, queued, pass_id}`; `op: "draft_outreach"` `{source_id}` → the `translation_outreach` draft row |
| `translation-overlay` (new, signed-in user) | `GET ?lang=de[&build_id=…]` → the overlay JSON (`latest` without `build_id`), `&ns=rooms\|descriptions` → a slice of `latest`; 401 without a user JWT; 404 when the language has no published overlay |

## Room labels (`scc_room_*`, E14, holotisch concept 20261109-1745)

Room names of the deck plan go through the same pipeline, no hand-written table:

- **Uploader** (`sc_extract/ship_rooms.py` + `dataforge_extract._label_room`): every room row in
  `codex_ships.payload.decks[].rooms[]` carries `locKey` (the game's loc key, `@`-less, lower-cased)
  where the game has one. A room whose German is missing (no loc key, or CIG ships no German for it)
  also gets `labelKey = scc_room_<slug of the English label>`; the label is the game's English name or
  the humanized entity name (`humanize_room_key` = `humanizeRoomKey` in `deck-plan.ts`). Every such
  key/label pair is added to the build's **English** locale table (`localization/en.json` →
  `codex_locale_strings` → R2 shards). One key per distinct label, shared by every ship.
- **Orchestrator:** nothing special. The keys are new against the base build, so the next delta job
  translates them (Sonnet tier, TM dedupe by English text, so a community/CIG translation of the same
  English is reused for free); later builds hit the TM. Next to every `latest.json` it writes
  `translation-overlay/<lang>/rooms.json`, the overlay filtered to `scc_room_*` (same shape, a few kB).
- **Delivery:** `translation-overlay?lang=<lang>&ns=rooms` (signed-in, like the full overlay).
- **Web:** `RoomLabelTranslations.labels(lang)` (`src/app/codex/room-label-translations.ts`, loads through
  `OverlaySlices`) →
  `buildDeckPlans(decks, lang, labels)`. Precedence per room: the game's own string of the language >
  the translation of `labelKey` > the English name > the humanized key. Signed out / nothing published
  = English.

## Ship descriptions (`vehicle_Desc…`, feedback #580)

The catalog payload of a ship holds its description in German and English only, and German only where CIG
ships it (135 of 290 texts on 5.0.0). The website fills the rest from the same pipeline the game uses:

- **Orchestrator:** next to every `latest.json` it writes `translation-overlay/<lang>/descriptions.json`:
  the overlay filtered to ship descriptions (`isShipDescKey`), same shape, but with **normalised keys**
  (`overlayLookupKey`: no `@`, no `,P`, lower case). The overlay itself keeps the game's spelling, which
  the payload key does not always match.
- **Ships only.** 25-80 kB gzipped per language. Weapon, component and item texts share the `item_Desc…`
  prefix and would make it 0.4-1.2 MB for every visitor of a detail page; they stay German / English.
- **Delivery:** `translation-overlay?lang=<lang>&ns=descriptions` (signed-in, like the full overlay).
- **Web:** `DescriptionTranslations.text(lang, buildId, description)`
  (`src/app/codex/description-translations.ts`), for every app language. Precedence: the game's own
  string of the language (German from the payload, the others from `codex-locale/<build>/<lang>/`) > our
  translation, only when its `h` is the sha256 of the payload's English > English. Signed out, 404 or an
  error = English (the game's own strings are public and also show signed out). Unlike § Precedence, an
  admin correction of a text CIG translates itself does not show here: the slice does not say who wrote
  an entry, and an overlay older than CIG's translation would look the same.
- The leading data lines ("Hersteller: …", "製造元：…") are cut by `akteProse` in every language.

Pure logic lives in importable modules next to the orchestrator
(`_mask.ts`, `_diff.ts`, `_chunk.ts`, `_cost.ts`, `_qa.ts`, `_prompt.ts`, `_pack.ts`, `_seed.ts`,
`_alerts.ts`, `_outreach.ts`; `_sources.ts` holds the DB-facing import/sync, `_hooks.ts` the seams for the
learning step and the arbiter) with
`node --test`/Deno tests, like the other functions.

## Web admin (`/admin/translations`, admin role, red admin accent)

- **Overview:** the enabled switch (off by default, explains "applies from the next
  upload"), both caps, month spend vs cap, languages with approve/revoke, jobs list
  (build, language, status with a percentage while it estimates or publishes, strings,
  estimate, spent, QA/judge stats) with approve / cancel for `awaiting_approval`. A full
  run is ordered per language (free: it estimates itself); approving one asks with its cost.
  Each language row shows its coverage (bar + whole percent, rounded down) from its newest job
  that measured one: `(counts.cig + TM-filled) / (counts.keys - counts.blank)`, where TM-filled is
  `stats.overlay_count` of a published job and `counts.tm` of any other (an overlay pass after a
  seed import is not counted until the next job). "Start full run" appears only for an approved
  language that still has a gap (or no figure yet) and no unfinished full run: a full run only ever
  translates what CIG and the TM lack, so at partial coverage it is the way to fill the gap.
- **Glossary editor:** search over source and target, filter by language, origin
  (CIG · KI · Admin) and category (term · label · unit · dnt), edit and lock an entry
  (admin entry wins), mark for retranslation (next job re-translates the strings that
  contain the term), history per entry with undo.

## Uploader

Reads `<channel dir>/build_manifest.id` (JSON: Branch, BuildId/RequestedP4ChangeNum …)
when present and sends it with the catalog `init` so the build carries the real
change number; stored as `codex_builds.game_build_manifest jsonb`.

## Our own apps (admin feedback #522)

`/admin/translations` carries a product switch (`?product=`, default Ingame = everything above). The
other products are our own string tables, translated with the same model (`translation_settings.rest_model`),
house rules (case rule, placeholders) and the shared glossary, but without CIG tables, community sources,
batches or learning:

| product | source (English) | targets |
|---|---|---|
| `web` | `public/i18n/en.json` (served as `/i18n/en.json`) | the 14 non-English `APP_LANGUAGES` |
| `app` | `public/i18n/scc-app/en.json` (`strings`) | same; zh-Hans/zh-Hant files are `zh-CN`/`zh-TW` |
| `uploader` | `data-uploader/src/i18n/en.json` (lazy chunk of the admin page) | same |
| `extension` | `browser-extension/_locales/en/messages.json` | same; folders `es_419`, `pt_BR`, `zh_CN`, `zh_TW` |
| `starscape` | none yet: the tray menu is compiled into `wallpaper-app/src` | registered only |

- Coverage per language = shipped file + current AI rows (`app_translations`, `source_en` equal to today's
  English); a row made from older English counts as missing again.
- "KI-Lauf" sends the missing strings in slices of 40 to `translate-orchestrator` `{op:'app_translate'}`
  (admin only, synchronous Messages call, list price). It refuses when the switch is off
  (`translate.disabled`) or when the month's ledger plus the request's upper bound would pass
  `monthly_cap_usd` (`translate.month_cap`). The spend is a job-less ledger row `kind = 'app'` with
  `product`, so the ONE monthly cap covers every product; there is no second limit. An answer cut off at
  `max_tokens` is booked and refused as `translate.answer_truncated`. A failed ledger insert is repeated once
  under the same `ref`; when that fails too, the request fails without results and only `ai_calls` knows the spend.
- Results stay in the DB. "Export" downloads the shipped language file with the AI rows merged in, in the
  product's own format and named like the repo file (Chrome: `<locale>.messages.json`), to replace the repo file in a normal PR (no commit pipeline from the server).
- Sections that only exist for the game strings (cards, sources, outreach, alerts) show a link back to
  Ingame; the glossary is shared by all products.
