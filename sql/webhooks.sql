-- =============================================================================
-- FormForge: webhooks with automatic retries.
-- Run once in Supabase > SQL Editor, BEFORE deploying the code that uses it.
-- Needs sql/launch-safety.sql. Safe to run again.
-- The version of the site that is already live keeps working after this runs.
-- =============================================================================

begin;

-- 1. Webhooks ----------------------------------------------------------------
-- The secret signs every message, so the receiver can tell it came from us.
alter table public.webhooks
  add column if not exists secret text not null
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  add column if not exists created_at timestamptz not null default now();

-- https only: the messages contain submitted form data.
alter table public.webhooks drop constraint if exists ck_webhooks_https;
alter table public.webhooks add constraint ck_webhooks_https check (target_url like 'https://%');

create index if not exists idx_webhooks_form_active on public.webhooks (form_id) where active = true;

-- At most 3 per form, so one submission cannot set off a flood of requests.
create or replace function public.limit_webhooks_per_form()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('webhooks:' || new.form_id::text, 0));
  if (select count(*) from public.webhooks where form_id = new.form_id) >= 3 then
    raise exception 'webhook limit reached' using errcode = 'FF409';
  end if;
  return new;
end; $$;
drop trigger if exists limit_webhooks_per_form on public.webhooks;
create trigger limit_webhooks_per_form before insert on public.webhooks
  for each row execute function public.limit_webhooks_per_form();

-- 2. Deliveries: one row per message and webhook -----------------------------
create table if not exists public.webhook_deliveries (
  id            uuid primary key default gen_random_uuid(),
  webhook_id    uuid not null references public.webhooks (id) on delete cascade,
  submission_id uuid not null references public.submissions (id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts      int not null default 0,
  run_at        timestamptz not null default now(),
  locked_at     timestamptz,
  last_error    text,
  created_at    timestamptz not null default now(),
  unique (webhook_id, submission_id) -- never queue the same message twice
);
create index if not exists idx_webhook_deliveries_due on public.webhook_deliveries (run_at)
  where status in ('pending', 'running');
create index if not exists idx_webhook_deliveries_submission on public.webhook_deliveries (submission_id);

-- One log row per attempt
alter table public.webhook_logs
  add column if not exists delivery_id uuid references public.webhook_deliveries (id) on delete cascade,
  add column if not exists attempt int,
  add column if not exists error text;
create index if not exists idx_webhook_logs_webhook_sent on public.webhook_logs (webhook_id, sent_at desc);
create index if not exists idx_webhook_logs_delivery on public.webhook_logs (delivery_id);

-- 3. Queue a delivery in the same step that saves a message. Spam is skipped. -
create or replace function public.queue_webhooks()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.webhook_deliveries (webhook_id, submission_id)
  select id, new.id from public.webhooks where form_id = new.form_id and active
  on conflict do nothing;
  return new;
end; $$;
drop trigger if exists queue_webhooks on public.submissions;
create trigger queue_webhooks after insert on public.submissions
  for each row when (new.is_spam is not true) execute function public.queue_webhooks();

-- 4. Taking and finishing work (server only) ---------------------------------
-- "skip locked" lets several workers run together without sending anything twice.
create or replace function public.claim_webhook_deliveries(p_limit int default 20)
returns table (
  delivery_id uuid, attempt int, target_url text, secret text, form_id uuid, form_name text,
  submission_id uuid, submitted_at timestamptz, data jsonb, files jsonb
)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
begin
  -- Still "running" after 5 minutes means the worker died. Out of attempts: give up.
  update public.webhook_deliveries d set status = 'failed', last_error = 'Stopped before finishing'
  where d.status = 'running' and d.attempts >= 5 and d.locked_at < now() - interval '5 minutes';

  return query
  with due as (
    select d.id from public.webhook_deliveries d
    where (d.status = 'pending' and d.run_at <= now())
       or (d.status = 'running' and d.locked_at < now() - interval '5 minutes')
    order by d.run_at
    limit least(greatest(p_limit, 1), 50)
    for update skip locked
  ), taken as (
    update public.webhook_deliveries d
    set status = 'running', attempts = d.attempts + 1, locked_at = now()
    from due where d.id = due.id
    returning d.id, d.attempts, d.webhook_id, d.submission_id
  )
  select t.id, t.attempts, w.target_url, w.secret, f.id, f.name, s.id, s.created_at, s.data,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'field', x.field, 'filename', x.filename,
                                          'mime', x.mime, 'size_bytes', x.size_bytes) order by x.storage_path)
      from public.files x where x.submission_id = s.id
    ), '[]'::jsonb)
  from taken t
  join public.webhooks w on w.id = t.webhook_id
  join public.submissions s on s.id = t.submission_id
  join public.forms f on f.id = s.form_id;
end; $$;

-- Records one attempt. Retries wait 30 seconds, then 2, 8 and 32 minutes.
create or replace function public.finish_webhook_delivery(
  p_delivery_id uuid, p_attempt int, p_status_code int, p_error text
)
returns void language plpgsql set search_path = '' as $$
declare
  v_webhook uuid;
begin
  update public.webhook_deliveries
  set status = case when p_error is null then 'done' when p_attempt >= 5 then 'failed' else 'pending' end,
      run_at = now() + interval '30 seconds' * power(4, p_attempt - 1),
      last_error = left(p_error, 300),
      locked_at = null
  where id = p_delivery_id and status = 'running' and attempts = p_attempt
  returning webhook_id into v_webhook;
  if not found then return; end if; -- another worker took over

  insert into public.webhook_logs (webhook_id, delivery_id, attempt, status_code, error)
  values (v_webhook, p_delivery_id, p_attempt, p_status_code, left(p_error, 300));
end; $$;

revoke all on function public.claim_webhook_deliveries(int) from public, anon, authenticated;
revoke all on function public.finish_webhook_delivery(uuid, int, int, text) from public, anon, authenticated;
grant execute on function public.claim_webhook_deliveries(int) to service_role;
grant execute on function public.finish_webhook_delivery(uuid, int, int, text) to service_role;

-- 5. Access rules ------------------------------------------------------------
alter table public.webhooks           enable row level security;
alter table public.webhook_logs       enable row level security;
alter table public.webhook_deliveries enable row level security;

drop policy if exists "owners read their webhooks" on public.webhooks;
create policy "owners read their webhooks" on public.webhooks for select to authenticated
  using (exists (select 1 from public.forms f where f.id = webhooks.form_id and f.owner_id = auth.uid()));
drop policy if exists "owners add webhooks" on public.webhooks;
create policy "owners add webhooks" on public.webhooks for insert to authenticated
  with check (exists (select 1 from public.forms f where f.id = webhooks.form_id and f.owner_id = auth.uid()));
drop policy if exists "owners remove their webhooks" on public.webhooks;
create policy "owners remove their webhooks" on public.webhooks for delete to authenticated
  using (exists (select 1 from public.forms f where f.id = webhooks.form_id and f.owner_id = auth.uid()));

-- These two build on the webhooks policy above: whoever can see the webhook sees its history.
drop policy if exists "owners read their deliveries" on public.webhook_deliveries;
create policy "owners read their deliveries" on public.webhook_deliveries for select to authenticated
  using (exists (select 1 from public.webhooks w where w.id = webhook_deliveries.webhook_id));
drop policy if exists "owners read their webhook logs" on public.webhook_logs;
create policy "owners read their webhook logs" on public.webhook_logs for select to authenticated
  using (exists (select 1 from public.webhooks w where w.id = webhook_logs.webhook_id));

commit;

-- 6. Scheduler ---------------------------------------------------------------
-- Every minute, call the site only if a delivery is waiting. The address needs no
-- secret: all it can do is send deliveries that are already due.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('formforge-webhooks', '* * * * *', $job$
  select net.http_post(url := 'https://form-forge-eta.vercel.app/api/cron/webhooks')
  where exists (
    select 1 from public.webhook_deliveries
    where (status = 'pending' and run_at <= now())
       or (status = 'running' and locked_at < now() - interval '5 minutes')
  )
$job$);

-- The scheduler keeps a note of every run. Keep one week of them.
select cron.schedule('formforge-cron-cleanup', '0 3 * * *',
  $job$ delete from cron.job_run_details where end_time < now() - interval '7 days' $job$);

-- 7. Check. Expect one row: 3 | 2 | 2
select (select count(*) from pg_policies where schemaname = 'public' and tablename = 'webhooks') as webhook_policies,
       (select count(*) from pg_policies where schemaname = 'public' and tablename in ('webhook_deliveries', 'webhook_logs')) as history_policies,
       (select count(*) from cron.job where jobname in ('formforge-webhooks', 'formforge-cron-cleanup') and active) as scheduled_jobs;
