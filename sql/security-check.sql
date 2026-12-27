-- =============================================================================
-- FormForge: security check. Run in Supabase > SQL Editor whenever you like.
-- It only reads the access rules. It changes nothing and shows no user data.
--
-- Expect one row: problems = 0, details = none.
-- =============================================================================

with expected (tablename, policyname, cmd) as (values
  ('accounts',           'users read their own account',    'SELECT'),
  ('email_alerts',       'owners read their email alerts',  'SELECT'),
  ('files',              'owners read their files',         'SELECT'),
  ('forms',              'owners manage their forms',       'ALL'),
  ('submissions',        'owners delete their submissions', 'DELETE'),
  ('submissions',        'owners read their submissions',   'SELECT'),
  ('subscriptions',      'read own subscription',           'SELECT'),
  ('webhook_deliveries', 'owners read their deliveries',    'SELECT'),
  ('webhook_logs',       'owners read their webhook logs',  'SELECT'),
  ('webhooks',           'owners add webhooks',             'INSERT'),
  ('webhooks',           'owners read their webhooks',      'SELECT'),
  ('webhooks',           'owners remove their webhooks',    'DELETE')
),
-- Our own functions that can be called. Trigger functions cannot, and extensions bring their own.
callable as (
  select p.oid, p.proname
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
    and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
),
problems (problem) as (
  select 'row-level security is off: ' || relname
  from pg_class
  where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity
  union all
  -- Policies add up, so one forgotten policy can open a table that the others protect.
  select 'unknown policy: ' || p.schemaname || '.' || p.tablename || ' / ' || p.policyname || ' [' || p.cmd || ']'
  from pg_policies p
  where p.schemaname in ('public', 'storage')
    and not exists (
      select 1 from expected e
      where p.schemaname = 'public' and (e.tablename, e.policyname, e.cmd) = (p.tablename, p.policyname, p.cmd)
    )
  union all
  select 'missing policy: ' || e.tablename || ' / ' || e.policyname
  from expected e
  where not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and (p.tablename, p.policyname, p.cmd) = (e.tablename, e.policyname, e.cmd)
  )
  union all
  select 'strangers can call: ' || proname from callable where has_function_privilege('anon', oid, 'execute')
  union all
  select 'users can call: ' || proname
  from callable
  where has_function_privilege('authenticated', oid, 'execute')
    and proname not in ('is_admin', 'search_text', 'admin_overview', 'admin_users', 'admin_update_user',
                        'admin_failed_jobs', 'admin_retry_job', 'admin_audit_log')
  union all
  select 'users can change: ' || t
  from unnest(array['accounts', 'audit_log']) t
  where has_table_privilege('authenticated', 'public.' || t, 'insert, update, delete')
  union all
  -- A normal view shows rows with the rights of its creator, past row-level security.
  select 'view skips row-level security: ' || relname
  from pg_class
  where relnamespace = 'public'::regnamespace
    and (relkind = 'm' or (relkind = 'v' and coalesce(array_to_string(reloptions, ','), '') !~ 'security_invoker=(true|on|1)'))
  union all
  select 'public file storage: ' || id from storage.buckets where public
)
select count(*) as problems, coalesce(string_agg(problem, '; ' order by problem), 'none') as details
from problems;
