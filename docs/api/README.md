# Public API — OpenAPI spec

`openapi.json` in this directory is a standalone export of the Verse Companion
public API spec, intended for upload to [readme.io](https://readme.io) (or
any other OpenAPI-driven docs tool).

## Single source of truth

The canonical spec lives in code: `supabase/functions/api/openapi.ts`
(`export const SPEC`). The live `/openapi.json` endpoint served by the edge
function always reflects that file directly.

`docs/api/openapi.json` is written from `SPEC` by `npm run export:openapi`
(`scripts/export-openapi.mjs`); `npm run test:gate` fails when the two differ.

## Keeping it in sync

Whenever `supabase/functions/api/openapi.ts` changes:

1. Re-export `docs/api/openapi.json`: `npm run export:openapi`.
2. Re-upload to readme.io.
