-- Registering an address must not change the role of an account that has one.
-- Found in an audit on 2026-12-26: the admin's "Registrieren" form (edge function
-- invite-user, service key) wrote the role picked in the form, by default
-- collaborator, over the role of an existing account. Typing the address of an
-- admin there demoted the admin. Additive: one trigger body, no row is changed.
--
-- The function no longer does that; this is the lock behind it, also for the
-- version that is still deployed and for any function to come. The role of an
-- approved account changes through set_user_role() only (it runs as its owner,
-- checks the caller, and knows protected and last admins).
-- An account nobody has approved yet has no role in effect
-- (current_user_role() answers viewer), so its approval may still set one.
--
-- Body as in 20260921220000 except the second condition.
create or replace function public.profiles_role_write_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.role is distinct from old.role
      or new.is_approved is distinct from old.is_approved)
     and current_user in ('authenticated', 'anon') then
    raise exception
      'role_change_forbidden: use set_user_role() — a direct UPDATE of profiles.role/is_approved is not allowed.'
      using errcode = '42501';
  end if;
  if new.role is distinct from old.role and old.is_approved
     and current_user = 'service_role' then
    raise exception
      'role_change_forbidden: use set_user_role() — the role of an approved account is not changed by a function.'
      using errcode = '42501';
  end if;
  if (new.suspended_at is distinct from old.suspended_at
      or new.suspended_until is distinct from old.suspended_until
      or new.suspension_reason is distinct from old.suspension_reason)
     and current_user in ('authenticated', 'anon') then
    raise exception
      'suspension_change_forbidden: use suspend_user()/unsuspend_user() — a direct UPDATE of the suspension columns is not allowed.'
      using errcode = '42501';
  end if;
  if new.last_seen_at is distinct from old.last_seen_at
     and current_user in ('authenticated', 'anon') then
    raise exception
      'last_seen_change_forbidden: use touch_last_seen() — a direct UPDATE of profiles.last_seen_at is not allowed.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
