# Test account — signed-in browsers for Claude

Almost every route sits behind `authGuard` + `approvedGuard`, so a signed-out
browser proves nothing beyond `/login` and `/about`. This is how Claude gets a
signed-in browser, locally and live, without ever touching a password.

## Why it is built this way

- **Claude never types a password and never creates an account** — a hard rule
  on the model's side, not something a prompt can lift. The account is created
  and its password stored by the admin; only scripts read it.
- **The admin's own session cannot be shared.** Supabase rotates the refresh
  token on every refresh and, when a rotated token is presented again, revokes
  the whole session family. Two browsers holding one copied session log each
  other out — the admin included — within the hour.
- **Playwright's default profile is per worktree.** The Playwright MCP keeps one
  persistent profile per working directory
  (`%LOCALAPPDATA%\ms-playwright-mcp\mcp-chrome-<sha256(cwd)[0:7]>`), so every new
  worktree started signed out — dozens of those directories piled up.

## How it works

`.claude/settings.json` → `env`:

| Variable | Value | Effect |
|---|---|---|
| `PLAYWRIGHT_MCP_INIT_PAGE` | `scripts/playwright/test-session.cjs` | Node module Playwright runs for every new tab, resolved against the session's cwd |
| `PLAYWRIGHT_MCP_ISOLATED` | `true` | in-memory profile per launch: no session on disk, parallel sessions never share a profile |

Verified 2026-09-25 with a headless `claude -p` session: settings `env` reaches
the plugin's Playwright MCP server, and the relative path resolves in the
checkout. The server reads it at startup, so a change takes effect with the
**next** session.

Per browser context the init page reads the credential once (~1 s for the
Credential Manager), then:

1. adds an init script that, on an app origin with no `sc.auth` yet, fetches
   `/__sc-test-session` **synchronously** — before any app script runs;
2. answers that path from a Playwright route (the request never reaches a server)
   with a session minted right then for that origin;
3. the init script writes `sc.auth` and — if nothing is stored — `sc.consent` =
   essential only (no banner over the page, no analytics from the test account).

Each origin gets its own session, and so does a new tab after a sign-out, so no
refresh token is ever shared. It is seeded once per tab: a tab that signs out
stays signed out.

App origins (`APP_ORIGIN_RULES` in `scripts/lib/test-account.cjs`):
`http://127.0.0.1|localhost` on ports 4200–4399, `https://versecompanion-alpha.vercel.app`,
`https://versecompanion-alpha-*.vercel.app` (previews) and the removed legacy hosts.

The route answers only a page of the **same** origin (403 otherwise).
Playwright adds `access-control-allow-origin` to every fulfilled response, so
without that check any site opened in the test browser could fetch the path
and read an admin session.

A second init script added from inside the route handler looks simpler, but
`addInitScript` deadlocks while a navigation request is held.

## One-time setup (admin)

1. `/admin` → **Registrieren**: enter the test email, role **admin** (decided
   2026-09-25 — admin sees every surface and can "view as" any lower role).
2. Create the user: Supabase Dashboard → Authentication → Users → **Add user** →
   email + password, **Auto Confirm User** on. `handle_new_user()` finds the
   allowlist row and approves the account with that role.
3. Store the credential (hidden password prompt, nothing lands in the repo):
   ```
   cmdkey /generic:sc-companion/test-account /user:<email> /pass
   ```
4. `npm run test-account` → `role admin · approved` and `✓ Ready`.

Other sources, first match wins: `SC_TEST_EMAIL`/`SC_TEST_PASSWORD`, then the
legacy `SC_GATE_EMAIL`/`SC_GATE_PASSWORD`, then the Credential Manager entry.
`npm run gate:mobile:auth` uses the same account.

## Rules for Claude

- **Never read `sc.auth`** (`browser_evaluate`, storage dumps) — the token stays
  out of the transcript.
- **It is an admin on production data.** `npm start` talks to the cloud project
  too, so "local" is live data. Deleting, suspending, replying to feedback,
  inviting or anything else irreversible or outward-facing needs the admin's
  explicit OK per action — like any other irreversible click.
- **Sign-out is global.** `AuthService.signOut()` uses Supabase's default scope,
  which revokes *every* session of the account: every parallel Claude browser
  drops at its next token refresh. Only test sign-out when asked; afterwards
  `browser_close` and navigate again for a fresh session.
- **Came up signed out?** Read `%TEMP%\sc-test-session.log` (`ready` / `skip` /
  `signed in` / `sign-in failed`), run `npm run test-account`, then
  `browser_close` and navigate again. A session that started before this was
  merged has no init page at all — the MCP read its env at startup.
- **The Desktop Browser pane is separate.** `mcp__Claude_Browser__*` keeps its own
  storage per origin and may be signed out on `localhost` / `127.0.0.1` (seen
  2026-11-06). The admin can sign in once on `versecompanion-alpha.vercel.app` there for
  pane checks on live. The devops browsertest gate still only recognises Playwright.
- **Never hand the admin a local URL to look at.** The local sign-in is the test
  account, for Claude's browsers only; the admin has no account there. "Sieh es dir
  an" means the live site after a ship, never `127.0.0.1:4200` or a dev port, also
  in a concept's try-it link. Say so instead of offering the link.
- **These browsers do not see every database answer fresh.** The init page also
  installs the Supabase guard (`scripts/lib/agent-supabase-guard.cjs`), signed in
  or not, because agent browsers were the largest load on the live instance
  (142 871 of 201 137 API requests on 2026-11-15, `supabase.md` → "The instance
  swaps"). Two effects:
  - Catalog reads of one build (`GET /rest/v1/codex_*?build_id=eq.<uuid>` except
    `codex_builds`, and `rpc/codex_facet_values`) are answered from
    `%TEMP%\sc-agent-catalog-cache`, shared by all of Claude's browsers on this
    machine, for up to 12 hours. A new build has a new id and a checkout with a
    newer migration gets its own cache, so both are read fresh on their own.
    **You changed catalog rows in place or a catalog view without a migration
    file and want to see it:** `node scripts/lib/agent-supabase-guard.cjs --clear`,
    or start the session with `SC_AGENT_SUPABASE_GUARD=off`.
  - Every other request to `/rest/v1/` passes through 2 slots shared by the same
    browsers and waits at most 6 s for one (a soft limit: after that it goes
    through, so a test never hangs on the queue). Never measure load times or request
    timing of the app through these browsers without `SC_AGENT_SUPABASE_GUARD=off`.
  `%TEMP%\sc-test-session.log` shows per context how many requests came from the
  cache (`guard: … requests, … from the catalog cache`). Measured on live
  (2026-11-19, five Codex pages): a browser with a warm cache sends 230 database
  requests instead of 451 and no catalog list read at all. A standalone script
  that calls the init page gets the guard too; one that builds its own context
  does not. The mobile gate drives Chrome over raw CDP and installs the same
  guard through the Fetch domain (`installSupabaseGuardCdp`, one `load` line per
  device in its output) — one `--auth` run was ~5 000 database requests and
  pushed anonymous reads into their 3 s timeout (2026-11-18).
- **Standalone script, no Playwright MCP in the session:** install `playwright-core`
  in the scratchpad, run the script from the repo root (the init page checks the
  cwd), `require('scripts/playwright/test-session.cjs')` and call it with `{ page }`.
  Verse, Codex/HQ and the page frame need no `sc.beta` any more (live since 2026-12-31);
  only an area still in beta does (`{"feedback":true}`). Give every context `setDefaultTimeout(15000)` and run the script
  under an outer limit (`timeout 300 node …`), without a buffering pipe such as `| cut`:
  Playwright's library default is NO action timeout, so one click on a missing or
  covered element waits forever, no completion notice ever comes and an autonomous
  run stands still (2026-11-06: almost two hours).

## Limits

- Vercel's Security Checkpoint may challenge an automated Chrome on live or on
  previews; then verify against a local dev server or `--base-url` build.
- Each browser launch adds a row to `auth.sessions` per origin it visits, and on
  the free plan sessions never time out. A few KB a day — if it ever shows in the
  DB budget (`storage.md`), prune stale ones:
  `delete from auth.sessions where user_id = '<test user id>' and coalesce(refreshed_at, updated_at) < now() - interval '1 day';`
