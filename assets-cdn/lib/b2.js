// Signed GET against the private Backblaze B2 bucket (S3 API, AWS Signature V4, header form).
// No SDK: one call with an empty body needs four HMACs.

import { createHash, createHmac } from 'node:crypto';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
/** RFC 3986: encodeURIComponent leaves !'()* alone, the signature must not. */
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Null when a value is missing: the caller answers 503 instead of asking with half a key. */
export function configFrom(env) {
  const endpoint = (env.B2_S3_ENDPOINT ?? '').trim().replace(/^https:\/\//, '').replace(/\/+$/, '');
  const region = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/.exec(endpoint)?.[1];
  const bucket = (env.B2_BUCKET ?? '').trim();
  const keyId = (env.B2_KEY_ID ?? '').trim();
  const applicationKey = (env.B2_APPLICATION_KEY ?? '').trim();
  return region && bucket && keyId && applicationKey ? { host: endpoint, region, bucket, keyId, applicationKey } : null;
}

export function signedGet(cfg, key, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const scope = `${day}/${cfg.region}/s3/aws4_request`;
  const path = `/${[cfg.bucket, ...key.split('/')].map(encode).join('/')}`;
  const names = 'host;x-amz-content-sha256;x-amz-date';
  const canonical = [
    'GET', path, '',
    `host:${cfg.host}`, `x-amz-content-sha256:${EMPTY_SHA256}`, `x-amz-date:${stamp}`, '',
    names, EMPTY_SHA256,
  ].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonical)].join('\n');
  const signingKey = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac(`AWS4${cfg.applicationKey}`, day), cfg.region));
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex');
  return {
    url: `https://${cfg.host}${path}`,
    headers: {
      'x-amz-content-sha256': EMPTY_SHA256,
      'x-amz-date': stamp,
      authorization: `AWS4-HMAC-SHA256 Credential=${cfg.keyId}/${scope}, SignedHeaders=${names}, Signature=${signature}`,
    },
  };
}
