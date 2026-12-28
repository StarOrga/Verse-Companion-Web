-- One-step replacement of a storage place for the desktop app (audit 2026-12-25).
--
-- The app wrote a new scan as many separate requests: event, snapshot, stacks, items, then the
-- deletes of stale items. A request that failed in between left the new `taken_at` next to old
-- items, and a place whose old plus new items exceeded 400 tripped the cap trigger on every scan.
-- A late retry could also overwrite a newer scan. This function does the same writes in one
-- transaction, deletes first, and refuses a scan older than the stored one.
--
-- SECURITY INVOKER: RLS, the approved gate, caps and guards apply as for the single requests.
-- p_items: [{ "name", "class_name"?, "qty", "unit", "stacks"?: [{ "quality", "qty" }] }], 1..400.
--   Same rules as the client's planStackWrites: an item without `stacks` keeps the stacks it has;
--   reservations and origin of a kept item stay untouched.
-- p_event (optional): { "id", "type", "data", "at" }, stored in hq_live_events with the previous
--   content as `applied` (the web's undo). An event id that exists already is left alone. A previous
--   content past the 64 KB limit of `applied` is left out (`previous_omitted`): no undo, but the scan counts.
-- A clock ahead of the server is cut to now(), stored future times never block a newer scan.
-- Returns { "applied": true } or { "applied": false, "reason": "stale" }.
--
-- Purely additive. ROLLBACK: drop function public.hq_replace_inventory(text, text, text, timestamptz, jsonb, jsonb);
create or replace function public.hq_replace_inventory(
  p_location text,
  p_system   text,
  p_source   text,
  p_taken_at timestamptz,
  p_items    jsonb,
  p_event    jsonb default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_prev  public.hq_inventory_snapshots%rowtype;
  v_found boolean;
  v_count integer;
  v_taken timestamptz := least(p_taken_at, now());
  v_applied jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_location is null or p_taken_at is null
     or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 400 then
    raise exception 'location, taken_at and 1 to 400 items required' using errcode = '22023';
  end if;
  select count(distinct i ->> 'name') into v_count from jsonb_array_elements(p_items) i;
  if v_count <> jsonb_array_length(p_items) then
    raise exception 'item names must be present and unique' using errcode = '22023';
  end if;

  -- Two devices scanning one place queue here instead of mixing their rows.
  perform pg_advisory_xact_lock(hashtextextended('hq_replace_inventory:' || v_uid::text || ':' || p_location, 0));

  select * into v_prev from public.hq_inventory_snapshots s
   where s.user_id = v_uid and s.location = p_location;
  v_found := found;
  if v_found and v_prev.taken_at > v_taken and v_prev.taken_at <= now() then
    return jsonb_build_object('applied', false, 'reason', 'stale');
  end if;

  if p_event is not null then
    v_applied := jsonb_build_object('kind', 'snapshot', 'replaced', v_found, 'previous',
        case when v_found then jsonb_build_object(
          'snapshot', jsonb_build_object('location', v_prev.location, 'system', v_prev.system, 'source', v_prev.source,
                                         'taken_at', v_prev.taken_at, 'item_count', v_prev.item_count),
          'items', coalesce((select jsonb_agg(jsonb_build_object('class_name', o.class_name, 'name', o.name, 'qty', o.qty, 'unit', o.unit) order by o.name)
                               from public.hq_inventory_items o where o.user_id = v_uid and o.location = p_location), '[]'::jsonb)
        ) end);
    if pg_column_size(v_applied) >= 65536 then
      v_applied := v_applied || '{"previous": null, "previous_omitted": true}'::jsonb;
    end if;
    insert into public.hq_live_events (user_id, id, type, data, at, applied)
    values (v_uid, p_event ->> 'id', p_event ->> 'type', coalesce(p_event -> 'data', '{}'::jsonb), (p_event ->> 'at')::timestamptz, v_applied)
    on conflict (user_id, id) do nothing;
  end if;

  insert into public.hq_inventory_snapshots (user_id, location, system, source, taken_at, item_count)
  values (v_uid, p_location, p_system, p_source, v_taken, v_count)
  on conflict (user_id, location) do update
     set system = excluded.system, source = excluded.source, taken_at = excluded.taken_at, item_count = excluded.item_count;

  -- Stale items first, so old plus new never meets the 400 cap (their stacks and reservations cascade).
  delete from public.hq_inventory_items o
   where o.user_id = v_uid and o.location = p_location
     and not exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'name' = o.name);

  -- Stacks this scan read again go before the items: the guard compares them with the item amount.
  delete from public.hq_inventory_stacks k
   using jsonb_array_elements(p_items) i
   where k.user_id = v_uid and k.location = p_location and k.name = i ->> 'name'
     and jsonb_typeof(i -> 'stacks') = 'array' and jsonb_array_length(i -> 'stacks') > 0;

  insert into public.hq_inventory_items (user_id, location, name, class_name, qty, unit)
  select v_uid, p_location, i ->> 'name', i ->> 'class_name', (i ->> 'qty')::numeric, coalesce(i ->> 'unit', 'pcs')
    from jsonb_array_elements(p_items) i
  on conflict (user_id, location, name) do update
     set class_name = excluded.class_name, qty = excluded.qty, unit = excluded.unit;

  insert into public.hq_inventory_stacks (user_id, location, name, quality, qty)
  select v_uid, p_location, i ->> 'name', (s ->> 'quality')::smallint, (s ->> 'qty')::numeric
    from jsonb_array_elements(p_items) i
    cross join lateral jsonb_array_elements(case when jsonb_typeof(i -> 'stacks') = 'array' then i -> 'stacks' else '[]'::jsonb end) s;

  return jsonb_build_object('applied', true);
end;
$$;

revoke all on function public.hq_replace_inventory(text, text, text, timestamptz, jsonb, jsonb) from public, anon;
grant execute on function public.hq_replace_inventory(text, text, text, timestamptz, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
