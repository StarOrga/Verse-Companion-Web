// Shared parts of the user-data backup (docs/backup.md): encryption, the R2 client, retention, dump reading.
// No dependencies: node:crypto signs the S3 requests and encrypts.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync } from 'node:crypto';

export const KEEP_DAYS = 30;
/** However old: a broken schedule must not end in an empty bucket. */
export const KEEP_AT_LEAST = 7;

/** Tables the backup leaves out: game data that a new upload brings back, logs, and live sign-in tokens. */
export const EXCLUDED_TABLES = [
  'public.codex_payloads', 'public.codex_locale_strings', 'public.codex_ammunition_rows', 'public.codex_blueprints_rows',
  'public.codex_components_rows', 'public.codex_items_rows', 'public.codex_manufacturers_rows', 'public.codex_ships_rows',
  'public.codex_silhouettes_rows', 'public.codex_weapons_rows', 'public.codex_ammo_weapons', 'public.codex_blueprint_ingredients',
'public.codex_item_ports', 'public.codex_keybinds', 'public.codex_locations', 'public.codex_missions',
  'public.codex_ship_fit_ports', 'public.codex_silhouette_skips', 'public.api_request_log', 'public.handoff_codes',
  'auth.audit_log_entries', 'auth.flow_state', 'auth.sessions', 'auth.refresh_tokens', 'auth.mfa_amr_claims', 'auth.one_time_tokens',
];

/** Private buckets with files only users can make; everything else can be uploaded or fetched again. */
export const FILE_BUCKETS = ['feedback-images', 'game-telemetry-recordings'];

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

// ---------------------------------------------------------------- encryption
// File = "VCB1" + salt(16) + iv(12) + AES-256-GCM ciphertext + tag(16). The tag makes a changed or cut file fail.
const MAGIC = Buffer.from('VCB1');
const keyCache = new Map();
function keyFor(passphrase, salt) {
  const id = salt.toString('hex') + sha256(passphrase);
  if (!keyCache.has(id)) keyCache.set(id, scryptSync(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }));
  return keyCache.get(id);
}

/** One salt per process: deriving a key per file would cost a run with hundreds of files minutes. */
const runSalt = randomBytes(16);

export function encrypt(data, passphrase, salt = runSalt) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(passphrase, salt), iv);
  return Buffer.concat([MAGIC, salt, iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}

export function decrypt(blob, passphrase) {
  if (blob.length < 48 || !blob.subarray(0, 4).equals(MAGIC)) throw new Error('not a backup file');
  const decipher = createDecipheriv('aes-256-gcm', keyFor(passphrase, blob.subarray(4, 20)), blob.subarray(20, 32));
  decipher.setAuthTag(blob.subarray(-16));
  return Buffer.concat([decipher.update(blob.subarray(32, -16)), decipher.final()]);
}

// ---------------------------------------------------------------- the bucket (S3, SigV4): Backblaze B2 or Cloudflare R2
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function r2Client({ accountId, bucket, accessKeyId, secretAccessKey, endpoint, fetchImpl = fetch }) {
  const base = endpoint ?? `https://${accountId}.r2.cloudflarestorage.com`;
  const host = new URL(base).host;
  // B2 checks the region of the signature, R2 takes "auto".
  const region = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/.exec(host)?.[1] ?? 'auto';
  async function call(method, key, { query = {}, body } = {}) {
    const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = amzDate.slice(0, 8);
    const path = `/${bucket}${key ? `/${key.split('/').map(enc).join('/')}` : ''}`;
    const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(String(query[k]))}`).join('&');
    const payload = sha256(body ?? '');
    const headers = { host, 'x-amz-content-sha256': payload, 'x-amz-date': amzDate };
    const names = Object.keys(headers).sort();
    const canonical = [method, path, qs, ...names.map((h) => `${h}:${headers[h]}`), '', names.join(';'), payload].join('\n');
    const scope = `${day}/${region}/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
    const signing = [day, region, 's3', 'aws4_request'].reduce((k, part) => hmac(k, part), `AWS4${secretAccessKey}`);
    const signature = createHmac('sha256', signing).update(toSign).digest('hex');
    const { host: _host, ...sent } = headers;
    return fetchImpl(`${base}${path}${qs ? `?${qs}` : ''}`, {
      method,
      body,
      headers: { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` },
      signal: AbortSignal.timeout(300_000),
    });
  }
  /** Three tries: one dropped connection must not cost the night. */
  async function ok(method, key, opts, accept404 = false) {
    for (let attempt = 1; ; attempt++) {
      let problem;
      try {
        const res = await call(method, key, opts);
        if (res.ok || (accept404 && res.status === 404)) return res;
        problem = `HTTP ${res.status} ${(/<Code>([^<]+)</.exec(await res.text()) ?? [])[1] ?? ''}`;
        if (res.status < 500 && res.status !== 429) attempt = 3;
      } catch (e) {
        problem = e.name;
      }
      if (attempt >= 3) throw new Error(`storage ${method} ${key || 'list'} failed: ${problem}`);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  return {
    put: (key, body) => ok('PUT', key, { body }).then(() => undefined),
    get: (key) => ok('GET', key).then(async (r) => Buffer.from(await r.arrayBuffer())),
    delete: (key) => ok('DELETE', key, {}, true).then(() => undefined),
    async list(prefix) {
      const keys = [];
      for (let token; ; ) {
        const xml = await (await ok('GET', '', { query: { 'list-type': 2, prefix, ...(token ? { 'continuation-token': token } : {}) } })).text();
        for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(unxml(m[1]));
        token = /<IsTruncated>true</.test(xml) ? unxml(/<NextContinuationToken>([^<]+)</.exec(xml)[1]) : null;
        if (!token) return keys;
      }
    },
  };
}
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

// ---------------------------------------------------------------- names and retention
/** 20261225T031500Z: sorts by time and needs no escaping. */
export const stampOf = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
export const dateOf = (stamp) => new Date(stamp.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
export const manifestKey = (stamp) => `manifests/${stamp}.json.enc`;
export const dumpKey = (stamp) => `db/${stamp}.sql.gz.enc`;
export const stampFrom = (key) => (/\/(\d{8}T\d{6}Z)\./.exec(key) ?? [])[1] ?? null;

/** Splits the stamps into kept and expired: 30 days, but never fewer than the newest seven. */
export function planRetention(stamps, now, keepDays = KEEP_DAYS, atLeast = KEEP_AT_LEAST) {
  const newestFirst = [...stamps].sort().reverse();
  const limit = now.getTime() - keepDays * 86_400_000;
  const keep = newestFirst.filter((s, i) => i < atLeast || dateOf(s).getTime() >= limit);
  return { keep, expired: newestFirst.filter((s) => !keep.includes(s)) };
}

/**
 * One stored copy per version of a file, however many nights refer to it. Keyed with the passphrase: the path stays
 * out of the name, and after a change of the passphrase every file is stored again instead of pointing to a copy
 * the new one cannot read.
 */
export const fileKey = (passphrase, bucket, f) =>
  `files/${bucket}/${hmac(`file-name:${passphrase}`, `${bucket}\n${f.path}\n${f.updatedAt}\n${f.size}`).toString('hex')}.enc`;

// ---------------------------------------------------------------- dump reading
/** Rows per table of a `COPY … FROM stdin` dump: { 'public.profiles': 12 }. */
export function countRows(sql) {
  const counts = {};
  let table = null;
  for (const line of sql.split('\n')) {
    if (table) {
      if (line === '\\.') table = null;
      else counts[table]++;
      continue;
    }
    const m = /^COPY "([^"]+)"\."([^"]+)" .*FROM stdin;$/.exec(line);
    if (m) counts[(table = `${m[1]}.${m[2]}`)] = 0;
  }
  if (table) throw new Error(`dump is cut off inside ${table}`);
  return counts;
}

export function settings(env = process.env) {
  // B2 as soon as its key is there; without it the bucket at Cloudflare, as before.
  const b2 = !!env.BACKUP_B2_KEY_ID?.trim();
  const names = b2
    ? ['BACKUP_B2_ENDPOINT', 'BACKUP_B2_BUCKET', 'BACKUP_B2_KEY_ID', 'BACKUP_B2_APPLICATION_KEY', 'BACKUP_PASSPHRASE']
    : ['BACKUP_R2_ACCOUNT_ID', 'BACKUP_R2_BUCKET', 'BACKUP_R2_ACCESS_KEY_ID', 'BACKUP_R2_SECRET_ACCESS_KEY', 'BACKUP_PASSPHRASE'];
  const missing = names.filter((n) => !env[n]?.trim());
  if (missing.length) throw new Error(`missing settings: ${missing.join(', ')} (docs/backup.md § Setup)`);
  if (env.BACKUP_PASSPHRASE.length < 20) throw new Error('BACKUP_PASSPHRASE needs at least 20 characters');
  return {
    passphrase: env.BACKUP_PASSPHRASE,
    r2: b2 ? r2Client({
      endpoint: env.BACKUP_B2_ENDPOINT, bucket: env.BACKUP_B2_BUCKET,
      accessKeyId: env.BACKUP_B2_KEY_ID, secretAccessKey: env.BACKUP_B2_APPLICATION_KEY,
    }) : r2Client({
      accountId: env.BACKUP_R2_ACCOUNT_ID, bucket: env.BACKUP_R2_BUCKET, endpoint: env.BACKUP_R2_ENDPOINT,
      accessKeyId: env.BACKUP_R2_ACCESS_KEY_ID, secretAccessKey: env.BACKUP_R2_SECRET_ACCESS_KEY,
    }),
  };
}

export const readManifest = async (r2, passphrase, stamp) => JSON.parse(decrypt(await r2.get(manifestKey(stamp)), passphrase).toString('utf8'));
