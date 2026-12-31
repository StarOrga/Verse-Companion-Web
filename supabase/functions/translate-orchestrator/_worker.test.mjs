// node --test supabase/functions/translate-orchestrator/_worker.test.mjs
// The worker around the state machine: its loop, its public log, the provider behind the edge function, and the pause
// when a day's share of reads is used up.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TranslateError } from './_errors.ts';
import { remoteLlm, serveLlm } from './_llm_proxy.ts';
import { advance } from './_machine.ts';
import { fakeDb, fakeDeps, fakeLlm, NEW, OLD, putTable, textStore } from './_testkit.mjs';
import { drain, publicLine } from './_worker_loop.ts';

const NONE = { jobs: [], passes: [], learned: [], swept: [], heavy: true };
const MOVED = { ...NONE, jobs: [{ id: 'j', lang: 'de', from: 'queued', to: 'submitted' }] };
const share = () => Object.assign(new Error("today's share"), { name: 'StorageShareError' });

describe('drain', () => {
  const run = async (ticks, { pending = true, stopAfter = Infinity, maxMs = 1e9 } = {}) => {
    let i = 0;
    let t = 0;
    let slept = 0;
    const r = await drain({
      tick: async () => { t += 1000; return ticks[Math.min(i++, ticks.length - 1)]; },
      pending: async () => (typeof pending === 'number' ? i < pending : pending),
      stop: () => i >= stopAfter, say: () => {}, maxMs, now: () => t, sleep: async (ms) => { slept += ms; },
    });
    return [r.ticks, slept];
  };
  it('one tick when nothing is due, on and on while slices are', async () => {
    assert.deepEqual(await run([MOVED], { pending: false }), [1, 0]);
    assert.deepEqual(await run([MOVED], { pending: 4 }), [4, 0]);
  });
  it('gives up when nothing moves, at the end of its time and when it is told to', async () => {
    assert.deepEqual(await run([NONE]), [6, 100_000]);
    assert.deepEqual(await run([MOVED], { maxMs: 3000 }), [3, 0]);
    assert.deepEqual(await run([MOVED], { stopAfter: 2 }), [2, 0]);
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
    await assert.rejects(via(null).createBatch([{}]), (e) => e.status === undefined);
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
});
