// node --test supabase/functions/ingest-catalog/_locale-chain.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LOCALE_CHAIN_MAX_LANGS, orderLangs, parseLocaleChain, readLangsRetrying } from './_locale-chain.ts';
import { isStatementTimeout } from './_rebuild.ts';

const B = '27a182e3-14da-49ca-ba05-356c41e119b7';

describe('locale publish chain', () => {
  it('puts English first and keeps every language once', () => {
    assert.deepEqual(orderLangs(['de', 'it', 'en', 'de', 'pt-BR']), ['en', 'de', 'it', 'pt-BR']);
    assert.deepEqual(orderLangs(['de', 'it']), ['de', 'it']);
    assert.deepEqual(orderLangs([]), []);
  });

  it('reads the first step (no langs) and a later one', () => {
    assert.deepEqual(parseLocaleChain(B, undefined, undefined), { build_id: B, langs: null, done: [] });
    assert.deepEqual(parseLocaleChain(B, ['it', 'ja'], [{ lang: 'en', verified: true }, { lang: 'de', verified: false }]), {
      build_id: B, langs: ['it', 'ja'], done: [{ lang: 'en', verified: true }, { lang: 'de', verified: false }],
    });
  });

  it('refuses malformed bodies', () => {
    assert.equal(parseLocaleChain(B, 'de', null), null);
    assert.equal(parseLocaleChain(B, ['../x'], null), null);
    assert.equal(parseLocaleChain(B, null, [{ lang: 'de' }]), null);
    assert.equal(parseLocaleChain(B, null, [{ lang: 'de', verified: 'yes' }]), null);
    assert.equal(parseLocaleChain(B, Array(LOCALE_CHAIN_MAX_LANGS + 1).fill('de'), null), null);
  });
});

describe('readLangsRetrying (#527: one statement timeout broke the whole chain)', () => {
  const timeout = () => Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
  const script = (outcomes) => {
    let n = 0;
    return { calls: () => n, read: async () => { const o = outcomes[n++]; if (o instanceof Error) throw o; return o; } };
  };
  it('tries again after a statement timeout and returns the rows', async () => {
    const waits = [];
    const s = script([timeout(), timeout(), [{ lang: 'en', n: 1 }]]);
    const rows = await readLangsRetrying(s.read, isStatementTimeout, async (ms) => { waits.push(ms); }, 3, 5);
    assert.deepEqual(rows, [{ lang: 'en', n: 1 }]);
    assert.equal(s.calls(), 3);
    assert.deepEqual(waits, [5, 10]);
  });
  it('throws the last timeout after the last try', async () => {
    const s = script([timeout(), timeout(), timeout(), []]);
    await assert.rejects(readLangsRetrying(s.read, isStatementTimeout, async () => {}, 3, 1), /statement timeout/);
    assert.equal(s.calls(), 3);
  });
  it('throws any other error at once', async () => {
    const s = script([Object.assign(new Error('permission denied'), { code: '42501' }), []]);
    await assert.rejects(readLangsRetrying(s.read, isStatementTimeout, async () => {}, 3, 1), /permission denied/);
    assert.equal(s.calls(), 1);
  });
});
