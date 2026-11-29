import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerRelease } from './register-desktop-release.mjs';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const base = { baseUrl: 'https://x.supabase.co', serviceKey: 'k', product: 'uploader', version: '1.2.3', token: TOKEN, platforms: { 'win-x64-setup': { url: 'u' } } };

function fakeFetch(existing, calls) {
  return async (url, init = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url.split('/rest/v1/')[1]}`);
    const json = (b) => ({ ok: true, status: 200, text: async () => JSON.stringify(b) });
    if (url.includes('desktop_releases?product=')) return json(existing);
    if (init.method === 'POST' && url.includes('desktop_releases')) return json([{ id: 'rid' }]);
    if (init.method === 'POST') return { ok: true, status: 201, text: async () => '' };
    return json([{ release_id: 'rid' }]);
  };
}

test('inserts the row, then points alpha at it', async () => {
  const calls = [];
  assert.equal(await registerRelease({ ...base, fetchImpl: fakeFetch([], calls) }), 'rid');
  assert.ok(calls.some((c) => c.startsWith('POST desktop_channels?on_conflict=product,channel')));
});

test('refuses a version that is already registered', async () => {
  const calls = [];
  await assert.rejects(registerRelease({ ...base, fetchImpl: fakeFetch([{ id: 'old' }], calls) }), /already registered/);
  assert.equal(calls.filter((c) => c.startsWith('POST')).length, 0);
});

test('rejects a non-UUID token and empty platforms', async () => {
  await assert.rejects(registerRelease({ ...base, token: 'nope' }), /UUID/);
  await assert.rejects(registerRelease({ ...base, platforms: {} }), /platforms/);
});
