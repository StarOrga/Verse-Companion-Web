// translation-overlay — serves the published AI-translation overlay of one language.
//   GET ?lang=de[&build_id=<uuid>]   approved user JWT required (401 / 403 not_approved), 404 when not published.
//   GET ?lang=de&ns=rooms             only the room-label slice (scc_room_*, E14), same auth.
//   GET ?lang=de&ns=descriptions      only the ship descriptions (#580), same auth.
// The R2 object is streamed; it is never a public Worker path (contract § Data (R2)).
// verify_jwt = false in config.toml (the gateway cannot verify asymmetric session tokens);
// the user is checked here with auth.getUser().

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { BUILD_ID_RE, LANG_RE } from '../ingest-catalog/_locale-shards.ts';
import { objectUrl, r2FromEnv } from '../ingest-skins/_r2.ts';
import { overlayObjectKey } from './_key.ts';
import { withPosthog } from '../_shared/posthog.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
}

Deno.serve(withPosthog('translation-overlay', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);

  const h = req.headers.get('authorization') ?? '';
  const jwt = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!jwt) return json({ error: 'unauthorized' }, 401);
  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return json({ error: 'unauthorized' }, 401);
  // An unapproved account holds a valid JWT too: ask the DB as the caller (fail closed).
  const asCaller = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { authorization: `Bearer ${jwt}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: approved, error: apprErr } = await asCaller.rpc('is_approved');
  if (apprErr || approved !== true) return json({ error: 'not_approved' }, 403);

  const url = new URL(req.url);
  const key = overlayObjectKey(
    url.searchParams.get('lang'), url.searchParams.get('build_id'), LANG_RE, BUILD_ID_RE, url.searchParams.get('ns'),
  );
  if (!key) return json({ error: 'bad_params' }, 400);

  const r2 = r2FromEnv((k) => Deno.env.get(k), 'reads');
  if (!r2) return json({ error: 'translate.r2_not_configured' }, 503);
  // Signed GET against the private bucket endpoint; the body is passed through unparsed.
  try {
    await r2.book?.spend('b');
  } catch (e) {
    console.warn(`translation-overlay: ${(e as Error).message}`);
    return json({ error: 'translate.internal' }, 503);
  }
  const res = await r2.client.fetch(objectUrl(r2, key), {
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404 || res.status === 403) return json({ error: 'not_published' }, 404);
  if (!res.ok || !res.body) return json({ error: 'translate.internal' }, 502);
  return new Response(res.body, {
    status: 200,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'private, max-age=300' },
  });
}));
