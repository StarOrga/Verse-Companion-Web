# Verse Companion — Claude Context

See root [CLAUDE.md](../CLAUDE.md) for project conventions. This file is the index for repo-scoped Claude Code resources.

## Project memory

- Stack: Angular 22 + Supabase (`hcnqhvzlavdycidqyaai`, eu-central-1) + Vercel
- Phase: alpha — minimal MVP, expect schema churn until phase flips to `beta`
- Inspirations: erkul.games (loadout planner), Hatchit (sibling Angular+Supabase project under `C:/Users/Jerem/IdeaProjects/Hatchit`)

## When to use which agent

- `devops:builder` — implementation: Angular UI, Supabase migrations/RLS/edge functions, P4K parsing
- `devops:designer` — UI specs and tokens
- `devops:research` — RSI/Star-Citizen API discovery, comparing approaches
- `devops:qax` — type-check, build, e2e

**Briefing a UI agent** (`devops:builder`, `devops:designer`, any agent that edits templates or styles): its prompt carries the design brief — "Read `.claude/deep-knowledge/design-system.md` first. Use StarUI tokens and catalog entries; mark anything new or off-scale `ds-new: <reason>` or `ds-ok: <reason>`; list every deviation in your report." The SessionStart hook `.claude/hooks/session.design-hint.mjs` injects the same lines into every session.

## Local LLM delegation

Mechanical generation (DTOs, i18n stubs, simple test scaffolds > 20 lines) → delegate via `local_generate`.
See `deep-knowledge/local-llm-delegation.md` in the devops plugin cache
(`~/.claude/plugins/cache/dotclaude/devops/<version>/` — don't pin the version, it churns).

## Cloud sessions

- `.claude/settings.json` declares the `dotclaude` marketplace and enables `devops@dotclaude`, so claude.ai cloud sessions load the plugin (ship_release, ship guards, main guard). `local-llm@dotclaude` stays off — it needs a local AnythingLLM instance.
- Tag pushes are refused by the cloud git proxy; `.github/workflows/tag-on-version.yml` sets the missing `alpha/vX.Y.Z` after the merge, so no owner step is left ([rule](rules/alpha-tag.md)).

## Token-config

`.claude/token-config.json` (gitignored, written by the devops plugin) holds the token budget settings.
