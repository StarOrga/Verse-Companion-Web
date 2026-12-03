-- news_cache gets a writer: fetch-verse-news upserts what it fetches (concept 20261129-0440, Etappe D, r12-d-news).
-- Until now nothing wrote public.news_cache, so /v1/news answered an empty list and the verse digest had no news.
--
-- Duplicate rule: the table's primary key (source, external_id) from 20260529_public_api_tokens.sql IS the natural
-- key; the function upserts with `on conflict (source, external_id) do update`, and drops in-batch duplicates by key
-- and by canonical url before the write (news-cache.ts). No new constraint is needed and no row is deduped here: the
-- table has had no writer, so it holds nothing to collapse. Deliberately NO unique index on url: one stray collision
-- (an item whose id changes upstream) would fail the whole upsert batch instead of leaving one extra row that ages
-- out with the retention below.
--
-- Two pg_cron jobs, idempotent (unschedule-if-exists, then schedule). pg_cron and pg_net are already installed by
-- earlier migrations; the extensions are NOT created again here (2BP01).
--   news-cache-refresh   every 30 min at :11 and :41. Visitors already trigger builds (the function memoizes a build
--                        for 2 min, the client polls every 5 min); the job only keeps the cache filled when nobody
--                        reads the feed. 30 min respects the upstreams (star-citizen.wiki API, YouTube RSS, Spectrum)
--                        and the free-tier instance, since every fresh build also runs the deferred image work.
--                        The function is public (verify_jwt = false), so the call carries the publishable key only.
--   news-cache-retention nightly 04:23 UTC, deletes rows published more than 90 days ago (/v1/news serves 90 days,
--                        the digest 14; the function writes nothing older than 90 days either).
--
-- Deploy order: this migration, then `supabase functions deploy fetch-verse-news`. In the other order the function
-- only writes when visitors open the feed, which is harmless.
-- ROLLBACK: select cron.unschedule('news-cache-refresh'); select cron.unschedule('news-cache-retention');
do $$
begin
  if exists (select 1 from cron.job where jobname = 'news-cache-refresh') then
    perform cron.unschedule('news-cache-refresh');
  end if;
  if exists (select 1 from cron.job where jobname = 'news-cache-retention') then
    perform cron.unschedule('news-cache-retention');
  end if;
end $$;

select cron.schedule(
  'news-cache-refresh',
  '11,41 * * * *',
  $job$
  select net.http_post(
    url := 'https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/fetch-verse-news',
    headers := '{"Content-Type":"application/json","apikey":"sb_publishable_ZWbS9qWheOQB0s77mlWLvw_wEcmTVDQ"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);

select cron.schedule(
  'news-cache-retention',
  '23 4 * * *',
  $job$ delete from public.news_cache where published_at < now() - interval '90 days' $job$
);

comment on table public.news_cache is
  'Comm-Link/Spectrum/YouTube/Patch rows for /v1/news and the verse digest. Written by fetch-verse-news (upsert on '
  '(source, external_id)); refreshed by pg_cron news-cache-refresh every 30 min, pruned after 90 days by news-cache-retention.';
