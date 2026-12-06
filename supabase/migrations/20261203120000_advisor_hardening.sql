-- Advisor hardening (live advisor run 2026-11-29, project hcnqhvzlavdycidqyaai).
-- Written on branch review/advisor-hardening-migration as 20261129120000; renamed to 20261203120000 after the
-- stage D review: that version already belongs to verse_constellation_every_patch, and running last also covers
-- the HQ tables of 20261129120100 / 20261130100000 / 20261130110000. Apply in a quiet window.
-- Additive and behaviour-preserving: no table, column or row is dropped or changed,
-- nobody gains or loses read/write access they use today. Every block is idempotent
-- and derives its targets from the catalog, so it needs no hand-copied policy text.
--
-- Fixed here:
--   1. function_search_path_mutable  - pin search_path on the 7 flagged functions
--   2. auth_rls_initplan             - wrap auth.uid()/role()/jwt() in (select ...) in policies
--   3. *_security_definer_function_executable (part)
--        a. trigger functions: EXECUTE revoked from public/anon/authenticated
--        b. definer RPCs that raise for auth.uid() IS NULL: EXECUTE revoked from anon
--           (anon could only ever get an error out of them)
--   4. unindexed_foreign_keys        - covering index per uncovered FK in public
--
-- Deliberately NOT changed:
--   security_definer_view (my_feedback, p4k_bundles_public_stats): the owner rights are the
--     point - my_feedback projects columns of rows the author may not read raw (documented
--     in 20261108221000), p4k_bundles_public_stats is an aggregate over rows anon may not
--     read (granted to anon in 20260710190000). security_invoker would break both.
--   extension_in_public (citext, pg_net): citext types live in columns, pg_net is not
--     relocatable; moving them risks the pg_cron jobs. Accepted.
--   authenticated_security_definer_function_executable for the app's own RPCs: the app calls
--     them with the user session; each function authorizes inside.
--   multiple_permissive_policies: merging needs the exact USING texts and could change who
--     sees what; left as is.
--   auth_leaked_password_protection: dashboard setting (Auth > Providers > Email).

-- An ALTER POLICY takes an ACCESS EXCLUSIVE lock (profiles too): give up instead of queueing the site.
set lock_timeout = '3s';

-- ---------------------------------------------------------------------------------------
-- 1. Pin search_path (the functions reference only public + extensions objects).
-- ---------------------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('set_updated_at', 'codex_compatible_items', 'tool_version_key',
                         'tool_version_newer', 'friend_request_ttl', 'new_share_token',
                         'new_hangar_share_token')
       and not exists (
         select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public, extensions, pg_temp', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- 2. auth_rls_initplan: evaluate auth.uid() once per statement, not once per row.
--    Textual wrap of each policy's own expressions; roles, command and the permissive /
--    restrictive mode of every policy stay exactly as they are.
-- ---------------------------------------------------------------------------------------
do $$
declare
  r record;
  q text;
  w text;
  stmt text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
  loop
    -- Protect already-wrapped calls with a placeholder, then wrap the bare ones.
    q := regexp_replace(coalesce(r.qual, ''),
           '\(\s*select\s+auth\.(uid|role|jwt)\(\)(\s+as\s+\w+)?\s*\)', '@@\1@@', 'gi');
    w := regexp_replace(coalesce(r.with_check, ''),
           '\(\s*select\s+auth\.(uid|role|jwt)\(\)(\s+as\s+\w+)?\s*\)', '@@\1@@', 'gi');

    continue when q !~* 'auth\.(uid|role|jwt)\(\)' and w !~* 'auth\.(uid|role|jwt)\(\)';

    q := regexp_replace(regexp_replace(q, 'auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'gi'),
           '@@(uid|role|jwt)@@', '(select auth.\1())', 'g');
    w := regexp_replace(regexp_replace(w, 'auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'gi'),
           '@@(uid|role|jwt)@@', '(select auth.\1())', 'g');

    stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if r.qual is not null then
      stmt := stmt || format(' using (%s)', q);
    end if;
    if r.with_check is not null then
      stmt := stmt || format(' with check (%s)', w);
    end if;
    execute stmt;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- 3a. Trigger functions are never RPCs. A trigger fires without an EXECUTE check on the
--     firing role, so revoking the API grants changes nothing for the app.
-- ---------------------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- 3b. Definer RPCs whose body raises when auth.uid() is null: anon only ever received the
--     error. Revoking anon keeps `authenticated` (and service_role) untouched. A function
--     that an RLS policy or column default references is skipped, because those are
--     evaluated with the caller's privileges (any schema, e.g. storage.objects).
-- ---------------------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prokind = 'f'
       and p.prorettype <> 'trigger'::regtype
       and p.prosrc ~* 'auth\.uid\(\)'
       and p.prosrc ~* '(auth\.uid\(\)|caller|v_uid|v_user|uid)\s+is\s+null\s+then\s+raise\s+exception'
       and has_function_privilege('anon', p.oid, 'execute')
       and not exists (
         select 1 from pg_policies pol
          where (coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, ''))
                  like '%' || p.proname || '(%')
       and not exists (
         select 1 from pg_attrdef d
          where pg_get_expr(d.adbin, d.adrelid) like '%' || p.proname || '(%')
  loop
    -- anon also holds EXECUTE through PUBLIC: revoke both, then give authenticated and service_role
    -- back what they had (has_function_privilege above is true through either path).
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- 4. Covering index for every foreign key in public that has none (leading columns = FK
--    columns). Keeps deletes on the referenced table (auth.users, builds, languages)
--    from scanning the referencing table.
-- ---------------------------------------------------------------------------------------
do $$
declare
  r record;
  idx text;
begin
  for r in
    select c.conrelid::regclass as tbl,
           c.conrelid as relid,
           (select string_agg(quote_ident(a.attname), ', ' order by k.ord)
              from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols,
           (select string_agg(a.attname, '_' order by k.ord)
              from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as colnames
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
     where c.contype = 'f'
       and n.nspname = 'public'
       and t.relkind in ('r', 'p')
       and not exists (
         select 1 from pg_index i
          where i.indrelid = c.conrelid
            and i.indisvalid
            and i.indpred is null
            and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey)
  loop
    idx := left(split_part(r.tbl::text, '.', array_length(string_to_array(r.tbl::text, '.'), 1))
                || '_' || r.colnames || '_fk_idx', 63);
    -- The 63-char cut can hit a name another table already uses; `if not exists` would then skip silently.
    if to_regclass('public.' || quote_ident(idx)) is not null then
      idx := left(idx, 56) || '_' || left(md5(r.tbl::text || r.cols), 6);
    end if;
    execute format('create index if not exists %I on %s (%s)', idx, r.tbl, r.cols);
  end loop;
end $$;

reset lock_timeout;
