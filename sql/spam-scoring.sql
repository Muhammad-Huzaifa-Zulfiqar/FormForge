-- =============================================================================
-- FormForge: spam scores with reasons.
-- Run once in Supabase > SQL Editor, BEFORE deploying the code that uses it.
-- Needs sql/file-uploads.sql and sql/webhooks.sql. Safe to run again.
-- The version of the site that is already live keeps working after this runs.
-- If you ever run file-uploads.sql again, run this file again after it.
-- =============================================================================

begin;

-- 1. The score and why -------------------------------------------------------
-- Empty score = saved before scoring existed.
alter table public.submissions
  add column if not exists spam_score   smallint check (spam_score between 0 and 100),
  add column if not exists spam_reasons text[] not null default '{}';

-- Until now, only the hidden trap field could mark a message as spam.
update public.submissions
set spam_score = 100, spam_reasons = array['The hidden trap field was filled in']
where is_spam and spam_score is null;

-- 2. save_submission also saves spam -----------------------------------------
-- The new arguments are optional, so older code can still call it. Spam does
-- not use up the monthly quota, but its files do count as storage.
drop function if exists public.save_submission(uuid, jsonb, text, uuid, jsonb);
create or replace function public.save_submission(
  p_form_id uuid,
  p_data jsonb,
  p_ip_hash text,
  p_submission_id uuid default gen_random_uuid(),
  p_files jsonb default '[]'::jsonb,
  p_is_spam boolean default false,
  p_spam_score int default null,
  p_spam_reasons text[] default '{}'
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
  v_quota int;
  v_used  bigint;
  v_new_bytes  bigint;
  v_used_bytes bigint;
begin
  select owner_id into v_owner from public.forms where id = p_form_id;
  if not found then
    raise exception 'form not found';
  end if;

  -- Submissions for one owner take turns, so parallel ones cannot pass a limit together.
  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_owner, p_form_id)::text, 0));

  if not p_is_spam then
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
  end if;

  select coalesce(sum((x->>'size_bytes')::bigint), 0) into v_new_bytes
  from jsonb_array_elements(p_files) x;

  if v_new_bytes > 0 then
    select coalesce(sum(x.size_bytes), 0) into v_used_bytes
    from public.files x
    join public.submissions s on s.id = x.submission_id
    join public.forms f on f.id = s.form_id
    where f.owner_id is not distinct from v_owner;

    if v_used_bytes + v_new_bytes > 50 * 1024 * 1024 then -- 50 MB per account
      raise exception 'file storage full' using errcode = 'FF507';
    end if;
  end if;

  insert into public.submissions (id, form_id, data, is_spam, ip_hash, spam_score, spam_reasons)
  values (p_submission_id, p_form_id, p_data, p_is_spam, p_ip_hash, p_spam_score, p_spam_reasons);

  insert into public.files (submission_id, storage_path, size_bytes, field, filename, mime)
  select p_submission_id, x->>'storage_path', (x->>'size_bytes')::int, x->>'field', x->>'filename', x->>'mime'
  from jsonb_array_elements(p_files) x;

  return true;
end;
$$;

revoke all on function public.save_submission(uuid, jsonb, text, uuid, jsonb, boolean, int, text[]) from public, anon, authenticated;
grant execute on function public.save_submission(uuid, jsonb, text, uuid, jsonb, boolean, int, text[]) to service_role;

-- 3. A rescued message goes to the webhooks it missed ------------------------
-- queue_webhooks() never queues the same message twice for one webhook. No email
-- alert is sent, because the owner has just read the message.
drop trigger if exists queue_webhooks_on_rescue on public.submissions;
create trigger queue_webhooks_on_rescue after update of is_spam on public.submissions
  for each row when (old.is_spam and not new.is_spam) execute function public.queue_webhooks();

commit;

-- 4. Check. Expect one row: 2 | 1 | 1
select (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'submissions'
           and column_name in ('spam_score', 'spam_reasons')) as new_columns,
       (select count(*) from pg_proc
         where pronamespace = 'public'::regnamespace and proname = 'save_submission') as save_functions,
       (select count(*) from pg_trigger
         where tgname = 'queue_webhooks_on_rescue' and not tgisinternal) as triggers;
