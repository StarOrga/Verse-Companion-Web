// Every outbound fetch of an edge function names a deadline: without one a stalled upstream holds the request
// until the platform kills the worker. node --test supabase/functions/_shared/fetch-timeouts.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// CI runs these tests under Deno without --allow-read; the Node run (npm run test:functions) reads the files.
const noRead = typeof Deno !== 'undefined';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Generated text of the public docs: its fetch() calls are samples for readers. */
const SKIP = new Set(['readme-sync/content.ts']);

/** The argument text of each fetch call, up to its closing bracket. */
function fetchCalls(source) {
  const code = source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  return [...code.matchAll(/\bfetch\(/g)].map((m) => {
    let depth = 0;
    for (let i = m.index + m[0].length - 1; i < code.length; i++) {
      if (code[i] === '(') depth++;
      else if (code[i] === ')' && --depth === 0) return code.slice(m.index, i + 1);
    }
    return code.slice(m.index);
  });
}

const hasDeadline = (call) => /\bsignal\b/.test(call) || call === 'fetch(url, init)'; // a pass-through: its caller names it

test('the check sees a call without a deadline', () => {
  const [bare, timed] = fetchCalls("await fetch(url, { headers: h(x) });\nfetch(`${a}`, { signal: AbortSignal.timeout(5) });");
  assert.equal(hasDeadline(bare), false);
  assert.equal(hasDeadline(timed), true);
});

test('every fetch has a deadline', { skip: noRead && 'no read permission' }, () => {
  const files = readdirSync(ROOT, { recursive: true }).map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !SKIP.has(f));
  const found = files.flatMap((f) => fetchCalls(readFileSync(`${ROOT}/${f}`, 'utf8')).map((call) => ({ f, call })));
  assert.ok(found.length > 30, `only ${found.length} calls found: the scan is broken`);
  assert.deepEqual(found.filter((c) => !hasDeadline(c.call)).map((c) => `${c.f}: ${c.call.slice(0, 80)}`), []);
});
