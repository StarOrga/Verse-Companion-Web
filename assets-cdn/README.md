# assets-cdn: public read path for the Backblaze B2 bucket

Not live yet. It replaces `cloudflare/assets-worker` when the files move from Cloudflare R2 to the private
B2 bucket `verse-companion-assets` (EU Central). Until then the site keeps reading through the Worker.

Same paths, same content types and same CORS as the Worker, so the switch is one base URL
(`assets.r2BaseUrl`) plus the CSP hosts in `vercel.json`. Both read paths take the public key shapes from
`lib/keys.js`. `diag/`, `translation-work/`, `translation-tm/` and `translation-overlay/` are never served.

## Why a Vercel project of its own

- B2 without a payment method allows, per day, 2 500 reads (GET and HEAD), 2 500 list calls and 1 GB of
  download (read from the account's Caps & Alerts page, 2026-12-29). A public bucket needs a payment history.
- The site read between 180 and 1 950 objects a day in December 2026, but only 20 to 140 different ones.
  The CDN has to answer the repeats.
- The Vercel CDN cache belongs to a deployment. The site ships several times a day, and each ship would start
  with an empty cache. This project is deployed only when its own code changes.

## Behaviour

| Case | Answer |
|---|---|
| Content-addressed or per-generation file | CDN and browser: one year |
| Overwritable file, build index | CDN and browser as in the Worker (1 h, 5 min); the CDN serves the old copy up to 30 days while it asks again |
| Key not in the bucket | 404, five minutes in the CDN |
| Extra query, escaped key, unknown shape | 404 without a read |
| B2 refuses (daily cap, wrong key) or is down | 503 `no-store`, reason in `x-assets-reason` |

`Range` is ignored (a server may): the CDN needs the whole object, and the site does not send it.

## Open before the switch

- Measured only once deployed: that Vercel caches files up to the largest we have (8.5 MB), and how often a
  cached file is dropped and read again.
- A daily read budget of our own (planned with the upload and translator changes). When B2 refuses, files the CDN
  does not hold are missing until 00:00 GMT.

## Setup (once, with the owner)

1. A B2 application key for this bucket only, **Read Only**.
2. A Vercel project with root directory `assets-cdn` and the variables `B2_S3_ENDPOINT`, `B2_BUCKET`,
   `B2_KEY_ID`, `B2_APPLICATION_KEY`.

## Test

```bash
npm run test:assets-worker
```

Against the real bucket, with a key that may write (puts one small object and deletes it again):

```bash
node assets-cdn/live-check.mjs <env file>
```
