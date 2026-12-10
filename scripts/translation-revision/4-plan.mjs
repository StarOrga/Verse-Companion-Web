// Step 4: cut the units into requests and submit them as Message Batches (-50 %).
//   node 4-plan.mjs              prints the plan, submits nothing
//   node 4-plan.mjs --pilot      submits a spread sample of both streams (cost and quality check)
//   node 4-plan.mjs --go         submits every request that is in no batch yet
//   node 4-plan.mjs --retry      submits work/retry.json (items the check sent back, with their notes)
//   options: --effort-L high --effort-T medium --per-batch 300 --only L|T
// Two streams, each in key order: L (UI labels) and T (running text). The cut is written once
// (work/plan.json) so the pilot and the full run agree on the request ids.

import { params, submitBatch } from './llm.mjs';
import { readJson, spent, wpath, writeJson, wrongDnt } from './lib.mjs';
import { buildRequest, cutRequests, glossaryIndex, SCHEMA, SYSTEM } from './prompt.mjs';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : process.argv[i + 1];
};
const has = (n) => process.argv.includes(`--${n}`);

const units = readJson(wpath('units.json'));
const byH = new Map(units.map((u) => [u.h, u]));
const terms = readJson(wpath('terms.json'), {});
const gIndex = glossaryIndex(readJson(wpath('glossary.json'), []), terms, wrongDnt());
const EFFORT = { L: arg('effort-L', 'high'), T: arg('effort-T', 'medium') };
const PER_BATCH = Number(arg('per-batch', 300));
/** USD per request, measured by the pilot (5-collect.mjs writes work/rates.json). */
const rates = { L: 0.15, T: 0.12, ...readJson(wpath('rates.json'), {}) };
const submitted = readJson(wpath('submitted.json'), {});

function plan() {
  const f = wpath('plan.json');
  let p = readJson(f);
  if (!p) {
    if (!Object.keys(terms).length) throw new Error('no term base yet (3-terms.mjs)');
    const cut = (list, items, chars) => cutRequests(list, items, chars).map((c) => c.map((u) => u.h));
    p = { L: cut(units.filter((u) => u.label), 80, 9000), T: cut(units.filter((u) => !u.label), 40, 9000) };
    writeJson(f, p);
  }
  const id = (s, i) => `${s}${String(i).padStart(4, '0')}`;
  return ['L', 'T'].flatMap((s) => p[s].map((hs, i) => ({ id: id(s, i), s, hs })));
}

async function submit(name, reqs, notes = {}, unitOf = (h) => byH.get(h), opts = {}) {
  const metas = {};
  const requests = reqs.map((r) => {
    const { user, meta } = buildRequest(r.hs.map(unitOf), terms, gIndex, notes, opts);
    metas[r.id] = meta;
    return { custom_id: r.id, params: params({ system: SYSTEM, user, schema: SCHEMA, effort: EFFORT[r.s], maxTokens: 32000 }) };
  });
  writeJson(wpath('req', `${name}.json`), { effort: EFFORT, metas });
  const est = reqs.reduce((a, r) => a + rates[r.s], 0);
  const rec = await submitBatch(name, requests, est);
  for (const r of reqs) submitted[r.id] = name;
  writeJson(wpath('submitted.json'), submitted);
  console.log(`${name}: ${reqs.length} requests, estimate ${est.toFixed(2)} USD, batch ${rec.id}`);
}

const stamp = Date.now().toString(36);
const only = arg('only', null);

if (has('retry')) {
  const retry = readJson(wpath('retry.json'), { round: 1, items: [] });
  const notes = Object.fromEntries(retry.items.filter((x) => x.note).map((x) => [x.h, x.note]));
  // An item of a second look carries the text the first round gave it (`de`): that is what is judged now.
  const us = retry.items.filter((x) => byH.has(x.h)).map((x) => (x.de ? { ...byH.get(x.h), cur: x.de } : byH.get(x.h)));
  const mine = new Map(us.map((u) => [u.h, u]));
  const tag = `R${retry.round}`;
  const reqs = [
    ...cutRequests(us.filter((u) => u.label), 60, 7000).map((c, i) => ({ id: `${tag}L${String(i).padStart(4, '0')}`, s: 'L', hs: c.map((u) => u.h) })),
    ...cutRequests(us.filter((u) => !u.label), 30, 9000).map((c, i) => ({ id: `${tag}T${String(i).padStart(4, '0')}`, s: 'T', hs: c.map((u) => u.h) })),
  ].filter((r) => !submitted[r.id]);
  writeJson(wpath('req', `${tag}-plan.json`), reqs);
  for (let i = 0; i < reqs.length; i += PER_BATCH) {
    await submit(`${tag}-${i / PER_BATCH}`, reqs.slice(i, i + PER_BATCH), notes, (h) => mine.get(h), { noKeeps: true });
  }
  console.log(JSON.stringify({ retry: tag, requests: reqs.length, spent: spent() }));
} else {
  const all = plan();
  const open = all.filter((r) => !submitted[r.id] && (!only || r.s === only));
  const chars = (rs) => rs.reduce((a, r) => a + r.hs.reduce((b, h) => b + byH.get(h).en.length + (byH.get(h).cur?.length ?? 0), 0), 0);
  for (const s of ['L', 'T']) {
    const rs = all.filter((r) => r.s === s);
    const o = open.filter((r) => r.s === s);
    console.log(`${s}: ${rs.length} requests, ${rs.reduce((a, r) => a + r.hs.length, 0)} units, ${chars(rs)} chars, effort ${EFFORT[s]}; open ${o.length} ≈ ${(o.length * rates[s]).toFixed(2)} USD`);
  }
  console.log(`spent so far: ${spent()} USD`);
  if (has('pilot')) {
    const spread = (rs, n) => rs.filter((_, i) => i % Math.max(1, Math.floor(rs.length / n)) === Math.floor(rs.length / n / 2)).slice(0, n);
    const pick = [...spread(open.filter((r) => r.s === 'L'), 10), ...spread(open.filter((r) => r.s === 'T'), 14)];
    await submit(`pilot-${stamp}`, pick);
  } else if (has('go')) {
    for (const s of ['L', 'T']) {
      const rs = open.filter((r) => r.s === s);
      for (let i = 0; i < rs.length; i += PER_BATCH) await submit(`${s}-${stamp}-${i / PER_BATCH}`, rs.slice(i, i + PER_BATCH));
    }
  }
}
