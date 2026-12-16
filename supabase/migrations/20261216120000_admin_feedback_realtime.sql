-- Admin feedback #475: the Feedback-Board and the beta "Feedback am Ort" dock follow
-- changes to topics and their threads live (another tab, the dock, the routine, a
-- second admin) instead of waiting for a reload.
--
-- ADDITIVE ONLY: puts public.admin_feedback and public.admin_feedback_messages into
-- the supabase_realtime publication. No schema, RLS or grant change.
--
-- Security: Realtime postgres_changes checks the subscriber's SELECT policy for
-- INSERT/UPDATE rows; both tables are readable only where public.is_admin() holds
-- (admin_feedback_read, admin_feedback_messages_read), so a plain user gets no
-- row. DELETE events are not RLS-filtered but carry only the primary key (default
-- replica identity); the client never reads the payload, it just re-reads the
-- board through the RLS-guarded admin_feedback_board_delta RPC.
--
-- Guarded so a re-run, or a bare Postgres without the publication, does not fail.
-- ROLLBACK:
--   alter publication supabase_realtime drop table public.admin_feedback;
--   alter publication supabase_realtime drop table public.admin_feedback_messages;
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['admin_feedback', 'admin_feedback_messages']
    loop
      if not exists (
        select 1 from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
