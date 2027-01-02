# assets-cdn: public read path for the Backblaze B2 bucket

Live since 2027-01-02: the site reads the private B2 bucket `verse-companion-assets` (EU Central) through it.
Before that it was `cloudflare/assets-worker` with Cloudflare R2, which stays as the way back until R2 is closed.

Same paths, same content types and same CORS as the Worker, so a switch is one base URL
(`assets.r2BaseUrl`); the CSP in `vercel.json` allows both hosts. Both read paths take the public key shapes from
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

## Protection against mass downloads

Free means only, from the outside in:

1. **Vercel firewall** (Hobby: three custom rules, one of them a rate limit; they run before the CDN):
   600 requests a minute per IP; no request that names another site as its `Referer`; `/api/...` only through the
   public paths. Bot Protection stands on *log*: its check page cannot be solved by a picture, a model or a JSON.
2. **The function** refuses extra queries, escaped spellings of a path (`%2D` for `-`, each would be a cache entry of
   its own) and unknown shapes, and gives one IP 500 reads a day that the CDN cannot
   answer. The count is kept per instance, so it slows a single source down and is no exact limit.

What is left: many IPs at once, asking for names that do not exist, can still use up the day's reads. That costs nothing; files the CDN does not hold
are then missing until 00:00 GMT. Signed short-lived links would not help, the site has to hand them to everybody.

## Measured

- Measured 2026-12-31 with nine real files up to 8.7 MB (the largest the site loads): first read from B2, every
  further one from the CDN, bytes identical; `Range` and `If-None-Match` are answered by the CDN. Each deployment
  starts with an empty cache, and HEAD has a cache entry of its own. Not measured: how often a file is dropped.
- A daily read budget of our own (planned with the upload and translator changes). When B2 refuses, files the CDN
  does not hold are missing until 00:00 GMT.

## Setup (once, with the owner)

1. A B2 application key for this bucket only, **Read Only**.
2. The Vercel project `verse-companion-assets`, deployed from this folder with `npx vercel deploy --prod` (not
   connected to Git), with the variables `B2_S3_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY`.
3. The firewall rules above: `npx vercel firewall rules list`.

## Test

```bash
npm run test:assets-worker
```

Against the real bucket, with a key that may write (puts one small object and deletes it again):

```bash
node assets-cdn/live-check.mjs <env file>
```
