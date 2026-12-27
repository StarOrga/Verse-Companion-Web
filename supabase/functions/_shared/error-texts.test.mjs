// What a function answers must not carry the database's or a provider's own words (table, column and constraint
// names) unless only the team can call it. The reason belongs in the log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Refused to anyone but an admin, a collaborator or the uploader's token: there the text is the diagnosis. */
const TEAM_ONLY = new Set([
  'check-bundle', 'concept-page', 'delete-user', 'desktop-latest', 'ingest-bundle', 'ingest-catalog', 'ingest-skins', 'invite-user',
]);
const LEAK = /\b(json|jsonResp)\(\{[^\n]*(\w+\.message|String\((e|err|error)\))/;

let cannotRead = false;
try {
  readdirSync(ROOT);
} catch {
  cannotRead = true;
}

test('no public or signed-in function answers with a raw error text', { skip: cannotRead && 'Deno run without --allow-read' }, () => {
  const leaks = readdirSync(ROOT)
    .filter((d) => !TEAM_ONLY.has(d) && existsSync(`${ROOT}/${d}/index.ts`))
    .flatMap((d) => readFileSync(`${ROOT}/${d}/index.ts`, 'utf8').split('\n')
      .flatMap((line, i) => (LEAK.test(line) && !/console\./.test(line) ? [`${d}/index.ts:${i + 1} ${line.trim()}`] : [])));
  assert.deepEqual(leaks, []);
});
