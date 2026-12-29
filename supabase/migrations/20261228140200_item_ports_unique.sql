-- Every hardpoint once: a unique key on public.codex_item_ports.
--
-- WHY: ingest-catalog wrote a port slice with a plain insert. The uploader sends
-- a slice again after a lost answer and after a resume, and then every hardpoint
-- of that slice stood in the catalog twice. The function now upserts on this key.
--
-- KEY: (build_id, parent_class_name, parent_kind, port_index). The uploader
-- numbers the ports of each parent from 0 (catalog-map.ts collectPorts) and the
-- extractor writes one file per kind and class name, so no two real ports share it.
--
-- DUPLICATES: of rows with the same key the newest stays. The table is catalog
-- data every upload writes anew; it holds no user data.
--
-- LOCK: one statement. Writers wait (uploads only), readers go on until the last
-- step, dropping the old index. Tens of thousands of rows: well under a second.
-- If the lock is not free within 5 s the migration fails unchanged; run it again.
--
-- DEPLOY ORDER: this migration, then ingest-catalog. The new function also works
-- without the index (it falls back to the insert). Not during a catalog upload:
-- the OLD function answers a repeated slice with an error once the index exists.
--
-- ROLLBACK: create index codex_item_ports_parent_idx on public.codex_item_ports (build_id, parent_class_name);
--           drop index public.codex_item_ports_natkey;
do $$
declare
  v_deleted bigint;
begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.codex_item_ports in share row exclusive mode;

  delete from public.codex_item_ports p
   using (
     select id, row_number() over (
              partition by build_id, parent_class_name, parent_kind, port_index
              order by created_at desc, id desc) as n
       from public.codex_item_ports
   ) d
   where d.id = p.id and d.n > 1;
  get diagnostics v_deleted = row_count;
  raise notice 'codex_item_ports: % duplicate row(s) removed', v_deleted;

  create unique index if not exists codex_item_ports_natkey
    on public.codex_item_ports (build_id, parent_class_name, parent_kind, port_index);
  -- Its two columns lead the new index, which answers the same lookups.
  drop index if exists public.codex_item_ports_parent_idx;
end $$;
