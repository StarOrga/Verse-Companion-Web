// The provider's key stays in the edge function: the worker (worker.ts) asks it for the four calls of `Llm`.
//   POST { op: 'llm', call: 'create' | 'ended' | 'results' | 'cancel', … }   service-role key only
// Both ends live here so that they cannot drift apart. What the machine decides on an error is kept: a refusal of the
// provider (4xx) comes back with its status, everything else as an error without one (_job_run.ts createBatch).

import type { BatchResult, Llm } from './_job.ts';

type Body = { call?: unknown; id?: unknown; requests?: unknown; record?: unknown };

/** `storage` = where the edge function keeps its files: the worker must use the same bucket (`checkHost`). */
export async function serveLlm(llm: Llm | null, body: Body, headers: Record<string, string>, storage = ''): Promise<Response> {
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { ...headers, 'content-type': 'application/json' } });
  if (body.call === 'ping') return json({ ok: true, configured: !!llm, storage });
  if (!llm) return json({ error: 'translate.no_api_key' }, 424);
  const id = String(body.id ?? '');
  if (body.call !== 'create' && !/^[A-Za-z0-9_-]{4,128}$/.test(id)) return json({ error: 'bad_params' }, 400);
  try {
    switch (body.call) {
      case 'create':
        if (!Array.isArray(body.requests) || !body.requests.length) return json({ error: 'bad_params' }, 400);
        return json(await llm.createBatch(body.requests as Parameters<Llm['createBatch']>[0]));
      case 'ended':
        return json({ ended: await llm.isEnded(id) });
      case 'cancel':
        await llm.cancel(id);
        return json({ ok: true });
      case 'results': {
        const rows = llm.results(id, { record: body.record !== false })[Symbol.asyncIterator]();
        const enc = new TextEncoder();
        const line = (v: unknown) => enc.encode(JSON.stringify(v) + '\n');
        return new Response(new ReadableStream<Uint8Array>({
          async pull(c) {
            try {
              const n = await rows.next();
              if (n.done) {
                c.enqueue(line({ end: true })); // without this line the reader knows that rows are missing
                c.close();
              } else c.enqueue(line(n.value));
            } catch (e) {
              c.error(e);
            }
          },
          async cancel() { await rows.return?.(undefined); },
        }), { headers: { ...headers, 'content-type': 'application/x-ndjson' } });
      }
      default:
        return json({ error: 'bad_params' }, 400);
    }
  } catch (e) {
    const status = (e as { status?: unknown })?.status;
    const refused = typeof status === 'number' && status >= 400 && status < 500;
    return json({ error: 'provider', ...(refused ? { provider_status: status } : {}) }, 502);
  }
}

/**
 * Why the worker must not start or go on, or null. Job rows are shared, files are not: with the edge function on
 * another bucket (a switch half done, a way back) a plan would be missing there and its paid batches be dropped.
 */
export async function checkHost(url: string, serviceKey: string, storage: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'llm', call: 'ping' }),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!res?.ok) return `edge function answers ${res ? `HTTP ${res.status}` : 'nothing'}`;
  const host = await res.json().catch(() => null) as { configured?: unknown; storage?: unknown } | null;
  if (host?.configured !== true) return 'edge function has no provider key';
  return host.storage === storage ? null : 'edge function uses another bucket';
}

/** Answers of the edge function or its gateway that come before the provider is asked: nothing can have been created. */
const NEVER_SENT = new Set([400, 401, 403, 404, 413, 424]);

class ProviderError extends Error {
  status?: number;
}

/** `Llm` over the edge function at `url`. */
export function remoteLlm(url: string, serviceKey: string, fetchImpl: typeof fetch = fetch): Llm {
  const call = async (body: Record<string, unknown>, timeoutMs: number): Promise<Response> => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'llm', ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return res;
    const err = new ProviderError(`llm ${body.call} failed: HTTP ${res.status}`);
    const s = (await res.json().catch(() => null))?.provider_status;
    if (typeof s === 'number') err.status = s;
    else if (NEVER_SENT.has(res.status)) err.status = res.status;
    throw err;
  };
  return {
    // Longer than the edge function's own limit for a create: its answer decides, never ours.
    createBatch: async (requests) => (await call({ call: 'create', requests }, 120_000)).json(),
    isEnded: async (id) => (await (await call({ call: 'ended', id }, 60_000)).json()).ended === true,
    cancel: async (id) => { await (await call({ call: 'cancel', id }, 60_000)).body?.cancel(); },
    async *results(id, opts): AsyncGenerator<BatchResult> {
      const res = await call({ call: 'results', id, record: opts?.record !== false }, 140_000);
      let rest = '';
      let ended = false;
      const dec = new TextDecoder();
      for await (const bytes of res.body!) {
        rest += dec.decode(bytes, { stream: true });
        const lines = rest.split('\n');
        rest = lines.pop()!;
        for (const l of lines) {
          const row = JSON.parse(l);
          if (row.end === true) ended = true;
          else yield row as BatchResult;
        }
      }
      if (!ended) throw new ProviderError('llm results ended early');
    },
  };
}
