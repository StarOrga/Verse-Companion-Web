-- Signed-out callers lose three SECURITY DEFINER functions, and a policy stops recursing
-- (audit 2026-12-25).
--
-- 1. are_friends / is_blocked_between answered anyone who knew two user ids who is friends with or
--    blocks whom; diff_bundle read p4k_bundles past RLS. All three were granted to `authenticated`
--    but never revoked from PUBLIC, which holds EXECUTE by default. Callers inside other SECURITY
--    DEFINER functions run as the owner and are not affected.
-- 2. verse_suggestions_kartograph_insert counted rows of its own table inside its WITH CHECK, so every
--    insert ended in 42P17 (infinite recursion). The count moves into a SECURITY DEFINER helper that
--    only ever looks at the caller's own rows; the limit stays 10 per day.
--
-- ROLLBACK: grant execute on the three functions to anon; re-create the policy from 20261009120000.
revoke execute on function public.are_friends(uuid, uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated, service_role;
revoke execute on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated, service_role;
revoke execute on function public.diff_bundle(uuid, uuid) from public, anon;
grant execute on function public.diff_bundle(uuid, uuid) to authenticated, service_role;

create or replace function public.verse_suggestions_today()
returns integer
language sql
volatile -- a stable count would not see the rows of its own INSERT, and one bulk insert would pass the limit
security definer
set search_path = ''
as $$
  select count(*)::integer from public.verse_suggestions s
   where s.user_id = (select auth.uid()) and s.created_at > now() - interval '1 day';
$$;
revoke all on function public.verse_suggestions_today() from public, anon;
grant execute on function public.verse_suggestions_today() to authenticated;

drop policy if exists verse_suggestions_kartograph_insert on public.verse_suggestions;
create policy verse_suggestions_kartograph_insert on public.verse_suggestions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'open'
    and public.verse_kartograph_rank() >= 1
    and public.verse_suggestions_today() < 10
  );
