// node --test supabase/functions/translate-orchestrator/_worker.test.mjs
// The worker around the state machine: its loop, its public log, the provider behind the edge function, and the pause
// when a day's share of reads is used up.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TranslateError } from './_errors.ts';
import { checkHost, remoteLlm, serveLlm } from './_llm_proxy.ts';
import { advance } from './_machine.ts';
import { arbiterKey, arbitrate } from './_arbiter.ts';
import { fakeDb, fakeDeps, fakeLearn, fakeLlm, NEW, OLD, putTable, textStore } from './_testkit.mjs';
import { drain, publicLine } from './_worker_loop.ts';

const NONE = { jobs: [], passes: [], learned: [], swept: [], heavy: true };
const MOVED = { ...NONE, jobs: [{ id: 'j', lang: 'de', from: 'queued', to: 'submitted' }] };
const share = () => Object.assign(new Error("today's share"), { name: 'StorageShareError' });

describe('drain', () => {
  /** `each(i, fast)` answers tick i; the clock moves 1 s per tick and by every pause. */
  const run = async (each, { pending = () => true, errors = () => 0, stopAfter = Infinity, maxMs = 45 * 60_000, before = async () => null } = {}) => {
    let i = 0;
    let t = 0;
    const pauses = [];
    const fulls = [];
    const r = await drain({
      tick: async (fast) => { if (!fast) fulls.push(t); t += 1000; return each(i++, fast); },
      before, pending: async () => pending(i), errors: () => errors(i), stop: () => i >= stopAfter, say: () => {}, maxMs,
      now: () => t, sleep: async (ms) => { pauses.push(ms); t += ms; },
    });
    return { ...r, pauses, fulls, t };
  };
  const WAITS = { ...NONE, jobs: [{ id: 'b', lang: 'de', from: 'submitted', to: 'submitted' }] };
  const SLICED = { ...NONE, jobs: [{ id: 'a', lang: 'de', from: 'validating', to: 'validating' }] };

  it('one tick when nothing is due, on and on while slices are', async () => {
    assert.equal((await run(() => MOVED, { pending: () => false })).ticks, 1);
    const r = await run(() => MOVED, { pending: (i) => i < 4 });
    assert.deepEqual([r.ticks, r.pauses], [4, []]);
  });
  it('waits are asked and learning is resumed every ten minutes, not with every slice', async () => {
    const r = await run((_i, fast) => (fast ? SLICED : WAITS));
    assert.deepEqual(r.fulls.map((x) => Math.round(x / 60_000)), [0, 10, 20, 30, 40]);
    assert.ok(r.ticks > 1000);
  });
  it('five errors in a row take more than ten minutes, so an outage of some minutes ends no job', async () => {
    const r = await run(() => SLICED, { errors: () => 1, stopAfter: 6 });
    assert.deepEqual(r.pauses.slice(0, 5), [60_000, 120_000, 240_000, 480_000, 480_000]);
  });
  it('a job that only waits, beside one whose create is under way, makes no busy loop', async () => {
    const r = await run((_i, fast) => (fast ? NONE : WAITS));
    assert.ok(r.ticks <= 7, `${r.ticks} ticks`);
    assert.ok(r.pauses.length >= 4);
  });
  it('ends at the end of its time, when it is told to, and when the edge function works elsewhere', async () => {
    assert.equal((await run(() => MOVED, { maxMs: 3000 })).ticks, 3);
    assert.equal((await run(() => MOVED, { stopAfter: 2 })).ticks, 2);
    assert.deepEqual(await run(() => MOVED, { before: async () => 'other bucket' }), { ticks: 0, ended: 'other bucket', pauses: [], fulls: [], t: 0 });
  });
});

describe('publicLine', () => {
  it('prints ids and phases, never a text or the message of an unknown error', () => {
    const quoted = new SyntaxError('Unexpected token in "secret game text"');
    assert.equal(publicLine('x', { job: 'j1', phase: 'results', text: 'secret', error: quoted }), 'translate-worker: x {"job":"j1","phase":"results","error":"internal"}');
    assert.equal(publicLine('x', { error: 'R2 get translation-tm/de/00.json failed: HTTP 503' }), 'translate-worker: x {"error":"HTTP 503"}');
    assert.equal(publicLine('x', { error: new TranslateError('translate.no_live_build') }), 'translate-worker: x {"error":"translate.no_live_build"}');
    assert.equal(publicLine('x', { error: share() }), 'translate-worker: x {"error":"daily share used up"}');
  });
});

describe('the provider behind the edge function', () => {
  const via = (llm) => remoteLlm('https://edge', 'service', async (_url, init) => serveLlm(llm, JSON.parse(init.body), {}));
  const rows = [{ custom_id: 'a', type: 'succeeded', text: 'Zeile\nzwei' }, { custom_id: 'b', type: 'errored' }];
  it('passes all four calls through', async () => {
    const seen = [];
    const llm = via({
      createBatch: async (r) => { seen.push(['create', r]); return { id: 'batch_1' }; },
      isEnded: async (id) => { seen.push(['ended', id]); return true; },
      cancel: async (id) => { seen.push(['cancel', id]); },
      async *results(id, o) { seen.push(['results', id, o.record]); yield* rows; },
    });
    assert.deepEqual(await llm.createBatch([{ custom_id: 'a' }]), { id: 'batch_1' });
    assert.equal(await llm.isEnded('batch_1'), true);
    await llm.cancel('batch_1');
    const got = [];
    for await (const r of llm.results('batch_1', { record: false })) got.push(r);
    assert.deepEqual(got, rows);
    assert.deepEqual(seen, [['create', [{ custom_id: 'a' }]], ['ended', 'batch_1'], ['cancel', 'batch_1'], ['results', 'batch_1', false]]);
  });
  it('a refusal of the provider keeps its status, anything else has none: only then may a batch exist', async () => {
    const failing = (status) => via({ createBatch: async () => { throw Object.assign(new Error('x'), { status }); } }).createBatch([{}]);
    await assert.rejects(failing(400), (e) => e.status === 400);
    await assert.rejects(failing(529), (e) => e.status === undefined);
    await assert.rejects(failing(undefined), (e) => e.status === undefined);
    // Never reached the provider: no key there, a wrong service key, the gateway.
    await assert.rejects(via(null).createBatch([{}]), (e) => e.status === 424);
    const gate = remoteLlm('https://edge', 'old key', async () => new Response('{"error":"unauthorized"}', { status: 401 }));
    await assert.rejects(gate.createBatch([{}]), (e) => e.status === 401);
    const down = remoteLlm('https://edge', 'k', async () => new Response('', { status: 504 }));
    await assert.rejects(down.createBatch([{}]), (e) => e.status === undefined);
  });
  it('the worker starts only beside an edge function with a key and the same bucket', async () => {
    const ask = (llm, storage, key = 'k') => checkHost('https://edge', key, 'https://b2/x', async (_u, init) => (
      init.headers.authorization === 'Bearer k' ? serveLlm(llm, JSON.parse(init.body), {}, storage) : new Response('{}', { status: 401 })));
    assert.equal(await ask({}, 'https://b2/x'), null);
    assert.match(await ask({}, 'https://r2/x'), /another bucket/);
    assert.match(await ask(null, 'https://b2/x'), /no provider key/);
    assert.match(await ask({}, 'https://b2/x', 'old'), /401/);
  });
  it('results that stop half way are an error, not a short batch', async () => {
    const cut = remoteLlm('https://edge', 'service', async () => new Response(JSON.stringify(rows[0]) + '\n'));
    await assert.rejects(async () => { for await (const _ of cut.results('batch_1')); }, /ended early/);
  });
});

describe("a day's share is used up", () => {
  it('the job waits as it stands: no attempt, no failure, no batch that may exist twice', async () => {
    const ts = textStore();
    putTable(ts, OLD, 'en', { ui_a: 'One' });
    putTable(ts, NEW, 'en', { ui_a: 'One', ui_b: 'Two new words' });
    const db = fakeDb({});
    const llm = fakeLlm({});
    const deps = fakeDeps({ ts, db, llm });
    const job = await db.insertJob({ build_id: NEW, lang: 'de', mode: 'delta', base_build_id: OLD });
    const real = deps.store.getJson;
    const cur = () => db.jobs.get(job.id);
    for (let i = 0; i < 400 && !['published', 'failed', 'skipped'].includes(cur().status); i++) {
      if (cur().status === 'awaiting_approval') await db.cas(cur(), { status: 'queued', approved_by: 'admin' });
      // Every step meets an empty share first.
      deps.store.getJson = async () => { throw share(); };
      const before = cur();
      await advance(deps, before);
      assert.notEqual(cur().status, 'failed');
      assert.equal(cur().stats?.attempts, before.stats?.attempts);
      assert.equal(cur().stats?.run_at, undefined);
      assert.equal(cur().stats?.resubmits, undefined);
      deps.store.getJson = real;
      await advance(deps, cur());
    }
    assert.equal(cur().status, 'published', cur().error);
  });
  it('a job with an intent gone stale keeps its count over many empty days', async () => {
    const ts = textStore();
    putTable(ts, OLD, 'en', { ui_a: 'One' });
    putTable(ts, NEW, 'en', { ui_a: 'One', ui_b: 'Two new words' });
    const db = fakeDb({});
    const llm = fakeLlm({});
    const deps = fakeDeps({ ts, db, llm });
    const job = await db.insertJob({ build_id: NEW, lang: 'de', mode: 'delta', base_build_id: OLD });
    const cur = () => db.jobs.get(job.id);
    for (let i = 0; i < 100 && !(cur().status === 'submitted' && cur().stats.phase === 'submitting'); i++) {
      if (cur().status === 'awaiting_approval') await db.cas(cur(), { status: 'queued', approved_by: 'admin' });
      await advance(deps, cur());
    }
    const old = { kind: 'main', g: 0, at: new Date(deps.now().getTime() - 3600_000).toISOString() };
    await db.cas(cur(), { stats: { ...cur().stats, submit: old } });
    const real = deps.store.getJson;
    deps.store.getJson = async () => { throw share(); };
    for (let i = 0; i < 6; i++) await advance(deps, cur());
    assert.deepEqual([cur().status, cur().stats.resubmits, cur().stats.submit], ['submitted', undefined, old]);
    deps.store.getJson = real;
    await advance(deps, cur());
    assert.equal(cur().stats.resubmits, 1);
  });
});

describe('the arbiter', () => {
  it('a batch whose id could not be stored is not sent again with every tick, and not for ever', async () => {
    const ts = textStore();
    const deps = fakeDeps({ ts, db: fakeDb({}), llm: fakeLlm({}) });
    deps.learn = fakeLearn();
    let t = deps.now().getTime();
    deps.now = () => new Date(t);
    let created = 0;
    deps.llm.createBatch = async () => { created++; throw new Error('answer lost'); };
    const c = { h: 'a'.repeat(64), key: 'ui_a', en: 'Open the door', incumbent: { t: 'Öffne die Tür', o: 'community' }, challenger: { t: 'Tür öffnen', o: 'ai' } };
    await assert.rejects(arbitrate(deps, 'de', [c]), /answer lost/);
    for (let i = 0; i < 20; i++) await arbitrate(deps, 'de', []).catch(() => {});
    assert.equal(created, 1);
    for (let i = 0; i < 40; i++) { t += 16 * 60_000; await arbitrate(deps, 'de', []).catch(() => {}); }
    assert.equal(created, 4);
    assert.equal(ts.json(arbiterKey('de')).queue.length, 1);
  });
});
