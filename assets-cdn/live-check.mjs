// Asks the real bucket through the handler, with one small object of its own that is deleted again.
//   node assets-cdn/live-check.mjs <env file with B2_* values>     needs a key that may write
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
import { configFrom } from './lib/b2.js';
import { serve } from './lib/handler.js';

const env = parseEnv(readFileSync(process.argv[2], 'utf8'));
const cfg = configFrom(env);
assert.ok(cfg, 'the file lacks a B2_* value');
const key = 'codex-lists/00000000-0000-4000-8000-000000000000/livecheck/facets.json';
const hash = (s) => createHash('sha256').update(s).digest('hex');
const mac = (k, s) => createHmac('sha256', k).update(s).digest();

/** Signed by hand here, so the module under test is not its own witness for PUT and DELETE. */
async function write(method, body = '', query = '') {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const scope = `${stamp.slice(0, 8)}/${cfg.region}/s3/aws4_request`;
  const path = `/${cfg.bucket}/${key}`;
  const signed = 'host;x-amz-content-sha256;x-amz-date';
  const canonical = `${method}\n${path}\n${query}\nhost:${cfg.host}\nx-amz-content-sha256:${hash(body)}\nx-amz-date:${stamp}\n\n${signed}\n${hash(body)}`;
  const k = mac(mac(mac(mac(`AWS4${cfg.applicationKey}`, stamp.slice(0, 8)), cfg.region), 's3'), 'aws4_request');
  const signature = mac(k, `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${hash(canonical)}`).toString('hex');
  const res = await fetch(`https://${cfg.host}${path}${query ? `?${query}` : ''}`, {
    method,
    body: body || undefined,
    headers: { 'x-amz-date': stamp, 'x-amz-content-sha256': hash(body), authorization: `AWS4-HMAC-SHA256 Credential=${cfg.keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}` },
  });
  assert.ok(res.ok, `${method} answered ${res.status}`);
  return res.headers.get('x-amz-version-id');
}

const ask = (method) => serve(new Request(`https://x/api/object?key=${key}`, { method }), { env });
const body = '{"live":true}';
const version = await write('PUT', body);
try {
  const got = await ask('GET');
  assert.equal(got.status, 200);
  assert.equal(await got.text(), body);
  assert.match(got.headers.get('vercel-cdn-cache-control'), /immutable/);
  assert.equal((await ask('HEAD')).headers.get('content-length'), String(body.length));
} finally {
  await write('DELETE', '', `versionId=${encodeURIComponent(version)}`);
}
assert.equal((await ask('GET')).status, 404);
const denied = await serve(new Request(`https://x/api/object?key=${key}`), { env: { ...env, B2_APPLICATION_KEY: 'wrong' } });
assert.equal(denied.status, 503);
console.log('live check passed: GET, HEAD, missing key, refused key; the test object is gone');
