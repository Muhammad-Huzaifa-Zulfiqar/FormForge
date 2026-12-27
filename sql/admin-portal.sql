-- =============================================================================
-- FormForge: admin portal with roles and an audit log.
-- Run once in Supabase > SQL Editor. Needs sql/webhooks.sql and
-- sql/email-alerts.sql. Safe to run again.
-- The version of the site that is already live keeps working after this runs.
-- Nobody is an admin until you make the first one: see docs/admin-portal.md.
-- =============================================================================

begin;

-- 1. Roles -------------------------------------------------------------------
-- No row = a normal account.
create table if not exists public.accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'admin')),
  suspended  boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.accounts enable row level security;
-- Not even the server key can change a role directly. Only admin_update_user() can,
-- and it writes every change to the audit log.
revoke all on public.accounts from public, anon, authenticated, service_role;
grant select on public.accounts to authenticated, service_role;
drop policy if exists "users read their own account" on public.accounts;
create policy "users read their own account" on public.accounts for select to authenticated
  using (user_id = auth.uid());

-- 2. Audit log: can be added to, not changed ----------------------------------
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,          -- no foreign key: the entry outlives the account
  actor_email text,
  action      text not null,
  target      text,
  detail      jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from public, anon, authenticated, service_role;

create or replace function public.write_audit(p_action text, p_target text, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_email, action, target, detail)
  select auth.uid(), (select u.email from auth.users u where u.id = auth.uid()), p_action, p_target, p_detail;
$$;
revoke all on function public.write_audit(text, text, jsonb) from public, anon, authenticated, service_role;

-- 3. Who is an admin ----------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.accounts where user_id = auth.uid() and role = 'admin' and not suspended
  );
$$;

-- Every admin function below starts with this, so the database decides, not the website.
create or replace function public.require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
end; $$;

-- 4. A suspended account's forms accept nothing, not even spam ----------------
create or replace function public.block_suspended_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.forms f join public.accounts a on a.user_id = f.owner_id
    where f.id = new.form_id and a.suspended
  ) then
    raise exception 'account suspended' using errcode = 'FF403';
  end if;
  return new;
end; $$;
drop trigger if exists block_suspended_owner on public.submissions;
create trigger block_suspended_owner before insert on public.submissions
  for each row execute function public.block_suspended_owner();

-- 5. Overview: totals only, never what a message says -------------------------
-- Days are in Pakistan time, like the rest of the dashboard.
create or replace function public.admin_overview(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days  int := least(greatest(coalesce(p_days, 30), 1), 90);
  v_first date := (now() at time zone 'Asia/Karachi')::date - (v_days - 1);
  v_since timestamptz := v_first::timestamp at time zone 'Asia/Karachi';
begin
  perform public.require_admin();
  return jsonb_build_object(
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day, 'messages', coalesce(m.messages, 0), 'spam', coalesce(m.spam, 0),
        'delivered', coalesce(w.delivered, 0), 'failed', coalesce(w.failed, 0)) order by d.day)
      from (select v_first + i as day from generate_series(0, v_days - 1) i) d
      left join (
        select (created_at at time zone 'Asia/Karachi')::date as day,
               count(*) filter (where is_spam is not true) as messages,
               count(*) filter (where is_spam) as spam
        from public.submissions where created_at >= v_since group by 1
      ) m on m.day = d.day
      left join (
        select (sent_at at time zone 'Asia/Karachi')::date as day,
               count(*) filter (where error is null) as delivered,
               count(*) filter (where error is not null) as failed
        from public.webhook_logs where sent_at >= v_since group by 1
      ) w on w.day = d.day
    ),
    'users', (select count(*) from auth.users),
    'new_users', (select count(*) from auth.users where created_at >= v_since),
    'suspended', (select count(*) from public.accounts where suspended),
    'forms', (select count(*) from public.forms),
    'file_bytes', (select coalesce(sum(size_bytes), 0) from public.files),
    'waiting_jobs', (select count(*) from public.webhook_deliveries where status in ('pending', 'running'))
                  + (select count(*) from public.email_alerts where status in ('pending', 'running')),
    'failed_jobs', (select count(*) from public.webhook_deliveries where status = 'failed')
                 + (select count(*) from public.email_alerts where status = 'failed')
  );
end; $$;

-- 6. Accounts -----------------------------------------------------------------
create or replace function public.admin_users(p_search text default '', p_page int default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := lower(trim(coalesce(p_search, '')));
  v_offset bigint := (least(greatest(coalesce(p_page, 1), 1), 100000) - 1) * 25::bigint;
begin
  perform public.require_admin();
  return jsonb_build_object(
    'total', (select count(*) from auth.users u where strpos(lower(coalesce(u.email, '')), v_search) > 0),
    'users', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id)
      from (
        select u.id, u.email::text as email, u.created_at, u.last_sign_in_at,
               coalesce(a.role, 'user') as role, coalesce(a.suspended, false) as suspended,
               -- 50 = free plan, as in save_submission()
               coalesce((select s.monthly_quota from public.subscriptions s where s.user_id = u.id limit 1), 50) as quota,
               (select count(*) from public.forms f where f.owner_id = u.id) as forms,
               (select count(*) from public.submissions s join public.forms f on f.id = s.form_id
                 where f.owner_id = u.id and s.is_spam = false
                   and s.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc') as used
        from auth.users u
        left join public.accounts a on a.user_id = u.id
        where strpos(lower(coalesce(u.email, '')), v_search) > 0
        order by u.created_at desc, u.id
        limit 25 offset v_offset
      ) p
    ), '[]'::jsonb)
  );
end; $$;

-- Changes only what is given. Empty arguments leave the value as it is.
create or replace function public.admin_update_user(
  p_user_id uuid, p_role text default null, p_suspended boolean default null, p_quota int default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_email     text;
  v_role      text;
  v_suspended boolean;
  v_quota     int;
  v_detail    jsonb := '{}';
begin
  -- One change at a time, and the check comes after the wait. Otherwise two admins
  -- could remove each other in the same moment and leave no admin at all.
  perform pg_advisory_xact_lock(hashtextextended('formforge:admin', 0));
  perform public.require_admin();

  if p_user_id = auth.uid() and (p_role is not null or p_suspended is not null) then
    raise exception 'cannot change own role or status' using errcode = 'FF400';
  end if;
  if p_role not in ('user', 'admin') or p_quota not between 0 and 1000000 then
    raise exception 'value not allowed' using errcode = 'FF400';
  end if;
  select u.email into v_email from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'user not found' using errcode = 'FF404';
  end if;

  insert into public.accounts (user_id) values (p_user_id) on conflict do nothing;
  select role, suspended into v_role, v_suspended from public.accounts where user_id = p_user_id;
  select monthly_quota into v_quota from public.subscriptions where user_id = p_user_id limit 1;
  v_quota := coalesce(v_quota, 50);

  if p_role <> v_role then
    v_detail := v_detail || jsonb_build_object('role', jsonb_build_array(v_role, p_role));
  end if;
  if p_suspended <> v_suspended then
    v_detail := v_detail || jsonb_build_object('suspended', jsonb_build_array(v_suspended, p_suspended));
  end if;
  if p_quota <> v_quota then
    v_detail := v_detail || jsonb_build_object('quota', jsonb_build_array(v_quota, p_quota));
    update public.subscriptions set monthly_quota = p_quota where user_id = p_user_id;
    if not found then
      insert into public.subscriptions (user_id, monthly_quota) values (p_user_id, p_quota);
    end if;
  end if;
  if v_detail = '{}'::jsonb then return; end if; -- nothing changed, nothing to log

  update public.accounts
  set role = coalesce(p_role, role), suspended = coalesce(p_suspended, suspended), updated_at = now()
  where user_id = p_user_id;
  perform public.write_audit('user.updated', v_email, v_detail);
end; $$;

-- 7. Failed deliveries ---------------------------------------------------------
-- Webhook addresses can contain a password, so only the host name is shown.
create or replace function public.admin_failed_jobs()
returns table (
  kind text, id uuid, form_name text, owner_email text, sent_to text,
  attempts int, last_error text, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
  select j.* from (
    select 'webhook'::text, d.id, f.name, u.email::text,
           substring(w.target_url from '^https://(?:[^/?#]*@)?([^/?#:]+)'), d.attempts, d.last_error, d.created_at
    from public.webhook_deliveries d
    join public.webhooks w on w.id = d.webhook_id
    join public.forms f on f.id = w.form_id
    left join auth.users u on u.id = f.owner_id
    where d.status = 'failed'
    union all
    select 'email'::text, e.id, f.name, u.email::text, 'the owner'::text, e.attempts, e.last_error, e.created_at
    from public.email_alerts e
    join public.submissions s on s.id = e.submission_id
    join public.forms f on f.id = s.form_id
    left join auth.users u on u.id = f.owner_id
    where e.status = 'failed'
  ) j
  order by 8 desc limit 50;
end; $$;

-- Puts one failed job back in the queue. False = it is not failed any more.
create or replace function public.admin_retry_job(p_kind text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_form text;
begin
  perform public.require_admin();
  if p_kind = 'webhook' then
    update public.webhook_deliveries d set status = 'pending', attempts = 0, run_at = now()
    from public.webhooks w join public.forms f on f.id = w.form_id
    where d.id = p_id and d.status = 'failed' and w.id = d.webhook_id returning f.name into v_form;
  elsif p_kind = 'email' then
    update public.email_alerts e set status = 'pending', attempts = 0, run_at = now()
    from public.submissions s join public.forms f on f.id = s.form_id
    where e.id = p_id and e.status = 'failed' and s.id = e.submission_id returning f.name into v_form;
  else
    raise exception 'value not allowed' using errcode = 'FF400';
  end if;
  if v_form is null then return false; end if;
  perform public.write_audit('job.retried', v_form, jsonb_build_object('kind', p_kind));
  return true;
end; $$;

-- 8. Reading the audit log -----------------------------------------------------
create or replace function public.admin_audit_log(p_page int default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_offset bigint := (least(greatest(coalesce(p_page, 1), 1), 100000) - 1) * 25::bigint;
begin
  perform public.require_admin();
  return jsonb_build_object(
    'total', (select count(*) from public.audit_log),
    'entries', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.id desc)
      from (select id, actor_email, action, target, detail, created_at
            from public.audit_log order by id desc limit 25 offset v_offset) p
    ), '[]'::jsonb)
  );
end; $$;

-- 9. Signed-in users may call these. Each one refuses everybody but admins. -----
revoke all on function public.is_admin() from public, anon;
revoke all on function public.require_admin() from public, anon, authenticated;
revoke all on function public.block_suspended_owner() from public, anon, authenticated;
revoke all on function public.admin_overview(int) from public, anon;
revoke all on function public.admin_users(text, int) from public, anon;
revoke all on function public.admin_update_user(uuid, text, boolean, int) from public, anon;
revoke all on function public.admin_failed_jobs() from public, anon;
revoke all on function public.admin_retry_job(text, uuid) from public, anon;
revoke all on function public.admin_audit_log(int) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_overview(int) to authenticated;
grant execute on function public.admin_users(text, int) to authenticated;
grant execute on function public.admin_update_user(uuid, text, boolean, int) to authenticated;
grant execute on function public.admin_failed_jobs() to authenticated;
grant execute on function public.admin_retry_job(text, uuid) to authenticated;
grant execute on function public.admin_audit_log(int) to authenticated;

commit;

-- 10. Check. Expect one row: 2 | 6 | 1
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace
          and relname in ('accounts', 'audit_log') and relrowsecurity) as protected_tables,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
          and proname like 'admin\_%') as admin_functions,
       (select count(*) from pg_trigger where tgname = 'block_suspended_owner' and not tgisinternal) as triggers;
