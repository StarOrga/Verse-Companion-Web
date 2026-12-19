-- 20261219160000 · API token lifetime (admin feedback #506)
--
-- Additive only: one nullable column + a check. Nothing is dropped, no policy
-- changes.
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
