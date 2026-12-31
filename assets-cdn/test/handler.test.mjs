import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { configFrom, signedGet } from '../lib/b2.js';
import { readLimiter, requestedKey, serve } from '../lib/handler.js';

const ENV = { B2_S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com', B2_BUCKET: 'bucket', B2_KEY_ID: 'id', B2_APPLICATION_KEY: 'secret' };
const SHA = 'a'.repeat(64);
const HULL = `ship-skins/_hulls/${SHA}.glb`;
const ICON = 'ship-skins/AEGS_Idris/standard.webp';
const BUILD = '11111111-2222-4333-8444-555555555555';
/** What Vercel hands to the function: the path as the visitor wrote it, plus the decoded one from the rewrite. */
const url = (path) => `https://assets.example/${path}?key=${encodeURIComponent(decodeURIComponent(path))}`;

/** Runs one request against a B2 that answers `reply`, and counts what reaches B2. */
async function ask(target, reply = () => new Response('body', { headers: { etag: '"e"', 'content-length': '4' } }), init = {}, env = ENV) {
  const calls = [];
  const res = await serve(new Request(target, init), {
    env,
    now: () => new Date('2026-12-29T10:00:00Z'),
    fetchImpl: async (u, o) => {
      calls.push({ u, o });
      return reply();
    },
  });
  return { res, calls };
}

describe('what reaches B2', () => {
  it('asks for the object itself, signed, without the visitor\'s Range or If-None-Match', async () => {
    const { res, calls } = await ask(url(HULL), undefined, { headers: { range: 'bytes=0-9', 'if-none-match': '"e"' } });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'body');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].u, `https://s3.eu-central-003.backblazeb2.com/bucket/${HULL}`);
    assert.deepEqual(Object.keys(calls[0].o.headers).sort(), ['authorization', 'x-amz-content-sha256', 'x-amz-date']);
  });

  for (const [why, target] of [
    ['an extra query', `${url(HULL)}&x=1`],
    ['a second key', `${url(HULL)}&key=${ICON}`],
    ['no key', 'https://assets.example/api/object'],
    ['an escaped hyphen', url(HULL.replace('-', '%2D'))],
    ['an escaped slash', url(HULL.replace('/', '%2F'))],
    ['an escaped letter', url(HULL.replace('hulls', '%68ulls'))],
    ['the function\'s own address', `https://assets.example/api/object?key=${HULL}`],
    ['a leading slash', url(`/${HULL}`)],
    ['traversal', url('ship-skins/%2E%2E%2Fdiag/a.json')],
    ['the diagnostic logs', url('diag/2026-12-29/a.log')],
    ['the translator\'s work files', url('translation-work/learn-de/state.json')],
    ['a translation overlay (signed-in users only)', url('translation-overlay/de/latest.json')],
  ]) {
    it(`refuses ${why} without a read`, async () => {
      const { res, calls } = await ask(target);
      assert.equal(res.status, 404);
      assert.equal(calls.length, 0);
    });
  }

  it('answers OPTIONS and refuses writes without a read', async () => {
    const options = await ask(url(HULL), undefined, { method: 'OPTIONS' });
    assert.equal(options.res.status, 204);
    assert.equal(options.res.headers.get('access-control-allow-origin'), '*');
    const post = await ask(url(HULL), undefined, { method: 'POST' });
    assert.equal(post.res.status, 405);
    assert.equal(options.calls.length + post.calls.length, 0);
  });
});

describe('caching', () => {
  const cdn = async (key) => (await ask(url(key))).res.headers;
  it('keeps content-addressed objects for a year', async () => {
    const h = await cdn(HULL);
    assert.equal(h.get('vercel-cdn-cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(h.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(h.get('content-type'), 'model/gltf-binary');
    assert.equal(h.get('etag'), '"e"');
    assert.equal(h.get('access-control-allow-origin'), '*');
  });
  it('serves an overwritable object stale while it is refreshed', async () => {
    const h = await cdn(ICON);
    assert.equal(h.get('vercel-cdn-cache-control'), 'public, max-age=3600, stale-while-revalidate=2592000');
    assert.equal(h.get('cache-control'), 'public, max-age=3600, stale-while-revalidate=86400');
  });
  it('looks at a build index again after five minutes', async () => {
    assert.match((await cdn(`codex-lists/${BUILD}/index.json`)).get('vercel-cdn-cache-control'), /max-age=300,/);
  });
  it('gives HEAD the headers and no body', async () => {
    const { res } = await ask(url(HULL), undefined, { method: 'HEAD' });
    assert.equal(res.headers.get('content-length'), '4');
    assert.equal(await res.text(), '');
  });
});

describe('when B2 does not deliver', () => {
  it('keeps a miss short in the CDN and out of the browser', async () => {
    const { res } = await ask(url(HULL), () => new Response('<Error/>', { status: 404 }));
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('vercel-cdn-cache-control'), 'public, max-age=300');
  });
  for (const [why, reply, reason] of [
    ['a reached daily cap', () => new Response('<Error/>', { status: 403 }), 'refused'],
    ['an outage', () => new Response('', { status: 500 }), 'upstream-500'],
    ['no connection', () => { throw new TypeError('fetch failed'); }, 'unreachable'],
  ]) {
    it(`answers ${why} with an uncached 503`, async () => {
      const { res } = await ask(url(HULL), reply);
      assert.equal(res.status, 503);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('vercel-cdn-cache-control'), null);
      assert.equal(res.headers.get('x-assets-reason'), reason);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      assert.ok(!(await res.text()).includes('Error'));
    });
  }
  it('does not ask without a complete configuration', async () => {
    const { res, calls } = await ask(url(HULL), undefined, {}, { ...ENV, B2_KEY_ID: '' });
    assert.equal(res.status, 503);
    assert.equal(calls.length, 0);
  });
});

describe('reads per address', () => {
  const read = async (mayRead, ip, day = '2026-12-29') => {
    let asked = 0;
    const res = await serve(new Request(url(HULL), { headers: { 'x-real-ip': ip } }), {
      env: ENV, mayRead, now: () => new Date(`${day}T10:00:00Z`), fetchImpl: async () => { asked++; return new Response('x'); },
    });
    return [res.status, asked];
  };
  it('stops one address without a read, lets others through and starts again the next day', async () => {
    const mayRead = readLimiter(2);
    assert.deepEqual(await read(mayRead, '1.1.1.1'), [200, 1]);
    assert.deepEqual(await read(mayRead, '1.1.1.1'), [200, 1]);
    assert.deepEqual(await read(mayRead, '1.1.1.1'), [429, 0]);
    assert.deepEqual(await read(mayRead, '2.2.2.2'), [200, 1]);
    assert.deepEqual(await read(mayRead, '1.1.1.1', '2026-12-30'), [200, 1]);
  });
});

it('signs the way B2 accepts (value taken from an implementation checked by live-check.mjs)', () => {
  const { headers } = signedGet(configFrom(ENV), ICON, new Date('2026-12-29T10:00:00Z'));
  assert.equal(headers['x-amz-date'], '20261229T100000Z');
  assert.match(headers.authorization, /Credential=id\/20261229\/eu-central-003\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=692c780f2a8ff946d53d83ec957a9db8d6c07aa92f526e627ec0842064e4eeb5$/);
});

it('takes only a Backblaze endpoint', () => {
  assert.equal(configFrom({ ...ENV, B2_S3_ENDPOINT: 'https://evil.example' }), null);
  assert.equal(requestedKey(url(ICON)), ICON);
});
