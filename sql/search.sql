-- =============================================================================
-- FormForge: search in messages.
-- Run once in Supabase > SQL Editor, BEFORE deploying the code that uses it.
-- Safe to run again. The site that is already live is not affected.
-- =============================================================================

begin;

-- All answers of one message as plain text, without the field names, so that a
-- search for "name" does not find every message. The API offers this as an extra
-- column of submissions. It runs as the person asking, so row-level security applies.
create or replace function public.search_text(public.submissions)
returns text language sql stable set search_path = '' as $$
  select string_agg(v #>> '{}', ' ')
  from jsonb_path_query($1.data, 'strict $.**') v
  where jsonb_typeof(v) not in ('object', 'array', 'null');
$$;

revoke all on function public.search_text(public.submissions) from public, anon;
grant execute on function public.search_text(public.submissions) to authenticated, service_role;

commit;

-- Check. Expect one row: 1 | true | false
select (select count(*) from pg_proc
         where pronamespace = 'public'::regnamespace and proname = 'search_text') as functions,
       has_function_privilege('authenticated', 'public.search_text(public.submissions)', 'execute') as users_can_search,
       has_function_privilege('anon', 'public.search_text(public.submissions)', 'execute') as strangers_can_search;
