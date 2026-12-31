import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EXCLUDED_TABLES, countRows, dateOf, decrypt, encrypt, fileKey, planRetention, r2Client, settings, stampFrom, stampOf } from './lib.mjs';

const PASS = 'a passphrase of more than twenty';

test('encrypt/decrypt round trip; a wrong passphrase, a changed and a cut file fail', () => {
  const data = Buffer.from('geheim '.repeat(1000));
  const blob = encrypt(data, PASS);
  assert.ok(!blob.includes(Buffer.from('geheim')));
  assert.deepEqual(decrypt(blob, PASS), data);
  assert.notDeepEqual(encrypt(data, PASS), blob);
  assert.throws(() => decrypt(blob, `${PASS}x`));
  const changed = Buffer.from(blob);
  changed[100] ^= 1;
  assert.throws(() => decrypt(changed, PASS));
  assert.throws(() => decrypt(blob.subarray(0, -5), PASS));
  assert.throws(() => decrypt(Buffer.from('short'), PASS), /not a backup file/);
});

test('retention keeps 30 days and never fewer than the newest seven', () => {
  const now = new Date('2026-12-25T03:00:00Z');
  const day = (n) => stampOf(new Date(now.getTime() - n * 86_400_000));
  const nightly = Array.from({ length: 40 }, (_, i) => day(i));
  const { keep, expired } = planRetention(nightly, now);
  assert.equal(keep.length, 31);
  assert.equal(expired.length, 9);
  assert.ok(keep.includes(day(30)) && expired.includes(day(31)));
  const old = Array.from({ length: 9 }, (_, i) => day(100 + i));
  assert.deepEqual(planRetention(old, now).keep, old.slice(0, 7));
});

test('stamps and keys', () => {
  const d = new Date('2026-12-25T03:15:07Z');
  assert.equal(stampOf(d), '20261225T031507Z');
  assert.equal(dateOf('20261225T031507Z').getTime(), d.getTime());
  assert.equal(stampFrom('db/20261225T031507Z.sql.gz.enc'), '20261225T031507Z');
  const f = { path: 'uid/name.png', updatedAt: 'x', size: 3 };
  assert.ok(!fileKey(PASS, 'b', f).includes('uid'));
  assert.notEqual(fileKey(PASS, 'b', f), fileKey(PASS, 'b', { ...f, updatedAt: 'y' }));
  assert.notEqual(fileKey(PASS, 'b', f), fileKey(`${PASS}2`, 'b', f), 'a new passphrase stores the files again');
});

test('countRows reads COPY blocks and refuses a cut dump', () => {
  const sql = 'SET x;\nCOPY "public"."a" ("id") FROM stdin;\n1\n2\n\\.\n\nCOPY "auth"."users" ("id") FROM stdin;\n\\.\nRESET ALL;\n';
  assert.deepEqual(countRows(sql), { 'public.a': 2, 'auth.users': 0 });
  assert.throws(() => countRows('COPY "public"."a" ("id") FROM stdin;\n1\n'), /cut off inside public\.a/);
});

test('settings name what is missing and never print a value', () => {
  assert.throws(() => settings({ BACKUP_R2_BUCKET: 'b' }), (e) => /BACKUP_PASSPHRASE/.test(e.message) && !/BACKUP_R2_BUCKET/.test(e.message));
});

test('the B2 key switches the bucket, and B2 gets a signature for its region', async () => {
  const seen = [];
  const pass = { BACKUP_PASSPHRASE: 'x'.repeat(20) };
  const r2Env = { BACKUP_R2_ACCOUNT_ID: 'acc', BACKUP_R2_BUCKET: 'old', BACKUP_R2_ACCESS_KEY_ID: 'i', BACKUP_R2_SECRET_ACCESS_KEY: 's' };
  const b2Env = { BACKUP_B2_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com', BACKUP_B2_BUCKET: 'new', BACKUP_B2_KEY_ID: 'i', BACKUP_B2_APPLICATION_KEY: 's' };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push([url, /\/(auto|eu-central-003)\/s3/.exec(init.headers.authorization)[1]]); return new Response(''); };
  try {
    await settings({ ...pass, ...r2Env, BACKUP_B2_ENDPOINT: b2Env.BACKUP_B2_ENDPOINT, BACKUP_B2_BUCKET: 'new' }).r2.get('k');
    await settings({ ...pass, ...r2Env, ...b2Env }).r2.get('k');
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(seen, [['https://acc.r2.cloudflarestorage.com/old/k', 'auto'], ['https://s3.eu-central-003.backblazeb2.com/new/k', 'eu-central-003']]);
  assert.throws(() => settings({ ...pass, BACKUP_B2_KEY_ID: 'i' }), /BACKUP_B2_APPLICATION_KEY/);
});

test('the R2 client signs, pages and retries a 503 but not a 403', async () => {
  const calls = [];
  const answers = [
    [503, ''],
    [200, '<R><IsTruncated>true</IsTruncated><NextContinuationToken>t&amp;1</NextContinuationToken><Contents><Key>a</Key></Contents></R>'],
    [200, '<R><IsTruncated>false</IsTruncated><Contents><Key>b&amp;c</Key></Contents></R>'],
    [403, '<Error><Code>AccessDenied</Code></Error>'],
  ];
  const r2 = r2Client({ accountId: 'x', bucket: 'bk', accessKeyId: 'id', secretAccessKey: 's', fetchImpl: async (url, init) => {
    calls.push({ url, init });
    const [status, body] = answers.shift();
    return new Response(body, { status });
  } });
  assert.deepEqual(await r2.list('files/'), ['a', 'b&c']);
  assert.match(calls[2].url, /continuation-token=t%261/);
  assert.match(calls[0].init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/auto\/s3\/aws4_request/);
  await assert.rejects(r2.put('k', Buffer.from('x')), /HTTP 403 AccessDenied/);
  assert.equal(answers.length, 0);
});

test('every excluded public table still exists in the migrations', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const all = readdirSync(dir).filter((n) => n.endsWith('.sql')).map((n) => readFileSync(new URL(n, dir), 'utf8')).join('\n');
  for (const t of EXCLUDED_TABLES.filter((x) => x.startsWith('public.'))) assert.ok(all.includes(t.slice(7)), t);
});
