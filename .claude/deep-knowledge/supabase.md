# Supabase — Verse Companion

Cloud project: **`hcnqhvzlavdycidqyaai`** (region `eu-central-1`, free tier, organization "Jerrys Projects").

## URLs and keys

- Project URL: `https://hcnqhvzlavdycidqyaai.supabase.co`
- Publishable key (frontend): `sb_publishable_ZWbS9qWheOQB0s77mlWLvw_wEcmTVDQ` (in `src/environments/environment.ts`)
- Anon legacy JWT: kept for SDK compat — same effect, prefer the publishable key for new code
- Service-role key: **never commit**, never in frontend. Edge functions read it from `Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')`.

## Schema (migrations directory)

| Migration | What |
|---|---|
| `00001_init_schema.sql` | `profiles` (auto-created on signup), `p4k_uploads`, enum types, RLS policies, `handle_new_user` trigger |
| `00002_storage_bucket_p4k.sql` | Storage bucket `p4k-uploads` + per-user-folder RLS |
| … | (additive migrations 00003–20260603: roles/releases/bundles, codex catalog, public API tokens, invite-only access, ship skins, …) |
| `20260604_news_image_cache.sql` | Public bucket `news-images` + `verse_image_cache` index for server-side caching of RSI news thumbnails |
| `20260727170000_news_image_variants.sql` | `verse_image_cache.top_width` / `.bytes` — the compacted variant ladder (see **News-image storage** below). `top_width IS NULL` = not yet migrated |
| `20260724130000_user_ship_links.sql` | User-supplied RSI pledge links: `is_rsi_pledge_ship_url()` allowlist + `user_ship_links` (private) + `ship_pledge_links` (global, admin-only) |
| `20260726170000_user_feedback_channel.sql` | Non-admin feedback channel on the shared `admin_feedback` board: `source`/`triaged`/`decision_note` columns, `feedback_author_messages`, the author-facing `public.my_feedback` view (**its `revoke all … / grant select` pair is load-bearing**) |
| `20260726220000_ship_hardpoint_transforms.sql` | `codex_item_ports.helper_name` / `.position` / `.rotation` — where a hardpoint sits on the hull. All nullable; NULL = position unknown (the state of every row until the uploader re-runs). Coordinates are metres in hull model space, CryEngine axes (`+X` starboard, `+Y` nose, `+Z` up). The ship-level map incl. default-loadout mounts rides in `codex_ships.payload.hardpointTransforms` + `.hardpointFrame`. Turret / gimbal traverse (#793) is no column either: `payload.turretMovement[]` on the turret's own weapon/component/item row — one entry per movement axis (`joint`, `axis` yaw/pitch/roll, `minAngle`/`maxAngle` in degrees, `speed` deg/s, `relativeJoint` + `limitsByRotation[]` when the pitch band changes with the yaw; type `TurretMovementAxis` in `codex.types.ts`). Absent until the uploader re-runs. The ship deck list (#796) is no column either: `codex_ships.payload.decks[]` (`key`, `name` {en,de}|null, 0-based `order`; type `ShipDeck`), from the `ship_setup/<mfr>/<family>` interior-map sections, mapped to every class of the hull family (`sc_extract/ship_decks.py`); absent when the hull has none. |
| `20261002230428_codex_search_index.sql` | Codex search over German names (audit 2026-10-02 L05/L06). `name_localized` is **English only**; the German name is `payload->'name'->>'de'` (placeholders: `''`, `@loc_key`, `TRANSLATION NOT FOUND`). `unaccent` + IMMUTABLE `codex_search_text(name_localized, payload)` (lower/unaccent en+de) backs a `*_search_trgm` GIN index per table except ammunition (~2.8 MB total). RPCs (security invoker, anon+authenticated): `codex_search(kind, build, tokens[], limit, offset)` → class_name/name_localized/rank, ALL tokens AND-ed, empty unless one token has 3+ chars; `codex_search_suggest(kind, build, term, limit)` → closest names, word_similarity ≥ 0.45. `CodexService.listByKind` calls `codex_search` only when its English ILIKE search finds nothing; `suggestNames` feeds "did you mean". Both degrade to "no result" while the migration is missing. Never filter `payload->name->>de` directly: it detoasts every payload (3.1 s on items, over the anon timeout) |
| `20260726230000_admin_feedback_seq.sql` | `admin_feedback.seq` — the board's stable topic number ("#42"), sequence-fed, backfilled oldest-first, admin-only (not in `my_feedback`) |
| `20260903120000_admin_feedback_area.sql` | `admin_feedback.area` — which part of the app a topic is about (`news`/`codex`/`hangar`/`starscape`/`desktop`/`settings`/`admin`/`other`, pinned by `admin_feedback_area_check`). Nullable; every pre-existing topic stays untagged and renders as nothing. The composer pre-selects it from the sender's current route, so it is normally confirmed rather than chosen. Vocabulary mirrors `FEEDBACK_AREAS` in `src/app/feedback/feedback-area.types.ts` — change both or neither. The Codex ship-page view (Holotisch/classic, #241) is NOT a column: it rides as a final `[sc-view:holo|classic]` body line (`withViewMarker` / `splitViewMarker`), stripped by the read surfaces and shown on the area chip. Recreates `public.my_feedback` with the column added (**keep the `revoke all … / grant select` pair**) so an author sees their own tag |
| `20260903163000_feedback_read_state.sql` | `feedback_read_state` (PK `(user_id, feedback_id)`) — when a feedback author last looked at one of their own topics and which coarse `author_status` they saw. Drives the unread badge on the non-admin feedback FAB. Owner-only in all four verbs, **no admin policy** (read receipts are not board data); `feedback_read_state_guard` pins `last_read_at` to the server clock and refuses a topic `owns_feedback()` rejects. `last_seen_status` is deliberately the client's "what I saw", not a re-derivation — a status that flips right after a read must still count as news. The badge itself is computed client-side in `topicHasNews()` (`src/app/feedback/user-feedback.types.ts`); nothing here is kept in sync by a trigger on the board |
| `20260903230000_user_feedback_withdraw.sql` | An author may WITHDRAW their own topic (feedback 892013b6). `feedback_withdrawable(uuid)` (SECURITY DEFINER, like `feedback_awaits_author`) is the window — own `source='user'` topic, still `status='open'`, **and no message in either thread** — and it is used by BOTH the new `admin_feedback_delete_author` DELETE policy and the new `my_feedback.can_delete` column, so the offered button and the enforced rule cannot drift. The empty-thread half is the load-bearing one: a topic can return to `open` long after it was worked on (reaper, reopen trigger, "Gespräch wieder aufnehmen") and every child FK is `ON DELETE CASCADE`, so `status='open'` alone would let one click take an admin's conversation with it. Additive: the admin-only `admin_feedback_delete` policy is untouched (policies are OR'd). Recreates `public.my_feedback` (**keep the `revoke all … / grant select` pair**) |
| `20260904040000_feedback_attachment_types.sql` | Attachment types on the `feedback-images` bucket (admin feedback 312a4acc): `allowed_mime_types` cleared to NULL and the per-role rule moved into `feedback_images_owner_upload` — everyone may still upload an image, a NON-image object may only be written by `public.is_admin()`. Rule keys on the object name's extension, because `metadata` is not populated when the WITH CHECK runs. 5 MB per-object ceiling unchanged (the composer now pre-checks it) |
| `20260906120000_patch_stability.sql` | Patch stability indicator: `patch_stability_patches` (one row per LIVE line, Spectrum thread ids, CIG fix-count sentence, `final_*` end-state for pre-sampler lines) + `patch_stability_samples` (PK `(patch_line, sampled_on)`, raw daily numbers). Anon read, service-role write. The level formula lives in `src/app/news/patch-stability.ts` only |
| `20260906130000_patch_stability_cron.sql` | `pg_cron` + `pg_net`: job `patch-stability-sample` POSTs the edge function daily at 06:00 UTC with the publishable key. The function self-throttles (skips when the newest sample is < 6 h old) |
| `20260906140000_admin_feedback_summary.sql` | `admin_feedback.summary` — the one-line title the admin-feedback routine writes for a topic when it claims it (feedback `d08f1983`), capped at 120 chars by `admin_feedback_summary_len`. Nullable and additive: the board falls back to the body-derived title (`displayTitle` in `src/app/admin/feedback/feedback.types.ts`), so pre-existing rows are unchanged and no backfill runs. Admin-only, like `seq` — deliberately NOT added to `public.my_feedback`, so that view keeps its load-bearing `revoke all … / grant select` pair untouched |
| `20260907220000_admin_feedback_complex.sql` | `admin_feedback.complex` — the admin's "work this one two reasoning steps higher" opt-in (feedback `423e5130`), ticked in the new-topic composer next to the send button; the rule it triggers lives in `docs/feedback-routine.md`. `boolean not null default false`, so the ALTER is metadata-only and every pre-existing row is an ordinary topic — no backfill. **No policy or grant change**: `admin_feedback_insert` enumerates no columns and the table-level `grant insert` covers new ones. The one existing object touched is the BEFORE INSERT guard `admin_feedback_normalize_user_insert`, recreated verbatim + `new.complex := false` so a non-admin cannot self-declare how much thinking the routine spends on their topic (hardening; the admin UPDATE path stays open, so an admin may still raise it at triage) |
| `20260913121500_routine_heartbeat_run_state.sql` | `routine_heartbeat.next_run_at` / `state` (`idle`·`running`·`paused`, checked) / `run_started_at` / `run_finished_at` — the gate script (`scripts/routine-gate.mjs`, concept 2026-09-13) stamps when the next tick is due and whether a run holds the lock; the admin panel derives green/accent/amber/red from these instead of a fixed 45-min window. Additive, idempotent, no policy change (the admin-only SELECT policy covers the new columns; writes stay service-role only) |
| `20260913131500_admin_feedback_review_reply_pending.sql` | `admin_feedback.review_reply_pending` — set true in the same UPDATE that marks a topic `shipped`, cleared when the ✅/⏳ review reply is posted; query (f) of the routine picks these up first thing in a run so a run that dies during deploy verification never leaves a shipped topic without its reply. Partial index on `shipped_at where review_reply_pending`. Not in `my_feedback` |
| `20260914160000_concept_pages.sql` | `concept_pages` — interactive concept pages hosted ON the website (admin feedback #224, `/concept/<id>`): `html` (the full concept document), `decisions` (the engine's `/decisions` payload), `draft` (note mirror `{recovered}`), `submitted_at` / `processed_at` (stamped by the page / by the routine's `concept-read --mark-processed`), `reload_counter` (bumped by `concept-publish --id`, the page reloads when it grows), `feedback_id → admin_feedback` (cascade). Admin-only SELECT, **no client insert/update/delete policy** — written by the `concept-page` edge function (service role, behind its HMAC ticket) and by `scripts/routine-gate.mjs` (Management API). `anon` has no grant. Additive, idempotent |
| `20260928211217_feedback_images_private.sql` | `feedback-images` goes PRIVATE (AUD-115/351, plan D01): `public = false`, the bucket-wide `feedback_images_public_read` policy dropped. New `public.can_read_feedback_image(name)` (SECURITY DEFINER, EXECUTE only for `authenticated`) behind policy `feedback_images_scoped_read`: the uploader (own uid folder), any admin, or the author of a `source = 'user'` topic whose `feedback_author_messages` reference the object. Bodies keep the public URL as an identifier; the app signs it for display (`FeedbackAttachmentSignerService`, 1 h), the routine downloads via `routine-gate.mjs attachment`. Upload/delete policies unchanged |
| `20260928211538_profile_insert_and_is_admin_grants.sql` | AUD-318/317 (plan D01): `profiles_self_upsert` replaced by `profiles_self_insert` — a session may insert only its OWN row with viewer values (`role = 'viewer'`, `is_approved = false`, no suspension, `last_seen_at`/`username` null). The `api_tokens` policy moves to the no-arg `is_admin()`, then EXECUTE on `is_admin(uuid)` is revoked from `public, anon, authenticated` (service_role keeps it) |
| `20261228140300_is_admin_standing.sql` | `is_admin(uuid)` now follows the rule of `is_admin()` (role `admin`, approved, not suspended). Its only caller is the `api` function's Bearer middleware, which asks it for the token's owner on every request, so suspending an admin stops their tokens (#506). Grants unchanged (service_role only). pgTAP: `is_admin_grants.test.sql` |
| `20261228120000_api_token_expiry.sql` | API token lifetime (#506): `api_tokens.expires_at` (null = no expiry, check `> created_at`) |
| `20261228130000_app_translations.sql` | AI translation of our own apps (#522): `app_translations` (PK `(product, lang, key)`, `source_en` = the English the text was made from, admin-only RLS, written by `translate-orchestrator` op `app_translate`), `translation_ledger.product` (null = ingame) and ledger kind `app`. An app row has no `job_id`; its `ref` is `app:<uuid>`, so a repeated insert books once. See `docs/translation/ARCHITECTURE.md` § Our own apps |
| `20260928231143_delete_paths_and_log_retention.sql` | Delete paths + retention (plan D02). AUD-005: `hangar_ship_configs_share_guard` / `hangar_share_links_revoke_guard` allow the one-way null the FK actions `on delete set null` write (`source_config_id` → the follower copy forks: `follows_owner = false`, `forked_at` set; `owner_user_id` → null), so shared/adopted configs, their ships and sharing accounts are deletable again; every other guard rule unchanged. AUD-108: `p4k_bundles.disabled_by` re-added `on delete set null` (`p4k_bundles_disabled_by_fkey`). AUD-113: `codex_builds.finalized_at` (backfilled once), set by `set_current_codex_build`; `prune_codex_builds` counts finalized builds only and sweeps never-finalized, non-current ones after 7 days. AUD-319/344: pg_cron `api-request-log-purge` (1 day, 04:15) and `telemetry-events-retention` (120 days, 04:25), index `api_request_log_ts_idx`. AUD-321: indexes on `hangar_share_links.source_config_id`, `hangar_ship_configs.source_config_id` / `owner_user_id`, `p4k_bundles.disabled_by` |
| `20260802080000_protected_admins.sql` | Founder-admin protection — `protected_admins`, the `profiles_protected_admin_guard` + `profiles_role_write_guard` triggers, `protect_admin()`/`unprotect_admin()` (service_role only), the `protected_admin_removal_requests` seam. See **Protected admin accounts** below |
| `20260805120000_email_allowlist.sql` | `allowed_emails` (admin-managed sign-in allowlist), extends `handle_new_user()` with the allowlist branch, admin RPCs `list_allowed_emails()`/`remove_allowed_email()`, service-role helper `email_to_user_id()`, and the `is_approved()` RESTRICTIVE RLS gate on self-scoped hangar/loadout/link/draft tables. See **Email allowlist & access control** below |
| `20261115233000_signup_gate_unapproved_lockdown.sql` | Security audit 2026-11-15. `hook_before_user_created(jsonb)` (the Auth sign-up gate), `handle_new_user()` (bootstrap only while no admin exists, allowlist match in lower case), `current_user_role()` clamped to `viewer` for unapproved/suspended accounts, the `*_approved_gate` policy on 17 more self-scoped tables, trigger `require_approved_writer()` on the six tables the SECURITY DEFINER game RPCs write, `profiles_unapproved_identity_freeze`, `list_users_for_admin()` + `is_approved` / `approved_at`. See **Sign-up gate & unapproved accounts** below. pgTAP: `signup_gate_unapproved_lockdown.test.sql` |
| `20260901182500_starscape_wallpaper_votes.sql` | Starscape thumbs-up: `wallpaper_votes` (PK `(image_id, user_id)` = one vote per user per image; self-read only, so nobody can see who voted), the two SECURITY DEFINER read paths `starscape_vote_state(text[])` (counts + "did I", no user_id) and `starscape_top_wallpapers(int)` (global ranking, `votes desc, published_at desc` — the newest wallpapers fill the slots nobody has voted for yet), plus `profiles.starscape_top_only` + `set_starscape_top_only()` for the per-user "Top 7 only" toggle the Starscape desktop app will share |
| `20260903170000_verse_wallpapers_variant_groups.sql` | Starscape variant groups (feedback fcd956cf) — additive only: `verse_wallpapers.width`/`height` (largest known artwork size), `thumb` (crop-tolerant signature, `v1:<w>x<h>:<base64 rgb>`, written by `variant-signature.ts`), `variant_group` + `variant_role` (`single`\|`primary`\|`ratio`\|`duplicate`, CHECK-constrained, default `single` so an ungrouped row is fully visible), plus a partial index on the visible roles and one on the group key. RSI publishes one artwork in several CROPS under separate media ids, which `phash` cannot see (a crop moves every cell of a global hash — the live duplicate pairs measured 78–115 bits apart while the gate is 48). Look-alikes are **grouped, never deleted**: consumers list `single`+`primary`, `ratio` rows stay available for a client picking the shape closest to its screen, `duplicate` rows are same-shape lower-res copies. No policy or grant change — the table-level `select` grant already covers new columns |
| `20260903220000_social_graph_reports.sql` | The social graph, phase 1 of admin feedback cf0ddf7d: `friend_requests`, `friendships` (stored once as the ordered pair `user_low < user_high`), `user_blocks`, `user_reports`. **No table has a write policy** — `send_friend_request()` / `respond_friend_request()` / `withdraw_friend_request()` / `remove_friend()` / `block_user()` / `unblock_user()` / `report_user()` are the only write paths, all SECURITY DEFINER and all pinning the actor to `auth.uid()`. Reads go through `list_my_friend_edges()` (one round trip, four `kind`s) because `profiles` is self-read only; `find_user_by_username()` is EXACT-match on purpose (a prefix search would be a user-enumeration endpoint). `list_users_for_admin()` gains `report_count`; `list_reports_for_admin()` is the admin's read-only report feed. Account suspension and loadout sharing are deliberately **not** here — phase 2 |
| `20260904020000_social_moderation_sharing.sql` | Phase 2 of cf0ddf7d, three things. **(1) Moderation** — `profiles.suspended_at`/`suspended_until`/`suspension_reason` (current state, denormalized because `is_approved()` runs in a RESTRICTIVE policy on nearly every table and must stay one indexed lookup) plus the `moderation_actions` ledger (`warning`\|`suspension`\|`unsuspension`). **`is_approved()` now also means "not suspended"**, so a suspension closes every existing `*_approved_gate` at once with no policy churn. It also **widens `profiles_role_write_guard`** to freeze the three new columns — `profiles_self_update` (00001) has no column list, so otherwise a suspended account clears its own suspension with one PATCH. Admin RPCs `warn_user()` / `suspend_user()` / `resolve_reports_for_user()` go through `moderation_target()`, which refuses self, admins and `protected_admins`; `unsuspend_user()` deliberately does **not** (that guard is right for imposing a sanction and a trap for lifting one — promote a suspended viewer to admin and the suspension would become unliftable), and `resolve_reports_for_user()` refuses only self (an admin must be able to dismiss a bogus report against another admin). `is_suspended(uuid)` is **not granted to `authenticated`** — an arbitrary-target predicate on `/rpc/` is a moderation-state oracle; every real caller is SECURITY DEFINER. `suspend_user()` also DELETEs `auth.sessions` for the target — **best effort, wrapped in an exception block**, since the `auth` schema is owned by `supabase_auth_admin`; the authoritative lockout is the RLS one. It deliberately does NOT set `auth.users.banned_until`: the suspended user must still be able to authenticate long enough to be TOLD WHY (`my_account_status()`, not gated on `is_approved()`, else the notice would be unreadable to the only person who needs it). **(2) Loadout sharing** — `loadout_shares`, one row per share, either `token` (public link) or `shared_with` (friend), never both. `hangar_role_loadouts` keeps its self-only RLS: `get_shared_loadout(token)` (granted to **anon** — the only hangar data anon can reach) and `list_loadouts_shared_with_me()` (re-checks `are_friends()` on every read, so un-friending revokes with no cleanup pass) are the only non-owner paths. **(3) 7-day friend-request expiry** — enforced in `list_my_friend_edges()` (which gains `expires_at`) and `respond_friend_request()`; `expire_stale_friend_requests()` is service_role-only cron sugar, never the enforcement. Widens the `friend_requests` status CHECK with `'expired'` (looked up by definition, not by name) |
| `20261105120000_social_area.sql` | The social area (concept `docs/concepts/2026-11-05-freunde-zweck-und-platz`, contract in its `contract.md`). `friend_invites` (one live 7-day link per owner; redeeming creates a REQUEST, never a friendship; `peek_friend_invite` is anon-readable and returns the display handle only), `friend_groups` + `friend_group_members` (owner-private, kind `org`|`einsatzgruppe`), `social_visibility` + `social_visibility_overrides` (no row = all on; null in an override = inherit), `user_presence` (one row per user: `last_seen_at` plus a `bit(30)` active-day mask, online = within 5 minutes; separate from `profiles.last_seen_at`, whose throttle cannot back that window), `friend_shares` (Einsatz or ship variant to one friend or one group, group expanded at READ time, revoke = delete), `einsatz_crew_slots` + `einsatz_rsvps`. `hangar_role_loadouts` gains `source_loadout_id` / `source_owner_id` (provenance of an adopted copy, frozen for clients by `hangar_role_loadouts_source_guard` except the FK detach to null). `friend_overview(handle or id)` answers null for anyone who is not a current friend and returns a hidden facet as null, never empty. `social_stats()` is the only source of comparison numbers. Internal helpers (`social_peer_ok`, `social_visible`, `friend_share_reaches`, `einsatz_access`, `einsatz_crew_json`, `friend_shared_between`, `social_stats`, `social_stats_for`, `owned_friend_group`, `friend_share_insert`) have no client grant: `social_stats` and `social_visible` take an arbitrary user id |
| `20260904030000_verse_wallpapers_hide_roadmap_roundup.sql` | Takes the "Roadmap Roundup" series out of the Starscape gallery. `verse_wallpaper_series_visible(text)` is the single predicate; the `verse_wallpapers_public_read` policy and `starscape_top_wallpapers()` both call it (the RPC is SECURITY DEFINER, so the policy does **not** reach it — that is why it is patched too). **Read filter, not a delete**: excluded rows stay in the table, invisible to `anon`/`authenticated`, so the change is reversible and `wallpaper_votes`' FK cascade never fires. It lives in RLS because the Starscape desktop app queries `verse_wallpapers` through PostgREST itself (`wallpaper-app/src/net.rs`) — a policy reaches installed apps, a client-side filter would need a Rust release. Write side: `isWallpaperSeries()` in `supabase/functions/fetch-verse-news/wallpaper-series.ts`; change both or neither |
| `20260823130000_desktop_connections.sql` | `desktop_connections` — per `(account, desktop product)` check-in ledger behind the "is your desktop app connected?" line in the download menu. Written **only** through `desktop_touch_connection(product, app_version)` (SECURITY DEFINER, keyed on `auth.uid()`), read through `my_desktop_connections()` (own rows + a `p4k_bundles` fallback so pre-ledger uploaders are not "never connected"). 30 days is the connected/expired split and lives in `src/app/desktop/desktop-access.ts`, not in SQL |
| `20260920150000_codex_silhouettes.sql` | `codex_silhouettes` — the Holotable ship view's top-down outlines (concept 2026-09-20): one row per `(channel, patch_version, build_number, kind, class_name)`, `kind in ('ship','weapon','component','item','armor')` (the uploader emits `item` for armour), `view_box` (1000-unit square), `path` (SVG path, holes as reversed-winding subpaths), `bbox`, `anchors` (**% of the viewBox** per port name, same transform as the path), `unresolved` (ports the mesh could not place), `meta` (source hull, tool version, VC styling hints). Build-scoped like every `codex_*` table: viewer + anon `select`, service-role-only writes through `ingest-catalog` (`silhouettes` / `clear_silhouettes` ops, which degrade to `{ degraded: 'no_silhouettes_table' }` when the table is missing). The website only renders — `parseHoloSilhouette()` (`src/app/codex/holo-silhouette.ts`) returns `null` for anything invalid and the stage draws the §C3 placeholder; anchors are never projected client-side. Produced by `data-uploader/python/sc_extract/silhouette*.py` from the raw `.cga/.cgam` hull via cgf-converter (glTF Y-up rotated back to Cry axes) |
| `20261008193000_silhouette_coverage.sql` | Admin tile #647 (since 2026-11-15 on the Data Upload page `/apps/uploader`, admins only): `silhouette_coverage(p_build_id uuid default null)` → jsonb for one build (default = LIVE `is_current`, the row CodexService treats as current): `total` ships, `with_silhouette`, `with_anchors` (non-empty `anchors` array), `without_silhouette`, split into `fallback_icon` (datamined `payload.previewImage`) and `fallback_none` (RSI art **or** the glyph — that split happens in the browser and is deliberately not guessed), plus `missing` (class_name + name, ≤ 500). SECURITY DEFINER, `search_path = ''`, raises 42501 unless `is_admin()`; EXECUTE for `authenticated` only. Returns `null` without a current build. Rendered by `src/app/admin/silhouette-coverage.component.ts` |
| `20261008214500_list_share_links.sql` | Holotable "Save & share" (#645): `list_share_links(p_config_id uuid)` → `setof hangar_share_links`, the caller's ACTIVE links (not revoked, not expired) of one config, newest first, ≤ 50. SECURITY DEFINER, `search_path = ''`, pinned to `auth.uid()` + `is_approved()` (a foreign config id answers zero rows); EXECUTE for `authenticated` only. Client: `HangarService.listShareLinks`, used by `codex-holo-share` to list/copy/revoke links and to reuse the newest link whose snapshot still matches the config |
| `20261008223000_codex_build_class_idx.sql` | Additive btree `(build_id, class_name)` on `codex_items`, `codex_components`, `codex_weapons`, `codex_ammunition`, `codex_ships` — the shape of every batched payload read (`build_id = $1 and class_name in (…)`). Without it Postgres served the class_name match through the natkey or the trigram index (~660 ms per 200-name chunk on `codex_items`, now ~5 ms); a cold ship page's ~75 parallel chunks drained PostgREST's pool (PGRST003) and the `profiles` read behind `approvedGuard` timed out → signed-in users landed on `/unavailable`. The client side caps payload reads at 3 in flight per tab. Applied on prod 2026-10-08 via SQL with its ledger row |
| `20261016125100_codex_swap_candidates.sql` | Swap-picker data in ONE call (#244): `codex_swap_candidates(p_build_id, p_installed, p_types, p_size)` (security invoker, stable, anon+authenticated) resolves the slot's attach type/size from the installed item (first table owning it: weapons, components, items), picks the candidates with `codex_compatible_items`' exact filter (no variants, size match, 500 cap, same order) and returns `role` (`candidate` | `seed` = the installed item when it is not itself a candidate), the promoted columns, a LEAN `payload` (minus `description`/`manufacturer`/`name`/`source`) and the round's `ammo_class_name`/`ammo_payload` (only `raw.projectileParams` + `raw.lifetime` of the bulky `raw`). Payloads are detoasted once (MATERIALIZED CTEs over the trimmed copy). Adds `codex_components_attach_idx (build_id, attach_type, size)`. Replaces the client's seed → compatible → payloads → ammo chain (4 sequential round trips); measured 2026-10-16 as anon on an S3 gun slot (34 candidates): ~9 ms execution warm, ~0.4 s cold, ~207 kB of payload JSON instead of ~334 kB; S2 shield slot ~5 ms. `CodexSwapCandidatesService` caches per build, dedupes by (installed, types, size) and preloads a ship's fitted swappable slots (2 in flight, idle-time, outside the zone); on PGRST202/404 it falls back to the chain and stops preloading |
| `20261103200000_codex_search_reverse_lookups.sql` | Reverse lookups for the search CTAs "Passende Schiffe" / "Passende Waffen" (#832). Precomputed per build: `codex_ship_fit_ports` (ship, lower-cased accepted port type, min/max size; the ship's own ports PLUS the ports of every entity its `defaultLoadout` tree seats, 6 levels, the same walk as `buildFitPorts`) and `codex_ammo_weapons` (ammo class -> weapon, from `payload.weaponParams.ammoClassName`). Filled by `codex_refresh_reverse_lookups(build)` (SECURITY DEFINER, no grants) from the trigger `codex_builds_reverse_lookups` when `finalized_at` is set, and backfilled for every finalized build in the migration. RPCs `codex_ships_fitting(p_build_id, p_type, p_size)` / `codex_weapons_for_ammo(p_build_id, p_ammo)` (security invoker, stable, anon+authenticated) read only those tables. Dry run 2026-11-03 (begin ... rollback): backfill of both LIVE builds 3.6 s, 4,587 fit rows over 354 ships, 809 ammo rows; as anon `codex_ships_fitting(S3 WeaponGun)` = 221 ships in 0.7 ms, `codex_weapons_for_ammo` 0.2 ms. Client: `CodexService.shipsFittingItem` / `weaponsForAmmo` feed the browse page's `?fits=` / `?ammo=` (`classNameIn` filter) |
| `20261102000000_codex_carry_over.sql` | Per-object incremental codex upload. `content_sha` (sha256 hex, nullable) on the 7 catalog tables + `codex_entity_strings` + `codex_silhouettes` = the uploader's hash of the row without build coordinates and build stamp (`payload.source`; silhouettes `meta.source` + `generated_at`) — `data-uploader/src/lib/catalog-carry.ts`. `codex_carry_over(table, build_id, rows [{k,h}], set)` (SECURITY DEFINER, service role): kept when the target build has the key with that hash, else COPIED from one of the 4 newest finalized builds (target build coordinates, stamp replaced by `set`, absent in `set` = removed), else its index comes back in `missing` and the uploader sends that row in full. `codex_prune_build(table, build_id, keys)` (silhouettes only via ingest `prune`) replaces `clear_silhouettes` on carry-capable runs. ingest-catalog ops `carry` / `prune` degrade to `{ degraded: "no_carry" }` without the migration; an older function answers 400 unknown op — both make the uploader send full rows for the rest of the run. Rows stay physical per-build copies: readers untouched, DB size per build unchanged (only transfer/upload time drops). Measured 2026-11-01 (4.10.2 rebuild, stamp excluded): ~96 % identical rows; 0 % byte-identical with the stamp. Rows from before the migration have NULL → the first upload after it is a full one. Also adds `(build_id, class_name)` btrees on blueprints + manufacturers |
| `20261102100000_codex_payload_dedupe.sql` | Codex payloads stored once (concept `docs/concepts/20261102-0030-codex-payload-dedupe`). `codex_payloads(sha, body)` holds each JSON body once (`codex_blob_sha` = sha256 of the jsonb text; RLS select for anon + authenticated). The 7 catalog tables became `<name>_rows` (promoted columns + `payload_sha` + stored `search_text`, all old indexes/policies/FKs) behind **security_invoker views with the old names and columns**; `payload` has **no `source` stamp any more** — the row's `channel` / `patch_version` / `build_number` carry the build (they equalled it on all 54 820 rows); re-adding it in the view would rebuild the whole jsonb on every `payload` reference of the hot RPCs. Every `_rows` table has an FK on `payload_sha`/`shape_sha` → `codex_payloads` (GC uses `for update skip locked`, so a concurrent ingest never ends up pointing at a deleted body). The views revoke insert/update/delete from anon + authenticated — default privileges grant ALL on a new view, and the definer trigger would otherwise write past RLS. `codex_upsert_rows` writes only the columns the batch names (absent ones keep defaults / old values, like PostgREST) and refuses rows without payload / silhouette shape. `codex_silhouettes` likewise (`shape_sha` → view_box/path/bbox/anchors/unresolved). **`codex_entity_strings` is no table any more**: a view deriving `payload.{name,description,vehicleName}.{en,de}` (+ `key` as loc_key), where a class exists in two kinds blueprint > item > component > weapon > ship > manufacturer wins (as the old last-write upsert). Writes: `codex_upsert_rows(table, rows)` (service role; ingest-catalog `upsert`/`silhouettes`/`strings`, `seed-codex.mjs` direct mode) and INSTEAD OF INSERT triggers on every view (plain INSERTs, `gen-codex-sql.mjs`); never `.upsert()` on a view (ON CONFLICT is refused on views). `codex_carry_spec` now returns the base table; a carry copies `payload_sha`, not the body. Search: `codex_search` / `codex_search_suggest` filter `<name>_rows.search_text` (trigram index on it) — never `codex_search_text(…, payload)` over a view, no index applies. Retention 3 + `codex_gc_payloads()` (1 h grace) in `codex-build-retention`; reclaim jobs retargeted. Tested in PGlite against real rows of both LIVE builds (views identical to the old tables minus `payload.source`, strings 248/248); red-team review 2026-11-02 (R1–R10) folded in |
| `20261114120000_codex_atomic_rebuild.sql` | **Every upload is its own build; the live one switches atomically.** Before it, a second upload of the same channel/patch/build `init`-ed the LIVE row and wrote into it in place (2026-11-08/-11/-12 on LIVE 4.10.2): readers saw a mix while it ran, `clear_ports`/`clear_ingredients` emptied live hardpoints mid-upload, dropped rows stayed (1 063 stale manufacturers), `finalized_at` never moved so `codex_ship_fit_ports`/`codex_build_changes` stayed on the 11-03 data (Starlancer MAX lost its `battery` fit), and every client cache keyed on the build id never noticed. Now: catalog natkeys are `(build_id, class_name)` (silhouettes `+kind`, keybinds `(build_id, actionmap, action_name)`; `codex_carry_spec.conflict` follows); `codex_builds` coordinates are unique only among PUBLISHED rows (`codex_builds_natkey_published`, partial). ingest-catalog `init` ALWAYS inserts a new staging row (a resumed run passes its build_id). Statement triggers record every write per `(build, table)` in `codex_build_touched` (RLS on, no grant; `cloned_from` set for copies). `finalize` loops `codex_clone_untouched(build, table, 2000)` (chunked, progress in `codex_build_clone_progress`, the copy does not mark "touched" until done) over `codex_clone_tables()` for the tables the run skipped (uploader subtheme ledger), copies the predecessor's R2 strings when it sent none (`_locale-copy.ts`, before the switch; failure → **503** `locale_copy_failed`, the uploader retries), then `set_current_codex_build` (advisory lock per coordinates) refuses an incomplete build (`codex_build_incomplete`: an untouched table, no ships, fewer rows than `entity_counts.seeded` −2 % incl. ports/ingredients/missions/keybinds) or a stale copy (`codex_build_superseded`) → **409**, and otherwise marks the predecessor `superseded_at/_by`, carries its `patch_summary` over and flips `is_current` in one transaction. **Every ingest RPC runs under the authenticator's 8 s `statement_timeout`; a `SET statement_timeout` clause on the function does NOT extend it (measured)** — so the ~30 s changed-class-names refresh left the `codex_builds_changed_class_names` trigger and the finalize patch-news call for cron `codex-derived-refresh` (every 2 min, `codex_refresh_pending_derived()`). RLS on `codex_builds`: clients see only `finalized_at is not null and superseded_at is null`. Superseded builds: no diff baseline, deleted after 1 h (cron `codex-superseded-prune`, hourly :20; `prune_codex_builds` too). A finalize of an already published build refreshes its reverse lookups and drops its changes marker. Logic verified in PGlite against a schema copy (re-upload with only ships sent, chunked copy, partial upload refused, racing finalizes, new patch, retention, cron); migration dry run on prod 5.7 s |
| `20261102110000_codex_entity_strings_rpc.sql` | Red-team R10: anon/authenticated lose SELECT on the derived `codex_entity_strings` view (a read without build + class filter derived every string of every build). The read path is `codex_entity_strings_for(p_build_id, p_class_name)` (security definer, both args required); `CodexService.getDetail` calls it and falls back to the view only on PGRST202. Service role keeps the view |
| `20260920160000_hangar_loadout_sharing.sql` | Hangar share links + follow/fork (Holotable concept rounds 2/3/6, red-teamed in `docs/concepts/…-build/wave1-redteam.md`). `hangar_ship_configs` gains `source_config_id` / `follows_owner` / `owner_user_id` / `forked_at`; `hangar_share_links` (owner-only RLS, `revoked_at` instead of DELETE — revoking stops NEW adoptions only, existing followers keep following until the owner deletes the config). Trigger `hangar_ship_configs_share_guard`: `follows_owner` may only go true→false, `source_config_id`/`owner_user_id` are immutable after insert and only settable under the transaction-local GUC `hangar.internal_write` (set by the RPCs), and an UPDATE of `name`/`role`/`loadout` on a following row auto-forks it (`follows_owner=false`, `forked_at=now()`) — the fork is irreversible by construction, not by UI. RPCs (SECURITY DEFINER, `social_actor()` + `is_suspended()` like every share path): `adopt_shared_loadout(token)` (refuses revoked/expired/self, one copy per `(user, source)`, creates the ship as `owned`), `hangar_follow_snapshot(config_id)` (pull-on-view refresh written inside the RPC, does not check the link), `peek_shared_loadout(token)` (granted to **anon** — read-only card: ship, loadout, name, role, channel, patch, owner name). All three return `owner_name` / `owner_updated_at` / `channel` / `patch_version` because `profiles` is self-read only |
| `20260921220000_profile_last_seen.sql` | Admin "last seen" was `auth.users.last_sign_in_at`, which only moves on an actual sign-in (never on a token refresh) — a member signed in for weeks read as inactive. Adds `profiles.last_seen_at`, written ONLY through `touch_last_seen()` (SECURITY DEFINER, pinned to `auth.uid()`, server-side 5-min throttle; suspended accounts deliberately not excluded — presence is a fact, not a privilege). `profiles_role_write_guard` is re-created a third time to freeze the column for raw sessions (`profiles_self_update` has no column list). `list_users_for_admin()` (dropped + re-created, RETURNS TABLE widened) gains `last_seen_at = greatest(sign-in, visit)`; `last_sign_in_at` stays for pre-migration clients. Client: `src/app/auth/presence.service.ts` — boot with a session, tab visible again, 15-min tick, always via `realClient` so an impersonating admin still counts |
| `20260925010000_codex_build_retention.sql` | Codex build retention (storage plan 2026-09-24, see `storage.md`). `prune_codex_builds(p_keep int default 2)` (SECURITY DEFINER, service-role only) deletes per channel every build older than the `p_keep` newest, never the `is_current` one; the `codex_*` children cascade. pg_cron job `codex-build-retention` runs it nightly at 03:30 UTC (not from ingest `finalize`: a cascade over ~500k rows can outlive the edge request, and a failed prune must not fail an ingest). Two builds, because the Holotable patch selector and the inline patch diff read the previous one. The four obsolete builds were deleted by hand beforehand + `VACUUM FULL`: 952 → 349 MB |
| `20261003214512_ship_blueprints.sql` | Ship blueprint drawings (`data-uploader/docs/blueprint.md`) — additive: `ship_skins.blueprint_path` / `blueprint_icon_path` (`_blueprints/<sha256>.svg` under `ship-skins/` in R2, shape-checked), set on the hull rows only by `ingest-skins` `blueprint_commit`; `ship_skins_index` gains both columns (appended), which the web reads once per session to know which ships have a drawing. A hull commit (upsert of listed columns) leaves them alone |
| `20261007100000_profile_ui_prefs.sql` | Account-wide view preferences: `profiles.ui_prefs jsonb` (object, ≤ 16 kB), written via `set_ui_pref(pref_key, pref_value)` — SECURITY DEFINER, merges ONE key into the caller's map (null removes it), key `^[a-z][a-zA-Z0-9._-]{0,63}$`, value ≤ 1 kB. Keys are owned by the client; first key `codex.rankScope` (Holodeck comparison group). Client: `src/app/core/account-prefs.service.ts` — localStorage stays the instant/signed-out copy, the account map wins once loaded; a missing column only logs a warning |
| `20261121170000_translation_cards_v2.sql` | Karteikarten rebuilt (concept `docs/concepts/20261121-1151-karteikarten-neu`, RPC contract `contract.md` there). `translation_cards` drops `question`/`skipped_at`/status `skipped`; gains `params` (the UI renders the question from i18n), kind `convention` (lang null, `langs`, `exceptions`), the KI path (status `ai` + `ai_*`, `vetoed`, `parked`, `folded`), `applied_at`, `undo`, `bonus`. New `translation_admin_langs` (per-admin judgeable languages, default de). RPCs `translation_deck`, `answer_translation_card(uuid,text,text,jsonb)`, `not_mine_/undo_translation_card`, `translation_veto_list`, `veto_/accept_translation_decision`, `accept_translation_decisions`, `translation_my_langs`/`set_…`, `translation_card_board`; service-role `translation_cards_to_apply`, `translation_judged_langs`. The clean-up of old open cards is NOT in the migration: the first learn pass runs `cleanupOpenCards` once (marker `translation-work/cards/cleanup-v2.json`) |
| `20261228140900_query_performance.sql` | Policies call `is_approved()` / `is_admin()` / `is_collaborator()` / `current_user_role()` as `(select public.…())`, once per statement instead of once per row (admin board poll 5.1 s → 20 ms at 6 000 topics; numbers in the header). **A new policy writes it that way**; pgTAP `policy_checks_once.test.sql` fails on a bare call. 28 indexes that only repeated the front of another one are gone |
| `20261228140200_item_ports_unique.sql` | One row per hardpoint: unique index `codex_item_ports_natkey (build_id, parent_class_name, parent_kind, port_index)` (replaces `codex_item_ports_parent_idx`), duplicates removed. The `ports` op of `ingest-catalog` upserts on it (`_port-row.ts`), so a repeated or resumed slice adds nothing |
| `20261203110000_news_cache_writer.sql` | `news_cache` gets its writer: `fetch-verse-news` upserts every fresh build (deferred, after the response, first in the chain; a failed write is logged and the feed is served unchanged) through the service-role client, `on conflict (source, external_id)` — the table's existing PK is the duplicate rule, `news-cache.ts` drops in-batch duplicates by key and canonical url and maps `patch-notes` → `patch`, skips `status`. No unique index on url on purpose (one collision would fail the whole batch). pg_cron `news-cache-refresh` POSTs the function at :11/:41 with the publishable key (public function, memoized 2 min); `news-cache-retention` deletes rows older than 90 days nightly 04:23 UTC. Push the migration, then deploy the function |
| `20261228140100_einsatz_slots_keep_holders.sql` | Crew slots keep their holder: `save_einsatz_slots(p_einsatz, p_slots jsonb)` writes the list by slot id (`[{id or null, label}]`; an unknown or repeated id is a new slot). `set_einsatz_slots(uuid, text[])` stays for old clients and matches by label before position. `einsatz_crew_slots_position` is deferrable now, so it can no longer be an `on conflict` target. `einsatz_slots_write` is internal, no client grant |
| `20261228140000_friend_duel.sql` | Friend duel (#1414): `social_duel_daily` (one row per user: the numbers of the current UTC day) and the `play` visibility facet, off by default; it only decides whether a friend sees the raw number, the values always count for points |
| `20261228140400_function_standing_guards.sql` | Audit hardening of existing functions and one policy (share links of a saved config work again, no follow updates across a block, …); signatures unchanged |
| `20261228140500_access_requests_caller_cap.sql` | Public apply form: a cap per caller besides the table-wide one, and a repeated address is stored as `duplicate` instead of answering 23505 |
| `20261228140600_codex_strings_old_desktop_sync.sql` | Signed-in reads of the view `codex_entity_strings` answer empty instead of 403, so released desktop apps stop re-syncing; signed-out reads still fail |
| `20261228140700_registration_keeps_role.sql` | `profiles_role_write_guard()`: the role of an approved account changes through `set_user_role()` only, so "Registrieren" cannot demote an existing account |
| `20261228140800_reset_empties_duel_numbers.sql` | `reset_my_account()` also empties the duel numbers taken today |
| `20261231090000_admin_feedback_target.sql` | `admin_feedback.target` (#561): the place a topic is about when that is not where its author stood, `{route, view?, selector?, panel?}` with a shape check. Routine-written, pinned to NULL on author inserts, carried by `admin_feedback_board_delta`, not in `my_feedback` |
| `20261229150000_codex_keep_two_builds.sql` | Retention keeps two builds instead of three (`prune_codex_builds` default and the 03:30 job; current build and patch-diff baseline still stay), nightly `VACUUM FULL` for `codex_missions` (04:46) and `codex_silhouette_skips` (04:59), `db_health()` also returns `open_uploads` (#550, see `storage.md`) |
| `20261230115600_reclaim_payloads_and_http_responses.sql` | `VACUUM FULL` for the two tables without a reclaim (#556, see `storage.md`): `codex_payloads` once at the next 05:05 UTC (`codex-storage-reclaim-codex_payloads-once`, removed a day later by its `-cleanup` job, daily 05:35), `net._http_response` on Sundays 05:25 (`net-http-response-reclaim`) |

### RLS summary

- `profiles`: self-only (read + insert + update on `auth.uid() = id`). **Role/approval columns are not self-writable** — `profiles_role_write_guard` rejects any `role`/`is_approved` change coming from a raw `authenticated`/`anon` PostgREST session, so `set_user_role()` (SECURITY DEFINER) and service_role are the only write paths.
- `protected_admins`: `select` for admins, **no write policy at all** — `service_role`/DB owner only. See below.
- `p4k_uploads`: self-only (select + insert + delete on `auth.uid() = user_id`). Updates blocked for authenticated users — **only the service role (edge functions) writes status/result back**.
- `storage.objects` in `p4k-uploads`: scoped to `(storage.foldername(name))[1] = auth.uid()::text`. Files MUST be uploaded under `<userId>/<filename>` paths or the policy rejects.
- `user_ship_links`: self-only, all four verbs (`auth.uid() = user_id`, writes additionally require `created_by = auth.uid()`). A user's pinned RSI pledge link is **private** — no admin path reads it.
- `ship_pledge_links`: public `select` (anon + authenticated), **admin-only** insert/update/delete (`public.is_admin()`). This is the only table that makes a user-supplied link globally visible, and it is only ever written by an explicit admin promotion.
- `wallpaper_votes`: `select`/`insert`/`delete` on own rows only (`auth.uid() = user_id`), **no update policy at all** (a vote has nothing to update, and without one a row cannot be re-keyed onto somebody else's user id), plus the same RESTRICTIVE `is_approved()` gate the other self-scoped tables carry. `anon` has no grant whatsoever. The AGGREGATE is deliberately not a table read: `starscape_vote_state()` / `starscape_top_wallpapers()` are SECURITY DEFINER and return counts without ever returning a `user_id`, so "12 people liked this" is public and "who" is not.
- `verse_wallpapers`: public `select` for anon + authenticated, but **filtered**: `using (public.verse_wallpaper_series_visible(series))` hides series whose artwork must never be shown (currently only "Roadmap Roundup"). Writes stay service-role only, and the crawler is unaffected — it reads with the service role, so a hidden row's perceptual hash still works as a near-duplicate reference. Anything that reads this table with a SECURITY DEFINER body bypasses the policy and must repeat the predicate; `starscape_top_wallpapers()` is the one that does.
- `concept_pages` (`20260914160000`): `select` for admins (`public.is_admin()`), **no write policy for anybody** — the `concept-page` function writes with the service role after verifying its own ticket, the routine writes through the Management API. The browser never touches the table: the document and every bridge call go through the function.
- `desktop_connections`: `select` on own rows (`auth.uid() = user_id`) plus a read-all policy for admins. **No insert/update/delete policy exists for anybody** — `desktop_touch_connection()` is the sole write path, so a client can neither backdate its own check-in nor forge somebody else's.
- `friend_requests` / `friendships`: `select` for either side of the edge (`auth.uid()` is requester **or** addressee / `user_low` **or** `user_high`). **No write policy for anybody** — the friend RPCs are the sole write path, which is what makes "the other side removed me" unforgeable.
- `user_blocks`: `select` for the **blocker only**. A policy that also matched `blocked_id` would turn the table into a "who blocked me" feed; the block has to be undetectable from the other side, which is also why `send_friend_request()` and `find_user_by_username()` answer identically for "blocked" and "no such user".
- `user_reports`: `select` for admins (`public.is_admin()`), nothing for the reporter. Inserts go through `report_user()` only, which pins `reporter_id` to `auth.uid()`, allows one OPEN report per reporter+target (partial unique index), caps a reporter at 20 open reports, and requires an existing edge to the target — the report count is what the admin surface sorts by, so inflating it is the attack.
- All four social tables additionally carry the RESTRICTIVE `is_approved()` gate from `20260805120000`.
- `moderation_actions` (`20260904020000`): `select` for the TARGET (`auth.uid() = user_id`) **or** an admin, no write policy for anybody, and — uniquely among the self-scoped tables — **no `is_approved()` gate**. That is deliberate: a suspended account has `is_approved() = false` by definition, and this is the table that has to tell it why.
- `friend_invites`, `friend_groups`, `friend_group_members`, `social_visibility`, `social_visibility_overrides`, `user_presence`, `friend_shares`, `einsatz_crew_slots`, `einsatz_rsvps` (`20261105120000`): RLS on, **no policy and no grant at all**, read and write only through SECURITY DEFINER RPCs. Every read re-checks `are_friends()` and both sides' standing, so un-friending revokes at once. The trigger `friendships_after_delete` then removes the pair's memberships, shares, RSVPs and overrides and revokes their `loadout_shares`, so a re-friend starts clean. `hq_einsaetze` and `hangar_ship_configs` keep their owner-only RLS.
- `hq_item_marks` (`20261108200000`): the reader's note (<= 500) and pin (`pinned_rank` 1..99) per inventory ITEM, PK `(user_id, class_name)` - not per storage row, so it survives replaced snapshots; owner-only RLS, `authenticated` grants. Web: `HqItemMarksService`.
- `loadout_shares` (`20260904020000`): `select` for the owner or the friend the row points at, no write policy (`create_loadout_link()` / `share_loadout_with_friend()` / `revoke_loadout_share()` only), plus the `is_approved()` gate. A LINK share has no recipient, so nobody but the owner can read the row — the token travels out of band, and reading it back out of the table is exactly what must not be possible. `hangar_role_loadouts` itself is untouched: `get_shared_loadout(token)` (granted to `anon`) and `list_loadouts_shared_with_me()` are SECURITY DEFINER projections, not a widened policy.
- `codex_silhouettes` (`20260920150000`): `select` for anon + authenticated (catalog data, like `codex_ships`), **no client write policy** — `ingest-catalog` writes with the service role.
- `hangar_share_links` (`20260920160000`): owner-only in all verbs plus the `is_approved()` gate; `anon` reaches a share only through `peek_shared_loadout(token)`, which returns the loadout card and never the row. `hangar_ship_configs` keeps its self-only policies — the follow/fork invariants live in the `hangar_ship_configs_share_guard` trigger, not in RLS, because the columns it protects are on a table the owner may otherwise edit freely.
- **Release rings are gated in SQL, not in the template.** `desktop_release_for_channel()` / `starscape_release_for_channel()` are SECURITY DEFINER and clamp the requested channel down to `current_user_role()` (admin→alpha, collaborator→beta, everyone else→stable). Asking for `alpha` as a viewer answers with the stable row, never with alpha metadata — which is why every caller drops rows whose `channel` is not the ring it asked for. Hiding a ring in Angular is presentation; this clamp is the gate.

**User-supplied URLs** (`user_ship_links.url`, `ship_pledge_links.url`, `hangar_concept_ships.rsi_url`) are gated by `public.is_rsi_pledge_ship_url(text)` — an anchored allowlist for `https://robertsspaceindustries.com/en/pledge/ships/<slug>/<Name>`. The same rule lives in `supabase/functions/ship-link/_rsi-url.ts` (the write authority) and `src/app/core/rsi-pledge-link.util.ts` (friendly client error). Change one → change all three. Such a URL is **data, never an instruction**: render it only as `<a [href] target="_blank" rel="noopener noreferrer nofollow">`, never `innerHTML`, never inside an LLM prompt.

## Email allowlist & access control (`allowed_emails`)

Design doc: `docs/superpowers/specs/2026-08-05-access-control-allowlist-design.md`.
Turns invite-only (`20260530000001`) into a proper allowlist: an admin can
pre-register an email at a target role, before that person ever signs up, and
optionally still send a Supabase invite mail.

- **`allowed_emails`** — `email citext primary key`, `role` (`admin` /
  `collaborator` / `viewer`, default `viewer`), `added_by` (the admin who
  added it), `note`, `created_at`, `consumed_at` (stamped on first matching
  signup). RLS is **admin-only in every direction** — `service_role`
  bypasses RLS for the edge function's upsert; anon and non-admin
  authenticated get nothing (must never leak who is invited).
- **`handle_new_user()`** (re-`create or replace`d in this migration, keeps
  the bootstrap + invited branches from `20260530000001`) now also
  auto-approves a signup whose email matches an `allowed_emails` row, at
  that row's pre-assigned role, and stamps `consumed_at`. The trigger only
  fires on `auth.users` INSERT, so **every existing account is
  grandfathered** — nothing here re-approves or de-approves anyone already
  signed up.
- **Admin RPCs**: `list_allowed_emails()` (projects `joined` = an
  `auth.users` row already exists for that email) and
  `remove_allowed_email(target_email)`. Both SECURITY DEFINER, `raise
  exception` for non-admins, `EXECUTE` granted to `authenticated` (the
  function body is the real gate). **UI since 2026-09-06 (feedback
  5e2facd9):** the admin panel has no allowlist table of its own any more —
  `list_allowed_emails()` rows with `joined = false` are merged into the one
  people list as "invited" rows (age + "withdraw invitation" →
  `remove_allowed_email`), `joined = true` rows are dropped because the
  account row already represents them.
- **`email_to_user_id(target_email)`** — SECURITY DEFINER, `service_role`
  execute only. Exists because the GoTrue admin JS SDK's `listUsers()` has
  no reliable server-side email filter across client versions; the
  `invite-user` edge function RPCs this instead of scanning pages.
- **`is_approved()`** — SECURITY DEFINER helper (`profiles.is_approved` for
  `auth.uid()`, `false` if no row). **Since `20260904020000` it also means
  "carries no ACTIVE suspension"** (`suspended_at` set and `suspended_until`
  null or in the future) — that is how an account suspension closes every
  gated table at once instead of touching a dozen policies. A
  `suspended_until` in the past lifts itself; nothing has to run.
  `profiles` and `moderation_actions` are deliberately **not** behind this
  gate, because a suspended session has to be able to read why it is being
  signed out (`my_account_status()`). Backs a RESTRICTIVE `FOR ALL` policy
  (`<table>_approved_gate`) added — additively, nothing dropped — on
  `hangar_ships`, `hangar_ship_configs`, `hangar_role_loadouts`,
  `hangar_concept_ships`, `user_ship_links`, `feedback_drafts`: these were
  previously self-only (`auth.uid() = user_id`) with no approval check, so
  a signed-up-but-never-approved account (valid JWT, reachable only via a
  direct PostgREST call, not the app UI) could still read/write its own
  rows there. Every pre-existing user was already backfilled to
  `is_approved = true`, so this is a no-op for anyone who could already use
  the app. `profiles` itself is deliberately **not** gated this way — an
  unapproved user must still be able to read their own `is_approved: false`
  so the client `approvedGuard` can bounce them.
- **`invite-user` edge function** (name kept for route stability; UI labels
  it "Registrieren"). Body `{ email, role, sendInvite }`. Always upserts
  `allowed_emails`; if an `auth.users` row already exists for that email it
  is approved in place (`approved_existing`; the sent role only reaches an
  account nobody has approved yet, an approved one keeps its own, locked by
  `profiles_role_write_guard`); otherwise, only if
  `sendInvite` is true, it also calls `inviteUserByEmail` (`invited`) —
  without `sendInvite` it stays allowlist-only (`allowlisted`). Response is
  a discriminated `{ status: 'allowlisted' | 'approved_existing' | 'invited', ... }`.
- **Invited accounts have no password.** `inviteUserByEmail` creates the
  `auth.users` row without one, so the mail's link is the *only* way in until
  its owner picks a password. The function therefore passes
  `redirectTo: <site>/set-password` (`PUBLIC_SITE_URL` env, default
  `https://versecompanion-alpha.vercel.app`), and the app funnels the landing there
  anyway: `src/app/auth/auth-link.ts` snapshots `type=invite|recovery` off the
  URL in `main.ts` *before* `detectSessionInUrl` strips the fragment, and
  `AuthService.init()` routes on that (plus the `PASSWORD_RECOVERY` event) to
  `/set-password`, an ungated public route. If the redirect URL is not on the
  project's Redirect-URL allow list GoTrue silently falls back to the Site URL
  — the in-app routing still lands the user on the right page. No code path
  ever generates, stores, logs or displays a password: the only writer is
  `auth.updateUser({ password })` from the user's own session. Accepting an
  applicant who ALREADY has an account sends no mail at all (nothing to invite
  them to) — the admin UI says so explicitly (`admin.requests.acceptedNoMail`).
  The GoTrue invite/recovery **mail templates** are dashboard config, not repo
  config; they are the one piece of this flow not versioned here.

## Sign-up gate & unapproved accounts

Audit 2026-11-15, after a stranger's Google sign-in on 2026-11-12 showed up in
the admin list looking like a member (it never was: `is_approved = false`, no
data). Three layers now, outermost first:

1. **No account without an allowlist row.** Supabase Auth calls
   `public.hook_before_user_created(event jsonb)` before it creates an account
   (OAuth, e-mail sign-up, invite alike). It allows only an address on
   `allowed_emails` (compared in lower case) that also arrives through a path
   proving the mailbox — Google unless it reports `email_verified = false`,
   any other OAuth provider only with `email_verified = true`, an e-mail
   (password / invite) account only within 2 minutes of
   `allowed_emails.invite_started_at`, which `invite-user` stamps right before
   `inviteUserByEmail` and clears right after — or the bootstrap founder of a database without an
   admin. Without the path rule anybody who knew an allowlisted, not-yet-joined
   address could `POST /auth/v1/signup` with their own password and be approved
   at its role once the real owner clicked the confirmation mail. Otherwise it answers
   `{ error: { http_code: 403, message: 'signup_not_allowed' } }`. EXECUTE is
   for `supabase_auth_admin` only — callable by a client it would be an "is
   this address invited?" oracle. **The hook is switched on in the project's
   auth config, not by the migration**: `hook_before_user_created_enabled` +
   `hook_before_user_created_uri = pg-functions://postgres/public/hook_before_user_created`
   (dashboard → Auth → Hooks, or `PATCH /v1/projects/<ref>/config/auth` with the
   CLI token; `config.toml` carries the same block for the local stack). If it
   is ever disabled, layers 2 and 3 are the gate again.
   The web client recognises the rejection by the marker in
   `error_description` (`src/app/auth/auth-return-error.ts`, snapshotted in
   `main.ts`) and explains it on the login page; the text is never rendered.
   `invite-user` writes the allowlist row before it invites, so invitations
   pass. `delete-user` removes the row with the account — otherwise a deleted
   person could sign up again and be approved at the old role.
2. **An unapproved account is nobody.** `current_user_role()` answers `viewer`
   unless the caller is approved and not suspended, so `is_admin()` /
   `is_collaborator()` and everything built on them include approval. Edge
   functions ask `rpc('is_admin')` / `rpc('is_approved')` with the caller's
   client — never `profiles.role` alone, and never `auth.getUser()` alone for
   anything that costs money or returns private data.
3. **Every own-row table carries `<table>_approved_gate`** (RESTRICTIVE,
   `is_approved()`); tables written by SECURITY DEFINER RPCs carry the
   `<table>_approved_writer` trigger instead, because RLS does not reach those
   writes. **A new self-scoped table gets the policy in its first migration, a
   new RPC-written table the trigger.** Public-read tables get neither: an
   unapproved session may read what an anonymous visitor may read.

The admin people list marks an account whose `is_approved` is false ("Nicht
freigeschaltet") and approves it through `invite-user` (`approved_existing`);
`set_user_role()` alone never approved anybody.

**Why six such accounts sat unseen from 2026-06 to 2026-11.** The approval
queue (`pending_access_requests()`) lists only `access_requests` rows — a form
somebody chooses to submit, and it exists only since `20260816120000`. A direct
Google sign-in created `auth.users` plus an unapproved profile and no request
row, so the queue stayed empty; `list_users_for_admin()` did not return
`is_approved`, so the people list showed the accounts as ordinary viewers; and
nothing told an admin. **Rule:** whatever needs an admin's attention is read
from the state itself (`profiles.is_approved`, `suspended_at`), never only from
a parallel record the other side may or may not file. An admin-facing list of
people always returns and shows the access state, and a new access state gets
its marker in that list in the same change that introduces it.

**Redirect URLs are part of this.** Production's allow list is exactly the
production host plus `localhost:4200` / `127.0.0.1:4200`. A redirect URL is
where Supabase delivers the sign-in code, so a host we do not control
(a `*.vercel.app` wildcard, a retired project name anyone can re-register) is
an account-takeover path through a crafted sign-in link. Until 2026-11-15 the
list held both. Preview deployments therefore return an OAuth sign-in to the
production site.

Not verified live (it would need a fresh Google account or a real invite
mail): that the hook's event carries `app_metadata.provider` and
`user_metadata.email_verified` exactly as the Supabase docs sample shows. If a
legitimate, allowlisted person is refused with `signup_not_allowed`, look
there first; an invite mail is the way in meanwhile.

## The instance swaps: memory, not data, is the IO budget (2026-11-18)

Supabase's "Disk IO budget" mail on the Free plan is a memory problem here. Measured: 453 MB RAM
(`shared_buffers` 224 MB, the platform default), ~590 MB in swap, 1.28 TB read from the system/swap volume
against 0.11 TB from the database volume, while the 331 MB database showed a cache hit rate of 99.96 %. A buffer
"hit" in `pg_stat_*` can still be a read from swap, so those views do not show it. The machine reads 150 MB a
minute from its system volume while nobody uses it and several times that under load; the budget counts the
IO above the instance's sustained rate.

**What used it up was our own automation, not users.** API requests per day (`edge_logs`): 14.11. 12 747 ·
15.11. 201 137, of which 142 871 from headless browsers (agent checks and night runs against prod, every app
page) · 16.11. 51 819 (30 797 from edge functions: a codex ingest) · 17.11. 94 633 (53 629 headless, 16 232
edge functions: the translation pipeline) · a quiet day ~5 000. A browser run against prod is a load test of a
0.5 GB machine. The mobile gate is the second source and does not say "Headless": it sends the user agents of
its emulated devices (`iPhone OS 17_5`, `iPad; CPU OS 17_5`, `Android 14; Pixel 7`, `SM-X710`). One `--auth`
run was 3 562 requests in an hour (2026-11-18 23:00 UTC) and pushed anonymous reads into their 3 s statement
timeout (500 from PostgREST). The "other browsers" of the spike days above were counted before this was known
and are most likely gate runs too; the logs are gone, so that stays unproven.

**How to measure (in this order, before naming a cause).**

1. Read the machine, not Postgres. `GET https://<ref>.supabase.co/customer/v1/privileged/metrics` with HTTP
   basic auth `service_role:<sb_secret key>` (key recipe: `storage.md` → locale GC). `nvme0n1` is the
   system volume with the swap file, `nvme1n1` is `/data`. Reads of the system volume are swap-ins plus
   re-reads of program pages the kernel had to drop (`node_vmstat_pswpin` is only the first part, about a
   tenth here).
2. **The endpoint refreshes once a minute.** Every counter, CPU seconds included, stands still for ~60 s and
   then jumps. A trace in 5-second steps therefore shows one "burst" a minute on an idle machine. That
   artifact was read as an unexplained 63-second idle burst on 2026-11-18, and two on/off tests counted those
   bursts (6 in 6 minutes either way, which is one per minute by construction). Only compare one refresh with
   the next: `node scripts/supabase-io-probe.mjs --idle 4 --load 3 --label <name>` prints, per minute, the MB
   read from both volumes, pages swapped in and out and iowait, first idle and then under a fixed set of
   catalog requests.
3. A minute means nothing without knowing who else used the instance in it. Ask the logs for the same window:
   `edge_logs` carries method, path and user agent in `event_message`; group by 2 minutes and by `Headless`,
   the gate's device strings, `Deno/` (edge functions) and the rest.
4. Test a suspect by switching it off and comparing minutes, with step 3 for both windows. Done this way for
   the 10-second cron `translate-orchestrator-fast` and the 2-minute `codex-derived-refresh` on 2026-11-19
   (both parked with `cron.alter_job(jobid, active := false)`, 7 refresh minutes per phase, then restored):
   off 99 MB a minute read from the system volume and 1 028 pages swapped in, on again 104 MB and 997 pages,
   with the same foreign traffic in both windows (about 9 requests a minute, no browsers). **The two jobs
   cost no measurable IO; do not rebuild them for IO reasons.** The first "on" window of that run had 185
   headless requests from another session and 2 799 pages swapped in - the reason step 3 is not optional.
   The data volume's 16 MB WAL bursts appeared in all three phases (max 17-18 MB a minute each), so the
   jobs are not what keeps the WAL switching either. One run of 7 minutes per phase: enough to rule out a
   large effect, not a small one.

**State on 2026-11-18, after 7 days of uptime** (`shared_buffers` 224 MB, the platform default): 100-160 MB
available, 540-690 MB in swap. Idle: 155 MB a minute read from the system volume (max 219), 3 700 pages
swapped in, 19 MB read and 17 MB written on the data volume. Under the probe's load: 260 MB a minute (max
717), 11 700 pages in. The data volume's ~17 MB a minute at idle is mostly WAL: `archive_timeout` is 120 s
and a 16 MB segment is written and archived whenever anything was written since the last switch - 671
segments a day for a few kB of pg_cron bookkeeping (`cron.job_run_details`) and heartbeats.

**What was changed (2026-11-19).**

- Claude's own browsers and the mobile gate answer catalog reads from a cache they share and queue the rest
  (`scripts/lib/agent-supabase-guard.cjs`, rules in `test-account.md`). Measured on live: a browser with a
  warm cache sends 230 database requests instead of 451 for five Codex pages, none of them a catalog list.
- `shared_buffers` was tried at 128 MB for 18.5 hours and is back on the platform default (224 MB) since
  2026-11-19 18:34 UTC. **Verdict: no gain.** Same probe, quiet windows, before (224 MB) against 18 hours
  after (128 MB): idle 155 against 150 MB a minute read from the system volume, 3 692 against 3 988 pages
  swapped in; under load 260 against 194 MB a minute but 11 705 against 11 776 pages swapped in, a request
  round 751 against 962 ms. A smaller buffer does not free memory the kernel can use better here; do not
  repeat the trial without a new reason. Mechanics, should it be needed for another setting: `supabase
  --experimental postgres-config update --remote=<ref> --config <key>=<value> --yes` restarts the database
  (~90 s without API). `… postgres-config delete --remote=<ref> --config <key> --yes` removed the override
  but did **not** restart (CLI 3.0.0; `pg_settings.pending_restart` stayed true for 6 minutes) - the
  restart came only from `PUT /v1/projects/<ref>/config/database/postgres` with `{"restart_database":
  true}` (2 s). Check `pg_postmaster_start_time()` and `pg_settings` after either command, and never
  restart while a catalog upload runs (`codex_builds` without `finalized_at`).
- Catalog lists as immutable files per build on R2 (`storage.md` → "Catalog lists (R2 per build)"); the
  database stays the fallback.

More RAM stays the lever that removes the cause (Micro has 1 GB, paid).

## Atomic run claims for public cron endpoints (`claim_run`)

Audit 2026-11-16. Edge functions with `verify_jwt = false` that pg_cron calls with the publishable key are open to
anyone, and a read-then-insert throttle lets N parallel POSTs all pass. `public.claim_run(p_name text, p_min_interval
interval) returns boolean` (migration `20261116100000_claim_run.sql`, pgTAP `claim_run.test.sql`) is ONE
`insert ... on conflict (mode) do update ... where last_run_at <= now - interval returning true` on the existing
`guard_runs` table: the first caller gets `true`, a concurrent one waits on the row lock, re-checks the committed row and
gets `false`. SECURITY DEFINER, `search_path = ''`, EXECUTE for `service_role` only. A claim expires by time alone, so a
crashed run blocks at most one interval. TS wrapper: `_shared/claim-run.ts` (`claimRun(db, name, minMs)`), **fails
closed** (rpc missing or erroring = nobody runs), so push the migration before deploying the functions — CI deploys
them on the merge, so a claim migration goes out BEFORE the merge. A throttled cron call answers 429 / `throttled`,
which monitoring counts as healthy: a missing rpc shows only as data that stops updating. A cron run that achieved
NOTHING answers 5xx (`_shared/job-result.ts`), a partial failure stays 200 with the details in the body. An operator retry inside a
claim goes through the privileged path (service key / admin), not by deleting `patch_teaser_tries`.

PostgREST now and then refuses a fresh token with `JWT issued at future` (clock difference inside Supabase, #560).
`_shared/clock-skew-retry.ts` (`retryClockSkew(() => query)`) repeats exactly that error after 2 s and 5 s; so far only
the `patch-teaser` sweep uses it, for its first table reads.

| Function | Claim name | Interval |
|---|---|---|
| `sc-events-sync` | `sc-events-sync` | 1 h (unsure items are re-asked on every run, so the interval bounds the forced AI spend) |
| `sc-event-sheet` (automatic mode only; targeted/backfill are privileged) | `sc-event-sheet:auto` | 10 min |
| `patch-teaser` sweep | `patch-teaser:sweep` (one Spectrum lookup), `patch-teaser:<version>` (one model call per version) | 5 min / 6 h |
| `translate-orchestrator` `sync_sources` by the public key (service key and admins bypass) | `translate-orchestrator:sync_sources` | 6 h |

Role checks in edge functions use `rpc('is_admin')` / `rpc('is_collaborator')` on the CALLER's client (they read
`auth.uid()` and honour `is_approved` / `suspended_at`), never `profiles.role`. Secrets compare with
`_shared/safe-equal.ts` (constant time); an unverified `role` claim in a JWT is never a credential.

## Protected admin accounts (`protected_admins`)

Threat model (admin_feedback #83): a **compromised admin account** must not be able to
lock the founders out. Before this, an admin could demote a founder via `set_user_role()`,
via a direct `UPDATE public.profiles SET role = …` (the blanket `profiles_admin_role_update`
policy from `00003` allows it, bypassing the last-admin guard), soft-lock them out with
`is_approved = false`, or delete them through the `delete-user` Edge Function.

Enforcement is **in the database** — a UI guard would be pointless against a stolen token:

| Layer | Object | Effect |
|---|---|---|
| 1 | FK `protected_admins.user_id → auth.users(id) ON DELETE RESTRICT` | GoTrue `admin.deleteUser()` on a protected account fails before any trigger runs |
| 2 | Trigger `profiles_protected_admin_guard` (BEFORE UPDATE OR DELETE, SECURITY DEFINER) | Rejects `role`/`is_approved`/`id` changes and deletes of protected accounts for **every** caller, service_role included |
| 3 | Trigger `profiles_role_write_guard` (BEFORE UPDATE, **SECURITY INVOKER** — it reads `current_user`) | Blocks direct `role`/`is_approved` writes from `authenticated`/`anon`; closes the old self-promotion hole in `profiles_self_update`. **Since `20260904020000` it also freezes `suspended_at`/`suspended_until`/`suspension_reason`** — `profiles_self_update` has no column list, so without that a suspended account would clear its own suspension with one `PATCH /rest/v1/profiles?id=eq.<self>`. **Any new privilege-relevant column on `profiles` must be added to this guard**, or the self-update policy hands it to the user |

The protected set is data, not a hardcoded string: rows in `public.protected_admins`,
seeded by matching `auth.users.email` against **two exact addresses** (the two founder
accounts). Address identity is the key on purpose: display names and handles are
user-editable, so a fuzzy predicate could protect the wrong account (a second admin
shares one founder's family name) or silently none. The migration **aborts** if either
account has no profile — the seed is never half-applied.

The addresses themselves are **not in the repo**: the predicate compares
`encode(sha256(convert_to(lower(email),'UTF8')),'hex')` against two digest constants
(core PostgreSQL, no pgcrypto). The repo is public, so a literal address here is a
personal address published and scraped for good — feedback #83, 2026-08-07. It is
anti-scraping, not secrecy: a digest confirms an address you already guessed, and it
cannot un-publish what older revisions already wrote into the git history.
`npm run check:emails` (also part of `prebuild`) fails the build if a new personal
address is added — that is the durable half of the fix. To resolve or rotate a digest:
`node -e "console.log(require('crypto').createHash('sha256').update('<addr>'.toLowerCase()).digest('hex'))"`.
**Legitimate removal** (the only way through) needs the service key:

```sql
select public.unprotect_admin('<uuid>');   -- service_role only, EXECUTE revoked from authenticated
-- … now demote/delete normally …
select public.protect_admin('<uuid>', 'founder');
```

`list_users_for_admin()` projects a `protected boolean`; the admin table renders a
"Geschützt/Protected" badge and disables the role + delete buttons for those rows
(`src/app/admin/admin-protection.ts`).

**E-mail confirmation is NOT implemented.** The repo has no outbound transactional-mail
path — the only mail we send is GoTrue's built-in invite (`functions/invite-user`), whose
templates are auth-flow only, and `config.toml` configures no custom SMTP. Adding a provider
means a new secret, i.e. a separate decision. `public.protected_admin_removal_requests` is
the prepared seam (request row → signed link in a mail → confirmed token → `unprotect_admin`
+ delete); only `service_role` can advance a request's `status`.

## Edge Functions (`supabase/functions/`)

| Function | Purpose | `verify_jwt` |
|---|---|---|
| `fetch-verse-news` | Proxies `api.star-citizen.wiki` Comm-Link + RSI status RSS into a single `VerseFeed` JSON. Also **server-side caches** each news image into the public `news-images` bucket (service-role download w/ RSI `Referer`, re-encoded variant ladder, `verse_image_cache` index, ≤4 new images/request, processed sequentially) and rewrites the urls — fixes broken hotlinked RSI CDN thumbnails. | `false` |
| `concept-page` | Hosts interactive concept pages (admin feedback #224). `POST /ticket` (admin JWT → 12-h HMAC ticket, keyed with the service-role key, bound to one concept id) and, behind the ticket, `GET /:id` (the stored html with an injected fetch shim) plus the concept engine's bridge protocol (`/decisions`, `/reload`, `/heartbeat`, `/draft`; `/attachments` → 501). The ticket also carries the minting admin's uid; a real submit (`POST /decisions`, `submitted: true`) is echoed into the topic's thread as a HUMAN `admin_feedback_messages` row (`is_system=false`, `author_id=<uid>`, body from `echo.ts`) so the routine's queue picks the topic up — replays (same `submission_id` / identical payload) are skipped. Serves the document with `frame-ancestors <app origins>`, `no-store`, `noindex`. Reads/writes `concept_pages` with the service role. | `false` (iframe navigation cannot carry headers; auth is the ticket) |
| `ship-link` | Write authority for user-supplied RSI pledge links (`set`/`remove` own, admin `promote`/`unpromote` global). Enforces the URL allowlist server-side + a per-user rate limit (20 writes / 5 min, in-isolate) + a hard ceiling of 500 links per user. Uses **no service-role key** — it writes through the caller's own client so RLS still applies. | `true` |

The table lists a few only; `supabase/config.toml` holds every function's `verify_jwt`. CI deploys on merge (`edge-functions-deploy.yml`).

## News-image storage (`news-images` bucket)

The free plan gives **1 GB of storage in total**, and this bucket was 809 MB of it
(496 objects) before 2026-07-27 — the single biggest quota risk in the project.
Two causes, both fixed:

1. Every source was written **twice**, as `<hash>/post.<ext>` and
   `<hash>/cover.<ext>`, and for most sources both downloads returned the *same*
   file → a byte-identical twin of everything.
2. The bytes were stored **verbatim at RSI resolution** — PNGs up to 9.2 MB, 8K
   originals — to serve tiles that render at ~320 CSS px.

**Current scheme.** `<hash>/w<width>.<ext>`, one object per real pixel width,
re-encoded (JPEG, or PNG when the source has real alpha), `cache-control:
max-age=31536000, immutable`. The ladder is
`[400, 800].filter(w => w < top).concat(top)` where `top` = source width capped at
1600 — so the *whole ladder is derivable from the top url alone*, which is the one
the feed returns. `w0` is the reserved "single object, unknown width" case for a
source we cannot decode.

- Sizing/quality/naming: `supabase/functions/fetch-verse-news/image-variants.ts`
  (shared, pure). Codec bindings: `image-codecs.ts` (Deno) and
  `scripts/lib/node-image-codecs.mjs` (Node) — both jpeg-js + pngjs, pure JS.
- Client side: `src/app/news/news-image-variants.ts` mirrors the ladder constants
  and builds the truthful `srcset`. Change one → change both (a spec pins it).
- **WebP/AVIF output was rejected on purpose**: no lightweight pure-JS encoder
  exists, and a wasm codec in a request-scoped function that serves the whole news
  page is a bad trade for the last ~35 %. The order-of-magnitude win is resizing +
  de-duplication. WebP *sources* are consequently undecodable for us and end up as
  a single `w0` passthrough.

**Backfill:** `npm run news:compact` (`scripts/news-image-compact.mjs`). Dry run by
default; `--apply` writes. Needs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` from
the environment. Idempotent and resumable — it recomputes the plan from bucket + DB
state, never deletes before verifying the replacement exists, and refuses to delete
anything the surviving `verse_image_cache` row still references. `--prune-orphans`
additionally removes objects with no cache row (only when older than `--orphan-age`
hours, default 24, because live ingest uploads objects seconds before it writes the
row).

## Per-account state in root services

A root service outlives a sign-out, and the account can change without one (phone hand-off, another tab). Whatever
it holds per account registers `accountScope(clear)` (`src/app/core/account-scope.ts`): `clear` runs when the account
is left, `capture()` before a request tells afterwards whether the answer still belongs to the signed-in account.
"Not empty" must never mean "loaded" across accounts. A session that ends elsewhere sends gated pages to the login
(`src/app/auth/session-end.service.ts`); `AuthService.signOut()` always ends the session on the device, also offline.
Recent searches and opened pages in localStorage go the same way (`src/app/core/recent-history.service.ts`): a new
"recent" key joins its list, saved work never does.

## MCP access

Use the no-OAuth shared MCP `mcp__10628b5d-14d2-4872-a01b-5c41055eb300__*`. Tools used in this project:

- `list_projects`, `get_project_url`, `get_publishable_keys`
- `apply_migration` — DDL
- `execute_sql` — data + introspection only (NOT DDL)
- `deploy_edge_function` — edge-function deploys
- `get_logs(service=...)` — debug runtime issues
- `get_advisors(type=security|performance)` — automated lint

### Project-scoped MCP (`.mcp.json`) — PAT header, no OAuth

The repo's own `supabase` server in `.mcp.json` sends `Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-}`.
`mcp.supabase.com` accepts the CLI personal access token there (verified 2026-09-14: `initialize` → 200
with the PAT, 401 without), so no OAuth round-trip is needed — the OAuth flow ended in "Unauthorized" for
this project on 2026-09-13, and a non-interactive scheduled-task session cannot run it anyway.

- The variable is a **user-level Windows env var** holding the same token as Credential Manager
  `Supabase CLI:supabase` (set once via `[Environment]::SetEnvironmentVariable(..., 'User')` from that
  entry — never paste the token on a command line). Claude Desktop must be restarted after setting it,
  or its scheduled-task sessions keep the old environment.
- Missing variable → `claude mcp get supabase` says "Failed to connect" (not "needs authentication");
  the feedback routine then falls back to `node scripts/routine-gate.mjs sql`, which reads the same
  token from Credential Manager.
- `.mcp.json` still needs the one-time project approval per checkout path
  (`.claude/settings.local.json` → `enabledMcpjsonServers: ["supabase"]`; done for the primary checkout).

## What MCP does NOT give us

- **Auth provider config** (toggling Google, SMTP, email confirmation, redirect URLs, auth hooks). Dashboard: <https://supabase.com/dashboard/project/hcnqhvzlavdycidqyaai/auth/providers>, or the Management API with the CLI token (`GET` / `PATCH https://api.supabase.com/v1/projects/hcnqhvzlavdycidqyaai/config/auth`; read it before you change it, and never print the secret fields).
- **Setting edge-function secrets.** Dashboard or `npx supabase secrets set KEY=value --project-ref hcnqhvzlavdycidqyaai`.
  `ingest-telemetry` REQUIRES `TELEMETRY_HMAC_KEY` and `TELEMETRY_HASH_SALT` — without them it answers every request `503 server_misconfigured` (no dev fallback since plan D01, AUD-114; only a local stack opts in with `TELEMETRY_DEV=1` in `supabase/functions/.env`). The uploader's tag build bakes the matching GitHub secret `SC_TELEMETRY_HMAC_KEY` and fails without it.

## Deployment checklist (after merging to main)

1. Frontend: pushed to main → Vercel auto-deploys.
2. Migration changes: `npm run db:push` against cloud (starts a user-data backup first, `docs/backup.md`; `-- --no-backup` skips it) (or `apply_migration` via MCP for one-off DDL).
3. Edge-function changes: `npm run functions:deploy` (or `deploy_edge_function` via MCP).
4. Auth provider / secrets changes: dashboard, manual.

## Alpha-phase data policy

The app is in alpha until `appPhase` in `src/environments/environment*.ts` flips to `beta`. Migrations are allowed to drop legacy data, **except** anything in `auth.users` and `public.profiles`. Always document drops in the migration comment.

## HQ sync contract

Personal ("HQ") data will sync with the VC desktop app. Since
`20261009090000_hq_sync_contract.sql` the personal tables
`hangar_ships`, `hangar_ship_configs` and `hangar_role_loadouts` carry:

- `updated_at timestamptz not null default now()` — bumped by the
  `BEFORE UPDATE` trigger `public.set_updated_at()` (the sync cursor).
- `deleted_at timestamptz null` — soft-delete tombstone; a non-null value
  means "gone". Nothing writes it yet (deletes are still hard deletes),
  so `src/app/hangar/hangar.service.ts` does not filter on it — that keeps
  the client deployable before the migration is applied. The PR that
  starts soft-deleting adds `.is('deleted_at', null)` to every read in
  the same change.

Rule: **every new personal table** (Nachschub, Einsätze, …) ships with both
columns plus the trigger from its first migration. RLS stays self-only CRUD.
The web client still hard-deletes; before switching to soft delete, make
the unique keys `hangar_ships_user_ship_key` and
`hangar_ship_configs_one_active` partial on `deleted_at is null`.

## Verse hub

`20261009100000_verse_hub.sql` and `20261009120000_verse_suggestions.sql`
back the `/verse` tab (briefing, Patch News, gallery, star map). Nothing is
dropped.

- Own-row tables (RLS `auth.uid() = user_id`): `verse_seen`,
  `patch_readiness`, `patch_prediction` (insert-only, one vote per patch),
  `verse_star_progress` (no direct writes — stars are earned only through
  the SECURITY DEFINER RPC `verse_earn_star`, validated against
  `verse_star_pool`; the comet star is set by the `patch_prediction`
  trigger).
- Public-read tables: `verse_constellations` (written only by
  `ingest-catalog` with the service role; the Data Uploader precomputes
  7 points per hull; locked per patch line: the first pick stays, later
  builds of the same patch insert with `on conflict do nothing`; lines with
  no upload of their own and the announced next line get the same rule's pick
  through `verse_constellation_fill()`, which the client calls once per
  session before the explorer load), `verse_pins` (admin write), `verse_suggestions`
  (Kartograph rank inserts, admin promotes via `verse_promote_suggestion`).
- Read RPCs: `verse_digest()` (anon + authenticated, must stay inside the
  anon 3 s budget), `verse_explorer_state()`, `patch_prediction_median()`
  (only after the caller's own vote), `verse_community_stars()`,
  `verse_kartograph_rank()`.
- pgTAP: `supabase/tests/database/verse_hub_rls.test.sql`.

## Egress quota (free plan, incident 2026-11-30)

The org ran to 11.26 GB of 5.5 GB egress in one cycle (mail of 2026-11-30, Fair Use restriction
announced for 2026-12-03). Measured from the logs (`/v1/projects/<ref>/analytics/endpoints/logs`,
ClickHouse SQL on the unified `logs` table, `source = 'edge_logs'` / `'function_edge_logs'`):
storage is negligible (big assets live on R2), human traffic is small, and **Claude's own headless
browsers** (`HeadlessChrome/158.0.8127.18`) made up to 80 % of all API requests (51 718 of 63 719 on
2026-11-29): each fresh profile reloads ~25 tables plus the cacheable edge functions on every page.
`scripts/lib/agent-supabase-guard.cjs` therefore keeps every table read 60 s per user (dropped at that
user's next write) and every edge-function GET for its own `public, max-age`. Logs on the free plan
reach back about 7 days; the per-day egress chart is only in the dashboard (Org → Usage).

### Weekly limits watch (measured numbers)

Recorded by the weekly limits-watch run so the next run can compare. Cycle = the org's billing
cycle (9th to 9th, 31 days for Dec 2026); "projected" = used / days elapsed × days in cycle.

| Date | Days in | Egress (5 GB) | Log ingestion (1 GB) | DB size sc-companion (0.5 GB) | DB Hatchit | Storage (1 GB) | Fn invocations (500k) | MAU |
|------|---------|---------------|----------------------|-------------------------------|-----------|----------------|-----------------------|-----|
| 2026-12-14 | 5.5 / 31 | 0.375 GB → 2.1 GB (42 %) | 0.101 GB → 0.57 GB (57 %) | 377 MB (75 %, flat: no new `codex_payloads` since 2026-11-16) | 35 MB | 0.023 GB | 3 425 → 19 k | 4 |
| 2026-12-21 | 12.6 / 31 | 1.131 GB → 2.78 GB (56 %; +56 % a day vs last week) | 0.367 GB → 0.90 GB (90 %) | **508 MB dashboard / 494 MB `pg_database_size` (over quota)** | 44 MB | 0.05 GB | 22 353 → 55 k | 4 |
| 2026-12-28 | 19.8 / 31 | **not read** (dashboard signed out); 4 246 API requests in 24 h, no large reads; if the week ran at ≤ 40 MB a day: ≤ 1.4 GB → ≤ 1.9 GB (38 %) | **estimate** 0.53 GB → 0.79 GB (79 %): 21.5 MB + ~2 MB (Hatchit) in the last 24 h, down from 37 MB a day last week | 371 MB (74 %, prune ran again after #1474) | 32 MB | not read | est. ~24.7 k → ~28 k (324 in 24 h) | not read |

2026-12-28 findings (no threshold crossed, nothing shipped but these numbers):

- The dashboard session in Chrome was signed out, and the Management API token is refused by the
  dashboard's usage endpoint (`/platform/organizations/<id>/usage`: 401 "Unsupported access token"),
  so egress, storage and MAU are not measured this week. The logs API returned only the last ~24 h,
  and an interval longer than 24 h returns an empty result: query day by day.
- Database back under quota: `codex-build-retention` succeeds again, `codex_payloads` 146 MB,
  `codex_items_rows` 49 MB, `net._http_response` 13 MB. All 40 cron jobs succeeded on their last run.
- Log bytes of the last 24 h (`sum(length(event_message)) + sum(length(toJSONString(log_attributes)))`):
  edge_logs 16.9 MB (4 246 rows, ~4 KB each), postgres_logs 3.7 MB, function logs 1.2 MB.
- **Idle translator tick = about a quarter of the log volume.** `translate-orchestrator-tick`
  (every 10 min, ungated) made 144 runs with no open job or pass and still sent 8 PostgREST calls
  each (`claim_run`, settings, two `translation_jobs` lists, passes, languages, `lock_claim`,
  `lock_release`): ~1 150 edge rows + 145 function rows ≈ 5 MB a day ≈ 0.16 GB a cycle (16 % of the
  log quota). It cannot simply take the fast lane's `translation_work_pending()` gate: the
  10-minute tick also polls waiting batches (`submitted`/`probe`, `judge`, `running`) and resumes
  learning batches per approved language (`resumeLearning`, `_machine.ts` `tickAll`). A gate needs a
  predicate that also knows those two; not built in this run (no threshold crossed).
  Built 2026-12-29 on the owner's order: migration `20261229090000_translation_tick_gate.sql` adds
  `translation_tick_due()` (open job that is not paused, sweep, open pass, or the first 10 minutes of
  an hour for the learning batches whose state is in R2) as the cron's gate: 24 idle runs a day
  instead of 144. Production was idle when checked (0 open jobs, 0 passes, 144 tick runs in 24 h).
  Next watch: compare the edge_logs rows of `Deno/` clients (1 987 in 24 h before the gate).
- 2026-12-29: the dashboard was still signed out in the connected Chrome, egress stays unread.
- The only burst (1 394 requests, 11:13–11:28 UTC) was one Android phone browsing ship loadouts:
  `class_name=eq.` / `in.(…)` lookups, small.
- Vercel Hobby (30 days, `npx vercel billing usage`): fast data transfer 3.43 of 100 GB, CDN
  requests 110 k of 1 M, function invocations 9.7 k, active CPU 0.35 of 4 h. GitHub Actions: public
  repo, net $0 (790 runs since 2026-12-21, 650 the week before).

2026-12-21 findings:

- **Database over 0.5 GB.** Patch 5.0.0 (build 13468618) landed 2026-12-19: +8 646 `codex_payloads`
  (31 MB of jsonb, 146 MB with TOAST and index now) and a fourth build's `*_rows`. Retention 3 should
  have pruned build 12913470 (4.10.2), but `codex-build-retention` **failed on 2026-12-20 and 12-21**:
  its two `translation_jobs` both booked a ledger row with ref `main:0`; `on delete set null` detached
  both into `(null, 'main:0')` and `translation_ledger_ref_uniq` aborted the whole prune. Fix:
  migration `20261221140000_translation_ledger_detach_unique_ref.sql` (BEFORE DELETE trigger on
  `translation_jobs` suffixes the ref with the job id; spend kept). Dry-run in a rolled-back
  production transaction: refs became `…#job:<id>`, sum of usd unchanged.
- **Staging not emptied.** `codex_locale_strings` still holds all 308 201 rows (71 MB) of build
  13468618 although every one of its 11 languages has an R2 index with the same `count`. The
  paged delete after the verified publish did not run or failed; the 2026-12-19 function logs are
  gone (logs reach back ~24 h), so the cause is not proven. Redo: `locale_publish` with
  `delete_source: true` for the build.
- `net._http_response`: 33 MB on disk for 45 live rows (bloat, last autovacuum 2026-11-19).
- Egress per day (dashboard): 17 Dec 83 MB (Storage 42), 19 Dec 219 MB (PostgREST 126, Storage 78),
  20 Dec 261 MB (PostgREST 172, Storage 64, Auth 18.5), 21 Dec ~0 by noon. Log ingestion 19 Dec
  71 MB, 20 Dec 97 MB, other days 10–30 MB; the last 24 h carry ~17 MB of logs. Both spikes are the
  5.0.0 release days; paths cannot be attributed any more (logs rotated). Next patch: run the
  limits watch within 24 h of the ingest.
- Vercel Hobby (30 days): fast data transfer 3.03 of 100 GB, CDN requests 103 k, function
  invocations 6.1 k, active CPU 24 min. GitHub Actions: repo public, minutes free (650 runs since
  2026-12-14).

Egress per day, 2026-12-09..13 (dashboard tooltip, PostgREST share in brackets): 37 (34) · 44 (40) ·
36 (34) · 82 (67) · 150 (129) MB; 2026-12-14 was back at ~15 MB by noon. Evidence from the logs
(only ~24 h retained by then, 2026-12-13 13:00 → 2026-12-14 13:00 UTC), rows shipped per path,
response size measured on the table:

- `translate-orchestrator` (Deno) reads the whole German glossary (`translation_glossary`
  `select=*`, 2 236 rows × ~270 B ≈ 600 KB) on every run that has work: 6 runs an hour on
  2026-12-13 13–19 h, 33 in the 04 h batch on 2026-12-14. Work-driven (the revision run of #1365),
  so not changed; first suspect when a translation campaign runs.
- `fetch-verse-news` (Deno, every 30 min) read the newest 120 `verse_wallpapers` rows WITH their
  ~7 KB `thumb` signature on every crawl (~450 KB, ~22 MB a day ≈ 0.67 GB a cycle) for a regroup
  that almost never runs. Fixed 2026-12-14: `variant-window.ts` reads the window without `thumb`
  and fetches thumbnails only when a regroup is due (~30 KB a crawl).
- CI (`web-ci` mobile gate, `HeadlessChrome/158.0.0.0` on X11 from Microsoft/Amazon IPs) made
  ~3 600 of 13 800 requests on 2026-12-13 (48–50 runs a day on 12/13 Dec against ~4–16 before),
  but its reads are tiny (`codex_builds` 2.3 KB, `p4k_bundles_public_stats`, `patch_teasers`):
  a request-count problem, not an egress one.
- Vercel Hobby (rolling 30 days): CDN requests 10 %, active CPU 10 %, fast data transfer 2.4 of
  100 GB. GitHub Actions: the repo is public, so minutes are free (2 855 min in Dec, net $0).


## Guards around the database (2026-12-25)

- **Replay + pgTAP on every PR with SQL** (`web-ci.yml` job `database`): all migrations from an empty database, then
  `supabase/tests`. Locally: `supabase db start`, `npm run db:test`. A migration must therefore not require rows that only
  production has; guard such a check with `exists (select 1 from auth.users)`.
- **Function deploy waits for migrations**: `scripts/check-applied-migrations.mjs` compares the repo with the live ledger
  and stops the deploy when a recent one is missing. Emergency exit: input `skip_migration_check`.
- **New SECURITY DEFINER function = `revoke … from public, anon`** next to the grant. `grant … to authenticated` alone
  leaves it open to signed-out callers (PUBLIC holds EXECUTE by default).
- **A policy never reads its own table** (42P17 on every write); count through a SECURITY DEFINER helper.
- `db_health()` (service role only) feeds `service-health`: size from 400 MB, SQL jobs whose last run failed, live builds
  without published texts or lists. One board item per finding, repeated at most daily (`guard_runs`, mode `finding:<ref>`).
  Missing lists are first published again, once per build (`guard_runs`, mode `lists-retry:<build>`; `checkPublished` in
  `_shared/db-health.ts`); lists still missing an hour later are reported (#551).
