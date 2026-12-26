// Every localStorage key written behind the `preferences` consent must be on the purge list of
// consent.service.ts, or declining leaves it behind (audit 2026-12-26: two keys were missing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');
const CONSENT = 'core/consent.service.ts';

/** Keys built by a function: what it can return. A new one is added here and to the purge list. */
const BUILT_KEYS = {
  revealSeenKey: ['sc.reveal.seen.gallery', 'sc.reveal.seen.patches', 'sc.reveal.seen.news'],
};
/** Written through a `storage` parameter, but never handed the consent-gated storage. */
const NOT_GATED = new Set(['sc.codex.recentSearches']);

const files = new Map(
  readdirSync(APP, { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))
    .map((f) => [f, withoutComments(readFileSync(path.join(APP, f), 'utf8'))]),
);

/** A comment may name the gate, a key or an apostrophe without writing anything. */
function withoutComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** The string constant `name`, from the file itself or from the one that exports it. */
function constant(name, own) {
  const re = (prefix) => new RegExp(`${prefix}\\bconst ${name}(?::[^=]+)? = '([^']+)'`);
  const hit = re('').exec(own) ?? [...files.values()].map((src) => re('export ').exec(src)).find(Boolean);
  return hit ? hit[1] : null;
}

/** Keys a source writes behind the consent: gated files, and helpers that take the storage as a parameter. */
export function gatedKeys(src) {
  const gated = /\bpreferencesAllowed\(\)|\bpreferenceStorage\(\)/.test(src);
  const re = gated ? /\.setItem\(\s*([^,]+),/g : /\bstorage\?\.setItem\(\s*([^,]+),/g;
  return [...src.matchAll(re)].flatMap(([, arg]) => {
    const expr = arg.trim();
    const literal = /^'([^']+)'$/.exec(expr);
    if (literal) return [literal[1]];
    const call = /^(\w+)\(/.exec(expr);
    if (call) return BUILT_KEYS[call[1]] ?? [`unknown key: ${expr}`];
    return [(/^\w+$/.test(expr) && constant(expr, src)) || `unknown key: ${expr}`];
  });
}

function purgeList() {
  const src = files.get(CONSENT);
  const block = (name) => /\[([\s\S]*?)\] as const/.exec(src.slice(src.indexOf(`const ${name} = `)))[1];
  return new Set([...`${block('PREFIXED_PREFERENCE_KEYS')}${block('PREFERENCE_KEYS')}`.matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

test('every consent-gated key is purged when preferences are declined', () => {
  const purged = purgeList();
  const found = [...files].filter(([f]) => f !== CONSENT).flatMap(([f, src]) => gatedKeys(src).map((key) => ({ f, key })));
  assert.ok(found.length >= 10, `only ${found.length} gated writes found: the search pattern no longer fits the code`);
  assert.deepEqual(found.filter(({ key }) => !purged.has(key) && !NOT_GATED.has(key)), []);
});

test('a new gated key is seen, whatever form it is written in', () => {
  assert.deepEqual(gatedKeys(`const K = 'sc.new'; preferenceStorage()?.setItem(K, v)`), ['sc.new']);
  assert.deepEqual(gatedKeys(`if (this.consent.preferencesAllowed()) localStorage.setItem('sc.x', v)`), ['sc.x']);
  assert.deepEqual(gatedKeys(`const K = 'sc.helper'; storage?.setItem(K, v)`), ['sc.helper']);
  assert.match(gatedKeys(`preferenceStorage()?.setItem(keyOf(id), v)`)[0], /^unknown key/);
  assert.deepEqual(gatedKeys(`const K = 'sc.free'; localStorage.setItem(K, v)`), []);
});
