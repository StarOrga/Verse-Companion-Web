-- Crew slots keep their holder when the owner edits the list.
--
-- set_einsatz_slots() (20261105120000) relabelled by position: taking "Gunner" out
-- of Pilot / Gunner / Medic deleted the third row and renamed the second to
-- "Medic", so the gunner was suddenly the medic and the medic lost the slot.
--
-- New: save_einsatz_slots(uuid, jsonb) names every slot by its id, so a rename,
-- a removal and a new order all keep the right person. set_einsatz_slots() keeps
-- its signature for clients that are still open; it now matches by label first
-- and only then by position.

-- The position is unique at the end of a statement, not row by row, so one UPDATE
-- can move several slots at once. (A deferrable constraint cannot be an ON CONFLICT
-- arbiter; the only user of that was the old body of set_einsatz_slots, below.)
alter table public.einsatz_crew_slots
  drop constraint if exists einsatz_crew_slots_position;
alter table public.einsatz_crew_slots
  add constraint einsatz_crew_slots_position unique (einsatz_id, ord) deferrable initially immediate;

-- The one write path. p_ids[i] is the slot that becomes position i, null = a new
-- slot. Slots that are not named are removed (einsatz_rsvps.slot_id goes to null,
-- the answer stays). The callers have checked the owner and locked the Einsatz.
create or replace function public.einsatz_slots_write(p_einsatz uuid, p_ids uuid[], p_labels text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(cardinality(p_labels), 0) > 12 then
    raise exception 'too_many_slots' using errcode = '54000';
  end if;
  if exists (
    select 1 from unnest(p_labels) l where char_length(btrim(coalesce(l, ''))) not between 1 and 40
  ) then
    raise exception 'invalid_slot_label' using errcode = '22023';
  end if;

  delete from public.einsatz_crew_slots s
   where s.einsatz_id = p_einsatz and s.id <> all (array_remove(coalesce(p_ids, '{}'), null));

  update public.einsatz_crew_slots s
     set ord = n.i - 1, label = btrim(n.label)
    from unnest(p_ids, p_labels) with ordinality as n(id, label, i)
   where s.einsatz_id = p_einsatz and s.id = n.id;

  insert into public.einsatz_crew_slots (einsatz_id, ord, label)
  select p_einsatz, n.i - 1, btrim(n.label)
  from unnest(p_ids, p_labels) with ordinality as n(id, label, i)
  where n.id is null;
end;
$$;
revoke all on function public.einsatz_slots_write(uuid, uuid[], text[]) from public, anon, authenticated;

-- p_slots: [{"id": uuid or null, "label": text}, ...], the whole list in order.
-- An id that is no slot of this Einsatz (removed in another tab, or not the
-- caller's) and a repeated id count as a new slot.
create or replace function public.save_einsatz_slots(p_einsatz uuid, p_slots jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  caller uuid := public.social_actor();
  v_ids uuid[];
  v_labels text[];
begin
  perform 1 from public.hq_einsaetze e
   where e.id = p_einsatz and e.user_id = caller and e.deleted_at is null
   for update;
  if not found then
    raise exception 'einsatz_not_found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(coalesce(p_slots, '[]'::jsonb)) <> 'array' then
    raise exception 'invalid_slot_label' using errcode = '22023';
  end if;

  select coalesce(array_agg(case when x.nth = 1 then x.slot_id end order by x.i), '{}'),
         coalesce(array_agg(x.label order by x.i), '{}')
    into v_ids, v_labels
  from (
    select e.i, e.v ->> 'label' as label, s.id as slot_id,
           row_number() over (partition by s.id order by e.i) as nth
    from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) with ordinality as e(v, i)
    left join public.einsatz_crew_slots s
      on s.einsatz_id = p_einsatz and s.id::text = lower(e.v ->> 'id')
  ) x;

  perform public.einsatz_slots_write(p_einsatz, v_ids, v_labels);
  return public.einsatz_crew_json(p_einsatz, caller, caller);
end;
$$;
revoke all on function public.save_einsatz_slots(uuid, jsonb) from public, anon;
grant execute on function public.save_einsatz_slots(uuid, jsonb) to authenticated;

comment on function public.save_einsatz_slots(uuid, jsonb) is
  'Owner only. Writes the crew slot list of an Einsatz by slot id, so every remaining slot keeps its holder.';

-- Old clients send labels only. A label that still exists keeps its slot (the same
-- position first, then the lowest); a label nobody knows renames the slot at its
-- position when that one is still free, else it is new.
create or replace function public.set_einsatz_slots(p_einsatz uuid, p_labels text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  caller uuid := public.social_actor();
  n integer := coalesce(cardinality(p_labels), 0);
  i integer;
  v_id uuid;
  v_ids uuid[] := '{}';
begin
  perform 1 from public.hq_einsaetze e
   where e.id = p_einsatz and e.user_id = caller and e.deleted_at is null
   for update;
  if not found then
    raise exception 'einsatz_not_found' using errcode = 'P0002';
  end if;
  if n > 12 then
    raise exception 'too_many_slots' using errcode = '54000';
  end if;

  v_ids := array_fill(null::uuid, array[n]);
  -- Same label at the same position.
  for i in 1 .. n loop
    select s.id into v_id from public.einsatz_crew_slots s
     where s.einsatz_id = p_einsatz and s.ord = i - 1 and btrim(s.label) = btrim(p_labels[i]);
    v_ids[i] := v_id;
  end loop;
  -- Same label anywhere else.
  for i in 1 .. n loop
    continue when v_ids[i] is not null;
    select s.id into v_id from public.einsatz_crew_slots s
     where s.einsatz_id = p_einsatz and btrim(s.label) = btrim(p_labels[i])
       and s.id <> all (array_remove(v_ids, null))
     order by s.ord limit 1;
    v_ids[i] := v_id;
  end loop;
  -- A new label renames the slot at its position.
  for i in 1 .. n loop
    continue when v_ids[i] is not null;
    select s.id into v_id from public.einsatz_crew_slots s
     where s.einsatz_id = p_einsatz and s.ord = i - 1
       and s.id <> all (array_remove(v_ids, null));
    v_ids[i] := v_id;
  end loop;

  perform public.einsatz_slots_write(p_einsatz, v_ids, coalesce(p_labels, '{}'));
  return public.einsatz_crew_json(p_einsatz, caller, caller);
end;
$$;
revoke all on function public.set_einsatz_slots(uuid, text[]) from public, anon;
grant execute on function public.set_einsatz_slots(uuid, text[]) to authenticated;

comment on table public.einsatz_crew_slots is
  'Crew slot labels the Einsatz owner set, at most 12 per Einsatz. Written only through save_einsatz_slots() and, for old clients, set_einsatz_slots().';
