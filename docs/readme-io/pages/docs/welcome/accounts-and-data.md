---
title: Accounts & data
excerpt: Invite-only sign-up, what is public without an account, what is stored about you, and how to delete it.
---

Verse Companion is deliberately small on data. This page summarises what an
account gets you and what the project keeps. The binding version is the
[privacy policy](https://versecompanion-alpha.vercel.app/legal/privacy) in the app.

## Public vs. account-only

| Surface | Signed out | Signed in |
|---|---|---|
| About, legal pages, shared loadout links | ✅ | ✅ |
| Verse News, Starscape, Codex, release notes | — | ✅ |
| Saved posts, news filters | — | ✅ |
| Hangar, configurations, role sets, flagship | — | ✅ |
| Settings (callsign, language, region) | — | ✅ |
| Verse Data Uploader downloads, Bundle History | — | collaborator / admin |
| Admin: users, API tokens, telemetry, feedback | — | admin |

## Sign-up

Registration is **invite-only** during the alpha. Two sign-in methods lead to
the same account when the e-mail matches:

- **E-mail + password** — the password is stored only as a salted hash.
- **Google OAuth** — you are redirected to `accounts.google.com`, so Google
  learns that you signed in here. In return the project receives your Google
  account id, e-mail address, the name on your Google profile and the URL of
  your profile picture; Supabase keeps them in the auth record. The app shows
  the name in the account menu until you pick your own username and never
  loads the picture. Nothing about your hangar or usage goes back to Google.

Without an invite, the login page takes an application that an admin reviews.
There is no magic link and no other social login.

Verse Companion never asks for your RSI account credentials and has no way to act
on your RSI account.

## What is stored

| Data | Where | Who can read it |
|---|---|---|
| E-mail, password hash | Supabase Auth, `eu-central-1` (Frankfurt) | you + admins |
| Profile (callsign, role, flagship, language, region) | Postgres, row-level security | you |
| Hangar, configurations, loadouts, notes | Postgres, row-level security | you, and your friends for the parts you share (see below) |
| Last visit and a 30-day activity mask (`user_presence`) | Postgres, row-level security | you, and your friends (online status, comparison) |
| Friend invite links, private friend groups | Postgres, row-level security | you (groups are never visible to the people in them) |
| Session token, language, region, UI state | your browser's local storage | you |
| Anonymous product analytics | PostHog, EU servers | maintainers, aggregated |

Row-level security is enforced in the database, not just in the UI — another
signed-in user cannot read your hangar even by calling the API directly.

### What friends see

Friends are people you accepted through a request or a personal, expiring invite
link. By default they see your hangar, your flagship, whether you are online and
the numbers behind the comparison on the Social page. You switch each of these
off in general or for a single friend in the visibility popup on the Social
page. Friend groups (organisations, squads) are your private list: the members
do not see them. An Einsatz, loadout or ship variant is only visible to the
friends you explicitly share it with.

## Cookies and local storage

The app sets **no cookies at all**. Everything lives in your browser's local
storage, split into three buckets you control in **Settings**:

- **Essential** — session, language, region, and the consent decision itself.
  Always on; the app cannot work without them.
- **Preferences** — news channel filter, saved articles, similar convenience
  state. Turning it off deletes the stored values.
- **Statistics** — usage statistics (PostHog, EU). **Off by default**. Signed in,
  you appear only under a pseudonymous ID with your role, never name or e-mail;
  sessions with an error may be recorded with all inputs masked.

As an installable PWA, a service worker also caches static assets on your
device. That cache holds no personal data.

## Alpha-phase data policy

While the phase flag is `alpha`, the project reserves the right to **rewrite
the schema and drop legacy tables** — everything except authentication users
and profiles. In practice that means hangar contents, loadouts and ingested
catalog data can be reset by a migration. Migrations that drop data document it
in a comment in the repository.

Treat anything you build in the Hangar today as replaceable until the phase
flips to `beta`.

## Deleting your account

Deleting the account removes everything attached to it — profile, hangar,
configurations, uploads and bundles — through the database cascade. It is
irreversible.

**Settings → Delete account** performs it directly, but the underlying
`delete-user` function only accepts admin callers, so the button is shown to
admins only. With a viewer or collaborator account, ask a maintainer (see
[Support](doc:support)) and the deletion is carried out for you.

## Reporting a privacy or security issue

Security contact details are published as an
[RFC 9116 `security.txt`](https://versecompanion-alpha.vercel.app/.well-known/security.txt).
For anything non-sensitive, see [Support](doc:support).
