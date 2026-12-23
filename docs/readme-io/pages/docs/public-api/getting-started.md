---
title: Getting Started
excerpt: Make your first authenticated call against the Verse Companion Public API in under five minutes.
metadata:
  title: Verse Companion Public API — Getting Started
  description: Base URL, tokens, scopes and your first authenticated request against the read-only Verse Companion Public API.
---

The **Verse Companion Public API** gives you read-only access to Star Citizen Verse
data that Verse Companion already aggregates: patch versions, Verse News from
Comm-Link / Spectrum / YouTube, and (as the ingestion pipelines land) ships and
components.

New to the project itself? Start at
[What is Verse Companion?](doc:overview) instead.

> 🚧 **Alpha.** Verse Companion is in its alpha phase. Endpoints marked *stub*
> return an empty `data` array with an explanatory `meta.message` until their
> ingestion pipeline ships. The response envelope itself is stable.

## Base URL

```
https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api
```

Every path below is relative to that base — so `/v1/patch` is
`https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api/v1/patch`.

The machine-readable OpenAPI 3.1 description is public and needs no token:

```
GET https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api/openapi.json
```

## 1. Get a token

API tokens are issued from the Verse Companion **Integrations** page (profile menu
→ Integrations, i.e.
[`/admin/api-tokens`](https://versecompanion-alpha.vercel.app/admin/api-tokens)) by a
user with the `admin` role.

A token looks like `scc_live_<32 chars>`. It is **shown exactly once** at
creation — Verse Companion stores only a SHA-256 hash, so it cannot be recovered
later. Lost it? Revoke and create a new one.

Each token carries one or more **scopes**, grouped by the kind of data they
open, and a **lifetime** (90 days unless you pick another):

| Category | Scope | Grants |
|---|---|---|
| Game data (Codex) | `ships:read` | `GET /v1/ships` |
| Game data (Codex) | `components:read` | `GET /v1/components` |
| Game data (Codex) | `keybinds:read` | `GET /v1/keybinds` |
| Verse & patches | `patch:read` | `GET /v1/patch` |
| Verse & patches | `news:read` | `GET /v1/news` |

The create dialog offers templates for the common jobs ("Public Codex data
only", "Patch & news monitor", "Read everything") — see
[Authentication](doc:authentication). `GET /v1/whoami`
tells any valid token what it may do and when it expires.

Need prices, trade routes or other community data? Those are not served here —
see [Data Sources & Community APIs](doc:data-sources).

## 2. Make your first call

Send the token as a bearer credential:

```bash
curl -H "Authorization: Bearer scc_live_your_token_here" \
  "https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api/v1/patch"
```

```json
{
  "data": {
    "live": "4.8.0-LIVE.1825000",
    "ptu": null,
    "eptu": null
  },
  "meta": {
    "detected_at": { "live": "2026-07-24T06:11:03.000Z", "ptu": null, "eptu": null }
  }
}
```

Every successful response uses the same envelope: payload under `data`,
context under `meta`.

## 3. Read the rate-limit headers

Responses carry the current budget so you never have to guess:

```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 59
X-RateLimit-Reset: 1785000060
```

See [Rate Limits](doc:rate-limits) for the full contract.

## Next steps

- [Authentication](doc:authentication) — token lifecycle, scopes, revocation
- [Endpoints](doc:endpoints) — every route with parameters and response shapes
- [Errors](doc:errors) — the error envelope and what each code means
- [Recipes](doc:recipes) — copy-paste snippets for curl, JavaScript, and Python

---

*Verse Companion is a fan-made project and is **not affiliated with Cloud Imperium
Games or Roberts Space Industries**.*
