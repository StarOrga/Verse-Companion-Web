import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerRelease, rollbackRelease } from './register-desktop-release.mjs';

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

// ---- rollback after a failed post-register verification --------------------

function stateFetch(calls, { alpha }) {
  return async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, path: url.split('/rest/v1/')[1], body: init.body });
    const json = (b) => ({ ok: true, status: 200, text: async () => JSON.stringify(b) });
    if (method === 'GET' && url.includes('desktop_releases?product=')) return json([]);
    if (method === 'GET' && url.includes('desktop_channels')) return json(alpha.current ? [{ release_id: alpha.current }] : []);
    if (method === 'POST' && url.includes('desktop_releases')) return json([{ id: 'new' }]);
    if (method === 'POST' && url.includes('desktop_channels')) { alpha.current = 'new'; return { ok: true, status: 201, text: async () => '' }; }
    if (method === 'PATCH') { alpha.current = JSON.parse(init.body).release_id; return { ok: true, status: 204, text: async () => '' }; }
    if (method === 'DELETE' && url.includes('desktop_channels')) { alpha.current = null; return { ok: true, status: 204, text: async () => '' }; }
    return { ok: true, status: 204, text: async () => '' };
  };
}

test('register reports the previous alpha pointer for rollback', async () => {
  const calls = [];
  let state;
  await registerRelease({ ...base, fetchImpl: stateFetch(calls, { alpha: { current: 'old' } }), onRegistered: (s) => { state = s; } });
  assert.deepEqual(state, { product: 'uploader', version: '1.2.3', releaseId: 'new', previousAlphaReleaseId: 'old' });
});

test('a failed read-back puts the old pointer back and frees the version for a re-run', async () => {
  const calls = [];
  const alpha = { current: 'old' };
  const inner = stateFetch(calls, { alpha });
  let failed = false;
  const fetchImpl = async (url, init = {}) => {
    if (!failed && alpha.current === 'new' && (init.method ?? 'GET') === 'GET') { failed = true; throw new Error('fetch failed'); }
    return inner(url, init);
  };
  let state = null;
  await assert.rejects(registerRelease({ ...base, fetchImpl, onRegistered: (s) => { state = s; } }), /fetch failed/);
  assert.equal(state, null);
  assert.equal(alpha.current, 'old');
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path.startsWith('desktop_releases?id=eq.new')));
});

test('rollback restores the previous alpha pointer, then deletes the new row', async () => {
  const calls = [];
  const alpha = { current: 'old' };
  const fetchImpl = stateFetch(calls, { alpha });
  let state;
  await registerRelease({ ...base, fetchImpl, onRegistered: (s) => { state = s; } });
  assert.equal(alpha.current, 'new');
  calls.length = 0;
  await rollbackRelease({ baseUrl: base.baseUrl, serviceKey: 'k', product: 'uploader', ...state, fetchImpl });
  assert.equal(alpha.current, 'old');
  const order = calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path.split('?')[0]}`);
  assert.deepEqual(order, ['PATCH desktop_channels', 'DELETE desktop_releases']);
});

test('rollback of a first-ever release drops the alpha pointer and the row', async () => {
  const calls = [];
  const alpha = { current: null };
  const fetchImpl = stateFetch(calls, { alpha });
  let state;
  await registerRelease({ ...base, fetchImpl, onRegistered: (s) => { state = s; } });
  await rollbackRelease({ baseUrl: base.baseUrl, serviceKey: 'k', product: 'uploader', ...state, fetchImpl });
  assert.equal(alpha.current, null);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path.startsWith('desktop_releases?id=eq.new')));
});

test('rollback leaves a foreign alpha pointer alone and is safe to run twice', async () => {
  const calls = [];
  const alpha = { current: 'someone-else' };
  await rollbackRelease({ baseUrl: base.baseUrl, serviceKey: 'k', product: 'uploader', releaseId: 'new', previousAlphaReleaseId: 'old', fetchImpl: stateFetch(calls, { alpha }) });
  assert.equal(alpha.current, 'someone-else');
  assert.ok(!calls.some((c) => c.path.startsWith('desktop_channels') && c.method !== 'GET'));
});

test('rollback validates its input', async () => {
  await assert.rejects(rollbackRelease({ ...base, product: 'nope', releaseId: 'x' }), /unknown product/);
  await assert.rejects(rollbackRelease({ ...base, releaseId: '' }), /releaseId/);
});
