-- Released desktop apps (up to 0.119) end their codex sync with a read of every
-- string of a build from this view. Since 20261102110000 that answers 403, the
-- app never records the build as synced, and so it downloads all codex tables
-- again every 15 minutes while its player is signed in.
--
-- A signed-in client now gets an empty list instead of the error: the app
-- records the build and stops. It shows nothing from these rows. The new filter
-- on the role is a constant for the planner, so no payload is ever unpacked for
-- such a request; the reason for 20261102110000 stays covered.
--
-- Signed-out clients keep the error on purpose: the app's blueprint list asks
-- without a session, keeps its bundled names on an error, and would store an
-- empty list. codex_entity_strings_for() (the web) runs as its owner and the
-- ingest as service_role; both see everything as before.
--
-- The rest of the definition is unchanged. ROLLBACK: revoke select on
-- public.codex_entity_strings from authenticated;
create or replace view public.codex_entity_strings with (security_invoker = true) as
 SELECT DISTINCT ON (s.build_id, s.class_name, l.lang, f.field) md5((((((s.build_id::text || chr(31)) || s.class_name) || chr(31)) || l.lang) || chr(31)) || f.field)::uuid AS id,
    s.build_id,
    s.channel,
    s.patch_version,
    s.build_number,
    s.class_name AS entity_class_name,
    s.kind AS entity_kind,
    l.lang,
    f.field,
    (p.body -> f.field) ->> l.lang AS value,
    (p.body -> f.field) ->> 'key'::text AS loc_key,
    s.created_at,
    NULL::text AS content_sha
   FROM ( SELECT 1 AS prec,
            'manufacturer'::text AS kind,
            codex_manufacturers_rows.build_id,
            codex_manufacturers_rows.channel,
            codex_manufacturers_rows.patch_version,
            codex_manufacturers_rows.build_number,
            codex_manufacturers_rows.class_name,
            codex_manufacturers_rows.payload_sha,
            codex_manufacturers_rows.created_at
           FROM codex_manufacturers_rows
        UNION ALL
         SELECT 2,
            'ship'::text,
            codex_ships_rows.build_id,
            codex_ships_rows.channel,
            codex_ships_rows.patch_version,
            codex_ships_rows.build_number,
            codex_ships_rows.class_name,
            codex_ships_rows.payload_sha,
            codex_ships_rows.created_at
           FROM codex_ships_rows
        UNION ALL
         SELECT 3,
            'weapon'::text,
            codex_weapons_rows.build_id,
            codex_weapons_rows.channel,
            codex_weapons_rows.patch_version,
            codex_weapons_rows.build_number,
            codex_weapons_rows.class_name,
            codex_weapons_rows.payload_sha,
            codex_weapons_rows.created_at
           FROM codex_weapons_rows
        UNION ALL
         SELECT 4,
            'component'::text,
            codex_components_rows.build_id,
            codex_components_rows.channel,
            codex_components_rows.patch_version,
            codex_components_rows.build_number,
            codex_components_rows.class_name,
            codex_components_rows.payload_sha,
            codex_components_rows.created_at
           FROM codex_components_rows
        UNION ALL
         SELECT 5,
            'item'::text,
            codex_items_rows.build_id,
            codex_items_rows.channel,
            codex_items_rows.patch_version,
            codex_items_rows.build_number,
            codex_items_rows.class_name,
            codex_items_rows.payload_sha,
            codex_items_rows.created_at
           FROM codex_items_rows
        UNION ALL
         SELECT 6,
            'blueprint'::text,
            codex_blueprints_rows.build_id,
            codex_blueprints_rows.channel,
            codex_blueprints_rows.patch_version,
            codex_blueprints_rows.build_number,
            codex_blueprints_rows.class_name,
            codex_blueprints_rows.payload_sha,
            codex_blueprints_rows.created_at
           FROM codex_blueprints_rows) s
     JOIN codex_payloads p ON p.sha = s.payload_sha
     CROSS JOIN ( VALUES ('name'::text), ('description'::text), ('vehicleName'::text)) f(field)
     CROSS JOIN ( VALUES ('en'::text), ('de'::text)) l(lang)
  WHERE CURRENT_USER <> 'authenticated'::name AND jsonb_typeof(p.body -> f.field) = 'object'::text AND COALESCE((p.body -> f.field) ->> l.lang, ''::text) <> ''::text AND (f.field <> 'vehicleName'::text OR s.kind = 'ship'::text)
  ORDER BY s.build_id, s.class_name, l.lang, f.field, s.prec DESC;

grant select on public.codex_entity_strings to authenticated;
