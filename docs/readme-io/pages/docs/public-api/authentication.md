---
title: Authentication
excerpt: Bearer tokens, scopes, and the token lifecycle — how Verse Companion authorises API calls.
---

The Verse Companion Public API uses **bearer tokens**. There is no OAuth flow and
no API-key query parameter — a token always travels in the `Authorization`
header.

```
Authorization: Bearer scc_live_<32 chars>
```

## Token anatomy

| Property | Detail |
|---|---|
| Prefix | `scc_live_` |
| Length | prefix + 32 random characters |
| Storage | SHA-256 hash only — the plaintext is never persisted |
| Visibility | shown **once**, at creation |
| Owner | the admin user who created it — the token stops working if that user loses the admin role or is suspended |
| Lifetime | 7, 30, 90 (default) or 365 days, or no expiry as an explicit choice |
| Scopes | fixed at creation; there is no route that widens a token |

Because only the hash is stored, Verse Companion physically cannot show you a
token again. Treat the value like a password: keep it server-side, never commit
it, never ship it in a browser bundle.

Listings show a short **prefix** (`scc_live_8aF3kP9q…`) so you can tell tokens
apart without ever revealing the secret.

## Creating a token

1. Sign in to [Verse Companion](https://versecompanion-alpha.vercel.app) with an account
   that has the `admin` role.
2. Open the profile (avatar) menu in the top right and pick **Integrations** —
   or go straight to
   [`/admin/api-tokens`](https://versecompanion-alpha.vercel.app/admin/api-tokens).
3. Pick a **template** or tick single scopes per category (nothing is ticked by
   default), give the token a descriptive name (`fleetview-bot`,
   `grafana-scrape`, …; a template fills one in) and choose its **lifetime**.
4. Copy the plaintext immediately — it disappears on reload.

The same operation is available over HTTP for automation, but it is
**session-authenticated**: it takes your Supabase session JWT, not an API
token, and the caller must be an admin.

```bash
curl -X POST \
  -H "Authorization: Bearer <supabase-session-jwt>" \
  -H "Content-Type: application/json" \
  -d '{"name":"fleetview-bot","scopes":["news:read","patch:read"],"expires_in_days":90}' \
  "https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api/v1/tokens"
```

The `201` response contains `data.plaintext` — the only time you will ever see it.

At least one scope is required, and every scope must be known: an empty or
misspelled list is rejected with `invalid_scopes` rather than silently creating
a powerless token.

`expires_in_days` takes `7`, `30`, `90`, `365` or `null` (no expiry). Leave it
out and the token lives 90 days; any other value is rejected with
`invalid_expiry`.

## Scopes and categories

Scopes are checked per request. A token missing the required scope gets `403`,
not `401` — the credential was valid, the permission was not. Every scope is
read-only; the API has no write route for API tokens.

| Category | Scope | Endpoint | Data |
|---|---|---|---|
| Game data (Codex) | `ships:read` | `GET /v1/ships` | ships with their stats |
| Game data (Codex) | `components:read` | `GET /v1/components` | ship components |
| Game data (Codex) | `keybinds:read` | `GET /v1/keybinds` | default input actions + curated categories |
| Verse & patches | `patch:read` | `GET /v1/patch` | current LIVE / PTU / EPTU versions |
| Verse & patches | `news:read` | `GET /v1/news` | Comm-Links, patch notes, videos |
| — | *(none)* | `GET /v1/whoami` | the calling token itself |

There is no scope for personal data (hangar, loadouts) yet: the API does not
serve it. A scope appears here only once a route serves its data.

### Templates

The create dialog offers prefills for the common jobs. Each is the narrowest
set for its job and can be adjusted before creating:

| Template | Scopes | Lifetime |
|---|---|---|
| Public Codex data only | `ships:read`, `components:read`, `keybinds:read` | 90 days |
| Patch & news monitor | `patch:read`, `news:read` | 90 days |
| Read everything | all five read scopes, listed one by one | 30 days |

Grant the narrowest set that does the job. A dashboard that only renders the
current patch version needs `patch:read` and nothing else.

### The `*:read` wildcard

Tokens created before December 2026 may carry `*:read`. It is still honoured,
but no longer issued: a wildcard silently widens to every read route added
later. "Read everything" now lists today's scopes explicitly. `admin:tokens`
is no longer issued either — token management always needs a session JWT.

## Checking a token

`GET /v1/whoami` needs a valid token and no scope. It returns what the token
may do and when it stops working — never the secret or its hash:

```json
{
  "data": {
    "name": "fleetview-bot",
    "prefix": "scc_live_8aF3kP9q",
    "scopes": ["news:read", "patch:read"],
    "created_at": "2026-12-19T10:00:00Z",
    "expires_at": "2027-03-19T10:00:00Z"
  }
}
```

Poll it from a deploy check to rotate the token before `expires_at`.

## Listing and revoking

```bash
# list (metadata only — never plaintext)
curl -H "Authorization: Bearer <supabase-session-jwt>" \
  "https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api/v1/tokens"

# revoke
curl -X DELETE -H "Authorization: Bearer <supabase-session-jwt>" \
  "https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api/v1/tokens/<id>"
```

Revocation takes effect on the next request — there is no cached grace window.
It is a soft delete: the row is stamped with `revoked_at` and then filtered out
of the listing, so the token is gone from your view but the record survives.
Revoking an already-revoked or foreign token returns `404 not_found`.

Token names are unique per owner, revoked tokens included; reusing one returns
`409 duplicate_name`.

## Expiry and rotation

An expired token gets `401 token_expired` on every route. It stays in your list
(marked expired) until you revoke it, so you can tell which client broke.
Rotate without downtime: create the successor, deploy it, then revoke the old
token.

## Security model

| Measure | How |
|---|---|
| Secret at rest | only `sha256(plaintext)` is stored; the plaintext exists once, in the `201` response |
| Entropy | 24 random bytes from the Web Crypto CSPRNG, base62, 32 characters |
| Identification | the 17-character prefix in listings and `/v1/whoami` |
| Least privilege | read-only scopes, nothing ticked by default, scopes fixed at creation |
| Lifetime | 90 days by default; `401 token_expired` afterwards |
| Owner binding | a token stops working when its owner is no longer an admin or is suspended |
| Revocation | immediate, no cache window |
| Abuse limits | per-token sliding-window rate limit — see [Rate Limits](doc:rate-limits) |
| Transport | HTTPS only; browser origins are restricted (`403 forbidden_origin`) — call from a server |
| Errors | database details never reach the client; failures return a stable `code` |

If a token leaks, revoke it first, then create a new one. Never put a token in
a URL, a browser bundle or a public repository.

## Public endpoints

Two routes need no credential at all:

- `GET /openapi.json` — the OpenAPI 3.1 description
- `GET /docs` — the rendered reference UI

They are deliberately open so that API explorers and AI tooling can discover
the surface without provisioning a token first.
