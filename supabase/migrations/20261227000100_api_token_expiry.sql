-- 20261227000100 · API token lifetime (admin feedback #506)
--
-- Additive: one nullable column + a check, and a stricter is_admin(uuid).
-- Nothing is dropped, no policy changes.
--
--   public.api_tokens.expires_at  When the token stops working. NULL = no expiry
--                                 (an explicit opt-in on creation; the edge
--                                 function defaults new tokens to 90 days).
--
-- Existing tokens keep NULL, so they behave exactly as before until revoked.
-- The `api` edge function checks the column on every Bearer request
-- (401 token_expired) and returns it from /v1/tokens and /v1/whoami.
-- Expired rows stay in the table and in the owner's list (shown as expired)
-- until revoked — the audit trail survives.

alter table public.api_tokens
  add column if not exists expires_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'api_tokens_expiry_after_creation'
      and conrelid = 'public.api_tokens'::regclass
  ) then
    alter table public.api_tokens
      add constraint api_tokens_expiry_after_creation
      check (expires_at is null or expires_at > created_at);
  end if;
end
$$;

comment on column public.api_tokens.expires_at is
  'When the token stops authenticating. NULL = no expiry. Set once at creation by the api edge function.';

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
