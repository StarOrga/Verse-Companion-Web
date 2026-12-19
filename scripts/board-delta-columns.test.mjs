// Guard for #494: the beta feedback panel reads the board through the
// admin_feedback_board_delta RPC, the classic board selects admin_feedback
// directly. A column the classic board selects but the RPC drops reads as
// `undefined` in the panel - for review_reply_pending that meant "not pending",
// so a topic still being delivered was offered for sign-off. Every column the
// classic board selects must be carried by the latest RPC definition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations');
const BOARD = path.join(ROOT, 'src', 'app', 'admin', 'feedback', 'admin-feedback.component.ts');

function latestDeltaDefinition() {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  let body = null;
  for (const f of files) {
    const sql = readFileSync(path.join(MIGRATIONS, f), 'utf8');
    const at = sql.indexOf('create or replace function public.admin_feedback_board_delta');
    if (at >= 0) body = sql.slice(at, sql.indexOf('$$;', at));
  }
  return body;
}

function classicColumns() {
  const src = readFileSync(BOARD, 'utf8');
  const m = /\.from\('admin_feedback'\)[\s\S]*?\.select\('([^']+)'\)/.exec(src);
  assert.ok(m, 'classic board select not found');
  return m[1]
    .replace(/author:profiles\([^)]*\)/, '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
}

test('the board delta RPC carries every column the classic board selects', () => {
  const def = latestDeltaDefinition();
  assert.ok(def, 'admin_feedback_board_delta definition not found');
  const topics = def.slice(def.indexOf("'topics'"), def.indexOf("'messages'"));
  const missing = classicColumns().filter((c) => !topics.includes(`'${c}', f.${c}`));
  assert.deepEqual(missing, []);
});

test('review_reply_pending reaches the beta panel', () => {
  assert.match(latestDeltaDefinition(), /'review_reply_pending', f\.review_reply_pending/);
});
