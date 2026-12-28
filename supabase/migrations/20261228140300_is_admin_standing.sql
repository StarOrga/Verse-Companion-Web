-- 20261228140300 · is_admin(uuid) follows the rule of is_admin() (admin feedback #506)
--
-- The token lifetime itself is 20261228120000_api_token_expiry.sql.
--
-- is_admin(uuid) answered on the role alone, while the session version
-- is_admin() also wants the account approved and not suspended
-- (current_user_role(), 20261115233000). The `api` function asks the uuid
-- version for a token's owner, so a suspended admin's tokens would have kept
-- working. Same rule for both now.
--
-- Its only caller is that edge function (service_role): no function, policy or
-- view uses it. is_suspended(uuid) stays the single source
-- for "suspended right now". create or replace keeps the grants; they are
-- repeated so a fresh replay cannot widen them.
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.role = 'admin' and p.is_approved and not public.is_suspended(p.id)
       from public.profiles p
      where p.id = uid),
    false
  );
$$;

revoke execute on function public.is_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_admin(uuid) to service_role;
