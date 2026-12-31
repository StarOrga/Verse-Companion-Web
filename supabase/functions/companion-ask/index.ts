// companion-ask - the AI behind the desktop app's Companion, for questions the app cannot answer from its own data.
//
//   GET                                                  -> { enabled }   public; the app asks before it sends anything
//   POST { stage: 'plan', question, locale, commands? }  -> { status: 'ok', lookups, actions }
//   POST { stage: 'answer', question, locale, facts }    -> { status: 'ok', answer }
//   both take history? (the last exchanges, sent by the app each time; nothing is kept here)
//   signed-in, approved users only; other status values: 'off' | 'limit' | 'model_failed'
//
// OFF until the secret COMPANION_AI is 'on' (it costs money per question). Two brakes: a monthly budget over all
// players (COMPANION_AI_MONTHLY_USD, default 2, counted in public.ai_calls) and a rate limit per player.
// Neither question nor answer is stored or logged. Prompts and parsing: _ask.ts. Model override: COMPANION_AI_MODEL.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2.121.0';
import {
  ANSWER_SCHEMA, ANSWER_SYSTEM, PLAN_SCHEMA, PLAN_SYSTEM, monthStart, monthlyBudget, parseAnswer, parsePlan, parseRequest, userMessage, type AskRequest,
} from './_ask.ts';
import { callClaude, THINKING_ROOM } from '../_shared/ai-ledger.ts';
import { withPosthog } from '../_shared/posthog.ts';
import { RateLimiter } from '../_shared/rate-limiter.ts';

const FN = 'companion-ask';
const MODEL = Deno.env.get('COMPANION_AI_MODEL') ?? 'claude-haiku-5-5';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const enabled = () => Deno.env.get('COMPANION_AI') === 'on' && Boolean(Deno.env.get('ANTHROPIC_API_KEY'));

/** 40 calls (20 questions) per player and hour. */
const perUser = new RateLimiter(40, 60 * 60_000);

/** True while this month's calls stay under the budget. An unreadable ledger counts as used up: no blind spending. */
async function withinBudget(): Promise<boolean> {
  const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });
  let spent = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('ai_calls').select('cost_usd').eq('function', FN).gte('at', monthStart(new Date())).order('id').range(from, from + 999);
    if (error) { console.error(`${FN}: ledger unreadable`); return false; }
    spent += (data ?? []).reduce((s: number, r: { cost_usd: number | string | null }) => s + Number(r.cost_usd ?? 0), 0);
    if ((data ?? []).length < 1000) break;
  }
  return spent < monthlyBudget(Deno.env.get('COMPANION_AI_MONTHLY_USD'));
}

async function askClaude(req: AskRequest, key: string): Promise<string> {
  const plan = req.stage === 'plan';
  const body = await callClaude<{ stop_reason?: string; content?: Array<{ type: string; text?: string }> }>(FN, key, {
    model: MODEL,
    max_tokens: 400 + THINKING_ROOM,
    system: plan ? PLAN_SYSTEM : ANSWER_SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: plan ? PLAN_SCHEMA : ANSWER_SCHEMA } },
    messages: [{ role: 'user', content: userMessage(req) }],
  }, 20_000);
  if (body.stop_reason !== 'end_turn') return '';
  return body.content?.find((c) => c.type === 'text')?.text ?? '';
}

Deno.serve(withPosthog(FN, async (req) => {
  if (req.method === 'GET') return json({ enabled: enabled() }, 200, { 'cache-control': 'public, max-age=300' });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const jwt = /^\s*Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!jwt) return json({ error: 'unauthorized' }, 401);
  const sb = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
  const { data: user, error } = await sb.auth.getUser(jwt);
  if (error || !user?.user) return json({ error: 'unauthorized' }, 401);
  const { data: approved, error: apprErr } = await sb.rpc('is_approved');
  if (apprErr || approved !== true) return json({ error: 'not_approved' }, 403);

  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }
  const ask = parseRequest(body);
  if (!ask) return json({ error: 'invalid_body' }, 400);

  if (!enabled()) return json({ status: 'off' });
  if (!perUser.take(user.user.id, 1) || !(await withinBudget())) return json({ status: 'limit' });
  try {
    const reply = await askClaude(ask, Deno.env.get('ANTHROPIC_API_KEY') ?? '');
    if (ask.stage === 'plan') {
      const plan = parsePlan(reply);
      return json(plan ? { status: 'ok', ...plan } : { status: 'model_failed' });
    }
    const answer = parseAnswer(reply);
    return json(answer ? { status: 'ok', answer } : { status: 'model_failed' });
  } catch (e) {
    console.error(`${FN}: ${(e as Error).message}`);
    return json({ status: 'model_failed' });
  }
}));
