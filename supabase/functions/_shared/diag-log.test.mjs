// node --test supabase/functions/_shared/diag-log.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, it } from 'node:test';

// _r2.ts imports aws4fetch from esm.sh (Deno); stub that one specifier for Node.
register(
  'data:text/javascript,' +
    encodeURIComponent(`export async function resolve(s, c, n) {
      if (s.startsWith('https://esm.sh/aws4fetch')) return { url: 'data:text/javascript,export class AwsClient {}', shortCircuit: true };
      return n(s, c);
    }`),
);
const { diagLogWriter } = await import('./diag-log.ts');

/** R2 as the writer sees it; without an analytics token the usage is unknown. */
function r2() {
  const puts = [];
  const cfg = {
    origin: 'https://s3.test', book: null, accountId: 'acc', bucket: 'b', quotaBytes: 1, analyticsToken: '',
    client: { fetch: async (url, init) => { puts.push([init.method, url]); return new Response('', { status: 200 }); } },
  };
  return { cfg, puts };
}
const upload = async (_cfg, text) => ({ key: 'diag/x', url: 'r2://b/diag/x', bytes: text.length, truncated: false });

describe('diagLogWriter', () => {
  it('writes nothing while the usage is unknown, and does not throw', async () => {
    const { cfg, puts } = r2();
    assert.equal(await diagLogWriter(cfg)('log'), null);
    assert.deepEqual(puts, []);
  });
  it('asks the guard once per request, whatever it answers', async () => {
    for (const [answer, stored] of [[null, 3], ['near the free tier', 0]]) {
      let asked = 0;
      const store = diagLogWriter(r2().cfg, { blocked: async () => (asked++, answer), upload });
      const logs = [await store('a'), await store('b'), await store('c')];
      assert.equal(asked, 1);
      assert.equal(logs.filter(Boolean).length, stored);
    }
  });
  it('a failing guard blocks, a failing upload loses only its own log', async () => {
    const { cfg } = r2();
    assert.equal(await diagLogWriter(cfg, { blocked: async () => { throw new Error('x'); }, upload })('a'), null);
    let n = 0;
    const store = diagLogWriter(cfg, { blocked: async () => null, upload: async (c, t) => { if (n++ === 0) throw new Error('HTTP 500'); return upload(c, t); } });
    assert.equal(await store('a'), null);
    assert.equal((await store('b')).bytes, 1);
  });
  it('without R2 there is nothing to do', async () => {
    assert.equal(await diagLogWriter(null)('a'), null);
  });
});
