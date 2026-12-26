// node --test supabase/functions/translate-orchestrator/_apps_run.test.mjs
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { appTranslate } from './_apps_run.ts';
import { DEFAULT_REST_MODEL } from './_chunk.ts';

const BODY = { product: 'web', lang: 'de', items: [{ k: 'a.b', en: 'Fire the Zulu Beam' }] };

/** A service-role client on plain arrays; like the live API it never answers more than 1 000 rows. */
function fakeDb({ glossary = [], settings = {}, ledgerErrors = [], spent = [] } = {}) {
  const log = { ledger: [], upserts: [], orders: [] };
  const query = (table) => {
    let range = [0, 999];
    const q = {
      select: () => q,
      eq: () => q,
      neq: () => q,
      in: () => q,
      order: (col) => (log.orders.push([table, col]), q),
      limit: (n) => ((range = [0, n - 1]), q),
      range: (a, b) => ((range = [a, b]), q),
      single: () => Promise.resolve({
        data: { enabled: true, monthly_cap_usd: 50, rest_model: 'claude-sonnet-5-6', ...settings }, error: null,
      }),
      insert: (row) => {
        log.ledger.push(row);
        return Promise.resolve({ error: ledgerErrors.shift() ?? null });
      },
      upsert: (rows) => {
        log.upserts.push(rows);
        return Promise.resolve({ error: null });
      },
      then: (ok, bad) => {
        const all = table === 'translation_glossary' ? glossary : table === 'translation_ledger' ? spent : [];
        const data = all.slice(range[0], Math.min(range[1] + 1, range[0] + 1000));
        return Promise.resolve({ data, error: null }).then(ok, bad);
      },
    };
    return q;
  };
  return { admin: { from: query }, log };
}

/** `callClaude` that answers `text`; keeps what it was sent. */
function fakeCall(answer = {}) {
  const sent = [];
  const call = (_fn, _key, payload) => {
    sent.push(payload);
    return Promise.resolve({
      content: [{ type: 'text', text: '{"t":["Feuer frei"]}' }], usage: { input_tokens: 1000, output_tokens: 1000 },
      model: payload.model, stop_reason: 'end_turn', ...answer,
    });
  };
  return { call, sent };
}

async function quiet(fn) {
  const err = mock.method(console, 'error', () => undefined);
  try {
    await fn(err.mock);
  } finally {
    err.mock.restore();
  }
}

describe('appTranslate', () => {
  it('books the spend, then stores the text', async () => {
    const { admin, log } = fakeDb();
    const { call } = fakeCall();
    const r = await appTranslate(admin, BODY, 'admin-1', 'key', call);
    assert.deepEqual([r.accepted, r.rejected, r.usd], [1, [], 0.012]);
    assert.equal(log.ledger.length, 1);
    assert.deepEqual({ ...log.ledger[0], month: 'm', ref: 'r' }, { job_id: null, kind: 'app', lang: 'de', product: 'web', month: 'm', usd: 0.012, ref: 'r' });
    assert.equal(log.upserts[0][0].text, 'Feuer frei');
  });

  it('reads the glossary past the 1 000 rows of one response, in a stable order', async () => {
    const term = (i, source_term, target_term) => ({ id: i, source_term, target_term, category: 'term', origin: 'cig', locked: false });
    const glossary = Array.from({ length: 1500 }, (_, i) => term(i, `Unused ${i}`, 'x'));
    glossary.push(term(1500, 'Zulu Beam', 'Zulustrahl'));
    const { admin, log } = fakeDb({ glossary });
    const { call, sent } = fakeCall();
    await appTranslate(admin, BODY, null, 'key', call);
    assert.match(sent[0].system, /Zulu Beam => Zulustrahl/);
    assert.ok(log.orders.some(([t, c]) => t === 'translation_glossary' && c === 'id'));
  });

  it('uses the pipeline default when no model is set', async () => {
    const { call, sent } = fakeCall();
    await appTranslate(fakeDb({ settings: { rest_model: null } }).admin, BODY, null, 'key', call);
    assert.equal(sent[0].model, DEFAULT_REST_MODEL);
  });

  it('books a cut-off answer and refuses it under its own key', async () => {
    const { admin, log } = fakeDb();
    const { call } = fakeCall({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"t":["Feu' }] });
    await assert.rejects(appTranslate(admin, BODY, null, 'key', call), (e) => e.key === 'translate.answer_truncated');
    assert.equal(log.ledger.length, 1);
    assert.equal(log.upserts.length, 0);
  });

  it('repeats a failed ledger insert once under the same ref', async () => {
    const { admin, log } = fakeDb({ ledgerErrors: [{ message: 'fetch failed' }] });
    const r = await appTranslate(admin, BODY, null, 'key', fakeCall().call);
    assert.equal(r.accepted, 1);
    assert.equal(log.ledger.length, 2);
    assert.match(log.ledger[0].ref, /^app:/);
    assert.equal(log.ledger[0].ref, log.ledger[1].ref);
  });

  it('takes a duplicate ref on the repeat as booked', async () => {
    const { admin } = fakeDb({ ledgerErrors: [{ message: 'timeout' }, { code: '23505', message: 'dup' }] });
    assert.equal((await appTranslate(admin, BODY, null, 'key', fakeCall().call)).accepted, 1);
  });

  it('fails without results, and says what is unbooked, when both inserts fail', async () => {
    await quiet(async (err) => {
      const { admin, log } = fakeDb({ ledgerErrors: [{ message: 'down' }, { message: 'down' }] });
      await assert.rejects(appTranslate(admin, BODY, null, 'key', fakeCall().call), (e) => e.message === 'down');
      assert.equal(log.upserts.length, 0);
      assert.match(err.calls[0].arguments[1], /"usd":0.012/);
    });
  });

  it('refuses before the call when the switch is off or the month is full', async () => {
    const { call, sent } = fakeCall();
    await assert.rejects(appTranslate(fakeDb({ settings: { enabled: false } }).admin, BODY, null, 'key', call), (e) => e.key === 'translate.disabled');
    await assert.rejects(appTranslate(fakeDb({ spent: [{ usd: 50 }] }).admin, BODY, null, 'key', call), (e) => e.key === 'translate.month_cap');
    assert.equal(sent.length, 0);
  });
});
