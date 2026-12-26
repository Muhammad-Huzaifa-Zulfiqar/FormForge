-- =============================================================================
-- FormForge: file uploads. Run once in Supabase > SQL Editor, BEFORE deploying
-- the code that uses it. Needs sql/launch-safety.sql. Safe to run again.
-- The version of the site that is already live keeps working after this runs.
-- If you ever run launch-safety.sql again, run this file again after it.
-- =============================================================================

begin;

-- 1. A private bucket. With no policies on storage.objects, only the server
--    (service-role key) can store or read these files.
insert into storage.buckets (id, name, public)
values ('form-uploads', 'form-uploads', false)
on conflict (id) do update set public = false;

-- 2. What the dashboard needs to show a file
alter table public.files
  add column if not exists field    text not null default 'file',
  add column if not exists filename text not null default 'file',
  add column if not exists mime     text not null default 'application/octet-stream';

create index if not exists idx_files_submission on public.files (submission_id);

-- 3. Owners can see the file list of their own forms, and nothing else
alter table public.files enable row level security;
drop policy if exists "owners read their files" on public.files;
create policy "owners read their files" on public.files
  for select to authenticated
  using (exists (
    select 1
    from public.submissions s
    join public.forms f on f.id = s.form_id
    where s.id = files.submission_id and f.owner_id = auth.uid()
  ));

-- 4. save_submission now records files in the same step as the message.
--    The new arguments are optional, so older code can still call it.
drop function if exists public.save_submission(uuid, jsonb, text);
create or replace function public.save_submission(
  p_form_id uuid,
  p_data jsonb,
  p_ip_hash text,
  p_submission_id uuid default gen_random_uuid(),
  p_files jsonb default '[]'::jsonb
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

  insert into public.submissions (id, form_id, data, is_spam, ip_hash)
  values (p_submission_id, p_form_id, p_data, false, p_ip_hash);

  insert into public.files (submission_id, storage_path, size_bytes, field, filename, mime)
  select p_submission_id, x->>'storage_path', (x->>'size_bytes')::int, x->>'field', x->>'filename', x->>'mime'
  from jsonb_array_elements(p_files) x;

  return true;
end;
$$;

revoke all on function public.save_submission(uuid, jsonb, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_submission(uuid, jsonb, text, uuid, jsonb) to service_role;

commit;

-- 5. Check. Expect one row: private | 3 | 1
select case when b.public then 'PUBLIC, STOP' else 'private' end as bucket,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'files'
           and column_name in ('field', 'filename', 'mime')) as new_columns,
       (select count(*) from pg_policies
         where schemaname = 'public' and tablename = 'files') as file_policies
from storage.buckets b where b.id = 'form-uploads';
