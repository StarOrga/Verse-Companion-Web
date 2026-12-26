// node --test supabase/functions/translate-orchestrator/_apps.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APP_MAX_ITEMS, appCostUsd, appEstimateUsd, appMask, appMaxTokens, appSystem, appUnmask, appUserMessage, parseAppAnswer, parseAppRequest,
} from './_apps.ts';
import { THINKING_ROOM, usageCostUsd } from './_cost.ts';

describe('parseAppRequest', () => {
  const ok = { product: 'web', lang: 'de', items: [{ k: 'a.b', en: 'Save' }] };
  it('accepts a valid slice', () => {
    assert.deepEqual(parseAppRequest(ok), { product: 'web', lang: 'de', items: [{ k: 'a.b', en: 'Save' }] });
  });
  for (const [name, body] of [
    ['ingame product', { ...ok, product: 'ingame' }],
    ['unknown product', { ...ok, product: 'x' }],
    ['english target', { ...ok, lang: 'en' }],
    ['no items', { ...ok, items: [] }],
    ['too many items', { ...ok, items: Array.from({ length: APP_MAX_ITEMS + 1 }, (_, i) => ({ k: 'k' + i, en: 'x' })) }],
    ['duplicate key', { ...ok, items: [{ k: 'a', en: 'x' }, { k: 'a', en: 'y' }] }],
    ['non-string text', { ...ok, items: [{ k: 'a', en: 3 }] }],
    ['empty key', { ...ok, items: [{ k: '', en: 'x' }] }],
  ]) {
    it(`rejects ${name}`, () => {
      assert.throws(() => parseAppRequest(body), (e) => e.key === 'translate.bad_params');
    });
  }
});

describe('app masking', () => {
  it('masks ngx-translate params, markup, chrome $NAME$ and line breaks, and restores them', () => {
    const s = 'Hi {{ name }}, <b>{count}</b> ships $SHIPS$\nnext';
    const m = appMask(s);
    assert.equal(m.toks.length, 6);
    assert.equal(m.m, 'Hi ⟦1⟧, ⟦2⟧⟦3⟧⟦4⟧ ships ⟦5⟧⟦6⟧next');
    assert.equal(appUnmask(m.m, m.toks), s);
  });
});

describe('parseAppAnswer', () => {
  const items = [{ k: 'a', en: 'Hello {{ name }}' }, { k: 'b', en: 'Save' }, { k: 'c', en: 'Close' }];
  const { masks } = appUserMessage(items);
  it('accepts kept placeholders, rejects broken, empty and missing answers', () => {
    const r = parseAppAnswer(JSON.stringify({ t: ['Hallo ⟦1⟧', 'Speichern ⟦1⟧'] }), items, masks);
    assert.deepEqual(r.accepted, [{ k: 'a', en: 'Hello {{ name }}', text: 'Hallo {{ name }}' }]);
    assert.deepEqual(r.rejected, ['b', 'c']);
  });
  it('rejects everything on an answer that is not JSON', () => {
    assert.deepEqual(parseAppAnswer('nope', items, masks).rejected, ['a', 'b', 'c']);
  });
});

describe('app prompt and cost', () => {
  it('names product and language and carries only the glossary it is given', () => {
    const sys = appSystem('uploader', 'de', [{ source_term: 'Quantum Drive', target_term: 'Quantenantrieb', category: 'term', origin: 'cig', locked: false }]);
    assert.match(sys, /Data Uploader/);
    assert.match(sys, /German/);
    assert.match(sys, /Quantum Drive => Quantenantrieb/);
  });
  it('prices a synchronous call at the list price (twice the batch rate)', () => {
    const u = { input_tokens: 1000, output_tokens: 500 };
    assert.equal(appCostUsd('claude-sonnet-5-5', u), usageCostUsd('claude-sonnet-5-5', u) * 2);
    assert.ok(appEstimateUsd('claude-sonnet-5-5', 'x'.repeat(1000), 'y'.repeat(1000), 2000) > 0);
  });
  it('leaves room to think on top of the answer, also at the upper limit', () => {
    assert.ok(appMaxTokens([{ k: 'a', en: 'Save' }]) >= 1024 + THINKING_ROOM);
    assert.equal(appMaxTokens([{ k: 'a', en: 'x'.repeat(40_000) }]), 16_000 + THINKING_ROOM);
  });
});
