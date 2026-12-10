// Claude API access of the run, dependency-free (plain fetch, like the devops plugin's own client):
// a streamed call for the small steps and Message Batches (-50 %) for the bulk.
// Model: claude-opus-5-5 (thinking is always on; depth by output_config.effort).

import { apiKey, bookSpend, CAP_USD, readJson, spent, usageUsd, wpath, writeJson } from './lib.mjs';

export const MODEL = process.env.REVISION_MODEL || 'claude-opus-5-5';

// Fixed host: the session's own ANTHROPIC_BASE_URL / ANTHROPIC_API_KEY must not reach these calls.
const API = 'https://api.anthropic.com/v1';
const RESULTS_HOST = 'api.anthropic.com';
const headers = () => ({ 'content-type': 'application/json', 'x-api-key': apiKey(), 'anthropic-version': '2023-06-01' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch with retries on 408/429/5xx and network errors; any other status throws with the API's message. */
async function api(method, url, body, tries = 6) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { method, headers: headers(), ...(body ? { body: JSON.stringify(body) } : {}) });
      if (res.ok) return res;
      const text = await res.text();
      let msg = `HTTP ${res.status}`;
      try {
        msg += ` ${JSON.parse(text).error?.message ?? ''}`;
      } catch { /* not JSON */ }
      last = new Error(msg);
      if (![408, 409, 429, 500, 502, 503, 504, 529].includes(res.status)) throw Object.assign(last, { fatal: true });
    } catch (e) {
      if (e.fatal) throw e;
      last = e;
    }
    await sleep(Math.min(60_000, 1500 * 2 ** i));
  }
  throw last;
}

export function params({ system, user, schema, effort = 'medium', maxTokens = 32000 }) {
  return {
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort, format: { type: 'json_schema', schema } },
  };
}

function parse(message) {
  if (message.stop_reason !== 'end_turn') return { ok: false, why: message.stop_reason ?? 'no_stop' };
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return { ok: true, json: JSON.parse(text) };
  } catch {
    return { ok: false, why: 'bad_json' };
  }
}

/** Reads a streamed message (server-sent events) into { content, stop_reason, usage }. */
async function readStream(res) {
  const message = { content: [], stop_reason: null, usage: {} };
  const blocks = [];
  const dec = new TextDecoder();
  let buf = '';
  const onEvent = (raw) => {
    const data = raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('');
    if (!data) return;
    const ev = JSON.parse(data);
    if (ev.type === 'message_start') Object.assign(message.usage, ev.message.usage);
    else if (ev.type === 'content_block_start') blocks[ev.index] = { type: ev.content_block.type, text: ev.content_block.text ?? '' };
    else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') blocks[ev.index].text += ev.delta.text;
    else if (ev.type === 'message_delta') {
      message.stop_reason = ev.delta.stop_reason ?? message.stop_reason;
      Object.assign(message.usage, ev.usage ?? {});
    } else if (ev.type === 'error') throw new Error(`stream: ${ev.error?.message ?? 'error'}`);
  };
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
    let at;
    while ((at = buf.indexOf('\n\n')) >= 0) {
      onEvent(buf.slice(0, at));
      buf = buf.slice(at + 2);
    }
  }
  if (buf.trim()) onEvent(buf);
  message.content = blocks.filter(Boolean);
  return message;
}

/** One streamed request at list price; booked under `what`. */
export async function call(what, p) {
  if (spent() >= CAP_USD) throw new Error(`spend cap reached (${spent()} USD)`);
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const message = await readStream(await api('POST', `${API}/messages`, { ...p, stream: true }));
      bookSpend(what, usageUsd(MODEL, message.usage, false));
      return parse(message);
    } catch (e) {
      if (e.fatal) throw e;
      last = e;
      await sleep(5000 * (i + 1));
    }
  }
  throw last;
}

/** Creates a batch and records it in work/batches.json; `est` is the estimate held against the cap. */
export async function submitBatch(name, requests, est) {
  const f = wpath('batches.json');
  const all = readJson(f, {});
  if (all[name]?.id) return all[name];
  const open = Object.values(all).filter((b) => !b.booked).reduce((a, b) => a + (b.est ?? 0), 0);
  if (spent() + open + est > CAP_USD) throw new Error(`batch ${name}: estimate ${est.toFixed(2)} USD would pass the cap (${spent()} spent, ${open.toFixed(2)} open)`);
  const batch = await (await api('POST', `${API}/messages/batches`, { requests }, 2)).json();
  all[name] = { id: batch.id, n: requests.length, est, at: new Date().toISOString() };
  writeJson(f, all);
  return all[name];
}

export async function batchStatus(id) {
  const b = await (await api('GET', `${API}/messages/batches/${id}`)).json();
  return { status: b.processing_status, counts: b.request_counts, results_url: b.results_url };
}

/** Reads an ended batch: custom_id -> { ok, json | why, usage }; books the real cost once per batch name. */
export async function readBatch(name) {
  const f = wpath('batches.json');
  const rec = readJson(f, {})[name];
  if (!rec?.id) throw new Error(`no batch ${name}`);
  const st = await batchStatus(rec.id);
  if (st.status !== 'ended') throw new Error(`batch ${name} is ${st.status}`);
  const url = new URL(st.results_url);
  if (url.protocol !== 'https:' || url.hostname !== RESULTS_HOST) throw new Error('results_url is not on the API host');
  const text = await (await api('GET', url.href)).text();
  const out = new Map();
  let usd = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (r.result.type !== 'succeeded') {
      out.set(r.custom_id, { ok: false, why: r.result.type });
      continue;
    }
    usd += usageUsd(MODEL, r.result.message.usage, true);
    out.set(r.custom_id, { ...parse(r.result.message), usage: r.result.message.usage });
  }
  const all = readJson(f, {});
  if (!all[name].booked) {
    bookSpend(`batch:${name}`, usd);
    all[name] = { ...all[name], booked: true, usd: Math.round(usd * 100) / 100 };
    writeJson(f, all);
  }
  return out;
}
