# Data Uploader — Release & Publish Pipeline

How a data-uploader binary actually reaches end-users. The encoding/Python
constraints live in `data-uploader-python.md`; this file is the SHIP path.

## What a release needs (all of these, or it is NOT "live")

A data-uploader release is not visible to users until ALL of:

1. **Merge to `main` + push tag `data-uploader-v<X.Y.Z>`** — triggers the
   `build-windows` job in `.github/workflows/data-uploader-build.yml`. Bump
   `data-uploader/package.json` (NOT the root web version); see the `ship`
   extension rule 5 (`.claude/skills/ship/SKILL.md`).
2. **Public mirror release** on `StarOrga/Verse-Companion-Binaries`
   exists AND is a **full release, not a prerelease**. A prerelease leaves the
   prior `v*.*.0` as "Latest", and GitHub `/releases/latest` + the download page
   skip prereleases → users keep seeing the old version. `ship_release`'s
   `prerelease: true` (a 0.x convention for the *private* source release) must
   NOT leak into the public mirror.
3. **`desktop_releases` row registered + `desktop_channels` alpha pointer set**
   in Supabase (`hcnqhvzlavdycidqyaai`). `desktop_releases` is an immutable build
   catalog; `desktop_channels` (alpha/beta/stable → release_id) decides which
   build each ring serves. A new uploader release defaults to the **alpha** ring;
   promotion to beta/stable is a deliberate later step via the
   `/admin/desktop-releases` panel or `promote_desktop_channel(version, channel)`.
   **CI registers the row itself** (since 2026-11-29): the step "Register in
   Supabase" runs `scripts/register-desktop-release.mjs` after the mirror guards
   and the "mirror serves THIS build" check, with the repo secrets
   `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, then runs
   `verify-uploader-release.mjs` with the run's own token. The release token is
   generated in the run and never leaves it — there is no `release-token`
   artefact and no SQL to paste. A "Require Supabase registration secrets"
   preflight fails the run before building when a secret is missing. The script
   refuses a `(product, version)` that already has a row and rolls back an
   inserted row when the alpha pointer cannot be set. **Only alpha** is pointed;
   promotion to beta/stable stays the separate step below. Secrets (user sets
   them once): `gh secret set SUPABASE_URL -R StarOrga/Verse-Companion-Web` and
   `gh secret set SUPABASE_SERVICE_ROLE_KEY -R StarOrga/Verse-Companion-Web`.
   The row needs `release_token` (the baked UUID) +
   `platforms` (`win-x64-setup` / `win-x64-portable`: `url`, `kind`, `sha512`,
   `size_bytes`). The hand-written equivalent (manual fallback, below) is this
   CTE — insert the build and point alpha at it in one statement:

       WITH new_rel AS (
         INSERT INTO public.desktop_releases (version, release_token, platforms, notes)
         VALUES (...) RETURNING id
       )
       INSERT INTO public.desktop_channels (product, channel, release_id)
       SELECT 'uploader', 'alpha', id FROM new_rel
       ON CONFLICT (product, channel) DO UPDATE
         SET release_id = EXCLUDED.release_id, updated_at = now();

   `desktop_channels` is keyed **`(product, channel)`** since 2026-07-26 (Starscape
   got its own rings). Naming `product` in the conflict target is not optional: the
   old single-column constraint is gone, so `ON CONFLICT (channel)` now errors out.

   The `/desktop` web page AND the in-app updater resolve the release through the
   channel pointer (role-clamped: admin→alpha, collaborator→beta, viewer→stable),
   NOT GitHub directly — without the row + pointer the page shows the previous
   version even when the GitHub release is correct.

## One build per version — register after the run is green

2026-11-21: `0.84.3` was built twice. A `workflow_dispatch` on main (run
44906122737, token `268abf3e…`) built, tagged and mirrored it; the tag it created
then also ran as a tag push (run 44907381433, token `dbef63fc…`), rebuilt the same
version with a NEW token and overwrote the mirror files at 13:21 UTC. The row was
registered at 13:11 from the second run's token artefact, which exists minutes
before that run's own upload. Installs that fetched the dispatch setup in between
were unknown to the feed (`401 invalid_or_revoked_release_token`) and could never
update again; the uploader showed the raw HttpError.

Fixes now in place:
- One concurrency group `data-uploader-release` for every release run (tag push
  and dispatch), no cancel: the second run of a version starts only after the
  first has finished, so its guards see the first one's tag and release. PR and
  main-push runs keep their per-ref group (a PR cancels its superseded run).
  Note GitHub keeps only ONE pending run per group — a third release run queued
  behind a pending one replaces it.
- "Refuse to overwrite another build of this version" (right before both
  publish steps): a dispatch whose tag appeared while it was building, or any
  run whose mirror release already has assets, fails instead of uploading. A
  half-uploaded mirror release is therefore never re-run over — bump
  `data-uploader/package.json` (or finish it by hand, see below).
- `release-guard` job: a tag whose source release already exists is not
  built again. A dispatch also refuses a version that is already on the mirror.
- "Verify the public mirror serves THIS build": the run fails when the mirror's
  `latest.yml` is not its own build — such a run must not be registered.
- Registration happens inside the run, after those guards, with that run's own
  token; the last step runs `node scripts/verify-uploader-release.mjs --version <v>
  --token <token>` (token accepted, ring serves the version, sha512 = mirror).
  A failed run therefore registers nothing. The mirror also gets `SHA256SUMS.txt`
  and `fail_on_unmatched_files: true` on both publish steps.
- A stuck build is rescued with a token-alias row (no platforms, never promoted):
  `0.84.3-dispatch` carries `268abf3e…`. The feed then serves the ring's current
  release to it.

## A CI-retry tag is not a new version — and "Error saving asset" is not the PAT

2026-09-17: `data-uploader-v0.30.0` failed at the public-mirror publish step
with a transient GitHub "Error saving asset"; the feedback run pushed
`data-uploader-v0.30.1` on the SAME source (no `data-uploader/package.json`
bump), which failed identically. The assets of both builds are named
`*-0.30.0-x64.exe` and `latest.yml` says `version: 0.30.0` — the binary
version, which is what the `desktop_releases` row must carry (the CI's
"Print catalog-register SQL" step reads it from the file name for that
reason). The mirror release lives under the retry tag, so the `url`s point at
`…/download/data-uploader-v0.30.1/data-uploader-setup-0.30.0-x64.exe`.
Recipe used to finish it by hand (~5 min, no rebuild): `gh run download <run>
-n release-token` for the UUID, `gh release download <tag> --repo …-Binaries
--pattern '*.exe'` + `sha512sum` (cross-check the setup hash against the
base64 `sha512:` in `latest.yml`), then the CTE from point 3 through
`node scripts/routine-gate.mjs sql --file <file.sql>` so the token never
enters a command line or a transcript. The feedback routine's loose-ends
sweep now lists an unregistered release (sweep check 5) so a run that dies
between mirror and row is caught by the next working run.

## BINARIES_RELEASE_TOKEN (cross-repo publish PAT)

The CI step "Publish to PUBLIC binaries-mirror" uses the `BINARIES_RELEASE_TOKEN`
secret — a fine-grained PAT with Contents:write on the binaries repo. The
**StarOrga org forbids fine-grained PATs with lifetime > 366 days** → a
"No expiration" or >1-year PAT 403s ("Resource not accessible by personal access
token"). Always create it with expiry **≤ 366 days**. Fine-grained PATs cannot
be edited after creation — regenerate to change the lifetime.

## Manual-mirror fallback (CI public-publish failed on the token)

The binary is also published to the private source-repo release (for
maintainers), so when the public mirror step fails, do NOT rebuild via CI —
mirror the already-built assets directly with admin `gh` auth (no PAT, no
~15-min rebuild):

    gh release download data-uploader-v<X.Y.Z> --repo StarOrga/Verse-Companion-Web --dir <tmp>
    gh release create   data-uploader-v<X.Y.Z> --repo StarOrga/Verse-Companion-Binaries \
        --latest  <tmp>/*.exe <tmp>/*.blockmap        # NOT --prerelease (see point 2)

Then register the release the same way as a normal ship — the `desktop_releases`
row + `desktop_channels` alpha pointer (the CTE in "What a release needs" point
3): the `sha512` + `size_bytes` come from the downloaded assets, the
`release_token` UUID cannot be recovered any more (CI no longer stores it): a build whose CI registration failed must be re-built (bump the version) - never register a hand-made token for already-built files.

## The `desktop_releases` row is the usual headless blocker (Supabase auth)

Points 1–2 (tag → CI build → GitHub release → public mirror) are doable with
`gh` alone. Point 3 (the `desktop_releases` row) needs Supabase **write**
access, and the **Supabase MCP is normally NOT authenticated in headless /
automated sessions** (it needs interactive OAuth). When it isn't:

- The build, GitHub release, and public mirror can all be green while `/desktop`
  still serves the old version — the row + its alpha channel pointer are the true
  "make it live" switch.
- Register it through an authenticated path instead: interactive Supabase MCP
  (`/mcp` in a terminal session), the Supabase SQL editor, or a linked
  `supabase` CLI / psql with the project connection. The `release_token` UUID
  cannot come from an artefact any more (see above); `sha512` / `size_bytes`
  from the built assets — so the row can only be written **after** the build.
- Until the row lands, report the release as "binary built + mirrored but NOT
  live", never as done. (Observed 2026-07-09 shipping uploader 0.13.0: Supabase
  MCP unauthenticated → row deferred; tag/build/mirror done, `/desktop` stale.)

## Verify live in Edge before declaring done

A green pipeline ≠ a visible release. The prerelease, `desktop_releases`, and
token gaps above all pass CI yet hide the version from users. So after any
release, verify the actual user-facing surfaces live in Edge (Claude-in-Chrome)
— not just that the merge/tag landed:

- `versecompanion-alpha.vercel.app/desktop` shows the new version + correct hashes and
  download links (the page is auth-gated → admin/collaborator session in Edge)
- GitHub `/releases/latest` on the binaries repo returns the new tag

This "verify the real surface before saying done" habit is the project instance
of a general ship practice — see upstream FEAT in `Jerry0022/dotclaude`.
