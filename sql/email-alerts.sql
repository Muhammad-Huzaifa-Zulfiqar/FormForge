-- =============================================================================
-- FormForge: email alerts about new messages.
-- Run once in Supabase > SQL Editor, BEFORE deploying the code that uses it.
-- Needs sql/file-uploads.sql and sql/webhooks.sql. Safe to run again.
-- Messages that arrive between running this and deploying the code are queued,
-- and their alerts go out within a minute or so of deploying it.
-- =============================================================================

begin;

-- 1. One alert per message ---------------------------------------------------
create table if not exists public.email_alerts (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submissions (id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts      int not null default 0,
  run_at        timestamptz not null default now(),
  locked_at     timestamptz,
  last_error    text,
  created_at    timestamptz not null default now()
);
create index if not exists idx_email_alerts_due on public.email_alerts (run_at)
  where status in ('pending', 'running');

alter table public.email_alerts enable row level security;
drop policy if exists "owners read their email alerts" on public.email_alerts;
create policy "owners read their email alerts" on public.email_alerts for select to authenticated
  using (exists (
    select 1
    from public.submissions s
    join public.forms f on f.id = s.form_id
    where s.id = email_alerts.submission_id and f.owner_id = auth.uid()
  ));

-- 2. Queue an alert in the same step that saves a message --------------------
-- Alerts only go to the owner's own confirmed address, so nobody can use
-- FormForge to send mail to a stranger. forms.notify_email turns them on.
-- "security definer" is needed to read auth.users.
create or replace function public.queue_email_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.email_alerts (submission_id)
  select new.id
  from public.forms f
  join auth.users u on u.id = f.owner_id
  where f.id = new.form_id
    and u.email_confirmed_at is not null
    and lower(f.notify_email) = lower(u.email)
  on conflict do nothing;
  return new;
end; $$;
drop trigger if exists queue_email_alert on public.submissions;
create trigger queue_email_alert after insert on public.submissions
  for each row when (new.is_spam is not true) execute function public.queue_email_alert();

-- 3. Taking and finishing work (server only) ---------------------------------
create or replace function public.claim_email_alerts(p_limit int default 10)
returns table (
  alert_id uuid, attempt int, recipient text, form_id uuid, form_name text,
  submitted_at timestamptz, data jsonb, filenames text[]
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  -- Still "running" after 5 minutes means the worker died. Out of attempts: give up.
  update public.email_alerts a set status = 'failed', last_error = 'Stopped before finishing'
  where a.status = 'running' and a.attempts >= 5 and a.locked_at < now() - interval '5 minutes';

  return query
  with due as (
    select a.id from public.email_alerts a
    where (a.status = 'pending' and a.run_at <= now())
       or (a.status = 'running' and a.locked_at < now() - interval '5 minutes')
    order by a.run_at
    limit least(greatest(p_limit, 1), 50)
    for update skip locked
  ), taken as (
    update public.email_alerts a
    set status = 'running', attempts = a.attempts + 1, locked_at = now()
    from due where a.id = due.id
    returning a.id, a.attempts, a.submission_id
  )
  select t.id, t.attempts, u.email::text, f.id, f.name, s.created_at, s.data,
    array(select x.filename from public.files x where x.submission_id = s.id order by x.storage_path)
  from taken t
  join public.submissions s on s.id = t.submission_id
  join public.forms f on f.id = s.form_id
  join auth.users u on u.id = f.owner_id;
end; $$;

-- Records one attempt. Retries wait 30 seconds, then 2, 8 and 32 minutes.
create or replace function public.finish_email_alert(p_alert_id uuid, p_attempt int, p_error text)
returns void language sql set search_path = '' as $$
  update public.email_alerts
  set status = case when p_error is null then 'done' when p_attempt >= 5 then 'failed' else 'pending' end,
      run_at = now() + interval '30 seconds' * power(4, p_attempt - 1),
      last_error = left(p_error, 300),
      locked_at = null
  where id = p_alert_id and status = 'running' and attempts = p_attempt;
$$;

revoke all on function public.queue_email_alert() from public, anon, authenticated;
revoke all on function public.claim_email_alerts(int) from public, anon, authenticated;
revoke all on function public.finish_email_alert(uuid, int, text) from public, anon, authenticated;
grant execute on function public.claim_email_alerts(int) to service_role;
grant execute on function public.finish_email_alert(uuid, int, text) to service_role;

commit;

-- 4. Scheduler: every minute, call the site only if an alert is waiting ------
select cron.schedule('formforge-email-alerts', '* * * * *', $job$
  select net.http_post(url := 'https://form-forge-eta.vercel.app/api/cron/email-alerts')
  where exists (
    select 1 from public.email_alerts
    where (status = 'pending' and run_at <= now())
       or (status = 'running' and locked_at < now() - interval '5 minutes')
  )
$job$);

-- 5. Check. Expect one row: 1 | 1 | 1
select (select count(*) from pg_policies where schemaname = 'public' and tablename = 'email_alerts') as alert_policies,
       (select count(*) from pg_trigger where tgname = 'queue_email_alert' and not tgisinternal) as triggers,
       (select count(*) from cron.job where jobname = 'formforge-email-alerts' and active) as scheduled_jobs;
