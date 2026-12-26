-- =============================================================================
-- FormForge: run this once in Supabase > SQL Editor BEFORE the first deployment.
-- Needs: the tables from sql/baseline.sql, docs/schema-week2.sql, sql/week3.sql.
-- Safe to run again. It changes access rules only, and never touches your rows.
-- =============================================================================

begin;

-- 1. Row-level security ------------------------------------------------------
-- The anon key is public: it ships inside the browser code. Any table without
-- row-level security could be read or changed by anyone holding that key.
alter table public.forms         enable row level security;
alter table public.submissions   enable row level security;
alter table public.subscriptions enable row level security;

-- Nothing uses these three yet. With security on and no policy, only the server
-- (service-role key) can reach them. Add owner policies when the features land.
alter table public.files         enable row level security;
alter table public.webhooks      enable row level security;
alter table public.webhook_logs  enable row level security;

drop policy if exists "owners manage their forms" on public.forms;
create policy "owners manage their forms" on public.forms
  for all to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "owners read their submissions" on public.submissions;
create policy "owners read their submissions" on public.submissions
  for select to authenticated
  using (exists (select 1 from public.forms f where f.id = submissions.form_id and f.owner_id = auth.uid()));

drop policy if exists "owners delete their submissions" on public.submissions;
create policy "owners delete their submissions" on public.submissions
  for delete to authenticated
  using (exists (select 1 from public.forms f where f.id = submissions.form_id and f.owner_id = auth.uid()));

drop policy if exists "read own subscription" on public.subscriptions;
create policy "read own subscription" on public.subscriptions
  for select to authenticated
  using (auth.uid() = user_id);

-- 2. Quota check and insert as one step --------------------------------------
-- Counting in one request and inserting in another lets parallel submissions
-- all pass the check. Here a lock per owner makes them take turns.
-- Returns true when saved, false when the monthly quota is used up.
create or replace function public.save_submission(p_form_id uuid, p_data jsonb, p_ip_hash text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
  v_quota int;
  v_used  bigint;
begin
  select owner_id into v_owner from public.forms where id = p_form_id;
  if not found then
    raise exception 'form not found';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_owner, p_form_id)::text, 0));

  select monthly_quota into v_quota from public.subscriptions where user_id = v_owner limit 1;

  select count(*) into v_used
  from public.submissions s
  join public.forms f on f.id = s.form_id
  where f.owner_id is not distinct from v_owner
    and s.is_spam = false
    and s.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';

  if v_used >= coalesce(v_quota, 50) then -- 50 = free plan
    return false;
  end if;

  insert into public.submissions (form_id, data, is_spam, ip_hash)
  values (p_form_id, p_data, false, p_ip_hash);
  return true;
end;
$$;

-- Only the server may call it. Supabase grants new functions to everyone by default.
revoke all on function public.save_submission(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_submission(uuid, jsonb, text) to service_role;

commit;

-- 3. Check -------------------------------------------------------------------
-- Expect six rows, all with rls_on = true, and no policy you do not recognise.
select c.relname as table_name,
       c.relrowsecurity as rls_on,
       coalesce(string_agg(p.policyname || ' [' || p.cmd || ' to ' || array_to_string(p.roles, ',') || ']', '; ' order by p.policyname), '(server only)') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
where n.nspname = 'public'
  and c.relname in ('forms', 'submissions', 'subscriptions', 'files', 'webhooks', 'webhook_logs')
group by c.relname, c.relrowsecurity
order by c.relname;
